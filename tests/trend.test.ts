import assert from 'node:assert/strict';
import { test } from 'node:test';

import { analyze, classifyTrend, resolveSettings, summarizeTrends } from '../src/core.js';
import { MS_PER_DAY } from '../src/csv.js';
import { formatTrendReport } from '../src/format-history.js';
import type { InventoryRow, OrderRow, SkuMetrics } from '../src/types.js';

const REF = Date.UTC(2026, 10, 6);

function row(partial: Partial<InventoryRow> & { sku: string }): InventoryRow {
  return {
    title: partial.sku,
    onHand: 100,
    inbound: 0,
    unitCost: 5,
    price: 10,
    category: '',
    asin: '',
    leadTimeDays: null,
    ...partial,
  };
}

function order(sku: string, daysAgo: number, units: number): OrderRow {
  return { date: REF - daysAgo * MS_PER_DAY, sku, units, revenue: null, orderId: null };
}

/** Inclusive day range measured in days-ago: 89..45 is the older half of a 90d window. */
function range(sku: string, fromDaysAgo: number, toDaysAgo: number, units: number): OrderRow[] {
  const orders: OrderRow[] = [];
  for (let d = fromDaysAgo; d >= toDaysAgo; d -= 1) orders.push(order(sku, d, units));
  return orders;
}

function fixture(): { inventory: InventoryRow[]; orders: OrderRow[] } {
  return {
    inventory: [
      // steady 1/day across the whole window
      row({ sku: 'BASE', onHand: 90 }),
      // sold 1/day in the older half, nothing since day 50
      row({ sku: 'STOPPED', onHand: 100 }),
      // no sales in the window at all, last sale 400 days ago
      row({ sku: 'LONGDEAD', onHand: 50 }),
      // tripled: 1/day older half, 3/day recent half
      row({ sku: 'RISING', onHand: 100 }),
      // only appeared recently
      row({ sku: 'NEWBIE', onHand: 40 }),
    ],
    orders: [
      ...range('BASE', 89, 0, 1),
      ...range('STOPPED', 79, 50, 1),
      order('LONGDEAD', 400, 12),
      ...range('RISING', 79, 60, 1),
      ...range('RISING', 29, 10, 3),
      ...range('NEWBIE', 14, 5, 2),
    ],
  };
}

function bySku(skus: SkuMetrics[], sku: string): SkuMetrics {
  const found = skus.find((entry) => entry.sku === sku);
  assert.ok(found, `missing SKU ${sku}`);
  return found;
}

test('classifyTrend covers every branch', () => {
  const settings = resolveSettings();
  const base = { unitsSold: 10, unitsRecent: 5, unitsPrior: 5, daysSinceLastSale: 3, settings };

  assert.equal(classifyTrend(base), 'stable');
  assert.equal(classifyTrend({ ...base, unitsRecent: 9, unitsPrior: 5 }), 'rising');
  assert.equal(classifyTrend({ ...base, unitsRecent: 2, unitsPrior: 5 }), 'declining');
  assert.equal(classifyTrend({ ...base, unitsRecent: 0, unitsPrior: 5 }), 'stopped');
  assert.equal(classifyTrend({ ...base, unitsPrior: 0 }), 'new');
  assert.equal(
    classifyTrend({ ...base, unitsSold: 0, unitsRecent: 0, unitsPrior: 0, daysSinceLastSale: 30 }),
    'stopped',
  );
  assert.equal(
    classifyTrend({ ...base, unitsSold: 0, unitsRecent: 0, unitsPrior: 0, daysSinceLastSale: 400 }),
    'long-dead',
  );
  assert.equal(
    classifyTrend({
      ...base,
      unitsSold: 0,
      unitsRecent: 0,
      unitsPrior: 0,
      daysSinceLastSale: null,
    }),
    'long-dead',
  );
});

test('analyze splits the window and detects fresh decay vs long death', () => {
  const { inventory, orders } = fixture();
  const analysis = analyze({ inventory, orders });

  const stopped = bySku(analysis.skus, 'STOPPED');
  assert.equal(stopped.status, 'overstock');
  assert.equal(stopped.trend, 'stopped');
  assert.equal(stopped.newlyDead, true);
  assert.equal(stopped.velocityRecent, 0);
  assert.equal(stopped.velocityPrior, 30 / 45);
  assert.equal(stopped.daysSinceLastSale, 50);
  assert.equal(stopped.momentum, -1);

  const longDead = bySku(analysis.skus, 'LONGDEAD');
  assert.equal(longDead.trend, 'long-dead');
  assert.equal(longDead.newlyDead, false);
  assert.equal(longDead.daysSinceLastSale, 400);
  assert.equal(longDead.lastSaleDate, '2025-10-02');

  const rising = bySku(analysis.skus, 'RISING');
  assert.equal(rising.trend, 'rising');
  assert.equal(rising.momentum, 2);

  const newbie = bySku(analysis.skus, 'NEWBIE');
  assert.equal(newbie.trend, 'new');
  assert.equal(newbie.momentum, null);

  const base = bySku(analysis.skus, 'BASE');
  assert.equal(base.trend, 'stable');
});

test('trend summary counts and cash are consistent', () => {
  const { inventory, orders } = fixture();
  const analysis = analyze({ inventory, orders });
  const summary = analysis.trends;

  assert.equal(summary.newlyDeadCount, 1);
  assert.equal(summary.newlyDeadCash, 500); // 100 units * 5
  assert.equal(summary.longDeadCount, 1);
  assert.equal(summary.longDeadCash, 250); // 50 * 5
  assert.equal(summary.risingCount, 1);
  assert.equal(summary.quietestSku, 'LONGDEAD');

  // summarizeTrends is pure, so the same list must produce the same numbers.
  assert.deepEqual(summarizeTrends(analysis.skus), summary);
});

test('last sale is tracked even when the order falls outside the window', () => {
  const inventory = [row({ sku: 'QUIET', onHand: 20 })];
  const orders = [order('QUIET', 240, 4), order('BASE', 0, 1)];
  const analysis = analyze({ inventory, orders });

  const quiet = bySku(analysis.skus, 'QUIET');
  assert.equal(quiet.unitsSold, 0);
  assert.equal(quiet.daysSinceLastSale, 240);
  assert.equal(quiet.trend, 'long-dead');
  assert.equal(analysis.dataQuality.ordersOutsideWindow, 1);
});

test('trend report renders the rescue-first sections', () => {
  const { inventory, orders } = fixture();
  const report = formatTrendReport(analyze({ inventory, orders }));

  assert.ok(report.includes('# Trend report'));
  assert.ok(report.includes('Momentum inside the window'));
  assert.ok(report.includes('Just stopped selling — act first'));
  assert.ok(report.includes('STOPPED'));
  assert.ok(report.includes('Dead a long time — liquidate'));
  assert.ok(report.includes('Speeding up'));
  assert.ok(report.includes('How this is computed'));
});

test('trend report survives an empty inventory', () => {
  const report = formatTrendReport(analyze({ inventory: [], orders: [] }));
  assert.ok(report.includes('# Trend report'));
  assert.ok(report.includes('No SKU is moving'));
});
