import type { Settings } from './types.js';

export const SERVER_NAME = 'stockcash-mcp';
export const SERVER_VERSION = '0.6.0';

/**
 * Defaults are deliberately conservative: nothing here assumes a platform,
 * a currency, or a supplier. Sellers override per call.
 */
export const DEFAULT_SETTINGS: Settings = {
  windowDays: 90,
  deadDays: 180,
  slowDays: 120,
  lowDays: 30,
  leadTimeDays: 30,
  safetyDays: 14,
  targetCoverDays: 60,
  markdownTiers: [0.2, 0.3, 0.4, 0.5],
  bundleDiscount: 0.15,
  maxBundlePartners: 3,
  currency: 'USD',
  topN: 10,
  targetClearDays: 60,
  availableCash: null,
  unitCostFallback: null,
  feePct: 0,
};

/** Short, platform-neutral explanation of how each status is decided. */
export const STATUS_RULES = {
  out: 'no units on hand but the SKU sold in the window',
  low: 'days of cover <= lowDays',
  healthy: 'days of cover between lowDays and slowDays',
  slow: 'days of cover between slowDays and deadDays',
  overstock: 'still selling, but days of cover above deadDays',
  dead: 'zero sales in the window (true dead stock)',
} as const;
