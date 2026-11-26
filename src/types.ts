/**
 * Shared types for stockcash-mcp.
 *
 * Everything here is derived from data the seller already owns: two CSV
 * exports (inventory + orders). No network calls, no third-party accounts.
 */

/** One row of the seller's inventory export, normalised. */
export type InventoryRow = {
  sku: string;
  title: string;
  onHand: number;
  /** Units already ordered from the supplier but not yet received. */
  inbound: number;
  unitCost: number;
  price: number;
  category: string;
  asin: string;
  /** Optional per-SKU lead time (days). Falls back to settings.leadTimeDays. */
  leadTimeDays: number | null;
};

/** One row of the seller's order export, normalised. */
export type OrderRow = {
  /** Epoch milliseconds. */
  date: number;
  sku: string;
  units: number;
  /** null when the export has no revenue column. */
  revenue: number | null;
  orderId: string | null;
};

export type CsvIssue = {
  /** Human readable location, e.g. "row 12" or "header". */
  at: string;
  message: string;
};

export type ParseReport<T> = {
  rows: T[];
  issues: CsvIssue[];
  headers: string[];
  /** Canonical field -> original header name that was used. */
  mapped: Record<string, string>;
  /** Canonical fields that could not be found in the header row. */
  missing: string[];
  /** Data rows seen before cleaning (including skipped ones). */
  rowsRead: number;
};

/**
 * Stock health. "dead" means zero sales in the window (true dead stock);
 * "overstock" means it still sells but there is more than deadDays of cover.
 */
export type SkuStatus = 'out' | 'low' | 'healthy' | 'slow' | 'overstock' | 'dead';

/**
 * Momentum of a SKU, derived from its own orders (no history needed):
 * - long-dead: no sales in the window and nothing for longer than the window
 * - stopped:   no sales in the window, but sold inside the previous window
 * - declining: recent half is 30%+ below the prior half
 * - rising:    recent half is 30%+ above the prior half
 * - new:       sold recently, nothing in the prior half
 * - stable:    everything else
 */
export type Trend = 'long-dead' | 'stopped' | 'declining' | 'stable' | 'rising' | 'new';

export type SkuMetrics = {
  sku: string;
  title: string;
  category: string;
  onHand: number;
  /** Units ordered from the supplier but not yet received. */
  inbound: number;
  /** onHand + inbound. */
  availableUnits: number;
  unitCost: number;
  price: number;
  unitsSold: number;
  /** Units lost to returns/refunds inside the window (positive number). */
  unitsReturned: number;
  revenue: number;
  /** True when revenue was estimated as units * price (export had no revenue column). */
  revenueEstimated: boolean;
  /** Units per day across the analysis window. */
  velocity: number;
  /** onHand / velocity. null means "never sells". */
  daysOfCover: number | null;
  /** onHand * unitCost — cash already spent and sitting in this SKU. */
  cashTied: number;
  grossMarginPerUnit: number;
  marginPct: number;
  status: SkuStatus;
  /** Largest discount (0..1) that still keeps price at or above unit cost. */
  breakEvenDiscount: number | null;
  leadTimeDays: number;
  /** Units per day across the most recent half of the window. */
  velocityRecent: number;
  /** Units per day across the first half of the window. */
  velocityPrior: number;
  /**
   * (recent - prior) / prior, i.e. relative change between the two halves.
   * null when there were no sales in the prior half.
   */
  momentum: number | null;
  /** ISO date of the most recent order for this SKU, even outside the window. */
  lastSaleDate: string | null;
  /** Days since this SKU last sold (null = never sold in window or before). */
  daysSinceLastSale: number | null;
  trend: Trend;
  /** Dead now, but still selling in the first half of the window: fresh decay. */
  newlyDead: boolean;
  /** (onHand + inbound) / velocity. null means "never sells". */
  availableCoverDays: number | null;

  /** If > 0, days until this SKU hits the 271-day aged-inventory threshold (Amazon long-term storage fee). */
  daysUntilAgedThreshold: number | null;
  /** Estimated monthly aged-inventory surcharge at $5.45/cu ft for this SKU (rough cubic feet from units on hand). */
  agedSurchargeMonthly: number | null;
};

export type MarkdownTier = {
  discount: number;
  unitRevenue: number;
  grossProfitPerUnit: number;
  belowCost: boolean;
  /** Cash in if every unit clears at this discount. */
  revenueIfCleared: number;
  /** revenueIfCleared - cashTied. */
  profitVsCostIfCleared: number;
  /** Units/day needed to clear inside settings.targetClearDays. */
  unitsPerDayNeeded: number;
  /** unitsPerDayNeeded / velocity. null when velocity is 0. */
  liftMultiple: number | null;
};

export type MarkdownRow = {
  sku: string;
  title: string;
  status: SkuStatus;
  onHand: number;
  cashTied: number;
  velocity: number;
  daysOfCover: number | null;
  breakEvenDiscount: number | null;
  recommendedTier: number;
  recommendedTierIndex: number;
  tiers: MarkdownTier[];
  /** True when even the deepest tier sells below unit cost. */
  clearsBelowCost: boolean;
};

export type ReorderPriority = 'stockout' | 'urgent' | 'order-now' | 'watch';

export type ReorderRow = {
  sku: string;
  title: string;
  status: SkuStatus;
  onHand: number;
  /** Units already on order; subtracted from what still needs buying. */
  inbound: number;
  velocity: number;
  daysUntilStockout: number | null;
  projectedStockout: string | null;
  reorderPoint: number;
  targetStock: number;
  reorderQty: number;
  capitalNeeded: number;
  /** Gross profit lost per day while out of stock. */
  profitAtRiskPerDay: number;
  leadTimeDays: number;
  priority: ReorderPriority;
  /** True when this row was left out of the plan because of the cash budget. */
  deferredForBudget: boolean;
};

export type BundleIdea = {
  deadSku: string;
  deadTitle: string;
  deadOnHand: number;
  deadCashTied: number;
  partnerSku: string;
  partnerTitle: string;
  partnerUnitsSold: number;
  /** How many bundles the partner's real sales can absorb. */
  bundleCapacity: number;
  bundlePrice: number;
  bundleGrossProfit: number;
  /** bundleCapacity * (dead unit cost recovered via bundle price share). */
  cashUnlockable: number;
  sameCategory: boolean;
  rationale: string;
};

export type Totals = {
  skuCount: number;
  unitsOnHand: number;
  /** Units already ordered from suppliers, not yet received. */
  unitsInbound: number;
  unitsReturned: number;
  unitsSold: number;
  revenue: number;
  grossProfit: number;
  cashTied: number;
  /** Cash already committed to inbound stock (inbound × unit cost). */
  inboundCash: number;
  deadCash: number;
  slowCash: number;
  overstockCash: number;
  healthyCash: number;
  lowCash: number;
  /** Cash in everything above healthy: dead + slow + overstock. */
  sluggishCash: number;
  deadSkuCount: number;
  slowSkuCount: number;
  overstockSkuCount: number;
  outOfStockSkuCount: number;
  lowStockSkuCount: number;
  /** Sluggish stock as a share of all cash tied in inventory. */
  sluggishCashShare: number;
};

export type CashPlan = {
  /** Cash already spent on stock that is not moving. */
  sluggishCash: number;
  /** Cash in if every dead + slow unit clears at its recommended tier. */
  recoveryCeiling: number;
  /** Cash in if every dead + slow unit clears at the deepest tier. */
  recoveryAtDeepestTier: number;
  /** Cash needed for the reorder rows that fit inside the cash budget. */
  reorderCapital: number;
  /** Cash the full reorder plan would need with no budget limit. */
  reorderCapitalUncapped: number;
  /** Reorder rows left out because `availableCash` was too small. */
  deferredSkuCount: number;
  /** Cash budget in force, or null when unlimited. */
  availableCash: number | null;
  /** recoveryCeiling - reorderCapital. */
  netCashPlan: number;
  /** Cash attributable to dead units that bundles could absorb (deduped per SKU). */
  cashUnlockableFromBundles: number;
  /** Number of dead SKUs that have at least one viable bundle partner. */
  bundleSkuCount: number;
};

export type TrendSummary = {
  newlyDeadCount: number;
  newlyDeadCash: number;
  longDeadCount: number;
  longDeadCash: number;
  stoppedCount: number;
  decliningCount: number;
  risingCount: number;
  /** ISO date of the oldest sale outside the window that still counts, for context. */
  quietestSku: string | null;
};

export type Analysis = {
  settings: Settings;
  currency: string;
  window: { start: string; end: string; days: number };
  skus: SkuMetrics[];
  totals: Totals;
  plan: CashPlan;
  trends: TrendSummary;
  markdownPlan: MarkdownRow[];
  reorderPlan: ReorderRow[];
  bundles: BundleIdea[];
  insights: string[];
  dataQuality: {
    ordersOutsideWindow: number;
    /** Parsed order rows in the file (in and out of window). */
    orderRows: number;
    ordersWithoutInventory: Array<{ sku: string; units: number }>;
    inventoryWithoutSales: string[];
    issues: CsvIssue[];
    revenueEstimatedFor: number;
    /** Distinct order SKUs that matched an inventory row in the window. */
    matchedOrderSkuCount: number;
    mapped: { inventory: Record<string, string>; orders: Record<string, string> };
    /** Number of inventory rows where unitCostFallback was applied. */
    unitCostFallbackApplied: number;
  };
};

export type Settings = {
  /** Analysis window for order velocity. */
  windowDays: number;
  /** Days of cover above this => dead. */
  deadDays: number;
  /** Days of cover above this => slow. */
  slowDays: number;
  /** Days of cover below this => low (reorder soon). */
  lowDays: number;
  /** Default supplier lead time in days. */
  leadTimeDays: number;
  /** Extra buffer on top of lead time when computing the reorder point. */
  safetyDays: number;
  /** How much cover to buy when restocking. */
  targetCoverDays: number;
  /** Markdown ladder to evaluate for dead/slow stock. */
  markdownTiers: number[];
  /** Bundle discount off the combined list price. */
  bundleDiscount: number;
  /** How many partner SKUs to consider per dead SKU. */
  maxBundlePartners: number;
  /** Display currency code. */
  currency: string;
  /** Max rows per table in markdown output. */
  topN: number;
  /** Days allowed to clear dead stock in the markdown plan. */
  targetClearDays: number;
  /** Cash available to fund reorders. null = no limit. */
  availableCash: number | null;
  /** Fallback unit cost for SKUs missing cost data. null = disabled. */
  unitCostFallback: number | null;
  /** Marketplace fee percentage (e.g., 0.15 for 15% Amazon referral + FBA fees). Applied to recovery revenue. Default 0 for backward compatibility. */
  feePct: number;
};

export type AnalyzeInput = {
  inventory: InventoryRow[];
  orders: OrderRow[];
  settings?: Partial<Settings>;
  issues?: CsvIssue[];
  mapped?: { inventory?: Record<string, string>; orders?: Record<string, string> };
  /** Defaults to the newest order date so old exports still work. */
  referenceDate?: Date;
};
