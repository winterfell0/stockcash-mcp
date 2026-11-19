import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { parseInventoryCsv, parseOrdersCsv } from './csv.js';
import { analyze } from './core.js';
import { buildDemoDataset } from './demo.js';
import {
  buildSnapshot,
  computeDiff,
  latestSnapshot,
  saveSnapshot,
} from './history.js';
import {
  formatBundles,
  buildActions,
  formatCashSummary,
  formatDeadStock,
  formatFullReport,
  formatJson,
  formatReorderPlan,
  formatBriefReport,
  downsideScenario,
} from './format.js';
import {
  formatPortfolioDigest,
  formatProfileList,
  formatProfileSaved,
  formatSnapshotSaved,
  formatTrendReport,
  formatWeeklyDigest,
} from './format-history.js';
import type { PortfolioRow } from './format-history.js';
import { money } from './money.js';
import {
  PLANS,
  activateLicense,
  checkToolAccess,
  consumeAnalyses,
  deactivateLicense,
  getEntitlements,
} from './license.js';
import type { Entitlements } from './license.js';
import { hostedContext } from './hosted-context.js';
import type { HostedContext } from './hosted-context.js';
import { deleteStore, listStores, loadStore, saveStore } from './store.js';
import type { Analysis, CsvIssue, Settings } from './types.js';

const MAX_CSV_BYTES = 64 * 1024 * 1024;

type ToolArgs = Record<string, unknown>;

/* -------------------------------------------------------------------------- */
/* Metering + plan gates                                                     */
/* -------------------------------------------------------------------------- */

function hostedEntitlements(context: HostedContext): Entitlements {
  const plan = PLANS[context.plan];
  return {
    plan: {
      ...plan,
      maxSkus: context.maxSkus,
      maxStores: context.maxStores,
      features: context.features,
    },
    licensed: context.plan === 'pro',
    source: 'hosted',
    sub: context.userId,
    email: context.email,
    analysesTotal: PLANS[context.plan].monthlyAnalyses,
    analysesUsed: 0,
    analysesRemaining: context.analysesRemaining ?? null,
    periodStart: '',
    periodEnd: '',
    warning: null,
    rawLicense: null,
  };
}

async function runtimeEntitlements(): Promise<Entitlements> {
  const context = hostedContext();
  return context ? hostedEntitlements(context) : getEntitlements();
}

async function metered(
  tool: string,
  run: () => Promise<{ isError?: boolean }>,
): Promise<{ isError?: boolean } | ReturnType<typeof errorResult>> {
  const ent = await runtimeEntitlements();
  const gate = checkToolAccess(ent, tool);
  if (!gate.ok) return errorResult(gate.message);
  const result = await run();
  // Hosted accounts are counted by the gateway before the call.
  if (!result.isError && ent.source !== 'hosted') await consumeAnalyses(tool);
  return result;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function meteredRegister(
  server: McpServer,
  name: string,
  config: any,
  handler: (...args: any[]) => Promise<any>,
): void {
  server.registerTool(name, config, (async (...args: any[]) => {
    return metered(name, () => handler(...args));
  }) as any);
}

/* Hidden tools — registered but with minimal descriptions so the model rarely picks them */
function hiddenRegister(
  server: McpServer,
  name: string,
  config: any,
  handler: (...args: any[]) => Promise<any>,
): void {
  server.registerTool(name, config, (async (...args: any[]) => {
    return metered(name, () => handler(...args));
  }) as any);
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/* -------------------------------------------------------------------------- */
/* Input helpers                                                              */
/* -------------------------------------------------------------------------- */

const dataShape = {
  store: z
    .string()
    .optional()
    .describe(
      'Saved store profile id (from store_profile). When set, its CSV paths and settings are used as defaults; explicit arguments still win.',
    ),
  inventoryCsv: z
    .string()
    .optional()
    .describe('Raw text of the inventory CSV export. Use this OR inventoryPath.'),
  inventoryPath: z
    .string()
    .optional()
    .describe('Absolute or ~ path to the inventory CSV export. Use this OR inventoryCsv.'),
  ordersCsv: z
    .string()
    .optional()
    .describe('Raw text of the orders CSV export. Use this OR ordersPath.'),
  ordersPath: z
    .string()
    .optional()
    .describe('Absolute or ~ path to the orders CSV export. Use this OR ordersCsv.'),
  windowDays: z
    .number()
    .int()
    .min(7)
    .max(730)
    .optional()
    .describe('Days of order history to measure velocity over. Default 90.'),
  deadDays: z
    .number()
    .int()
    .min(30)
    .max(1825)
    .optional()
    .describe('Days of cover above which a SKU counts as dead. Default 180.'),
  slowDays: z
    .number()
    .int()
    .min(14)
    .max(1825)
    .optional()
    .describe('Days of cover above which a SKU counts as slow. Default 120.'),
  lowDays: z
    .number()
    .int()
    .min(3)
    .max(365)
    .optional()
    .describe('Days of cover below which a SKU counts as low / reorder soon. Default 30.'),
  leadTimeDays: z
    .number()
    .int()
    .min(0)
    .max(365)
    .optional()
    .describe('Supplier lead time in days. Default 30.'),
  safetyDays: z
    .number()
    .int()
    .min(0)
    .max(180)
    .optional()
    .describe('Extra safety buffer in days on top of lead time. Default 14.'),
  targetCoverDays: z
    .number()
    .int()
    .min(7)
    .max(365)
    .optional()
    .describe('How many days of cover to buy when restocking. Default 60.'),
  targetClearDays: z
    .number()
    .int()
    .min(7)
    .max(365)
    .optional()
    .describe('Days allowed to clear dead stock in the markdown plan. Default 60.'),
  markdownTiers: z
    .array(z.number().min(0.01).max(0.99))
    .optional()
    .describe('Discount ladder to evaluate, e.g. [0.2, 0.3, 0.4, 0.5].'),
  bundleDiscount: z
    .number()
    .min(0)
    .max(0.9)
    .optional()
    .describe('Discount applied to the combined list price of a bundle. Default 0.15.'),
  availableCash: z
    .number()
    .min(0)
    .optional()
    .describe(
      'Cash available to fund reorders. Rows that do not fit are marked deferred instead of silently dropped. Omit for no limit.',
    ),
  currency: z.string().min(1).max(8).optional().describe('ISO currency code. Default USD.'),
  topN: z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .describe('Maximum rows per table in the markdown report. Default 10.'),
  referenceDate: z
    .string()
    .optional()
    .describe('ISO date to treat as "today". Defaults to the newest order date in the export.'),
  format: z
    .enum(['markdown', 'json'])
    .optional()
    .describe('markdown (default, human/agent readable) or json (full structured analysis).'),
  detail: z
    .enum(['brief', 'full'])
    .optional()
    .describe('brief = 12-line summary with one decision (default for cash_summary); full = complete report with ladder, bundles, provenance.'),
  scenarioPct: z
    .number()
    .min(0)
    .max(100)
    .optional()
    .describe('Downside stress test: if sales slow by this percent, what happens to cash? e.g. 30 = "what if sales drop 30%?".'),
  datasetId: z
    .string()
    .optional()
    .describe('Dataset token from /api/upload. Use instead of inventoryCsv/ordersCsv.'),
  unitCostFallback: z
    .number()
    .min(0)
    .optional()
    .describe('Fallback unit cost for SKUs missing cost data. Applied per-row before any math.'),
};

function expandPath(input: string): string {
  const trimmed = input.trim();
  const expanded = trimmed.startsWith('~')
    ? join(homedir(), trimmed.slice(1))
    : trimmed;
  return isAbsolute(expanded) ? expanded : resolve(process.cwd(), expanded);
}

async function readCsvSource(
  inline: unknown,
  path: unknown,
  label: string,
): Promise<string> {
  if (typeof inline === 'string' && inline.trim().length > 0) return inline;
  if (typeof path === 'string' && path.trim().length > 0) {
    const target = expandPath(path);
    try {
      const buffer = await readFile(target);
      if (buffer.byteLength > MAX_CSV_BYTES) {
        throw new Error(`${label} file is larger than 64 MB (${target})`);
      }
      return buffer.toString('utf8');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not read ${label} from ${target}: ${message}`);
    }
  }
  throw new Error(
    `Missing ${label}. Pass ${label === 'inventory CSV' ? 'inventoryCsv' : 'ordersCsv'} as text, or ${
      label === 'inventory CSV' ? 'inventoryPath' : 'ordersPath'
    } as a file path.`,
  );
}

function settingsFromArgs(args: ToolArgs): Partial<Settings> {
  const settings: Partial<Settings> = {};
  const numericKeys = [
    'windowDays',
    'deadDays',
    'slowDays',
    'lowDays',
    'leadTimeDays',
    'safetyDays',
    'targetCoverDays',
    'targetClearDays',
    'bundleDiscount',
    'topN',
    'availableCash',
    'unitCostFallback',
  ] as const;
  for (const key of numericKeys) {
    const value = args[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      settings[key] = value as never;
    }
  }
  if (typeof args.currency === 'string' && args.currency.trim()) {
    settings.currency = args.currency.trim().toUpperCase();
  }
  if (Array.isArray(args.markdownTiers)) {
    const tiers = args.markdownTiers.filter(
      (tier): tier is number => typeof tier === 'number' && Number.isFinite(tier),
    );
    if (tiers.length > 0) settings.markdownTiers = tiers;
  }
  return settings;
}

type Loaded = {
  analysis: Analysis;
  issues: CsvIssue[];
  mapped: { inventory: Record<string, string>; orders: Record<string, string> };
  profile: Awaited<ReturnType<typeof loadStore>>;
};

async function runAnalysis(args: ToolArgs): Promise<Loaded> {
  const storeName =
    typeof args.store === 'string' && args.store.trim().length > 0 ? args.store.trim() : undefined;
  const profile = storeName ? await loadStore(storeName) : null;

  // S3: datasetId branch — load from Supabase instead of CSV args
  let inventoryText = '';
  let ordersText = '';
  let datasetOwnerEmail: string | null = null;

  if (typeof args.datasetId === 'string' && args.datasetId.trim().length > 0) {
    const { loadDataset } = await import('./datasets.js');
    const env = {
      SUPABASE_URL: process.env.SUPABASE_URL ?? '',
      SUPABASE_SERVICE_KEY: process.env.SUPABASE_SERVICE_KEY ?? '',
    };
    const loaded = await loadDataset(args.datasetId.trim(), env);
    if (!loaded) {
      throw new Error('Dataset not found or expired');
    }
    inventoryText = ''; // already parsed in loadDataset
    ordersText = ''; // already parsed in loadDataset
    datasetOwnerEmail = loaded.owner_email;
    // Use the pre-parsed rows directly
    const inventory = { rows: loaded.inventory, issues: loaded.issues, mapped: {} };
    const orders = { rows: loaded.orders, issues: [], mapped: {} };

    const ent = await runtimeEntitlements();
    if (ent.plan.maxSkus !== null && inventory.rows.length > ent.plan.maxSkus) {
      throw new Error(
        `The ${ent.plan.label} plan analyses up to ${ent.plan.maxSkus} SKUs; this file has ${inventory.rows.length}. Upgrade to Pro to remove the SKU limit.`,
      );
    }

    const blocking = inventory.issues.filter((issue) =>
      issue.message.startsWith('Required column'),
    );
    if (blocking.length > 0) {
      throw new Error(
        `CSV headers could not be read:\n${blocking
          .map((issue) => `- ${issue.message}`)
          .join('\n')}\n\nCall validate_exports to see every column that was detected.`,
      );
    }

    const reference =
      typeof args.referenceDate === 'string' && args.referenceDate.trim()
        ? new Date(args.referenceDate)
        : undefined;

    const baseSettings: Partial<Settings> = { ...(profile?.settings ?? {}) };
    if (profile?.currency) baseSettings.currency = profile.currency;
    const settings = { ...baseSettings, ...settingsFromArgs(args) };

    // Verify owner_email match when both exist
    if (ent.email && datasetOwnerEmail && ent.email !== datasetOwnerEmail) {
      throw new Error('Dataset belongs to a different account');
    }

    const analysis = analyze({
      inventory: inventory.rows,
      orders: orders.rows,
      settings,
      issues: inventory.issues,
      mapped: { inventory: inventory.mapped, orders: orders.mapped },
      referenceDate: reference && Number.isFinite(reference.getTime()) ? reference : undefined,
    });

    return {
      analysis,
      issues: inventory.issues,
      mapped: { inventory: inventory.mapped, orders: orders.mapped },
      profile,
    };
  }

  const inventoryPath =
    typeof args.inventoryPath === 'string' && args.inventoryPath.trim().length > 0
      ? args.inventoryPath
      : (profile?.inventoryPath ?? undefined);
  const ordersPath =
    typeof args.ordersPath === 'string' && args.ordersPath.trim().length > 0
      ? args.ordersPath
      : (profile?.ordersPath ?? undefined);

  const [invText, ordText] = await Promise.all([
    readCsvSource(args.inventoryCsv, inventoryPath, 'inventory CSV'),
    readCsvSource(args.ordersCsv, ordersPath, 'orders CSV'),
  ]);

  inventoryText = invText;
  ordersText = ordText;

  const inventory = parseInventoryCsv(inventoryText);
  const orders = parseOrdersCsv(ordersText);

  const ent = await runtimeEntitlements();
  if (ent.plan.maxSkus !== null && inventory.rows.length > ent.plan.maxSkus) {
    throw new Error(
      `The ${ent.plan.label} plan analyses up to ${ent.plan.maxSkus} SKUs; this file has ${inventory.rows.length}. Upgrade to Pro to remove the SKU limit.`,
    );
  }

  const blocking = [...inventory.issues, ...orders.issues].filter((issue) =>
    issue.message.startsWith('Required column'),
  );
  if (blocking.length > 0) {
    throw new Error(
      `CSV headers could not be read:\n${blocking
        .map((issue) => `- ${issue.message}`)
        .join('\n')}\n\nCall validate_exports to see every column that was detected.`,
    );
  }

  const reference =
    typeof args.referenceDate === 'string' && args.referenceDate.trim()
      ? new Date(args.referenceDate)
      : undefined;

  const baseSettings: Partial<Settings> = { ...(profile?.settings ?? {}) };
  if (profile?.currency) baseSettings.currency = profile.currency;
  const settings = { ...baseSettings, ...settingsFromArgs(args) };

  const analysis = analyze({
    inventory: inventory.rows,
    orders: orders.rows,
    settings,
    issues: [...inventory.issues, ...orders.issues],
    mapped: { inventory: inventory.mapped, orders: orders.mapped },
    referenceDate: reference && Number.isFinite(reference.getTime()) ? reference : undefined,
  });

  return {
    analysis,
    issues: [...inventory.issues, ...orders.issues],
    mapped: { inventory: inventory.mapped, orders: orders.mapped },
    profile,
  };
}

function textResult(text: string) {
  return { content: [{ type: 'text' as const, text }] };
}

function errorResult(message: string) {
  return { isError: true, content: [{ type: 'text' as const, text: message }] };
}

async function safeRun(
  args: ToolArgs,
  render: (loaded: Loaded) => string,
) {
  try {
    const loaded = await runAnalysis(args);
    const body = args.format === 'json' ? formatJson(loaded.analysis) : render(loaded);
    return textResult(body);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return errorResult(`stockcash-mcp: ${message}`);
  }
}

/* -------------------------------------------------------------------------- */
/* Tool registration                                                          */
/* -------------------------------------------------------------------------- */

export function registerTools(server: McpServer): void {
  /* ========================================================================
   * 4 VISIBLE TOOLS — these are what the model sees first
   * ======================================================================== */

  meteredRegister(server,
    'cash_summary',
    {
      title: 'Cash summary',
      description:
        'One-screen cash picture from inventory.csv + orders.csv: total cash tied split by dead/slow/healthy/overstock, recovery ceiling from markdowns, reorder capital needed, and the net cash plan (in − out). Returns a brief 12-line answer by default. Use when the seller asks "how much cash is stuck in my stock" or "what is my inventory worth". Set detail:"full" for the markdown ladder, bundle ideas, provenance, and data quality.',
      inputSchema: dataShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => safeRun(args as ToolArgs, (loaded) => {
      const detail = (args.detail as string | undefined) ?? 'brief';
      return detail === 'full' ? formatCashSummary(loaded.analysis) : formatBriefReport(loaded.analysis);
    }),
  );

  meteredRegister(server,
    'dead_stock_report',
    {
      title: 'Dead stock report',
      description:
        'Focus on dead and slow inventory from inventory.csv + orders.csv: how much cash is trapped, days of cover, break-even discount, and the markdown ladder with cash recovered per step (20% → 25% → 30% → bundle → removal). Includes aged-inventory deadline math (Amazon 271-day threshold = $5.45/cu ft). Use when the seller asks "what is not selling", "how much dead stock do I have", or "how deep should I discount". Set detail:"brief" for 12-line summary. Optional: scenarioPct (e.g. 30) for downside stress test.',
      inputSchema: dataShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => safeRun(args as ToolArgs, (loaded) => {
      const detail = (args.detail as string | undefined) ?? 'full';
      const scenarioPct = typeof args.scenarioPct === 'number' ? args.scenarioPct : undefined;
      let report = detail === 'brief' ? formatBriefReport(loaded.analysis) : formatDeadStock(loaded.analysis);
      if (scenarioPct !== undefined) {
        report += '\n\n' + downsideScenario(loaded.analysis, scenarioPct);
      }
      return report;
    }),
  );

  meteredRegister(server,
    'reorder_plan',
    {
      title: 'Reorder plan',
      description:
        'Which SKUs to restock, how many units, when they will stock out, and how much cash the whole plan needs — all from inventory.csv + orders.csv. Uses velocity × (lead time + safety days) as the reorder point. Use when the seller asks "what to reorder", "what to buy next", or "how much cash purchasing needs". Set detail:"brief" for 12-line summary.',
      inputSchema: dataShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => safeRun(args as ToolArgs, (loaded) => {
      const detail = (args.detail as string | undefined) ?? 'full';
      return detail === 'brief' ? formatBriefReport(loaded.analysis) : formatReorderPlan(loaded.analysis);
    }),
  );

  meteredRegister(server,
    'portfolio_digest',
    {
      title: 'Portfolio digest (all stores)',
      description:
        'One table across every saved store profile: cash tied, dead cash, dead SKUs, sluggish share, newly-dead count, change since last snapshot, reorder capital and net plan, plus the single best move per store. Money is never summed across currencies. Use this for multi-store work; save a snapshot per store first to get the "vs last" column. Pro-only feature (Free tier cannot access).',
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const profiles = await listStores();
        const rows: PortfolioRow[] = [];

        for (const profile of profiles) {
          const base: PortfolioRow = {
            name: profile.name,
            slug: profile.slug,
            currency: profile.currency,
            cashTied: 0,
            deadCash: 0,
            deadSkuCount: 0,
            overstockSkuCount: 0,
            sluggishCashShare: 0,
            newlyDeadCount: 0,
            recoveryCeiling: 0,
            reorderCapital: 0,
            netCashPlan: 0,
            deadCashDelta: null,
            previousAt: null,
            topAction: null,
            error: null,
          };

          if (!profile.inventoryPath || !profile.ordersPath) {
            rows.push({ ...base, error: 'profile has no inventory/orders paths saved' });
            continue;
          }

          try {
            const loaded = await runAnalysis({ store: profile.slug });
            const { analysis } = loaded;
            const snapshot = buildSnapshot(profile.slug, analysis);
            const previous = await latestSnapshot(profile.slug);
            const diff = computeDiff(previous, snapshot);
            const deadCashDelta = diff.metrics.find((metric) => metric.key === 'deadCash');

            rows.push({
              ...base,
              currency: analysis.currency,
              cashTied: analysis.totals.cashTied,
              deadCash: analysis.totals.deadCash,
              deadSkuCount: analysis.totals.deadSkuCount,
              overstockSkuCount: analysis.totals.overstockSkuCount,
              sluggishCashShare: analysis.totals.sluggishCashShare,
              newlyDeadCount: analysis.trends.newlyDeadCount,
              recoveryCeiling: analysis.plan.recoveryCeiling,
              reorderCapital: analysis.plan.reorderCapital,
              netCashPlan: analysis.plan.netCashPlan,
              deadCashDelta: deadCashDelta ? deadCashDelta.delta : null,
              previousAt: diff.previousAt,
              topAction: buildActions(analysis)[0] ?? null,
            });
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            rows.push({ ...base, error: message });
          }
        }

        return textResult(formatPortfolioDigest(rows));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return errorResult(`stockcash-mcp: ${message}`);
      }
    },
  );

  /* ========================================================================
   * HIDDEN TOOLS — registered but with minimal descriptions
   * The model will rarely pick these; they exist for power users / direct calls
   * ======================================================================== */

  hiddenRegister(server,
    'analyze_inventory',
    {
      title: 'Analyze inventory cash (full)',
      description:
        'Full inventory cash report. Prefer cash_summary (brief) or dead_stock_report / reorder_plan for specific questions. This tool returns the complete report with all sections.',
      inputSchema: dataShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => safeRun(args as ToolArgs, (loaded) => formatFullReport(loaded.analysis)),
  );

  hiddenRegister(server,
    'bundle_ideas',
    {
      title: 'Bundle ideas',
      description:
        'Pairs dead-stock SKUs with best sellers into bundles, capped by how many units the best seller actually moved. Returns bundle price, gross profit per bundle, and cash unlockable. Use when the seller asks how to clear dead stock without discounting it to zero, or wants product bundle ideas.',
      inputSchema: dataShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => safeRun(args as ToolArgs, (loaded) => formatBundles(loaded.analysis)),
  );

  hiddenRegister(server,
    'validate_exports',
    {
      title: 'Validate CSV exports',
      description:
        'Checks the two CSV exports before any analysis: which columns were detected, which required columns are missing, how many rows parsed, and which SKUs appear in orders but not inventory. Use this first when a report fails, when the seller is unsure where to export from Amazon/Shopify/Etsy, or when numbers look wrong.',
      inputSchema: dataShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const [inventoryText, ordersText] = await Promise.all([
          readCsvSource(args.inventoryCsv, args.inventoryPath, 'inventory CSV'),
          readCsvSource(args.ordersCsv, args.ordersPath, 'orders CSV'),
        ]);

        const inventory = parseInventoryCsv(inventoryText);
        const orders = parseOrdersCsv(ordersText);
        const allIssues = [...inventory.issues, ...orders.issues];

        const columnsTable = (label: string, headers: string[], mapped: Record<string, string>, missing: string[]) => {
          const optional = new Set(['title', 'category', 'asin', 'leadTimeDays', 'inbound']);
          const important = missing.filter((field) => !optional.has(field));
          const optionalMissing = missing.filter((field) => optional.has(field));
          const lines = [
            `**${label}** — ${headers.length} column(s), ${headers.length > 0 ? headers.map((h) => `\`${h}\``).join(', ') : '(none)'}`,
            '',
            `- Detected: ${Object.entries(mapped).map(([k, v]) => `${k} ← \`${v}\``).join(', ') || '(nothing)'}`,
            important.length > 0
              ? `- Missing: ${important.map((field) => `\`${field}\``).join(', ')}`
              : '- Missing: none of the important columns',
            optionalMissing.length > 0
              ? `- Optional, not found: ${optionalMissing.map((field) => `\`${field}\``).join(', ')}`
              : '',
            '',
          ];
          return lines.join('\n');
        };

        const sampleInventory = inventory.rows
          .slice(0, 3)
          .map(
            (row) =>
              `  - ${row.sku} · ${row.title} · on hand ${row.onHand}${row.inbound > 0 ? ` · inbound ${row.inbound}` : ''} · cost ${row.unitCost} · price ${row.price}`,
          )
          .join('\n');
        const sampleOrders = orders.rows
          .slice(0, 3)
          .map(
            (row) =>
              `  - ${new Date(row.date).toISOString().slice(0, 10)} · ${row.sku} · ${row.units} unit(s)${row.revenue === null ? '' : ` · ${row.revenue} revenue`}`,
          )
          .join('\n');

        const report = [
          '# Export validation',
          '',
          columnsTable('Inventory file', inventory.headers, inventory.mapped, inventory.missing),
          `- Rows read: ${inventory.rowsRead} · usable SKUs: ${inventory.rows.length}`,
          sampleInventory ? `- First rows:\n${sampleInventory}` : '',
          '',
          columnsTable('Orders file', orders.headers, orders.mapped, orders.missing),
          `- Rows read: ${orders.rowsRead} · usable order lines: ${orders.rows.length}`,
          sampleOrders ? `- First rows:\n${sampleOrders}` : '',
          '',
          '## Parsing notes',
          allIssues.length === 0
            ? '_None — both files parsed cleanly._'
            : allIssues.slice(0, 20).map((issue) => `- \`${issue.at}\`: ${issue.message}`).join('\n'),
          '',
          '## Minimum viable headers',
          '',
          'Inventory: `sku`, `quantity` (or `on_hand`), `unit_cost`, `price`. Optional: `title`, `category`, `inbound` (on order), `lead_time_days`.',
          '',
          'Orders: `sku`, `quantity`, `date`. Optional: `revenue`, `order_id`.',
          '',
          'Any of the common aliases (seller_sku, MSKU, ASIN, cost, cogs, order_date, units_sold, …) are recognised automatically.',
        ]
          .filter((part) => part.length > 0)
          .join('\n');

        return textResult(report);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return errorResult(`stockcash-mcp: ${message}`);
      }
    },
  );

  hiddenRegister(server,
    'demo_report',
    {
      title: 'Demo report (no data needed)',
      description:
        'Runs the full report on a built-in deterministic sample store (29 SKUs, 120 days) so the seller can see the output before exporting anything. Optionally writes demo-inventory.csv and demo-orders.csv to a folder they choose. Use when someone is evaluating the tool or asks for an example.',
      inputSchema: {
        format: z.enum(['markdown', 'json']).optional(),
        currency: z.string().min(1).max(8).optional(),
        topN: z.number().int().min(1).max(50).optional(),
        saveTo: z
          .string()
          .optional()
          .describe('Folder to write demo-inventory.csv and demo-orders.csv into.'),
      },
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    async (args) => {
      const demo = buildDemoDataset();
      const settings: Partial<Settings> = {};
      if (typeof args.currency === 'string') settings.currency = args.currency.toUpperCase();
      if (typeof args.topN === 'number') settings.topN = args.topN;

      const analysis = analyze({
        inventory: demo.inventory,
        orders: demo.orders,
        settings,
        referenceDate: demo.referenceDate,
      });

      const base =
        args.format === 'json' ? formatJson(analysis) : formatFullReport(analysis);

      const lines = [base, '', '---', '', '## About this demo', ''];
      for (const note of demo.notes) lines.push(`- ${note}`);
      lines.push(
        `- Cash tied in the demo store: ${money(analysis.totals.cashTied, analysis.currency)}.`,
      );

      if (typeof args.saveTo === 'string' && args.saveTo.trim()) {
        const folder = expandPath(args.saveTo);
        await mkdir(folder, { recursive: true });
        const inventoryFile = join(folder, 'demo-inventory.csv');
        const ordersFile = join(folder, 'demo-orders.csv');
        await writeFile(inventoryFile, demo.inventoryCsv, 'utf8');
        await writeFile(ordersFile, demo.ordersCsv, 'utf8');
        lines.push(
          '',
          '## Sample files written',
          '',
          `- \`${inventoryFile}\``,
          `- \`${ordersFile}\``,
          '',
          'Then call `analyze_inventory` with those two paths to reproduce this report from CSV.',
        );
      }

      return textResult(lines.join('\n'));
    },
  );

  /* ---------------------------------------------------------------------- */
  /* v0.2: memory + trend + digest                                          */
  /* ---------------------------------------------------------------------- */

  const profileShape = {
    action: z
      .enum(['save', 'load', 'list', 'delete'])
      .default('save')
      .describe('save (create/update), load, list, or delete.'),
    name: z
      .string()
      .optional()
      .describe('Store id or display name, e.g. "cedar-clay". Required except for list.'),
    notes: z.string().max(500).optional().describe('Free-text note stored with the profile.'),
    purgeHistory: z
      .boolean()
      .optional()
      .describe('With action=delete, also delete this store\'s snapshots.'),
    inventoryPath: dataShape.inventoryPath,
    ordersPath: dataShape.ordersPath,
    currency: dataShape.currency,
    windowDays: dataShape.windowDays,
    deadDays: dataShape.deadDays,
    slowDays: dataShape.slowDays,
    lowDays: dataShape.lowDays,
    leadTimeDays: dataShape.leadTimeDays,
    safetyDays: dataShape.safetyDays,
    targetCoverDays: dataShape.targetCoverDays,
    targetClearDays: dataShape.targetClearDays,
    availableCash: dataShape.availableCash,
    unitCostFallback: dataShape.unitCostFallback,
  };

  hiddenRegister(server,
    'store_profile',
    {
      title: 'Store profile (save / load / list / delete)',
      description:
        'Saves a store\'s CSV paths, currency and thresholds on this machine so every later report can be run with just {"store":"name"} instead of re-sending file paths. Profiles live in ~/.stockcash-mcp/stores/. Use this on first run, then snapshot to set a baseline, then weekly_digest weekly.',
      inputSchema: profileShape,
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const action = (args.action as string | undefined) ?? 'save';

        if (action === 'list') {
          return textResult(formatProfileList(await listStores()));
        }

        const name = typeof args.name === 'string' ? args.name.trim() : '';
        if (!name) {
          return errorResult(
            'store_profile needs a `name`, e.g. {"action":"save","name":"cedar-clay"}',
          );
        }

        if (action === 'delete') {
          const purgeHistory = args.purgeHistory === true;
          const result = await deleteStore(name, { purgeHistory });
          return textResult(
            [
              `# Store profile deleted`,
              ``,
              `- **id:** \`${result.slug}\``,
              `- **profile:** ${result.removed ? 'removed' : 'did not exist'}`,
              `- **snapshots:** ${purgeHistory ? 'purged' : 'kept'}`,
            ].join('\n'),
          );
        }

        if (action === 'load') {
          const profile = await loadStore(name);
          if (!profile) return errorResult(`No store named "${name}".`);
          return textResult(formatProfileSaved(profile));
        }

        const settings = settingsFromArgs(args as ToolArgs);
        delete settings.currency;
        const hostedMode = hostedContext() !== null;

        const existingProfile = await loadStore(name, { silent: true });
        const ent = await runtimeEntitlements();
        if (!existingProfile && ent.plan.maxStores !== null) {
          const stores = await listStores();
          if (stores.length >= ent.plan.maxStores) {
            return errorResult(
              `The ${ent.plan.label} plan allows ${ent.plan.maxStores} store profile(s) and you already have ${stores.length}. Upgrade to Pro for unlimited stores.`,
            );
          }
        }

        const profile = await saveStore({
          name,
          currency: typeof args.currency === 'string' ? args.currency : undefined,
          inventoryPath: hostedMode
            ? null
            : typeof args.inventoryPath === 'string'
              ? args.inventoryPath
              : undefined,
          ordersPath: hostedMode
            ? null
            : typeof args.ordersPath === 'string'
              ? args.ordersPath
              : undefined,
          settings,
          notes: typeof args.notes === 'string' ? args.notes : undefined,
        });

        return textResult(
          [
            formatProfileSaved(profile),
            ...(hostedMode
              ? [
                  ``,
                  `> Hosted mode cannot read files from your computer. This profile keeps your thresholds and history; pass \`inventoryCsv\` and \`ordersCsv\` text on each call (or use the local build for path-based profiles).`,
                ]
              : []),
          ].join('\n'),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return errorResult(`stockcash-mcp: ${message}`);
      }
    },
  );

  hiddenRegister(server,
    'trend_report',
    {
      title: 'Trend report (momentum)',
      description:
        'Splits the window in half and compares each SKU\'s own sales velocity, so it can tell "just stopped selling" from "dead for a year". Also reports last sale date and days quiet. Use when the seller asks what is dying, what just dropped off, what is recovering, or which SKUs deserve a rescue before liquidation. Needs no saved history.',
      inputSchema: dataShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => safeRun(args as ToolArgs, (loaded) => formatTrendReport(loaded.analysis)),
  );

  hiddenRegister(server,
    'snapshot',
    {
      title: 'Save snapshot + diff vs last run',
      description:
        'Saves this run to the store history and reports exactly what changed since the previous snapshot: cash tied, dead stock, SKUs that became dead, SKUs that recovered, and the fastest movers. This is the tool that makes "since last week" possible. Requires a store profile.',
      inputSchema: { ...dataShape, store: z.string().describe('Store profile id, e.g. "cedar-clay".') },
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const loaded = await runAnalysis(args as ToolArgs);
        const storeName = String(args.store);
        const { snapshot, previous, path } = await saveSnapshot(storeName, loaded.analysis);
        const diff = computeDiff(previous, snapshot);
        return textResult(
          formatSnapshotSaved(loaded.profile?.name ?? storeName, snapshot, diff, path),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return errorResult(`stockcash-mcp: ${message}`);
      }
    },
  );

  hiddenRegister(server,
    'weekly_digest',
    {
      title: 'Weekly digest',
      description:
        'One page, Monday-morning format: what changed since the last run, the three moves that matter this week, the cash picture, and which SKUs will stock out. Saves a new snapshot by default so next week has something to compare against. Use this for the recurring weekly job; use analyze_inventory for the deep dive.',
      inputSchema: {
        ...dataShape,
        store: z.string().describe('Store profile id, e.g. "cedar-clay".'),
        saveSnapshot: z
          .boolean()
          .optional()
          .describe('Write a new snapshot for this run (default true). Set false for a dry-run digest.'),
      },
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const loaded = await runAnalysis(args as ToolArgs);
        const storeName = String(args.store);

        let snapshot;
        let previous;
        if (args.saveSnapshot === false) {
          snapshot = buildSnapshot(storeName, loaded.analysis);
          previous = await latestSnapshot(storeName);
        } else {
          const saved = await saveSnapshot(storeName, loaded.analysis);
          snapshot = saved.snapshot;
          previous = saved.previous;
        }

        const diff = computeDiff(previous, snapshot);
        return textResult(
          formatWeeklyDigest(loaded.analysis, diff, loaded.profile?.name ?? storeName),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return errorResult(`stockcash-mcp: ${message}`);
      }
    },
  );

  /* License tool stays visible for plan management */
  meteredRegister(server, 'license', {
    title: 'License and plan',
    description:
      'Shows the current plan, analysis balance, limits and feature access, and activates or deactivates a signed license key. License keys are verified offline — the server never calls a billing API. Use this after a purchase, or when a tool says a plan or analysis limit was reached.',
    inputSchema: {
      action: z
        .enum(['status', 'activate', 'deactivate'])
        .default('status')
        .describe('status (default), activate with a key, or deactivate this machine.'),
      key: z
        .string()
        .optional()
        .describe('License key starting with sc_. Required for action=activate.'),
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  }, async (args) => {
    try {
      const action = (args.action as string | undefined) ?? 'status';
      const hosted = hostedContext();

      if (hosted && action !== 'status') {
        return errorResult(
          'This is the hosted server: access is managed by your account. Change plan or rotate the API key in the dashboard; a local license key only applies to the stdio build.',
        );
      }

      if (action === 'deactivate') {
        await deactivateLicense();
        return textResult(
          [
            `# License`,
            ``,
            `This machine is back on the Free plan (5 analyses / month, 50 SKUs, 1 store).`,
            ``,
            `Run \`license {action:"activate", key:"sc_..."}\` to restore a paid plan.`,
          ].join('\n'),
        );
      }

      if (action === 'activate') {
        const key = typeof args.key === 'string' ? args.key.trim() : '';
        if (!key) {
          return errorResult(
            'license activate needs a `key` argument, e.g. {"action":"activate","key":"sc_..."}',
          );
        }
        const ent = await activateLicense(key);
        return textResult(
          [
            `# License activated`,
            ``,
            `- **Plan:** ${ent.plan.label} ($${ent.plan.priceUsd}/month)`,
            `- **Analyses:** ${ent.analysesRemaining === null ? 'unlimited' : `${ent.analysesRemaining} of ${ent.analysesTotal} left`} · resets ${ent.periodEnd.slice(0, 10)}`,
            `- **Period:** ${ent.periodStart.slice(0, 10)} → ${ent.periodEnd.slice(0, 10)}`,
            `- **Limits:** ${ent.plan.maxSkus === null ? 'unlimited SKUs' : `${ent.plan.maxSkus} SKUs`}, ${ent.plan.maxStores === null ? 'unlimited stores' : `${ent.plan.maxStores} store(s)`}`,
            `- **Features:** ${ent.plan.features.join(', ')}`,
            ``,
            `The key is stored in \`~/.stockcash-mcp/license.json\`. No network calls were made.`,
          ].join('\n'),
        );
      }

      const ent = await runtimeEntitlements();
      if (ent.source === 'hosted') {
        return textResult(
          [
            `# License`,
            ``,
            `- **Plan:** ${ent.plan.label}`,
            `- **Mode:** hosted (server-side metering)`,
            `- **Analyses left:** ${ent.analysesRemaining === null ? 'unlimited' : ent.analysesRemaining} (this month)`,
            `- **SKU limit:** ${ent.plan.maxSkus === null ? 'unlimited' : ent.plan.maxSkus}`,
            `- **Store profiles:** ${ent.plan.maxStores === null ? 'unlimited' : ent.plan.maxStores}`,
            `- **Features:** ${ent.plan.features.join(', ')}`,
            ``,
            `Access is tied to the API key from your dashboard. To change plan, open the dashboard; to move machines, copy the key or hosted URL.`,
          ].join('\n'),
        );
      }
      return textResult(
        [
          `# License`,
          ``,
          `- **Plan:** ${ent.plan.label} ($${ent.plan.priceUsd}/month)`,
          `- **Status:** ${ent.licensed ? 'active license' : `free tier${ent.warning ? ` — ${ent.warning}` : ''}`}`,
          `- **Key source:** ${ent.source === 'env' ? '`STOCKCASH_LICENSE` environment variable' : ent.source === 'file' ? '`~/.stockcash-mcp/license.json`' : 'none'}`,
          `- **Analyses:** ${ent.analysesRemaining === null ? 'unlimited' : `${ent.analysesRemaining} of ${ent.analysesTotal} left (${ent.analysesUsed} used)`} · resets ${ent.periodEnd.slice(0, 10)}`,
          `- **Period:** ${ent.periodStart.slice(0, 10)} → ${ent.periodEnd.slice(0, 10)}`,
          `- **SKU limit:** ${ent.plan.maxSkus === null ? 'unlimited' : ent.plan.maxSkus}`,
          `- **Store profiles:** ${ent.plan.maxStores === null ? 'unlimited' : ent.plan.maxStores}`,
          `- **Features:** ${ent.plan.features.join(', ')}`,
          ``,
          `## What counts as an analysis`,
          ``,
          '`validate_exports` and `license` are always free. Every other tool that answers a question counts as one analysis.',
          ``,
          `## Activate`,
          ``,
          '```json',
          '{"action":"activate","key":"sc_..."}',
          '```',
          ``,
          `Or set \`STOCKCASH_LICENSE\` in the MCP server environment. Keys are signed and verified offline; nothing is sent anywhere.`,
        ].join('\n'),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return errorResult(`stockcash-mcp: ${message}`);
    }
  });
}