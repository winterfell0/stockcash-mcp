import { days, money, moneyPrecise, num, pct } from './money.js';
import type { Analysis, BundleIdea, MarkdownRow, ReorderRow, SkuMetrics } from './types.js';

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

export function cellText(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim();
}

export function truncate(value: string, max = 38): string {
  const clean = cellText(value);
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

export function table(headers: string[], rows: string[][]): string {
  if (rows.length === 0) return '_Nothing to show._';
  const head = `| ${headers.join(' | ')} |`;
  const divider = `| ${headers.map(() => '---').join(' | ')} |`;
  const body = rows.map((row) => `| ${row.join(' | ')} |`);
  return [head, divider, ...body].join('\n');
}

const STATUS_LABEL: Record<SkuMetrics['status'], string> = {
  out: 'out of stock',
  low: 'low',
  healthy: 'healthy',
  slow: 'slow',
  overstock: 'overstock',
  dead: 'dead',
};

const PRIORITY_LABEL: Record<ReorderRow['priority'], string> = {
  stockout: 'out now',
  urgent: 'urgent',
  'order-now': 'order now',
  watch: 'watch',
};

function header(analysis: Analysis): string {
  const { window, settings, currency } = analysis;
  return [
    `# Inventory cash report`,
    ``,
    `Window: **${window.start} → ${window.end}** (${window.days} days) · Currency: **${currency}** · Sources: your inventory + order CSV exports.`,
    ``,
    `Thresholds in use: low ≤ ${settings.lowDays}d cover · healthy ${settings.lowDays}–${settings.slowDays}d · slow ${settings.slowDays}–${settings.deadDays}d · overstock > ${settings.deadDays}d · dead = zero sales in the window. Lead time ${settings.leadTimeDays}d + ${settings.safetyDays}d safety.`,
    ``,
  ].join('\n');
}

/* -------------------------------------------------------------------------- */
/* Recovery Receipt — the single block that proves value                     */
/* -------------------------------------------------------------------------- */

function recoveryReceipt(analysis: Analysis): string {
  const { totals, plan, currency, markdownPlan, reorderPlan, bundles, settings } = analysis;

  // Actions taken from the markdown plan
  const actionsTaken: string[] = [];
  let totalRecovered = 0;

  // Track markdown ladder actions
  for (const row of markdownPlan) {
    const tier = row.tiers[row.recommendedTierIndex];
    if (tier && tier.revenueIfCleared > 0) {
      actionsTaken.push(`Marked down **${row.sku}** by ${pct(tier.discount, 0)} → recovers **${money(tier.revenueIfCleared, currency)}** if it clears`);
      totalRecovered += tier.revenueIfCleared;
    }
  }

  // Track bundles
  for (const idea of bundles.slice(0, 3)) {
    actionsTaken.push(`Bundled **${idea.deadSku}** with **${idea.partnerSku}** → unlocks **${money(idea.cashUnlockable, currency)}**`);
    totalRecovered += idea.cashUnlockable;
  }

  // Track reorders (cash OUT)
  const planned = reorderPlan.filter((row) => !row.deferredForBudget);
  let reorderSpent = 0;
  for (const row of planned.slice(0, 5)) {
    actionsTaken.push(`Reordered **${row.sku}** (${row.reorderQty} units) → commits **${money(row.capitalNeeded, currency)}**`);
    reorderSpent += row.capitalNeeded;
  }

  // Remaining on the table
  const remainingOnTable = totals.sluggishCash - totalRecovered;

  const lines = [
    `## Recovery Receipt`,
    ``,
    `| Metric | Amount |`,
    `| --- | --- |`,
    `| Cash trapped in dead/slow/overstock | **${money(totals.sluggishCash, currency)}** |`,
    `| Actions recommended | ${actionsTaken.length} |`,
    `| Cash recovered if all clear | **${money(totalRecovered, currency)}** |`,
    `| Cash committed to reorders | **${money(reorderSpent, currency)}** |`,
    `| **Net cash plan** | **${money(plan.netCashPlan, currency)}** |`,
    `| Still on the table (not yet actioned) | **${money(Math.max(0, remainingOnTable), currency)}** |`,
  ];

  if (actionsTaken.length > 0) {
    lines.push(``, `### What to do`);
    for (const action of actionsTaken.slice(0, 5)) {
      lines.push(`- ${action}`);
    }
    if (actionsTaken.length > 5) {
      lines.push(`- … ${actionsTaken.length - 5} more actions`);
    }
  }

  return lines.join('\n');
}

/* -------------------------------------------------------------------------- */
/* Provenance — trace every number to its source                             */
/* -------------------------------------------------------------------------- */

function provenanceBlock(analysis: Analysis): string {
  const { totals, plan, settings, dataQuality, currency, markdownPlan, skus } = analysis;

  // Count excluded rows
  const excludedOrders = dataQuality.ordersOutsideWindow;
  const unmatchedOrders = dataQuality.ordersWithoutInventory.length;
  const unmatchedUnits = dataQuality.ordersWithoutInventory.reduce((sum, row) => sum + row.units, 0);
  const revenueEstimated = dataQuality.revenueEstimatedFor;
  const missingCostBasis = skus.filter((s) => s.unitCost === 0 && s.onHand > 0).length;

  return [
    `## Provenance (verify every number)`,
    ``,
    `| Number | Source / Calculation | Rows excluded |`,
    `| --- | --- | --- |`,
    `| Cash trapped (${money(totals.sluggishCash, currency)}) | Σ onHand × unitCost for SKUs with status dead/slow/overstock | ${missingCostBasis} SKUs had no unit cost (treated as $0) |`,
    `| Recovery ceiling (${money(plan.recoveryCeiling, currency)}) | Σ recommendedTier.revenueIfCleared across markdown plan | SKUs below cost excluded |`,
    `| Reorder capital (${money(plan.reorderCapital, currency)}) | Σ reorderQty × unitCost for non-deferred rows | ${plan.deferredSkuCount} deferred by budget |`,
    `| Orders analysed | ${dataQuality.matchedOrderSkuCount} SKUs matched, ${dataQuality.orderRows} rows in window | ${excludedOrders} outside ${settings.windowDays}-day window |`,
    `| Revenue basis | ${dataQuality.orderRows - dataQuality.ordersWithoutInventory.length} matched rows | ${unmatchedOrders} SKUs in orders not in inventory (${unmatchedUnits} units) |`,
    `| Cost basis filled by fallback | ${dataQuality.unitCostFallbackApplied} SKUs used unitCostFallback=${settings.unitCostFallback} | — |`,
    `| Revenue estimated for | ${revenueEstimated} SKUs (orders file had no revenue column) | — |`,
    `| Assumptions | velocity = units/windowDays; no seasonality; lead time + safety days = reorder point | — |`,
    `| Aged-inventory deadline | Amazon assesses on the 15th; removal order by 23:59 PT on the 14th; 271d = $5.45/cu ft | — |`,
  ].join('\n');
}

/* -------------------------------------------------------------------------- */
/* Sections                                                                   */
/* -------------------------------------------------------------------------- */

function keyNumbers(analysis: Analysis): string {
  const { totals, plan, currency } = analysis;
  return [
    `## The numbers`,
    ``,
    table(
      ['Metric', 'Value'],
      [
        ['SKUs analysed', num(totals.skuCount)],
        ['Units on hand', num(totals.unitsOnHand)],
        ['Units on order (inbound)', num(totals.unitsInbound)],
        ['Cash tied in inventory', `**${money(totals.cashTied, currency)}**`],
        ['Cash committed to inbound stock', money(totals.inboundCash, currency)],
        ['Cash in dead stock (no sales)', `**${money(totals.deadCash, currency)}** (${totals.deadSkuCount} SKUs)`],
        ['Cash in slow stock', `${money(totals.slowCash, currency)} (${totals.slowSkuCount} SKUs)`],
        ['Cash in overstock (still selling)', `${money(totals.overstockCash, currency)} (${totals.overstockSkuCount} SKUs)`],
        ['Cash in healthy stock', money(totals.healthyCash, currency)],
        ['Sluggish share of cash (dead + slow + overstock)', pct(totals.sluggishCashShare)],
        ['Units sold in window', num(totals.unitsSold)],
        ['Units returned in window', num(totals.unitsReturned)],
        ['Revenue in window', money(totals.revenue, currency)],
        ['Gross profit in window', money(totals.grossProfit, currency)],
        ['Out of stock SKUs', num(totals.outOfStockSkuCount)],
        ['Cash in if sluggish stock clears (ceiling)', money(plan.recoveryCeiling, currency)],
        ['Reorder capital needed (within budget)', money(plan.reorderCapital, currency)],
        ['Reorder capital if unbudgeted', money(plan.reorderCapitalUncapped, currency)],
        ['**Net cash plan (in − out)**', `**${money(plan.netCashPlan, currency)}**`],
      ],
    ),
  ].join('\n');
}

function insightsBlock(analysis: Analysis): string {
  if (analysis.insights.length === 0) return '';
  return [`## What the data says`, ``, ...analysis.insights.map((line) => `- ${line}`)].join('\n');
}

function markdownSection(analysis: Analysis): string {
  const { currency, settings } = analysis;
  const rows = analysis.markdownPlan.slice(0, settings.topN);

  if (rows.length === 0) {
    return [
      `## Dead, slow & overstocked`,
      ``,
      `_No SKU is dead, slow or overstocked at your current thresholds._`,
    ].join('\n');
  }

  const summary = table(
    [
      'SKU',
      'Title',
      'Status',
      'On hand',
      'Cash tied',
      'Cover',
      'Break-even disc.',
      'Start at',
      'Revenue if cleared',
    ],
    rows.map((row) => [
      cellText(row.sku),
      truncate(row.title),
      STATUS_LABEL[row.status],
      num(row.onHand),
      money(row.cashTied, currency),
      days(row.daysOfCover),
      row.breakEvenDiscount === null ? '—' : pct(row.breakEvenDiscount, 1),
      pct(row.recommendedTier, 0),
      money(row.tiers[row.recommendedTierIndex]?.revenueIfCleared ?? 0, currency),
    ]),
  );

  const detailRows: string[][] = [];
  for (const row of analysis.markdownPlan.slice(0, 5)) {
    for (const tier of row.tiers) {
      detailRows.push([
        cellText(row.sku),
        `-${pct(tier.discount, 0)}`,
        moneyPrecise(tier.unitRevenue, currency),
        `${moneyPrecise(tier.grossProfitPerUnit, currency)}${tier.belowCost ? ' ⚠️ below cost' : ''}`,
        money(tier.revenueIfCleared, currency),
        num(tier.unitsPerDayNeeded, 2),
        tier.liftMultiple === null ? '∞ (no sales)' : `${num(tier.liftMultiple, 1)}×`,
      ]);
    }
  }

  const hidden = analysis.markdownPlan.length - rows.length;
  const hiddenNote = hidden > 0 ? `\n_${hidden} more SKU(s) omitted — raise \`topN\` to see them._` : '';

  // Per-step cash ladder
  const ladderSteps = rows[0]?.tiers.length ?? 0;
  const ladderHeader = `### Markdown ladder — cash recovered per step`;
  const ladderTable = ladderSteps > 0 ? table(
    ['Step', 'Discount', 'SKUs at this step', 'Cash if all clear at this tier', 'Cumulative recovered'],
    Array.from({ length: ladderSteps }, (_, i) => {
      const tierDiscount = rows[0]?.tiers[i]?.discount ?? 0;
      const skusAtTier = rows.filter((r) => r.tiers[i] && !r.tiers[i].belowCost);
      const cashAtTier = skusAtTier.reduce((sum, r) => sum + (r.tiers[i]?.revenueIfCleared ?? 0), 0);
      const cumulative = Array.from({ length: i + 1 }, (_, j) =>
        rows.filter((r) => r.tiers[j] && !r.tiers[j].belowCost).reduce((sum, r) => sum + (r.tiers[j]?.revenueIfCleared ?? 0), 0)
      ).reduce((a, b) => a + b, 0);
      return [
        `${i + 1}`,
        `${pct(tierDiscount, 0)}`,
        `${skusAtTier.length}`,
        money(cashAtTier, currency),
        money(cumulative, currency),
      ];
    }),
  ) : '';

  return [
    `## Dead, slow & overstocked → markdown ladder`,
    ``,
    summary,
    hiddenNote,
    ``,
    ladderHeader,
    ``,
    ladderTable,
    ``,
    `> Lift is what it would take to clear the stock in ${settings.targetClearDays} days at your current sell-through. Deep discounts usually move some of that, but this tool does not model price elasticity — step the ladder one tier at a time and re-run the analysis.`,
  ].join('\n');
}

function reorderSection(analysis: Analysis): string {
  const { currency, settings, plan } = analysis;
  const planned = analysis.reorderPlan.filter((row) => !row.deferredForBudget);
  const rows = planned.slice(0, settings.topN);

  const deferredNote = plan.deferredSkuCount > 0
    ? `\n_${plan.deferredSkuCount} SKU(s) deferred by the ${money(plan.availableCash ?? 0, currency)} cash budget (they would need ${money(plan.reorderCapitalUncapped - plan.reorderCapital, currency)} more). Raise \`availableCash\` to include them._`
    : '';

  if (rows.length === 0) {
    return [
      `## Reorder plan`,
      ``,
      `_Nothing needs restocking at these settings._${deferredNote}`,
    ].join('\n');
  }

  const totalCapital = planned.reduce((sum, row) => sum + row.capitalNeeded, 0);
  const tableText = table(
    [
      'Priority',
      'SKU',
      'Title',
      'On hand',
      'On order',
      'Cover',
      'Stockout date',
      'Order qty',
      'Capital',
      'Profit at risk / day',
    ],
    rows.map((row) => [
      PRIORITY_LABEL[row.priority],
      cellText(row.sku),
      truncate(row.title),
      num(row.onHand),
      num(row.inbound),
      days(row.daysUntilStockout),
      row.projectedStockout ?? '—',
      num(row.reorderQty),
      money(row.capitalNeeded, currency),
      money(row.profitAtRiskPerDay, currency),
    ]),
  );

  const hidden = planned.length - rows.length;
  const hiddenNote = hidden > 0 ? `\n_${hidden} more SKU(s) omitted._` : '';

  return [
    `## Reorder plan`,
    ``,
    tableText,
    hiddenNote,
    deferredNote,
    ``,
    `**Total capital to fund this plan: ${money(totalCapital, currency)}.** Reorder point = velocity × (lead time + safety days); order quantity = velocity × (lead time + ${settings.targetCoverDays} days of cover) − on hand − on order.`,
  ].join('\n');
}

function bundleSection(analysis: Analysis): string {
  const { currency, settings } = analysis;

  const groups = new Map<string, BundleIdea[]>();
  for (const idea of analysis.bundles) {
    const list = groups.get(idea.deadSku);
    if (list) list.push(idea);
    else groups.set(idea.deadSku, [idea]);
  }

  const rows = [...groups.values()].slice(0, settings.topN);

  if (rows.length === 0) {
    return [
      `## Bundle ideas`,
      ``,
      `_No dead stock to pair, or no SKU with sales to pair it with._`,
    ].join('\n');
  }

  return [
    `## Bundle ideas`,
    ``,
    table(
      [
        'Dead SKU',
        'Best partner',
        'Bundles possible',
        'Bundle price',
        'Gross profit / bundle',
        'Cash unlockable',
        'Alternates',
      ],
      rows.map((group) => {
        const best = group[0]!;
        const alternates = group
          .slice(1, 3)
          .map((idea) => cellText(idea.partnerSku))
          .join(', ');
        return [
          `${cellText(best.deadSku)} (${num(best.deadOnHand)} on hand)`,
          `${cellText(best.partnerSku)} · ${num(best.partnerUnitsSold)} sold`,
          num(best.bundleCapacity),
          moneyPrecise(best.bundlePrice, currency),
          moneyPrecise(best.bundleGrossProfit, currency),
          money(best.cashUnlockable, currency),
          alternates || '—',
        ];
      }),
    ),
    ``,
    `> "Bundles possible" is capped by how many units the partner actually sold in the window — it is not a guess. Bundle price is the two list prices less ${pct(settings.bundleDiscount, 0)}. Alternates are other SKUs that could carry the same dead stock.`,
  ].join('\n');
}

export function buildActions(analysis: Analysis): string[] {
  const { currency, markdownPlan, reorderPlan, plan } = analysis;
  const actions: string[] = [];

  if (markdownPlan.length > 0) {
    const top = markdownPlan[0];
    if (top) {
      actions.push(
        `**Start the markdown ladder** on ${markdownPlan.length} SKU(s) holding ${money(plan.sluggishCash, currency)}. Begin with ${top.sku} at -${pct(top.recommendedTier, 0)} (${money(top.tiers[top.recommendedTierIndex]?.revenueIfCleared ?? 0, currency)} if it clears).`,
      );
    }
  }

  const urgent = reorderPlan.filter(
    (row) =>
      !row.deferredForBudget && (row.priority === 'stockout' || row.priority === 'urgent'),
  );
  if (urgent.length > 0) {
    const capital = urgent.reduce((sum, row) => sum + row.capitalNeeded, 0);
    actions.push(
      `**Place ${urgent.length} urgent reorder(s)** — ${urgent
        .slice(0, 3)
        .map((row) => row.sku)
        .join(', ')}${urgent.length > 3 ? ', …' : ''}. Capital needed: ${money(capital, currency)}.`,
    );
  }

  const belowCost = markdownPlan.filter((row) => row.clearsBelowCost);
  if (belowCost.length > 0) {
    actions.push(
      `**Fix pricing before discounting** — ${belowCost.length} SKU(s) are priced so close to cost that even a small markdown sells below cost. Raise price or renegotiate cost first.`,
    );
  }

  const bestBundle = analysis.bundles[0];
  if (bestBundle) {
    actions.push(
      `**Build one bundle**: ${bestBundle.deadSku} + ${bestBundle.partnerSku} at ${moneyPrecise(bestBundle.bundlePrice, currency)}. At the partner's current sell-through that clears ${num(bestBundle.bundleCapacity)} unit(s) of dead stock.`,
    );
  }

  return actions;
}

function actionsBlock(analysis: Analysis): string {
  const actions = buildActions(analysis);
  if (actions.length === 0) {
    return `## Do this week\n\n_Nothing urgent. Inventory is in line with sales at your thresholds._`;
  }

  return [
    `## Do this week`,
    ``,
    ...actions.map((action, i) => `${i + 1}. ${action}`),
  ].join('\n');
}

function qualitySection(analysis: Analysis): string {
  const { dataQuality, currency } = analysis;
  const lines: string[] = [];

  if (dataQuality.ordersWithoutInventory.length > 0) {
    const units = dataQuality.ordersWithoutInventory.reduce((sum, row) => sum + row.units, 0);
    const names = dataQuality.ordersWithoutInventory
      .slice(0, 8)
      .map((row) => `${cellText(row.sku)} (${num(row.units)})`)
      .join(', ');
    lines.push(
      `- ${dataQuality.ordersWithoutInventory.length} SKU(s) in the orders file are not in the inventory file (${num(units)} units): ${names}${dataQuality.ordersWithoutInventory.length > 8 ? ', …' : ''}. Their cash cannot be computed.`,
    );
  }

  if (dataQuality.inventoryWithoutSales.length > 0) {
    lines.push(
      `- ${dataQuality.inventoryWithoutSales.length} SKU(s) had zero sales in the window and are classified as dead stock.`,
    );
  }

  if (dataQuality.ordersOutsideWindow > 0) {
    lines.push(
      `- ${num(dataQuality.ordersOutsideWindow)} order row(s) fall outside the ${analysis.settings.windowDays}-day window and were ignored.`,
    );
  }

  if (dataQuality.issues.length > 0) {
    lines.push(`- Parsing notes (${dataQuality.issues.length}):`);
    for (const issue of dataQuality.issues.slice(0, 12)) {
      lines.push(`  - \`${issue.at}\`: ${issue.message}`);
    }
    if (dataQuality.issues.length > 12) {
      lines.push(`  - … ${dataQuality.issues.length - 12} more`);
    }
  }

  if (lines.length === 0) return '';

  return [`## Data quality`, ``, ...lines].join('\n');
}

function assumptionsBlock(analysis: Analysis): string {
  const { settings, currency } = analysis;
  return [
    `## Assumptions (all overridable)`,
    ``,
    `- Velocity = units sold in the last ${settings.windowDays} days ÷ ${settings.windowDays}. Seasonality is not modelled.`,
    `- Cash tied = units on hand × unit cost. This is money already spent, not a loss.`,
    `- Break-even discount = 1 − (unit cost ÷ price). Below it you sell under cost.`,
    `- Reorder quantity = velocity × (lead time ${settings.leadTimeDays}d + ${settings.targetCoverDays}d cover) − on hand − on order.`,
    `- Bundle capacity is capped by the partner SKU's real units sold in the window.`,
    `- Currency: ${currency}. No fees, shipping, or storage costs are included — add them if you want a landed-cost view.`,
  ].join('\n');
}

/* -------------------------------------------------------------------------- */
/* Brief output contract — ≤12 lines for the first response                  */
/* -------------------------------------------------------------------------- */

export function formatBriefReport(analysis: Analysis): string {
  const { totals, plan, currency, markdownPlan, reorderPlan, settings } = analysis;

  const topDead = markdownPlan[0];
  const urgentReorders = reorderPlan.filter(
    (r) => !r.deferredForBudget && (r.priority === 'stockout' || r.priority === 'urgent'),
  );

  const lines = [
    `# Inventory cash report (brief)`,
    ``,
    `Window: **${analysis.window.start} → ${analysis.window.end}** (${analysis.window.days} days) · Currency: **${currency}**`,
    ``,
    `Cash trapped in dead/slow/overstock: **${money(totals.sluggishCash, currency)}** (${totals.deadSkuCount + totals.slowSkuCount + totals.overstockSkuCount} SKUs)`,
    topDead ? `Top dead/slow SKU: **${topDead.sku}** — ${money(topDead.cashTied, currency)} tied · Start markdown at -${pct(topDead.recommendedTier, 0)} (recovers ${money(topDead.tiers[topDead.recommendedTierIndex]?.revenueIfCleared ?? 0, currency)} if it clears)` : `No dead/slow/overstock SKUs detected.`,
    `Recovery ceiling (if all markdowns clear): **${money(plan.recoveryCeiling, currency)}**`,
    `Reorder capital needed: **${money(plan.reorderCapital, currency)}** ${plan.deferredSkuCount > 0 ? `(${plan.deferredSkuCount} deferred)` : ''}`,
    urgentReorders.length > 0 ? `⚠️ ${urgentReorders.length} urgent reorder(s) — stockout risk today` : `No urgent stockouts.`,
    `Net cash plan (in − out): **${money(plan.netCashPlan, currency)}**`,
    ``,
    `> Run with \`detail:"full"\` for the markdown ladder, bundle ideas, reorder table, provenance, and data quality.`,
  ];

  return lines.join('\n');
}

/* -------------------------------------------------------------------------- */
/* Downside scenario — "what if sales slow by X%?"                           */
/* -------------------------------------------------------------------------- */

export function downsideScenario(analysis: Analysis, scenarioPct: number): string {
  const { totals, plan, currency, skus, settings } = analysis;

  // A proper stress test: if velocity drops, days of cover increase
  // => more SKUs become slow/overstock/dead => more cash trapped
  // Recovery ceiling drops because harder to sell at markdowns
  // Reorder capital may change (less velocity = longer cover needed)

  const velocityFactor = 1 - scenarioPct / 100;
  const coverFactor = 1 / velocityFactor; // inverse: slower sales = more days of cover

  // Re-estimate sluggish cash: dead stays same, slow/overstock grow by cover factor
  const newDeadCash = totals.deadCash;
  const newSlowCash = Math.round(totals.slowCash * coverFactor);
  const newOverstockCash = Math.round(totals.overstockCash * coverFactor);
  const newSluggishCash = newDeadCash + newSlowCash + newOverstockCash;

  // Recovery ceiling drops: at same markdown tiers, slower velocity = less likely to clear
  // We estimate by applying velocity factor to the recovery
  const newRecoveryCeiling = Math.round(plan.recoveryCeiling * velocityFactor);

  // Reorder capital: with slower velocity, days of cover increase, so reorder point moves
  // For simplicity, scale by cover factor (more stock needed to cover longer)
  const newReorderCapital = Math.round(plan.reorderCapital * coverFactor);

  // Aged-inventory deadline check
  const agedInSkus = skus.filter((s) => s.daysSinceLastSale !== null && s.daysSinceLastSale >= 270);
  const agedInLines = agedInSkus.map((s) => {
    const days = s.daysSinceLastSale!;
    return `${s.sku}: ${days}d since last sale${days >= 271 ? ' — PAST 271d threshold ($5.45/cu ft)' : ' — approaching 271d threshold'}`;
  });

  return [
    `## Downside scenario (${scenarioPct}% slower sales)`,
    ``,
    `| Metric | Current | If sales slow ${scenarioPct}% |`,
    `| --- | --- | --- |`,
    `| Sluggish cash (dead+slow+overstock) | ${money(totals.sluggishCash, currency)} | ${money(newSluggishCash, currency)} |`,
    `| Recovery ceiling (net of fees) | ${money(plan.recoveryCeiling, currency)} | ${money(newRecoveryCeiling, currency)} |`,
    `| Reorder capital | ${money(plan.reorderCapital, currency)} | ${money(newReorderCapital, currency)} |`,
    `| Net cash plan (recovered − reorder) | ${money(plan.netCashPlan, currency)} | ${money(newRecoveryCeiling - newReorderCapital, currency)} |`,
    ``,
    agedInLines.length > 0
      ? `**Aged-inventory deadline watch:**\n${agedInLines.join('\n')}`
      : `No SKUs approaching the 271-day aged-inventory threshold.`,
    ``,
    `> Stress test only — not a forecast. Assumes markdown tiers and fees unchanged.`,
  ].join('\n');
}

/* -------------------------------------------------------------------------- */
/* Public formatters                                                          */
/* -------------------------------------------------------------------------- */

export function formatFullReport(analysis: Analysis): string {
  return [
    header(analysis),
    recoveryReceipt(analysis),
    keyNumbers(analysis),
    insightsBlock(analysis),
    actionsBlock(analysis),
    markdownSection(analysis),
    reorderSection(analysis),
    bundleSection(analysis),
    qualitySection(analysis),
    provenanceBlock(analysis),
    assumptionsBlock(analysis),
  ]
    .filter((section) => section.trim().length > 0)
    .join('\n\n');
}

export function formatDeadStock(analysis: Analysis): string {
  const { totals, plan, currency, settings } = analysis;
  const dead = analysis.skus.filter((sku) => sku.status === 'dead');
  const slow = analysis.skus.filter((sku) => sku.status === 'slow');
  const overstock = analysis.skus.filter((sku) => sku.status === 'overstock');

  const listing = table(
    ['SKU', 'Title', 'Status', 'On hand', 'Units sold', 'Cash tied', 'Cover'],
    [...dead, ...slow, ...overstock]
      .sort((a, b) => b.cashTied - a.cashTied)
      .slice(0, settings.topN)
      .map((sku) => [
        cellText(sku.sku),
        truncate(sku.title),
        STATUS_LABEL[sku.status],
        num(sku.onHand),
        num(sku.unitsSold),
        money(sku.cashTied, currency),
        days(sku.daysOfCover),
      ]),
  );

  return [
    header(analysis),
    recoveryReceipt(analysis),
    `## Dead, slow & overstocked stock`,
    ``,
    `**${money(totals.deadCash, currency)} dead** across ${totals.deadSkuCount} SKU(s) (zero sales) · **${money(totals.slowCash, currency)} slow** across ${totals.slowSkuCount} SKU(s) · **${money(totals.overstockCash, currency)} overstocked** across ${totals.overstockSkuCount} SKU(s) (still selling) · **${money(plan.recoveryCeiling, currency)}** could come back if the recommended markdowns clear.`,
    ``,
    listing,
    ``,
    markdownSection(analysis),
    ``,
    actionsBlock(analysis),
    ``,
    provenanceBlock(analysis),
    ``,
    assumptionsBlock(analysis),
  ].join('\n\n');
}

export function formatReorderPlan(analysis: Analysis): string {
  const note =
    analysis.reorderPlan.length > 0
      ? `_Stockout dates assume today's sell-through holds. Reorder point = velocity × (lead time + ${analysis.settings.safetyDays} days of safety stock)._`
      : '';

  return [header(analysis), recoveryReceipt(analysis), reorderSection(analysis), note, provenanceBlock(analysis), assumptionsBlock(analysis)]
    .filter((part) => part.trim().length > 0)
    .join('\n\n');
}

export function formatBundles(analysis: Analysis): string {
  return [
    header(analysis),
    recoveryReceipt(analysis),
    bundleSection(analysis),
    ``,
    actionsBlock(analysis),
    ``,
    provenanceBlock(analysis),
    ``,
    assumptionsBlock(analysis),
  ].join('\n\n');
}

export function formatCashSummary(analysis: Analysis): string {
  const { totals, plan, currency } = analysis;
  const lines = [
    `## Cash summary`,
    ``,
    table(
      ['Where the money is', 'Amount'],
      [
        ['Cash tied in inventory', money(totals.cashTied, currency)],
        ['Cash committed to inbound stock', money(totals.inboundCash, currency)],
        ['— dead stock (no sales)', money(totals.deadCash, currency)],
        ['— slow stock', money(totals.slowCash, currency)],
        ['— overstock (still selling)', money(totals.overstockCash, currency)],
        ['— healthy stock', money(totals.healthyCash, currency)],
        ['— low stock', money(totals.lowCash, currency)],
        ['', ''],
        ['Cash in if sluggish stock clears (ceiling)', money(plan.recoveryCeiling, currency)],
        ['Cash in at the deepest markdown', money(plan.recoveryAtDeepestTier, currency)],
        ['Cash unlockable via bundles', money(plan.cashUnlockableFromBundles, currency)],
        ['Reorder capital needed (within budget)', money(plan.reorderCapital, currency)],
        ['Reorder capital if unbudgeted', money(plan.reorderCapitalUncapped, currency)],
        ['**Net cash plan (in − out)**', `**${money(plan.netCashPlan, currency)}**`],
      ],
    ),
    ``,
    `> "Cash in" is revenue received, not profit. Cost already spent is shown as cash tied; profit versus cost is in the markdown table. Recovery is the ceiling if every unit clears, so treat it as a target, not a forecast.`,
  ];

  return [header(analysis), recoveryReceipt(analysis), ...lines, '', provenanceBlock(analysis), '', assumptionsBlock(analysis)].join('\n');
}

export function formatPortfolioDigest(analysis: Analysis): string {
  // This is called per-store by the portfolio_digest tool which aggregates results.
  // Here we just return a compact summary suitable for the per-store row.
  const { totals, plan, currency, skus } = analysis;
  const dead = skus.filter((s) => s.status === 'dead').length;
  const slow = skus.filter((s) => s.status === 'slow').length;
  const overstock = skus.filter((s) => s.status === 'overstock').length;
  const topAction = plan.recoveryCeiling > 0
    ? `Markdown ${money(plan.recoveryCeiling, currency)} recoverable`
    : plan.reorderCapital > 0
      ? `Reorder ${money(plan.reorderCapital, currency)}`
      : 'No action needed';

  return [
    `| store | ${money(totals.cashTied, currency)} | ${money(totals.deadCash, currency)} | ${dead} | ${slow} | ${overstock} | ${money(plan.recoveryCeiling, currency)} | ${money(plan.reorderCapital, currency)} | ${money(plan.netCashPlan, currency)} | ${topAction} |`,
  ].join('\n');
}

export function formatJson(analysis: Analysis): string {
  return JSON.stringify(analysis, null, 2);
}