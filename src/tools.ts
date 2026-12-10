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
      'Optional store label used to key weekly_digest snapshots, e.g. "cedar-clay". Defaults to "default".',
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
  skuLimitNote: string | null;
};

async function runAnalysis(args: ToolArgs): Promise<Loaded> {
  const storeName =
    typeof args.store === 'string' && args.store.trim().length > 0 ? args.store.trim() : undefined;
  let profile: Awaited<ReturnType<typeof loadStore>> = null;
  if (storeName) {
    try {
      profile = await loadStore(storeName);
    } catch {
      // No profile on record (hosted backend or a first run): explicit args only.
      profile = null;
    }
  }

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
    let inventoryRows = inventory.rows;
    let skuLimitNote: string | null = null;
    if (ent.plan.maxSkus !== null && inventory.rows.length > ent.plan.maxSkus) {
      const max = ent.plan.maxSkus;
      const total = inventory.rows.length;
      // Analyze top SKUs by cash tied (onHand * unitCost if available, else onHand * price, else onHand)
      inventoryRows = [...inventory.rows].sort((a, b) => {
        const cashA = (a.onHand * (a.unitCost ?? a.price ?? 1)) || 0;
        const cashB = (b.onHand * (b.unitCost ?? b.price ?? 1)) || 0;
        return cashB - cashA;
      }).slice(0, max);
      skuLimitNote = `Free plan analyzes the top ${max} SKUs by cash tied — showing ${max} of ${total}. Upgrade to Pro to see all.`;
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
      inventory: inventoryRows,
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
      skuLimitNote,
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
  let inventoryRows = inventory.rows;
  let skuLimitNote: string | null = null;
  if (ent.plan.maxSkus !== null && inventory.rows.length > ent.plan.maxSkus) {
    const max = ent.plan.maxSkus;
    const total = inventory.rows.length;
    inventoryRows = [...inventory.rows].sort((a, b) => {
      const cashA = (a.onHand * (a.unitCost ?? a.price ?? 1)) || 0;
      const cashB = (b.onHand * (b.unitCost ?? b.price ?? 1)) || 0;
      return cashB - cashA;
    }).slice(0, max);
    skuLimitNote = `Free plan analyzes the top ${max} SKUs by cash tied — showing ${max} of ${total}. Upgrade to Pro to see all.`;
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
    inventory: inventoryRows,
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
    skuLimitNote,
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
    const body = args.format === 'json'
      ? formatJson(loaded.analysis)
      : loaded.skuLimitNote
        ? render(loaded) + '\n\n> ' + loaded.skuLimitNote
        : render(loaded);
    return textResult(body);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return errorResult(`stockcash-mcp: ${message}`);
  }
}

/* -------------------------------------------------------------------------- */
/* Tool registration                                                          */
/* -------------------------------------------------------------------------- */

/* -------------------------------------------------------------------------- */
/* Tool registration                                                          */
/* -------------------------------------------------------------------------- */

export function registerTools(server: McpServer): void {
  /* ========================================================================
   * 4 CORE TOOLS — the only tools exposed to the model
   * ======================================================================== */

  meteredRegister(server,
    'cash_summary',
    {
      title: 'Cash summary',
      description:
        'One-screen cash picture from inventory.csv + orders.csv: total cash tied split by dead/slow/healthy/overstock, recovery ceiling from markdowns (net of fees), reorder capital needed, and the net cash plan (recovered − reorder). Returns a brief 12-line answer by default. Use when the seller asks "how much cash is stuck in my stock" or "what is my inventory worth". Set detail:"full" for the markdown ladder, bundle ideas, provenance, and data quality.',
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
    'weekly_digest',
    {
      title: 'Weekly digest',
      description:
        'One page, Monday-morning format: what changed since the last run, the three moves that matter this week, the cash picture, and which SKUs will stock out. Each run saves a snapshot server-side (per account) so the next run has something to compare against. Use it weekly with the same datasetId (or the same CSVs). Optional store label defaults to "default"; set saveSnapshot:false for a dry-run digest.',
      inputSchema: dataShape,
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const loaded = await runAnalysis(args as ToolArgs);
        const storeName =
          typeof args.store === 'string' && args.store.trim().length > 0
            ? args.store.trim()
            : 'default';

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

  /* No hidden tools, no license tool — the 4 above are the entire surface. */
}
