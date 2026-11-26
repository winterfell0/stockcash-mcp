import { DEFAULT_SETTINGS } from './config.js';
import { MS_PER_DAY, toIsoDate } from './csv.js';
import { clamp, money, num, pct, round2 } from './money.js';
import type {
  Analysis,
  AnalyzeInput,
  BundleIdea,
  CashPlan,
  InventoryRow,
  MarkdownRow,
  MarkdownTier,
  ReorderRow,
  Settings,
  SkuMetrics,
  SkuStatus,
  Totals,
  Trend,
  TrendSummary,
} from './types.js';

/* -------------------------------------------------------------------------- */
/* Settings                                                                   */
/* -------------------------------------------------------------------------- */

export function resolveSettings(overrides: Partial<Settings> = {}): Settings {
  const merged: Settings = { ...DEFAULT_SETTINGS, ...overrides };

  const bounded = (value: number, fallback: number, min: number, max: number): number =>
    Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

  const tiers = (Array.isArray(overrides.markdownTiers)
    ? overrides.markdownTiers
    : DEFAULT_SETTINGS.markdownTiers
  )
    .filter((tier) => Number.isFinite(tier) && tier > 0 && tier < 1)
    .sort((a, b) => a - b);
  merged.markdownTiers = tiers.length > 0 ? tiers : [...DEFAULT_SETTINGS.markdownTiers];

  merged.windowDays = Math.round(
    bounded(merged.windowDays, DEFAULT_SETTINGS.windowDays, 1, 3650),
  );
  merged.topN = Math.round(bounded(merged.topN, DEFAULT_SETTINGS.topN, 1, 200));
  merged.targetClearDays = Math.round(
    bounded(merged.targetClearDays, DEFAULT_SETTINGS.targetClearDays, 1, 3650),
  );
  merged.maxBundlePartners = Math.round(
    bounded(merged.maxBundlePartners, DEFAULT_SETTINGS.maxBundlePartners, 1, 10),
  );
  merged.currency =
    typeof merged.currency === 'string' && merged.currency.trim().length > 0
      ? merged.currency.trim().toUpperCase()
      : DEFAULT_SETTINGS.currency;

  // Thresholds must stay ordered, or every status silently becomes wrong:
  // slow cannot start after dead, and negative day counts are meaningless.
  const lowDays = Math.round(bounded(merged.lowDays, DEFAULT_SETTINGS.lowDays, 0, 3650));
  const slowDays = Math.round(bounded(merged.slowDays, DEFAULT_SETTINGS.slowDays, 0, 3650));
  const deadDays = Math.round(bounded(merged.deadDays, DEFAULT_SETTINGS.deadDays, 0, 3650));
  merged.lowDays = lowDays;
  merged.slowDays = Math.max(lowDays, slowDays);
  merged.deadDays = Math.max(merged.slowDays, deadDays);
  merged.leadTimeDays = bounded(merged.leadTimeDays, DEFAULT_SETTINGS.leadTimeDays, 0, 365);
  merged.safetyDays = bounded(merged.safetyDays, DEFAULT_SETTINGS.safetyDays, 0, 365);
  merged.targetCoverDays = bounded(
    merged.targetCoverDays,
    DEFAULT_SETTINGS.targetCoverDays,
    0,
    3650,
  );
  merged.bundleDiscount = bounded(
    merged.bundleDiscount,
    DEFAULT_SETTINGS.bundleDiscount,
    0,
    0.9,
  );
  const cash = merged.availableCash;
  merged.availableCash = cash === null || !Number.isFinite(cash) ? null : Math.max(0, cash);

  merged.feePct = bounded(merged.feePct ?? 0, 0, 0, 0.5);

  return merged;
}

/* -------------------------------------------------------------------------- */
/* Status                                                                     */
/* -------------------------------------------------------------------------- */

export function classifyStatus(
  onHand: number,
  unitsSold: number,
  velocity: number,
  settings: Settings,
): SkuStatus {
  if (onHand <= 0) return unitsSold > 0 ? 'out' : 'dead';
  if (velocity <= 0) return 'dead';
  const cover = onHand / velocity;
  if (cover <= settings.lowDays) return 'low';
  if (cover <= settings.slowDays) return 'healthy';
  if (cover <= settings.deadDays) return 'slow';
  // Still selling, just far too much of it: overstock, not dead stock.
  return 'overstock';
}

const STATUS_RANK: Record<SkuStatus, number> = {
  out: 0,
  low: 1,
  healthy: 2,
  slow: 3,
  overstock: 4,
  dead: 5,
};

export function statusRank(status: SkuStatus): number {
  return STATUS_RANK[status];
}

/* -------------------------------------------------------------------------- */
/* Trend                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Momentum from the SKU's own orders. Splits the window in half and compares,
 * so "just died" is distinguishable from "dead for a year" without needing any
 * saved history.
 */
export function classifyTrend(input: {
  unitsSold: number;
  unitsRecent: number;
  unitsPrior: number;
  daysSinceLastSale: number | null;
  settings: Settings;
}): Trend {
  const { unitsSold, unitsRecent, unitsPrior, daysSinceLastSale, settings } = input;

  if (unitsSold === 0) {
    // Sold recently enough that the drop is fresh (inside the previous window),
    // otherwise it has been dead long enough that a discount will not revive it.
    if (daysSinceLastSale !== null && daysSinceLastSale <= settings.windowDays) return 'stopped';
    return 'long-dead';
  }

  if (unitsPrior === 0 && unitsRecent > 0) return 'new';

  const change = unitsPrior > 0 ? (unitsRecent - unitsPrior) / unitsPrior : 0;
  if (unitsRecent === 0 && unitsPrior > 0) return 'stopped';
  if (change <= -0.3) return 'declining';
  if (change >= 0.3) return 'rising';
  return 'stable';
}

export function summarizeTrends(skus: SkuMetrics[]): TrendSummary {
  const pick = (trend: Trend) => skus.filter((sku) => sku.trend === trend);
  const newlyDead = skus.filter((sku) => sku.newlyDead);
  const longDead = pick('long-dead');
  const stopped = pick('stopped');
  const declining = pick('declining');
  const rising = pick('rising');

  const quietest = skus
    .filter((sku) => sku.daysSinceLastSale !== null)
    .sort((a, b) => (b.daysSinceLastSale ?? 0) - (a.daysSinceLastSale ?? 0))[0];

  return {
    newlyDeadCount: newlyDead.length,
    newlyDeadCash: round2(newlyDead.reduce((sum, sku) => sum + sku.cashTied, 0)),
    longDeadCount: longDead.length,
    longDeadCash: round2(longDead.reduce((sum, sku) => sum + sku.cashTied, 0)),
    stoppedCount: stopped.length,
    decliningCount: declining.length,
    risingCount: rising.length,
    quietestSku: quietest?.sku ?? null,
  };
}

/* -------------------------------------------------------------------------- */
/* Main analysis                                                              */
/* -------------------------------------------------------------------------- */

type SoldAggregate = {
  units: number;
  revenueSum: number;
  /** Absolute units whose order row had no revenue value. */
  unitsWithoutRevenue: number;
};

export function analyze(input: AnalyzeInput): Analysis {
  const settings = resolveSettings(input.settings);
  const currency = settings.currency;

  /* --- reference date -----------------------------------------------------
   * Default is the newest order date, so an old export still analyses correctly.
   * An explicit referenceDate wins. If a single order is dated far in the future
   * (typos happen), it must not drag "today" years ahead: when the file straddles
   * the machine clock, the clock wins.
   */
  let newestOrder = Number.NEGATIVE_INFINITY;
  let oldestOrder = Number.POSITIVE_INFINITY;
  for (const order of input.orders) {
    if (order.date > 0) {
      if (order.date > newestOrder) newestOrder = order.date;
      if (order.date < oldestOrder) oldestOrder = order.date;
    }
  }

  const clock = Date.now();
  const explicit = input.referenceDate?.getTime();
  let reference: number;
  if (explicit !== undefined && Number.isFinite(explicit)) {
    reference = explicit;
  } else if (Number.isFinite(newestOrder)) {
    const futureRow = newestOrder > clock + MS_PER_DAY;
    const clockIsPlausible = oldestOrder <= clock;
    reference = futureRow && clockIsPlausible ? clock : newestOrder;
  } else {
    reference = clock;
  }
  const referenceDay = Math.floor(reference / MS_PER_DAY) * MS_PER_DAY;
  const windowStart = referenceDay - (settings.windowDays - 1) * MS_PER_DAY;
  const windowEnd = referenceDay + MS_PER_DAY; // exclusive
  const halfDays = Math.ceil(settings.windowDays / 2);
  const recentStart = referenceDay - (halfDays - 1) * MS_PER_DAY;

  /* --- resolve order SKUs against inventory ----------------------------- */
  const inventory: InventoryRow[] = input.inventory;

  // Apply unitCostFallback to rows missing unitCost (0 or null/undefined)
  const fallback = settings.unitCostFallback;
  let unitCostFallbackApplied = 0;
  const workingInventory: InventoryRow[] = inventory.map((row) => {
    const hasCost = row.unitCost !== null && row.unitCost !== undefined && row.unitCost > 0;
    if (!hasCost && fallback !== null && fallback !== undefined && fallback > 0) {
      unitCostFallbackApplied += 1;
      return { ...row, unitCost: fallback };
    }
    return row;
  });

  const byExact = new Map<string, InventoryRow>();
  const byLower = new Map<string, InventoryRow>();
  for (const row of workingInventory) {
    if (!byExact.has(row.sku)) byExact.set(row.sku, row);
    const lower = row.sku.toLowerCase();
    if (!byLower.has(lower)) byLower.set(lower, row);
  }

  const sold = new Map<string, SoldAggregate>();
  const returned = new Map<string, number>();
  const recentUnits = new Map<string, number>();
  const priorUnits = new Map<string, number>();
  const lastSale = new Map<string, number>();
  const orphans = new Map<string, number>();
  const matchedOrderSkus = new Set<string>();
  let ordersOutsideWindow = 0;

  const bump = (map: Map<string, SoldAggregate>, sku: string, orderUnits: number, revenue: number | null) => {
    const entry = map.get(sku) ?? { units: 0, revenueSum: 0, unitsWithoutRevenue: 0 };
    entry.units += orderUnits;
    if (revenue !== null && Number.isFinite(revenue)) {
      entry.revenueSum += revenue;
    } else {
      entry.unitsWithoutRevenue += Math.abs(orderUnits);
    }
    map.set(sku, entry);
  };

  const addUnits = (map: Map<string, number>, sku: string, orderUnits: number) => {
    map.set(sku, (map.get(sku) ?? 0) + orderUnits);
  };

  for (const order of input.orders) {
    const inWindow = order.date === 0 || (order.date >= windowStart && order.date < windowEnd);
    const match = byExact.get(order.sku) ?? byLower.get(order.sku.toLowerCase());

    if (!inWindow) {
      ordersOutsideWindow += 1;
      // Out-of-window orders still tell us when this SKU last sold.
      if (match && order.date > 0) {
        const previous = lastSale.get(match.sku) ?? 0;
        if (order.date > previous) lastSale.set(match.sku, order.date);
      }
      continue;
    }

    if (!match) {
      orphans.set(order.sku, (orphans.get(order.sku) ?? 0) + order.units);
      continue;
    }

    matchedOrderSkus.add(match.sku);
    bump(sold, match.sku, order.units, order.revenue);
    if (order.units < 0) {
      returned.set(match.sku, (returned.get(match.sku) ?? 0) + Math.abs(order.units));
    }

    if (order.date === 0 || order.date >= recentStart) addUnits(recentUnits, match.sku, order.units);
    else addUnits(priorUnits, match.sku, order.units);

    if (order.date > 0) {
      const previous = lastSale.get(match.sku) ?? 0;
      if (order.date > previous) lastSale.set(match.sku, order.date);
    }
  }

  /* --- per-SKU metrics --------------------------------------------------- */
  const skus: SkuMetrics[] = workingInventory.map((row) => {
    const aggregate = sold.get(row.sku) ?? {
      units: 0,
      revenueSum: 0,
      unitsWithoutRevenue: 0,
    };
    // Returns are netted; a SKU cannot have negative sales.
    const unitsSold = Math.max(0, aggregate.units);
    const unitsReturned = returned.get(row.sku) ?? 0;
    const velocity = unitsSold / settings.windowDays;
    const revenueEstimated = aggregate.unitsWithoutRevenue > 0 && unitsSold > 0;
    const revenue = round2(
      aggregate.revenueSum + (revenueEstimated ? aggregate.unitsWithoutRevenue * row.price : 0),
    );
    const grossMarginPerUnit = row.price - row.unitCost;
    const breakEvenDiscount =
      row.price > 0 ? clamp(1 - row.unitCost / row.price, 0, 1) : null;
    const leadTimeDays = Math.max(0, row.leadTimeDays ?? settings.leadTimeDays);
    const inbound = Math.max(0, row.inbound);
    const availableUnits = row.onHand + inbound;

    const unitsRecent = recentUnits.get(row.sku) ?? 0;
    const unitsPrior = priorUnits.get(row.sku) ?? 0;
    const lastSaleEpoch = lastSale.get(row.sku) ?? null;
    const daysSinceLastSale =
      lastSaleEpoch === null
        ? null
        : Math.max(0, Math.floor((referenceDay - lastSaleEpoch) / MS_PER_DAY));

    // Aged-inventory deadline math (Amazon: 271 days = $5.45/cu ft surcharge)
    // Rough cubic feet estimate: assume 1 unit ≈ 0.05 cu ft for small items, scale by onHand
    const cuFtPerUnit = 0.05; // configurable via settings later if needed
    const estCuFt = row.onHand * cuFtPerUnit;
    const daysUntilAgedThreshold = daysSinceLastSale === null ? null : Math.max(0, 271 - daysSinceLastSale);
    const agedSurchargeMonthly = daysSinceLastSale === null ? null : (daysSinceLastSale >= 271 ? round2(estCuFt * 5.45) : null);

    const status = classifyStatus(availableUnits, unitsSold, velocity, settings);
    const trend = classifyTrend({
      unitsSold,
      unitsRecent,
      unitsPrior,
      daysSinceLastSale,
      settings,
    });
    // Fresh decay: it was selling in the older half, then went quiet — and the
    // stock is still on the shelf. This is different from overstock, which is
    // still moving.
    const newlyDead = row.onHand > 0 && unitsRecent === 0 && unitsPrior > 0;

    return {
      sku: row.sku,
      title: row.title,
      category: row.category,
      onHand: row.onHand,
      inbound,
      availableUnits,
      unitCost: row.unitCost,
      price: row.price,
      unitsSold,
      unitsReturned,
      revenue,
      revenueEstimated,
      velocity,
      daysOfCover: velocity > 0 ? row.onHand / velocity : null,
      availableCoverDays: velocity > 0 ? availableUnits / velocity : null,
      cashTied: round2(row.onHand * row.unitCost),
      grossMarginPerUnit: round2(grossMarginPerUnit),
      marginPct: row.price > 0 ? grossMarginPerUnit / row.price : 0,
      status,
      breakEvenDiscount,
      leadTimeDays,
      velocityRecent: unitsRecent / halfDays,
      velocityPrior: unitsPrior / halfDays,
      momentum: unitsPrior > 0 ? round2((unitsRecent - unitsPrior) / unitsPrior) : null,
      lastSaleDate: lastSaleEpoch === null ? null : toIsoDate(lastSaleEpoch),
      daysSinceLastSale,
      trend,
      newlyDead,
      daysUntilAgedThreshold,
      agedSurchargeMonthly,
    };
  });

  skus.sort((a, b) => statusRank(a.status) - statusRank(b.status) || b.cashTied - a.cashTied);

  const totals = buildTotals(skus, settings);
  const trends = summarizeTrends(skus);
  const markdownPlan = buildMarkdownPlan(skus, settings);
  const reorderPlan = buildReorderPlan(skus, settings, referenceDay);
  const bundles = buildBundles(skus, settings);
  const plan = buildCashPlan(markdownPlan, reorderPlan, bundles, totals, settings);

  const dataQuality = {
    ordersOutsideWindow,
    orderRows: input.orders.length,
    ordersWithoutInventory: [...orphans.entries()]
      .map(([sku, units]) => ({ sku, units }))
      .sort((a, b) => b.units - a.units),
    inventoryWithoutSales: skus.filter((s) => s.unitsSold === 0).map((s) => s.sku),
    issues: input.issues ?? [],
    revenueEstimatedFor: skus.filter((s) => s.revenueEstimated).length,
    matchedOrderSkuCount: matchedOrderSkus.size,
    mapped: {
      inventory: input.mapped?.inventory ?? {},
      orders: input.mapped?.orders ?? {},
    },
    unitCostFallbackApplied,
  };

  const analysis: Analysis = {
    settings,
    currency,
    window: {
      start: toIsoDate(windowStart),
      end: toIsoDate(referenceDay),
      days: settings.windowDays,
    },
    skus,
    totals,
    plan,
    trends,
    markdownPlan,
    reorderPlan,
    bundles,
    insights: [],
    dataQuality,
  };

  analysis.insights = buildInsights(analysis);
  return analysis;
}

/* -------------------------------------------------------------------------- */
/* Totals                                                                     */
/* -------------------------------------------------------------------------- */

function buildTotals(skus: SkuMetrics[], settings: Settings): Totals {
  let cashTied = 0;
  let deadCash = 0;
  let slowCash = 0;
  let overstockCash = 0;
  let healthyCash = 0;
  let lowCash = 0;
  let unitsOnHand = 0;
  let unitsInbound = 0;
  let unitsReturned = 0;
  let unitsSold = 0;
  let revenue = 0;
  let cogsSold = 0;
  const counts: Record<SkuStatus, number> = {
    out: 0,
    low: 0,
    healthy: 0,
    slow: 0,
    overstock: 0,
    dead: 0,
  };

  for (const sku of skus) {
    cashTied += sku.cashTied;
    unitsOnHand += sku.onHand;
    unitsInbound += sku.inbound;
    unitsReturned += sku.unitsReturned;
    unitsSold += sku.unitsSold;
    revenue += sku.revenue;
    cogsSold += sku.unitsSold * sku.unitCost;
    counts[sku.status] += 1;
    switch (sku.status) {
      case 'dead':
        deadCash += sku.cashTied;
        break;
      case 'slow':
        slowCash += sku.cashTied;
        break;
      case 'overstock':
        overstockCash += sku.cashTied;
        break;
      case 'healthy':
        healthyCash += sku.cashTied;
        break;
      case 'low':
        lowCash += sku.cashTied;
        break;
      case 'out':
        break;
    }
  }

  const sluggishCash = deadCash + slowCash + overstockCash;

  return {
    skuCount: skus.length,
    unitsOnHand,
    unitsInbound,
    unitsReturned,
    unitsSold,
    revenue: round2(revenue),
    grossProfit: round2(revenue - cogsSold),
    cashTied: round2(cashTied),
    inboundCash: round2(unitsInbound > 0 ? skus.reduce((sum, sku) => sum + sku.inbound * sku.unitCost, 0) : 0),
    deadCash: round2(deadCash),
    slowCash: round2(slowCash),
    overstockCash: round2(overstockCash),
    healthyCash: round2(healthyCash),
    lowCash: round2(lowCash),
    sluggishCash: round2(sluggishCash),
    deadSkuCount: counts.dead,
    slowSkuCount: counts.slow,
    overstockSkuCount: counts.overstock,
    outOfStockSkuCount: counts.out,
    lowStockSkuCount: counts.low,
    sluggishCashShare: cashTied > 0 ? sluggishCash / cashTied : 0,
  };
}

/* -------------------------------------------------------------------------- */
/* Markdown plan                                                              */
/* -------------------------------------------------------------------------- */

function buildMarkdownPlan(skus: SkuMetrics[], settings: Settings): MarkdownRow[] {
  const candidates = skus.filter(
    (sku) => sku.status === 'dead' || sku.status === 'slow' || sku.status === 'overstock',
  );

  const feeMultiplier = 1 - (settings.feePct ?? 0);

  return candidates
    .sort((a, b) => b.cashTied - a.cashTied)
    .map((sku) => {
      const unitsPerDayNeeded = sku.onHand / settings.targetClearDays;
      const tiers: MarkdownTier[] = settings.markdownTiers.map((discount) => {
        const unitRevenueGross = round2(sku.price * (1 - discount));
        const unitRevenueNet = round2(unitRevenueGross * feeMultiplier);
        const grossProfitPerUnit = round2(unitRevenueNet - sku.unitCost);
        const revenueIfCleared = round2(sku.onHand * unitRevenueNet);
        return {
          discount,
          unitRevenue: unitRevenueNet,
          grossProfitPerUnit,
          belowCost: sku.unitCost > 0 ? unitRevenueNet < sku.unitCost : false,
          revenueIfCleared,
          profitVsCostIfCleared: round2(revenueIfCleared - sku.cashTied),
          unitsPerDayNeeded: round2(unitsPerDayNeeded),
          liftMultiple:
            sku.velocity > 0 ? round2(unitsPerDayNeeded / sku.velocity) : null,
        };
      });

      const firstViable = tiers.findIndex((tier) => !tier.belowCost);
      const recommendedTierIndex = firstViable >= 0 ? firstViable : 0;
      const recommended = tiers[recommendedTierIndex] as MarkdownTier;

      return {
        sku: sku.sku,
        title: sku.title,
        status: sku.status,
        onHand: sku.onHand,
        cashTied: sku.cashTied,
        velocity: sku.velocity,
        daysOfCover: sku.daysOfCover,
        breakEvenDiscount: sku.breakEvenDiscount,
        recommendedTier: recommended.discount,
        recommendedTierIndex,
        tiers,
        clearsBelowCost: firstViable < 0,
      };
    });
}

/* -------------------------------------------------------------------------- */
/* Reorder plan                                                               */
/* -------------------------------------------------------------------------- */

const PRIORITY_RANK: Record<ReorderRow['priority'], number> = {
  stockout: 0,
  urgent: 1,
  'order-now': 2,
  watch: 3,
};

export function reorderPriority(
  onHand: number,
  daysUntilStockout: number | null,
  leadTimeDays: number,
  safetyDays: number,
): ReorderRow['priority'] {
  if (onHand <= 0) return 'stockout';
  if (daysUntilStockout === null) return 'watch';
  if (daysUntilStockout <= leadTimeDays * 0.5) return 'urgent';
  if (daysUntilStockout <= leadTimeDays + safetyDays) return 'order-now';
  return 'watch';
}

function buildReorderPlan(
  skus: SkuMetrics[],
  settings: Settings,
  referenceDay: number,
): ReorderRow[] {
  const rows: ReorderRow[] = [];

  for (const sku of skus) {
    if (sku.velocity <= 0) continue;

    const leadTimeDays = sku.leadTimeDays ?? settings.leadTimeDays;
    const reorderPoint = sku.velocity * (leadTimeDays + settings.safetyDays);
    const targetStock = sku.velocity * (leadTimeDays + settings.targetCoverDays);
    // Inbound units are already bought; do not order them twice.
    const reorderQty = Math.ceil(Math.max(0, targetStock - sku.availableUnits));

    if (reorderQty <= 0) continue;

    const daysUntilStockout = sku.onHand > 0 ? sku.onHand / sku.velocity : 0;
    const priority = reorderPriority(
      sku.onHand,
      daysUntilStockout,
      leadTimeDays,
      settings.safetyDays,
    );

    rows.push({
      sku: sku.sku,
      title: sku.title,
      status: sku.status,
      onHand: sku.onHand,
      inbound: sku.inbound,
      velocity: sku.velocity,
      daysUntilStockout,
      projectedStockout: toIsoDate(referenceDay + Math.max(0, daysUntilStockout) * MS_PER_DAY),
      reorderPoint: round2(reorderPoint),
      targetStock: round2(targetStock),
      reorderQty,
      capitalNeeded: round2(reorderQty * sku.unitCost),
      profitAtRiskPerDay: round2(sku.velocity * Math.max(0, sku.grossMarginPerUnit)),
      leadTimeDays,
      priority,
      deferredForBudget: false,
    });
  }

  rows.sort(
    (a, b) =>
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
      b.profitAtRiskPerDay - a.profitAtRiskPerDay,
  );

  // Cash budget: fund the most urgent rows first. A row that does not fit is
  // kept in the plan but marked deferred, so nothing is hidden.
  if (settings.availableCash !== null) {
    let spent = 0;
    for (const row of rows) {
      if (spent + row.capitalNeeded > settings.availableCash) {
        row.deferredForBudget = true;
        continue;
      }
      spent += row.capitalNeeded;
    }
  }

  return rows;
}

/* -------------------------------------------------------------------------- */
/* Bundles                                                                    */
/* -------------------------------------------------------------------------- */

function buildBundles(skus: SkuMetrics[], settings: Settings): BundleIdea[] {
  const dead = skus.filter((sku) => sku.status === 'dead' && sku.onHand > 0);
  const partners = skus.filter((sku) => sku.unitsSold > 0 && sku.status !== 'dead');
  if (dead.length === 0 || partners.length === 0) return [];

  const bundles: BundleIdea[] = [];

  for (const deadSku of dead) {
    const ranked = partners
      .filter((partner) => partner.sku !== deadSku.sku)
      .map((partner) => {
        const sameCategory =
          deadSku.category.length > 0 &&
          deadSku.category.toLowerCase() === partner.category.toLowerCase();
        const score = partner.velocity * (sameCategory ? 1.5 : 1);
        return { partner, sameCategory, score };
      })
      .filter((candidate) => candidate.partner.unitsSold > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, settings.maxBundlePartners);

    const feeMultiplier = 1 - (settings.feePct ?? 0);

    for (const { partner, sameCategory } of ranked) {
      const listSum = deadSku.price + partner.price;
      if (listSum <= 0) continue;

      const bundlePriceGross = round2(listSum * (1 - settings.bundleDiscount));
      const bundlePriceNet = round2(bundlePriceGross * feeMultiplier);
      const bundleGrossProfit = round2(
        bundlePriceNet - deadSku.unitCost - partner.unitCost,
      );
      const bundleCapacity = Math.min(deadSku.onHand, Math.floor(partner.unitsSold));
      if (bundleCapacity <= 0) continue;

      const deadShare = deadSku.price / listSum;
      const cashUnlockable = round2(bundleCapacity * bundlePriceNet * deadShare);

      bundles.push({
        deadSku: deadSku.sku,
        deadTitle: deadSku.title,
        deadOnHand: deadSku.onHand,
        deadCashTied: deadSku.cashTied,
        partnerSku: partner.sku,
        partnerTitle: partner.title,
        partnerUnitsSold: partner.unitsSold,
        bundleCapacity,
        bundlePrice: bundlePriceNet,
        bundleGrossProfit,
        cashUnlockable,
        sameCategory,
        rationale: sameCategory
          ? `${partner.sku} sells ${partner.unitsSold} units in the same category, so a kit is a natural attach.`
          : `${partner.sku} is your fastest mover (${partner.unitsSold} units) and can carry this SKU as a bonus item.`,
      });
    }
  }

  return bundles.sort(
    (a, b) => b.cashUnlockable - a.cashUnlockable || b.bundleGrossProfit - a.bundleGrossProfit,
  );
}

/* -------------------------------------------------------------------------- */
/* Cash plan                                                                  */
/* -------------------------------------------------------------------------- */

function buildCashPlan(
  markdownPlan: MarkdownRow[],
  reorderPlan: ReorderRow[],
  bundles: BundleIdea[],
  totals: Totals,
  settings: Settings,
): CashPlan {
  let recoveryCeiling = 0;
  let recoveryAtDeepestTier = 0;

  for (const row of markdownPlan) {
    const recommended = row.tiers[row.recommendedTierIndex];
    if (recommended) recoveryCeiling += recommended.revenueIfCleared;
    const deepest = row.tiers[row.tiers.length - 1];
    if (deepest) recoveryAtDeepestTier += deepest.revenueIfCleared;
  }

  const reorderCapitalUncapped = reorderPlan.reduce((sum, row) => sum + row.capitalNeeded, 0);
  const planned = reorderPlan.filter((row) => !row.deferredForBudget);
  const reorderCapital = planned.reduce((sum, row) => sum + row.capitalNeeded, 0);

  // One dead SKU can pair with several partners; count each dead SKU once so
  // the headline number never promises the same units twice.
  const perDeadSku = new Map<string, number>();
  for (const idea of bundles) {
    perDeadSku.set(
      idea.deadSku,
      Math.max(perDeadSku.get(idea.deadSku) ?? 0, idea.cashUnlockable),
    );
  }
  const cashUnlockableFromBundles = [...perDeadSku.values()].reduce((a, b) => a + b, 0);

  return {
    sluggishCash: totals.sluggishCash,
    recoveryCeiling: round2(recoveryCeiling),
    recoveryAtDeepestTier: round2(recoveryAtDeepestTier),
    reorderCapital: round2(reorderCapital),
    reorderCapitalUncapped: round2(reorderCapitalUncapped),
    deferredSkuCount: reorderPlan.length - planned.length,
    availableCash: settings.availableCash,
    netCashPlan: round2(recoveryCeiling - reorderCapital),
    cashUnlockableFromBundles: round2(cashUnlockableFromBundles),
    bundleSkuCount: perDeadSku.size,
  };
}

/* -------------------------------------------------------------------------- */
/* Insights                                                                   */
/* -------------------------------------------------------------------------- */

function buildInsights(analysis: Analysis): string[] {
  const { totals, plan, settings, currency, reorderPlan } = analysis;
  const insights: string[] = [];
  const skus = (count: number) => `${count} SKU${count === 1 ? '' : 's'}`;

  if (
    analysis.dataQuality.orderRows > 0 &&
    analysis.dataQuality.matchedOrderSkuCount === 0 &&
    totals.skuCount > 0
  ) {
    insights.push(
      'No order row matched a SKU in the inventory file. The dead-stock numbers below are therefore not trustworthy — check that both exports use the same identifier (SKU vs ASIN) and call validate_exports.',
    );
  }

  if (totals.cashTied > 0) {
    const excessCount = totals.deadSkuCount + totals.slowSkuCount + totals.overstockSkuCount;
    insights.push(
      `${pct(totals.sluggishCashShare)} of your inventory cash (${money(totals.sluggishCash, currency)}) sits in ${skus(excessCount)} that are dead, slow or overstocked by your own thresholds (${settings.slowDays}/${settings.deadDays} days of cover).`,
    );
  }

  if (totals.deadSkuCount > 0) {
    insights.push(
      `Dead stock alone: ${money(totals.deadCash, currency)} across ${skus(totals.deadSkuCount)} with zero sales in the window — cash you already spent and cannot re-spend until it sells.`,
    );
  }

  if (totals.overstockSkuCount > 0) {
    insights.push(
      `${skus(totals.overstockSkuCount)} still sell but hold more than ${settings.deadDays} days of cover (${money(totals.overstockCash, currency)}). That is cash bought ahead of demand — trim the next purchase order rather than discounting now.`,
    );
  }

  if (totals.unitsInbound > 0) {
    insights.push(
      `${num(totals.unitsInbound)} unit(s) are already on order (${money(totals.inboundCash, currency)} committed). The reorder plan subtracts them, so it will not buy the same stock twice.`,
    );
  }

  if (totals.unitsReturned > 0) {
    insights.push(
      `${num(totals.unitsReturned)} unit(s) came back as returns in the window and are netted against sales.`,
    );
  }

  if (analysis.trends.newlyDeadCount > 0) {
    insights.push(
      `${skus(analysis.trends.newlyDeadCount)} just stopped selling inside the window (${money(analysis.trends.newlyDeadCash, currency)} tied). Fix these first — a fresh drop still has buyers who remember the product.`,
    );
  } else if (analysis.trends.longDeadCount > 0) {
    insights.push(
      `${skus(analysis.trends.longDeadCount)} have not sold for a long time (${money(analysis.trends.longDeadCash, currency)}). Price cuts rarely revive these; bundle or liquidate.`,
    );
  }

  if (plan.recoveryCeiling > 0 || plan.reorderCapital > 0) {
    const direction = plan.netCashPlan >= 0 ? 'releases' : 'needs';
    insights.push(
      `If every sluggish unit cleared at the recommended markdown, cash in would be up to ${money(plan.recoveryCeiling, currency)} — that is the ceiling, not a forecast. The full reorder plan needs ${money(plan.reorderCapital, currency)}, so the net ${direction} ${money(Math.abs(plan.netCashPlan), currency)}.`,
    );
  }

  if (reorderPlan.length > 0) {
    const planned = reorderPlan.filter((row) => !row.deferredForBudget);
    const urgent = planned.filter(
      (row) => row.priority === 'stockout' || row.priority === 'urgent',
    );
    const dailyRisk = urgent.reduce((sum, row) => sum + row.profitAtRiskPerDay, 0);
    insights.push(
      `${skus(reorderPlan.length)} need restocking, ${urgent.length} of them urgent or already out. Those ${urgent.length} cost about ${money(dailyRisk, currency)} in gross profit for every day they stay empty.`,
    );
  }

  if (plan.deferredSkuCount > 0) {
    insights.push(
      `Cash budget ${money(plan.availableCash ?? 0, currency)} covers ${money(plan.reorderCapital, currency)} of the ${money(plan.reorderCapitalUncapped, currency)} full reorder plan; ${skus(plan.deferredSkuCount)} are deferred. Raise \`availableCash\` to see the rest.`,
    );
  }

  if (plan.bundleSkuCount > 0) {
    insights.push(
      `${skus(plan.bundleSkuCount)} with dead stock have a best-seller to bundle with — together they could absorb up to ${money(plan.cashUnlockableFromBundles, currency)} of dead stock without new ad spend.`,
    );
  }

  if (analysis.dataQuality.revenueEstimatedFor > 0) {
    insights.push(
      `Revenue for ${analysis.dataQuality.revenueEstimatedFor} SKUs was estimated as units × price because the orders file has no revenue column. Cash-tied and margin math is unaffected.`,
    );
  }

  return insights;
}
