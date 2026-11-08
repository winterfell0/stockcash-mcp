import { buildActions, cellText, table, truncate } from './format.js';
import type { Snapshot, SnapshotDiff } from './history.js';
import { days, money, num, pct } from './money.js';
import { stockcashHome } from './store.js';
import type { StoreProfile } from './store.js';
import type { Analysis, SkuMetrics, Trend } from './types.js';

const TREND_LABEL: Record<Trend, string> = {
  'long-dead': 'dead a long time',
  stopped: 'just stopped',
  declining: 'declining',
  stable: 'stable',
  rising: 'rising',
  new: 'new',
};

const TREND_ORDER: Trend[] = ['stopped', 'long-dead', 'declining', 'rising', 'new', 'stable'];

function signedMoney(value: number, currency: string): string {
  if (value === 0) return money(0, currency);
  return `${value > 0 ? '+' : '-'}${money(Math.abs(value), currency)}`;
}

function signedCount(value: number): string {
  if (value === 0) return '0';
  return `${value > 0 ? '+' : '-'}${num(Math.abs(value))}`;
}

function windowLine(analysis: Analysis): string {
  return `Window **${analysis.window.start} → ${analysis.window.end}** (${analysis.window.days} days) · ${analysis.currency} · ${analysis.settings.slowDays}/${analysis.settings.deadDays} day thresholds`;
}

function sumCash(skus: SkuMetrics[]): number {
  return skus.reduce((sum, sku) => sum + sku.cashTied, 0);
}

function skuTable(skus: SkuMetrics[], analysis: Analysis, limit = analysis.settings.topN): string {
  const currency = analysis.currency;
  const rows = [...skus].sort((a, b) => b.cashTied - a.cashTied).slice(0, limit);

  return table(
    [
      'SKU',
      'Title',
      'Status',
      'Sold/day before',
      'Sold/day now',
      'Change',
      'Last sale',
      'Quiet',
      'Cash tied',
    ],
    rows.map((sku) => [
      cellText(sku.sku),
      truncate(sku.title, 30),
      sku.status,
      num(sku.velocityPrior, 2),
      num(sku.velocityRecent, 2),
      sku.momentum === null ? '—' : signedCount(Math.round(sku.momentum * 100)) + '%',
      sku.lastSaleDate ?? 'never',
      sku.daysSinceLastSale === null ? '—' : `${num(sku.daysSinceLastSale)}d`,
      money(sku.cashTied, currency),
    ]),
  );
}

/* -------------------------------------------------------------------------- */
/* Trend report                                                               */
/* -------------------------------------------------------------------------- */

export function formatTrendReport(analysis: Analysis): string {
  const { currency, settings } = analysis;
  const byTrend = (trend: Trend) => analysis.skus.filter((sku) => sku.trend === trend);
  const newlyDead = analysis.skus.filter((sku) => sku.newlyDead);
  const longDead = byTrend('long-dead');
  // newlyDead is a subset of `stopped`; listing it twice would double-count.
  const stopped = byTrend('stopped').filter((sku) => !sku.newlyDead);
  const declining = byTrend('declining');
  const rising = byTrend('rising');
  const fresh = analysis.skus.filter((sku) => sku.trend === 'new');

  const summaryRows = TREND_ORDER.map((trend) => {
    const list = byTrend(trend);
    return [TREND_LABEL[trend], num(list.length), money(sumCash(list), currency)];
  }).filter((row) => row[1] !== '0');

  const sections: string[] = [];

  sections.push(
    `## Momentum inside the window`,
    ``,
    table(['Trend', 'SKUs', 'Cash tied'], summaryRows),
    ``,
    `**${newlyDead.length} SKU(s) just stopped selling** (${money(sumCash(newlyDead), currency)}) — these are the cheapest to rescue, because buyers still remember the product.`,
  );

  if (longDead.length > 0) {
    sections.push(
      `**${longDead.length} SKU(s) have been dead long enough that a discount probably will not revive them** (${money(sumCash(longDead), currency)}). Bundle or liquidate.`,
    );
  }

  let addedDetail = false;

  if (newlyDead.length > 0) {
    sections.push(`### Just stopped selling — act first`, ``, skuTable(newlyDead, analysis));
    addedDetail = true;
  }

  if (stopped.length > 0) {
    sections.push(
      `### Quiet this window, but sold recently`,
      ``,
      skuTable(stopped, analysis),
    );
    addedDetail = true;
  }

  if (longDead.length > 0) {
    sections.push(`### Dead a long time — liquidate`, ``, skuTable(longDead, analysis));
    addedDetail = true;
  }

  if (declining.length > 0) {
    sections.push(`### Slowing down`, ``, skuTable(declining, analysis));
    addedDetail = true;
  }

  if (rising.length > 0 || fresh.length > 0) {
    const speeding = [...rising, ...fresh];
    const thin = speeding.filter((sku) => sku.status === 'low' || sku.status === 'out');
    sections.push(
      `### Speeding up`,
      ``,
      skuTable(speeding, analysis),
      ``,
      thin.length > 0
        ? `_${thin.length} of these are already low or out of stock — reorder before the sales stop._`
        : `_None of these are near stockout yet; the uplift is absorbing excess cover._`,
    );
    addedDetail = true;
  }

  if (!addedDetail) {
    sections.push(`_No SKU is moving in either direction at these thresholds._`);
  }

  return [
    `# Trend report`,
    ``,
    windowLine(analysis),
    ``,
    ...sections,
    ``,
    `## How this is computed`,
    ``,
    `- The ${settings.windowDays}-day window is split in half. "Sold/day before" is the older half, "now" is the newer half.`,
    `- **just stopped** = no sales in the window but a sale within the previous ${settings.windowDays} days · **dead a long time** = nothing for longer than ${settings.windowDays} days`,
    `- **declining** = newer half is 30%+ below the older half · **rising** = 30%+ above · **new** = sales now, none before`,
    `- Last sale comes from every order in the file, including rows outside the window.`,
  ].join('\n\n');
}

/* -------------------------------------------------------------------------- */
/* Weekly digest                                                              */
/* -------------------------------------------------------------------------- */

export function formatWeeklyDigest(
  analysis: Analysis,
  diff: SnapshotDiff,
  storeName: string,
): string {
  const { currency, totals, plan } = analysis;
  const lines: string[] = [
    `# Weekly digest — ${storeName}`,
    ``,
    `**${analysis.window.end}** · ${windowLine(analysis)}`,
    ``,
  ];

  if (diff.previousAt) {
    const when =
      diff.daysBetween === null ? 'last run' : `${diff.daysBetween} day(s) ago`;
    lines.push(`## Since the last run (${when})`, ``);
    const changedMetrics = diff.metrics.filter(
      (metric) => metric.delta !== 0 || metric.before !== metric.after,
    );
    if (changedMetrics.length === 0) {
      lines.push(`_No change since the last run._`, ``);
    } else {
      lines.push(
        table(
          ['Metric', 'Before', 'Now', 'Change'],
          changedMetrics.map((metric) => [
            metric.label,
            metric.kind === 'money' ? money(metric.before, currency) : num(metric.before),
            metric.kind === 'money' ? money(metric.after, currency) : num(metric.after),
            metric.kind === 'money' ? signedMoney(metric.delta, currency) : signedCount(metric.delta),
          ]),
        ),
      );
    }

    if (diff.becameDead.length > 0) {
      lines.push(``, `### Just stopped selling`, ``);
      for (const change of diff.becameDead.slice(0, 8)) {
        lines.push(
          `- **${cellText(change.sku)}** — ${truncate(change.title, 40)} · ${money(change.cashTied, currency)} · ${change.note}`,
        );
      }
    }

    if (diff.recovered.length > 0) {
      lines.push(``, `### Selling again`, ``);
      for (const change of diff.recovered.slice(0, 8)) {
        lines.push(`- **${cellText(change.sku)}** — ${truncate(change.title, 40)} · back to ${change.after}`);
      }
    }

    if (diff.slowerMovers.length > 0) {
      lines.push(
        ``,
        `### Slowing fastest`,
        ``,
        diff.slowerMovers
          .slice(0, 4)
          .map(
            (mover) =>
              `- ${cellText(mover.sku)}: ${num(mover.before, 2)} → ${num(mover.after, 2)} units/day (${signedCount(Math.round(mover.changePct * 100))}%)`,
          )
          .join('\n'),
      );
    }
  } else {
    lines.push(
      `## First run — this is the baseline`,
      ``,
      `_Run the digest again in a week and this section will show exactly which SKUs got better or worse, and by how much._`,
      ``,
    );
  }

  const actions = buildActions(analysis).slice(0, 3);
  if (actions.length > 0) {
    lines.push(`## This week's moves`, ``);
    actions.forEach((action, index) => lines.push(`${index + 1}. ${action}`));
    lines.push(``);
  }

  lines.push(
    `## Cash`,
    ``,
    table(
      ['', 'Amount'],
      [
        ['Cash tied in inventory', money(totals.cashTied, currency)],
        ['Cash committed to inbound', money(totals.inboundCash, currency)],
        ['Dead stock (no sales)', money(totals.deadCash, currency)],
        ['Slow stock', money(totals.slowCash, currency)],
        ['Overstock (still selling)', money(totals.overstockCash, currency)],
        ['Dead + slow + overstock', money(totals.sluggishCash, currency)],
        ['Cash in if sluggish clears (ceiling)', money(plan.recoveryCeiling, currency)],
        ['Reorder capital needed (within budget)', money(plan.reorderCapital, currency)],
        ['**Net cash plan (in - out)**', `**${money(plan.netCashPlan, currency)}**`],
      ],
    ),
  );

  const watch = analysis.reorderPlan.filter(
    (row) =>
      !row.deferredForBudget && (row.priority === 'stockout' || row.priority === 'urgent'),
  );
  if (watch.length > 0) {
    lines.push(
      ``,
      `## Watchlist — will be empty before the stock lands`,
      ``,
      table(
        ['SKU', 'On hand', 'On order', 'Cover', 'Stockout', 'Reorder qty', 'Capital'],
        watch.slice(0, 5).map((row) => [
          cellText(row.sku),
          num(row.onHand),
          num(row.inbound),
          days(row.daysUntilStockout),
          row.projectedStockout ?? '—',
          num(row.reorderQty),
          money(row.capitalNeeded, currency),
        ]),
      ),
    );
  }

  lines.push(
    ``,
    `---`,
    ``,
    `_Every number is arithmetic on your own CSV exports. No network calls._`,
  );

  return lines.join('\n');
}

/* -------------------------------------------------------------------------- */
/* Portfolio (all stores in one view)                                         */
/* -------------------------------------------------------------------------- */

export type PortfolioRow = {
  name: string;
  slug: string;
  currency: string;
  cashTied: number;
  deadCash: number;
  deadSkuCount: number;
  overstockSkuCount: number;
  sluggishCashShare: number;
  newlyDeadCount: number;
  recoveryCeiling: number;
  reorderCapital: number;
  netCashPlan: number;
  /** Whole-currency change since the last saved snapshot, or null without one. */
  deadCashDelta: number | null;
  previousAt: string | null;
  /** First recommended move for this store, if any. */
  topAction: string | null;
  error: string | null;
};

export function formatPortfolioDigest(rows: PortfolioRow[], generatedAt = new Date()): string {
  const ok = rows.filter((row) => !row.error);
  const failed = rows.filter((row) => row.error);

  const body = ok
    .slice()
    .sort((a, b) => b.deadCash - a.deadCash)
    .map((row) => {
      const delta =
        row.deadCashDelta === null
          ? '—'
          : signedMoney(row.deadCashDelta, row.currency);
      return [
        `**${cellText(row.name)}**`,
        row.currency,
        money(row.cashTied, row.currency),
        money(row.deadCash, row.currency),
        num(row.deadSkuCount),
        num(row.overstockSkuCount),
        pct(row.sluggishCashShare),
        num(row.newlyDeadCount),
        delta,
        money(row.reorderCapital, row.currency),
        money(row.netCashPlan, row.currency),
      ];
    });

  const lines = [
    `# Portfolio digest`,
    ``,
    `${rows.length} store profile(s) · generated ${generatedAt.toISOString().slice(0, 16).replace('T', ' ')} · local files only`,
    ``,
  ];

  if (body.length === 0) {
    lines.push(`_No store profile has both CSV paths set yet._`);
  } else {
    lines.push(
      table(
        [
          'Store',
          'Cur',
          'Cash tied',
          'Dead cash',
          'Dead SKUs',
          'Overstock',
          'Sluggish',
          'Newly dead',
          'Dead cash vs last',
          'Reorder capital',
          'Net plan',
        ],
        body,
      ),
      ``,
      `> Money is never summed across stores with different currencies. "Dead cash vs last" needs a saved snapshot from that store.`,
    );
  }

  const withActions = ok.filter((row) => row.topAction);
  if (withActions.length > 0) {
    lines.push(``, `## The one move per store`);
    for (const row of withActions) {
      lines.push(``, `- **${cellText(row.name)}** — ${row.topAction}`);
    }
  }

  if (failed.length > 0) {
    lines.push(``, `## Stores that could not be analysed`);
    for (const row of failed) {
      lines.push(``, `- **${cellText(row.name)}** — ${row.error}`);
    }
  }

  lines.push(``, `---`, ``, `_Each store is analysed from its own CSV export. Nothing leaves this machine._`);
  return lines.join('\n');
}


/* -------------------------------------------------------------------------- */
/* Snapshot confirmation                                                      */
/* -------------------------------------------------------------------------- */
export function formatSnapshotSaved(
  storeName: string,
  snapshot: Snapshot,
  diff: SnapshotDiff,
  filePath: string,
): string {
  const currency = snapshot.currency;
  const lines = [
    `# Snapshot saved — ${storeName}`,
    ``,
    `- **Taken:** ${snapshot.takenAt}`,
    `- **File:** \`${filePath}\``,
    `- **SKUs captured:** ${num(snapshot.skus.length)}`,
    `- **Window:** ${snapshot.window.start} → ${snapshot.window.end}`,
    `- **Cash tied:** ${money(snapshot.totals.cashTied, currency)}`,
    `- **Previous run:** ${
      diff.previousAt
        ? `${diff.previousAt} (${diff.daysBetween ?? 0} day(s) ago)`
        : 'none — this is the baseline'
    }`,
  ];

  if (diff.previousAt) {
    const changedMetrics = diff.metrics.filter((metric) => metric.delta !== 0);
    lines.push(``, `## What changed`, ``);
    if (changedMetrics.length === 0) {
      lines.push(`_No change since the last run._`);
    } else {
      lines.push(
        table(
          ['Metric', 'Before', 'Now', 'Change'],
          changedMetrics.map((metric) => [
            metric.label,
            metric.kind === 'money' ? money(metric.before, currency) : num(metric.before),
            metric.kind === 'money' ? money(metric.after, currency) : num(metric.after),
            metric.kind === 'money' ? signedMoney(metric.delta, currency) : signedCount(metric.delta),
          ]),
        ),
      );
    }

    if (diff.becameDead.length > 0) {
      lines.push(
        ``,
        `**${diff.becameDead.length} SKU(s) became dead since the last run:** ${diff.becameDead
          .slice(0, 6)
          .map((change) => change.sku)
          .join(', ')}`,
      );
    }
    if (diff.recovered.length > 0) {
      lines.push(
        ``,
        `**${diff.recovered.length} SKU(s) recovered:** ${diff.recovered
          .slice(0, 6)
          .map((change) => change.sku)
          .join(', ')}`,
      );
    }
  }

  lines.push(``, `_Run weekly_digest next week to see movement instead of a static picture._`);
  return lines.join('\n');
}

/* -------------------------------------------------------------------------- */
/* Store profiles                                                             */
/* -------------------------------------------------------------------------- */

export function formatProfileSaved(profile: StoreProfile): string {
  const settings = Object.entries(profile.settings)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${Array.isArray(value) ? value.join('/') : String(value)}`)
    .join(', ');

  const home = stockcashHome();
  const profileFile = `${home}/stores/${profile.slug}.json`;
  const prettyPath = profileFile.replace(home, home.includes('/') ? '~' : home);

  return [
    `# Store profile saved — ${profile.name}`,
    ``,
    `- **id:** \`${profile.slug}\``,
    `- **currency:** ${profile.currency}`,
    `- **inventory:** ${profile.inventoryPath ?? '(not set)'}`,
    `- **orders:** ${profile.ordersPath ?? '(not set)'}`,
    `- **settings:** ${settings || '(defaults)'}`,
    `- **file:** \`${prettyPath}\``,
    ``,
    `Next: call any report with \`{"store":"${profile.slug}"}\` — it will reuse these paths and settings.`,
    ``,
    `Then run \`snapshot\` once to set the baseline, and \`weekly_digest\` every week.`,
  ].join('\n');
}

export function formatProfileList(profiles: StoreProfile[]): string {
  if (profiles.length === 0) {
    return [
      `# Store profiles`,
      ``,
      `_None yet._ Create one:`,
      ``,
      '```json',
      '{"action":"save","name":"cedar-clay","inventoryPath":"/path/inventory.csv","ordersPath":"/path/orders.csv","currency":"USD"}',
      '```',
    ].join('\n');
  }

  return [
    `# Store profiles (${profiles.length})`,
    ``,
    table(
      ['id', 'Name', 'Currency', 'Inventory', 'Orders', 'Updated'],
      profiles.map((profile) => [
        `\`${profile.slug}\``,
        cellText(profile.name),
        profile.currency,
        profile.inventoryPath ? truncate(profile.inventoryPath, 28) : '—',
        profile.ordersPath ? truncate(profile.ordersPath, 28) : '—',
        profile.updatedAt.slice(0, 10),
      ]),
    ),
  ].join('\n');
}
