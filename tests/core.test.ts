import assert from 'node:assert/strict';
import { test } from 'node:test';

import { analyze, classifyStatus, reorderPriority, resolveSettings } from '../src/core.js';
import { MS_PER_DAY } from '../src/csv.js';
import type { InventoryRow, OrderRow } from '../src/types.js';

const REF = Date.UTC(2026, 10, 6); // 2026-11-06

function inv(partial: Partial<InventoryRow> & { sku: string }): InventoryRow {
  return {
    title: partial.sku,
    onHand: 0,
    inbound: 0,
    unitCost: 1,
    price: 2,
    category: '',
    asin: '',
    leadTimeDays: null,
    ...partial,
  };
}

function daily(sku: string, unitsPerDay: number, days = 90, startDaysAgo = 89): OrderRow[] {
  const orders: OrderRow[] = [];
  for (let i = 0; i < days; i += 1) {
    orders.push({
      date: REF - (startDaysAgo - i) * MS_PER_DAY,
      sku,
      units: unitsPerDay,
      revenue: null,
      orderId: null,
    });
  }
  return orders;
}

function fixture(): { inventory: InventoryRow[]; orders: OrderRow[] } {
  const inventory: InventoryRow[] = [
    // dead: zero sales
    inv({ sku: 'A', title: 'Dead Mug', onHand: 300, unitCost: 10, price: 30, category: 'Kitchen' }),
    // low: 3/day, 60 on hand
    inv({ sku: 'B', title: 'Fast Bowl', onHand: 60, unitCost: 10, price: 30, category: 'Kitchen' }),
    // out of stock: 1/day, 0 on hand
    inv({ sku: 'C', title: 'Out Plate', onHand: 0, unitCost: 5, price: 12, category: 'Kitchen' }),
    // overstock: still sells (0.11/day) but 1000 on hand => ~9000 days cover
    inv({ sku: 'D', title: 'Slow Tray', onHand: 1000, unitCost: 2, price: 5, category: 'Home' }),
    // slow: 5/day, 800 on hand => 160 days cover
    inv({ sku: 'E', title: 'Slow Board', onHand: 800, unitCost: 3, price: 9, category: 'Kitchen' }),
  ];
  const orders: OrderRow[] = [
    ...daily('B', 3),
    ...daily('C', 1),
    ...daily('D', 1, 10, 9),
    ...daily('E', 5),
    // outside the window
    { date: REF - 200 * MS_PER_DAY, sku: 'A', units: 50, revenue: null, orderId: null },
    // orphan SKU
    { date: REF, sku: 'ZZZ-1', units: 4, revenue: 40, orderId: null },
  ];

  return { inventory, orders };
}

test('classifyStatus follows the documented thresholds', () => {
  const settings = resolveSettings();
  assert.equal(classifyStatus(0, 10, 1, settings), 'out');
  assert.equal(classifyStatus(0, 0, 0, settings), 'dead');
  assert.equal(classifyStatus(10, 0, 0, settings), 'dead');
  assert.equal(classifyStatus(10, 1, 1, settings), 'low'); // 10 days cover
  assert.equal(classifyStatus(60, 1, 1, settings), 'healthy'); // 60 days
  assert.equal(classifyStatus(150, 1, 1, settings), 'slow'); // 150 days
  assert.equal(classifyStatus(400, 1, 1, settings), 'overstock'); // 400 days, still selling
});

test('resolveSettings sanitises overrides', () => {
  const settings = resolveSettings({ windowDays: 0, markdownTiers: [0.5, 0.2, 2, -1] });
  assert.equal(settings.windowDays, 1);
  assert.deepEqual(settings.markdownTiers, [0.2, 0.5]);
  assert.equal(settings.currency, 'USD');
  assert.equal(resolveSettings({ currency: 'thb' }).currency, 'THB');
});

test('resolveSettings keeps thresholds ordered and non-negative', () => {
  const settings = resolveSettings({
    lowDays: 90,
    slowDays: 10,
    deadDays: 5,
    leadTimeDays: -4,
    safetyDays: -1,
    targetCoverDays: -10,
    bundleDiscount: 3,
  });
  assert.equal(settings.lowDays, 90);
  assert.equal(settings.slowDays, 90);
  assert.equal(settings.deadDays, 90);
  assert.equal(settings.leadTimeDays, 0);
  assert.equal(settings.safetyDays, 0);
  assert.equal(settings.targetCoverDays, 0);
  assert.equal(settings.bundleDiscount, 0.9);
});

test('analyze computes velocity, cover, cash tied and status', () => {
  const { inventory, orders } = fixture();
  const analysis = analyze({ inventory, orders });
  const bySku = new Map(analysis.skus.map((sku) => [sku.sku, sku]));

  const b = bySku.get('B');
  assert.equal(b?.velocity, 3);
  assert.equal(b?.unitsSold, 270);
  assert.equal(b?.daysOfCover, 20);
  assert.equal(b?.cashTied, 600);
  assert.equal(b?.status, 'low');

  const e = bySku.get('E');
  assert.equal(e?.daysOfCover, 160);
  assert.equal(e?.status, 'slow');

  const a = bySku.get('A');
  assert.equal(a?.unitsSold, 0);
  assert.equal(a?.daysOfCover, null);
  assert.equal(a?.status, 'dead');
  assert.equal(a?.cashTied, 3000);

  const c = bySku.get('C');
  assert.equal(c?.status, 'out');
  assert.equal(c?.daysOfCover, 0);
});

test('analyze totals split cash by status and ignore out-of-window orders', () => {
  const { inventory, orders } = fixture();
  const analysis = analyze({ inventory, orders });

  assert.equal(analysis.window.days, 90);
  assert.equal(analysis.totals.deadCash, 3000); // A only: zero sales
  assert.equal(analysis.totals.slowCash, 2400); // E
  assert.equal(analysis.totals.overstockCash, 2000); // D sells, but 9000 days of cover
  assert.equal(analysis.totals.sluggishCash, 7400); // dead + slow + overstock
  assert.equal(analysis.totals.cashTied, 8000);
  assert.equal(analysis.totals.deadSkuCount, 1);
  assert.equal(analysis.totals.overstockSkuCount, 1);
  assert.equal(analysis.totals.outOfStockSkuCount, 1);
  assert.equal(analysis.dataQuality.ordersOutsideWindow, 1);
  assert.deepEqual(analysis.dataQuality.ordersWithoutInventory, [{ sku: 'ZZZ-1', units: 4 }]);
});

test('markdown ladder uses break-even and recommends the shallowest viable discount', () => {
  const { inventory, orders } = fixture();
  const analysis = analyze({ inventory, orders });
  const rowA = analysis.markdownPlan.find((row) => row.sku === 'A');
  assert.ok(rowA);

  assert.equal(rowA.breakEvenDiscount?.toFixed(4), '0.6667');
  assert.equal(rowA.recommendedTier, 0.2);
  assert.equal(rowA.recommendedTierIndex, 0);
  assert.equal(rowA.clearsBelowCost, false);

  const first = rowA.tiers[0];
  assert.equal(first?.unitRevenue, 24);
  assert.equal(first?.grossProfitPerUnit, 14);
  assert.equal(first?.revenueIfCleared, 7200);
  assert.equal(first?.profitVsCostIfCleared, 4200);
  assert.equal(first?.unitsPerDayNeeded, 5); // 300 / 60
  assert.equal(first?.liftMultiple, null); // no sales to lift from

  // 300 units in 60 days = 5/day vs 0 today
  assert.equal(rowA.tiers[3]?.belowCost, false); // 15 > 10
});

test('markdown ladder flags SKUs that sell below cost at every tier', () => {
  const inventory = [inv({ sku: 'X', onHand: 100, unitCost: 9.9, price: 10 })];
  const analysis = analyze({ inventory, orders: [] });
  const row = analysis.markdownPlan[0];
  assert.ok(row);
  assert.equal(row.clearsBelowCost, true);
  assert.equal(row.recommendedTierIndex, 0);
  assert.equal(row.tiers[0]?.belowCost, true);
});

test('reorder plan computes point, quantity, capital and priority', () => {
  const { inventory, orders } = fixture();
  const analysis = analyze({ inventory, orders });

  const b = analysis.reorderPlan.find((row) => row.sku === 'B');
  assert.ok(b);
  assert.equal(b.reorderPoint, 132); // 3 * (30 + 14)
  assert.equal(b.targetStock, 270); // 3 * (30 + 60)
  assert.equal(b.reorderQty, 210);
  assert.equal(b.capitalNeeded, 2100);
  assert.equal(b.priority, 'order-now'); // 20 days cover vs 30 day lead time

  const c = analysis.reorderPlan.find((row) => row.sku === 'C');
  assert.equal(c?.priority, 'stockout');
  assert.equal(c?.reorderQty, 90);
  assert.equal(c?.capitalNeeded, 450);

  // Dead stock is never in the reorder plan.
  assert.equal(analysis.reorderPlan.some((row) => row.sku === 'A'), false);
  assert.equal(analysis.reorderPlan.some((row) => row.sku === 'E'), false);
});

test('reorderPriority thresholds', () => {
  assert.equal(reorderPriority(0, 10, 30, 14), 'stockout');
  assert.equal(reorderPriority(5, 10, 30, 14), 'urgent'); // <= 15
  assert.equal(reorderPriority(5, 30, 30, 14), 'order-now'); // <= 44
  assert.equal(reorderPriority(5, 60, 30, 14), 'watch');
  assert.equal(reorderPriority(5, null, 30, 14), 'watch');
});

test('bundle ideas pair dead stock with best sellers and cap by real sales', () => {
  const { inventory, orders } = fixture();
  const analysis = analyze({ inventory, orders });
  const top = analysis.bundles.find((idea) => idea.deadSku === 'A');
  assert.ok(top);

  // A (300 on hand) + E (450 sold) => 300 bundles at 15% off list
  assert.equal(top.partnerSku, 'E');
  assert.equal(top.bundleCapacity, 300);
  assert.equal(top.bundlePrice, 33.15);
  assert.equal(top.cashUnlockable, 7650); // 300 * 30 * 0.85
  assert.equal(top.sameCategory, true);

  // Bundles never pair a dead SKU with itself, and never exceed dead stock.
  for (const idea of analysis.bundles) {
    assert.notEqual(idea.deadSku, idea.partnerSku);
    assert.ok(idea.bundleCapacity <= idea.deadOnHand);
  }
});

test('cash plan nets recovery against reorder capital', () => {
  const { inventory, orders } = fixture();
  const analysis = analyze({ inventory, orders });

  assert.equal(analysis.plan.recoveryCeiling, 16_960); // A 7200 + D 4000 + E 5760
  assert.equal(analysis.plan.reorderCapital, 2550); // B 2100 + C 450
  assert.equal(analysis.plan.netCashPlan, 14_410);
  assert.equal(
    analysis.plan.netCashPlan,
    analysis.plan.recoveryCeiling - analysis.plan.reorderCapital,
  );
  // A is the only dead SKU, so it is the only one that can be bundled.
  assert.equal(analysis.plan.bundleSkuCount, 1);
  const naiveSum = analysis.bundles.reduce((sum, idea) => sum + idea.cashUnlockable, 0);
  assert.ok(analysis.plan.cashUnlockableFromBundles < naiveSum);
  assert.ok(analysis.insights.length >= 3);
});

test('custom window changes velocity, and reference date defaults to newest order', () => {
  const { inventory, orders } = fixture();
  const analysis = analyze({ inventory, orders, settings: { windowDays: 30 } });
  const b = analysis.skus.find((sku) => sku.sku === 'B');
  assert.equal(analysis.window.days, 30);
  assert.equal(b?.unitsSold, 90); // 3/day * 30 days
  assert.equal(b?.velocity, 3);
  assert.equal(analysis.window.end, '2026-11-06');
});

test('an explicit referenceDate wins over the newest order date', () => {
  const inventory = [inv({ sku: 'B', onHand: 90, unitCost: 10, price: 30 })];
  const orders = daily('B', 1);
  const analysis = analyze({
    inventory,
    orders,
    referenceDate: new Date('2026-10-06T00:00:00Z'),
  });
  assert.equal(analysis.window.end, '2026-10-06');
  // Only orders on or before the pinned date count: 2026-08-09 → 2026-10-06 = 59 days.
  assert.equal(analysis.skus[0]?.unitsSold, 59);
});

test('one order dated years in the future does not move the reference date', () => {
  const inventory = [inv({ sku: 'B', onHand: 90, unitCost: 10, price: 30 })];
  const orders: OrderRow[] = [
    ...daily('B', 2),
    { date: Date.now() + 400 * MS_PER_DAY, sku: 'B', units: 5, revenue: null, orderId: null },
    { date: Date.now() + 1500 * MS_PER_DAY, sku: 'B', units: 5, revenue: null, orderId: null },
  ];
  const analysis = analyze({ inventory, orders });
  assert.ok(
    Math.abs(Date.parse(analysis.window.end) - Date.now()) < 2 * MS_PER_DAY,
    `window should stay near today, got ${analysis.window.end}`,
  );
  assert.ok((analysis.skus[0]?.unitsSold ?? 0) > 0, 'real history should still count');
});

test('zero SKU matches are called out instead of silently reporting all dead', () => {
  const inventory = [inv({ sku: 'A', onHand: 50, unitCost: 5, price: 20 })];
  const orders: OrderRow[] = daily('SOMETHING-ELSE', 2);
  const analysis = analyze({ inventory, orders });

  assert.equal(analysis.dataQuality.matchedOrderSkuCount, 0);
  assert.equal(analysis.dataQuality.orderRows, orders.length);
  assert.ok(
    analysis.insights[0]?.includes('No order row matched a SKU'),
    `first insight should warn, got: ${analysis.insights[0]}`,
  );
});

test('inbound stock is subtracted from the reorder plan', () => {
  const make = (inbound: number) =>
    analyze({
      inventory: [inv({ sku: 'B', onHand: 10, inbound, unitCost: 10, price: 30 })],
      orders: daily('B', 3),
    });

  const without = make(0).reorderPlan[0];
  const with200 = make(200).reorderPlan[0];
  assert.ok(without && with200);
  // target = 3 * (30 + 60) = 270; minus on hand 10.
  assert.equal(without.reorderQty, 260);
  assert.equal(with200.reorderQty, 60);
  assert.equal(with200.inbound, 200);
  assert.equal(make(200).totals.unitsInbound, 200);
  assert.equal(make(200).totals.inboundCash, 2000);
  assert.ok(make(200).insights.some((line) => line.includes('already on order')));
});

test('returns are netted against sales instead of inflating them', () => {
  const orders: OrderRow[] = [
    ...daily('B', 2),
    { date: REF, sku: 'B', units: -30, revenue: -600, orderId: null },
  ];
  const analysis = analyze({
    inventory: [inv({ sku: 'B', onHand: 90, unitCost: 10, price: 30 })],
    orders,
  });
  assert.equal(analysis.skus[0]?.unitsSold, 150); // 180 - 30
  assert.equal(analysis.skus[0]?.unitsReturned, 30);
  assert.equal(analysis.totals.unitsReturned, 30);
  assert.ok(analysis.insights.some((line) => line.includes('returns')));
});

test('a cash budget defers rows that do not fit', () => {
  const inventory = [
    inv({ sku: 'B', onHand: 0, unitCost: 10, price: 30 }),
    inv({ sku: 'C', onHand: 0, unitCost: 10, price: 30 }),
    inv({ sku: 'D', onHand: 0, unitCost: 10, price: 30 }),
  ];
  const orders: OrderRow[] = [...daily('B', 2), ...daily('C', 2), ...daily('D', 2)];
  const analysis = analyze({
    inventory,
    orders,
    settings: { availableCash: 5000 },
  });

  const { plan, reorderPlan } = analysis;
  assert.equal(plan.availableCash, 5000);
  assert.ok(plan.reorderCapital <= 5000);
  assert.ok(plan.reorderCapitalUncapped > 5000);
  assert.ok(plan.deferredSkuCount > 0);
  assert.equal(
    reorderPlan.filter((row) => row.deferredForBudget).length,
    plan.deferredSkuCount,
  );
  assert.equal(
    plan.reorderCapital + reorderPlan
      .filter((row) => row.deferredForBudget)
      .reduce((sum, row) => sum + row.capitalNeeded, 0),
    plan.reorderCapitalUncapped,
  );
  assert.ok(analysis.insights.some((line) => line.includes('Cash budget')));
});

test('an empty inventory produces zeroes, not crashes', () => {
  const analysis = analyze({ inventory: [], orders: [] });
  assert.equal(analysis.totals.cashTied, 0);
  assert.equal(analysis.totals.sluggishCashShare, 0);
  assert.equal(analysis.markdownPlan.length, 0);
  assert.equal(analysis.reorderPlan.length, 0);
  assert.equal(analysis.bundles.length, 0);
  assert.equal(analysis.plan.netCashPlan, 0);
});

test('unitCostFallback fills missing unitCost before all math', () => {
  const inventory = [
    inv({ sku: 'HAS_COST', title: 'Has Cost', onHand: 10, unitCost: 5, price: 15 }),
    inv({ sku: 'NO_COST', title: 'No Cost', onHand: 20, unitCost: 0, price: 20 }),
    inv({ sku: 'NULL_COST', title: 'Null Cost', onHand: 30, unitCost: null, price: 25 }),
  ];
  const orders = [
    { date: REF, sku: 'HAS_COST', units: 2, revenue: 30, orderId: '1' },
    { date: REF, sku: 'NO_COST', units: 5, revenue: 100, orderId: '2' },
    { date: REF, sku: 'NULL_COST', units: 3, revenue: 75, orderId: '3' },
  ];
  const analysis = analyze({
    inventory,
    orders,
    settings: { unitCostFallback: 8 },
  });

  // NO_COST and NULL_COST should have unitCost = 8 applied
  const noCostSku = analysis.skus.find((s) => s.sku === 'NO_COST');
  const nullCostSku = analysis.skus.find((s) => s.sku === 'NULL_COST');
  const hasCostSku = analysis.skus.find((s) => s.sku === 'HAS_COST');

  assert.ok(noCostSku);
  assert.ok(nullCostSku);
  assert.ok(hasCostSku);

  // HAS_COST keeps its original 5
  assert.equal(hasCostSku.unitCost, 5);
  // NO_COST gets fallback 8
  assert.equal(noCostSku.unitCost, 8);
  // NULL_COST gets fallback 8
  assert.equal(nullCostSku.unitCost, 8);

  // cashTied for NO_COST = 20 * 8 = 160
  assert.equal(noCostSku.cashTied, 160);
  // cashTied for NULL_COST = 30 * 8 = 240
  assert.equal(nullCostSku.cashTied, 240);

  // dataQuality.unitCostFallbackApplied should be 2
  assert.equal(analysis.dataQuality.unitCostFallbackApplied, 2);
});

test('unitCostFallback does not apply when disabled (null)', () => {
  const inventory = [
    inv({ sku: 'NO_COST', title: 'No Cost', onHand: 20, unitCost: 0, price: 20 }),
  ];
  const orders = [
    { date: REF, sku: 'NO_COST', units: 5, revenue: 100, orderId: '1' },
  ];
  const analysis = analyze({
    inventory,
    orders,
    settings: { unitCostFallback: null },
  });

  const noCostSku = analysis.skus.find((s) => s.sku === 'NO_COST');
  assert.ok(noCostSku);
  // unitCost remains 0
  assert.equal(noCostSku.unitCost, 0);
  assert.equal(analysis.dataQuality.unitCostFallbackApplied, 0);
});

test('unitCostFallback applies to grossMargin, breakEvenDiscount, cashTied', () => {
  const inventory = [
    inv({ sku: 'NO_COST', title: 'No Cost', onHand: 100, unitCost: 0, price: 20, category: 'Test' }),
  ];
  const orders = [
    { date: REF, sku: 'NO_COST', units: 10, revenue: 200, orderId: '1' },
  ];
  const analysis = analyze({
    inventory,
    orders,
    settings: { unitCostFallback: 10 },
  });

  const sku = analysis.skus[0];
  // grossMarginPerUnit = price - unitCost = 20 - 10 = 10
  assert.equal(sku.grossMarginPerUnit, 10);
  // breakEvenDiscount = 1 - (unitCost/price) = 1 - (10/20) = 0.5
  assert.equal(sku.breakEvenDiscount, 0.5);
  // cashTied = onHand * unitCost = 100 * 10 = 1000
  assert.equal(sku.cashTied, 1000);
  // dataQuality shows fallback applied
  assert.equal(analysis.dataQuality.unitCostFallbackApplied, 1);
});
