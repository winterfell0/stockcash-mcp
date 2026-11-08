import assert from 'node:assert/strict';
import { test } from 'node:test';

import { analyze, resolveSettings } from '../src/core.js';
import { MS_PER_DAY, parseDate, parseNumber, toCsv, parseInventoryCsv, parseOrdersCsv } from '../src/csv.js';
import { formatCashSummary, formatFullReport, formatJson } from '../src/format.js';
import { formatTrendReport } from '../src/format-history.js';
import type { InventoryRow, OrderRow } from '../src/types.js';

/** mulberry32: tiny deterministic PRNG so failures reproduce. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function randomDataset(seed: number): { inventory: InventoryRow[]; orders: OrderRow[] } {
  const next = rng(seed);
  const pick = <T>(items: T[]): T => items[Math.floor(next() * items.length)] as T;
  const ref = Date.UTC(2026, 10, 6);
  const skuCount = 1 + Math.floor(next() * 40);
  const inventory: InventoryRow[] = [];
  const orders: OrderRow[] = [];

  for (let i = 0; i < skuCount; i += 1) {
    const sku = `SKU-${i}`;
    inventory.push({
      sku,
      title: `Item ${i}`,
      onHand: Math.floor(next() * 1000),
      inbound: Math.floor(next() * 200),
      unitCost: Math.round(next() * 10000) / 100,
      price: Math.round(next() * 20000) / 100,
      category: pick(['Kitchen', 'Home', '']),
      asin: '',
      leadTimeDays: next() < 0.3 ? Math.floor(next() * 90) : null,
    });

    const orderCount = Math.floor(next() * 60);
    for (let j = 0; j < orderCount; j += 1) {
      const units = next() < 0.08 ? -1 * (1 + Math.floor(next() * 5)) : 1 + Math.floor(next() * 8);
      orders.push({
        date: ref - Math.floor(next() * 300) * MS_PER_DAY,
        sku: next() < 0.05 ? `ORPHAN-${i}` : sku,
        units,
        revenue: next() < 0.5 ? units * 10 : null,
        orderId: next() < 0.5 ? `O-${i}-${j}` : null,
      });
    }
  }

  return { inventory, orders };
}

function assertFinite(value: unknown, path: string): void {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${path} is not finite: ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertFinite(entry, `${path}[${index}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) assertFinite(entry, `${path}.${key}`);
  }
}

test('invariants hold across 50 random stores', () => {
  for (let seed = 1; seed <= 50; seed += 1) {
    const { inventory, orders } = randomDataset(seed);
    const settings = {
      windowDays: 1 + Math.floor(rng(seed * 7)() * 180),
      deadDays: 1 + Math.floor(rng(seed * 11)() * 400),
      slowDays: 1 + Math.floor(rng(seed * 13)() * 300),
      lowDays: Math.floor(rng(seed * 17)() * 90),
      availableCash: rng(seed * 19)() < 0.5 ? Math.floor(rng(seed * 23)() * 50000) : null,
    };

    const analysis = analyze({ inventory, orders, settings });

    assert.equal(analysis.window.days, analysis.settings.windowDays);
    assert.ok(analysis.settings.lowDays <= analysis.settings.slowDays);
    assert.ok(analysis.settings.slowDays <= analysis.settings.deadDays);

    const sum = (pick: (row: (typeof analysis.skus)[number]) => number) =>
      analysis.skus.reduce((total, row) => total + pick(row), 0);

    assert.equal(analysis.totals.skuCount, inventory.length);
    assert.ok(Math.abs(analysis.totals.cashTied - sum((row) => row.cashTied)) < 0.01);
    assert.ok(Math.abs(analysis.totals.unitsInbound - sum((row) => row.inbound)) < 0.01);
    assert.ok(
      Math.abs(
        analysis.totals.sluggishCash -
          (analysis.totals.deadCash + analysis.totals.slowCash + analysis.totals.overstockCash),
      ) < 0.01,
    );
    assert.ok(
      Math.abs(
        analysis.plan.netCashPlan -
          (analysis.plan.recoveryCeiling - analysis.plan.reorderCapital),
      ) < 0.01,
    );

    const plannedCapital = analysis.reorderPlan
      .filter((row) => !row.deferredForBudget)
      .reduce((total, row) => total + row.capitalNeeded, 0);
    assert.ok(Math.abs(analysis.plan.reorderCapital - plannedCapital) < 0.01);
    assert.ok(analysis.plan.reorderCapital <= analysis.plan.reorderCapitalUncapped + 0.01);
    if (analysis.plan.availableCash !== null) {
      assert.ok(analysis.plan.reorderCapital <= analysis.plan.availableCash + 0.01);
    }

    for (const sku of analysis.skus) {
      assert.ok(!Number.isNaN(sku.velocity));
      assert.ok(sku.velocity >= 0);
      assert.ok(sku.unitsSold >= 0);
      assert.ok(sku.unitsReturned >= 0);
      assert.ok(sku.availableUnits >= sku.onHand);
      assert.ok(['out', 'low', 'healthy', 'slow', 'overstock', 'dead'].includes(sku.status));
    }

    assertFinite(analysis, `analysis(seed=${seed})`);
    assert.doesNotThrow(() => formatJson(analysis));
    assertFinite(JSON.parse(formatJson(analysis)), `json(seed=${seed})`);
    assert.doesNotThrow(() => formatFullReport(analysis));
    assert.doesNotThrow(() => formatCashSummary(analysis));
    assert.doesNotThrow(() => formatTrendReport(analysis));
  }
});

test('parsers survive hostile values without throwing', () => {
  const values = [
    '', ' ', '-', '--', '1.2.3', '1e999', 'NaN', 'Infinity', '-Infinity',
    '$', '()', '(1,234.56)', '1 234,56', '1,23,4', '0x10', '1,234,567.89',
    '2026-02-31', '2026-13-01', '0000-00-00', '9999-99-99', '31/31/2026',
    '2026-11-06T25:61:61', '2026-11-06 garbage', '\u0000', '🎉', '1,000,000',
  ];
  for (const value of values) {
    const number = parseNumber(value);
    assert.ok(number === null || Number.isFinite(number), `parseNumber(${value}) => ${number}`);
    const date = parseDate(value);
    assert.ok(date === null || Number.isFinite(date), `parseDate(${value}) => ${date}`);
  }

  const csv = toCsv(
    ['sku', 'on_hand', 'inbound', 'unit_cost', 'price', 'title'],
    [
      ['A', 'abc', 'nope', '-5', '0', ''],
      ['', '1', '2', '3', '4', 'no sku'],
      ['A', '5', '5', '2', '10', 'dup'],
      ['B', '1e999', 'Infinity', 'NaN', '🎉', 'weird'],
    ],
  );
  const inventory = parseInventoryCsv(csv);
  assert.ok(inventory.rows.every((row) => Number.isFinite(row.onHand)));
  assert.ok(inventory.rows.every((row) => Number.isFinite(row.inbound)));
  assert.ok(inventory.rows.every((row) => Number.isFinite(row.unitCost)));
  assert.ok(inventory.rows.every((row) => Number.isFinite(row.price)));

  const orders = parseOrdersCsv(
    toCsv(
      ['order_date', 'sku', 'quantity', 'revenue'],
      [
        ['not-a-date', 'A', '2', '20'],
        ['2026-11-01', 'A', 'abc', 'x'],
        ['2026-11-01', 'A', '-3', '-30'],
        ['2026-11-02', 'A', '2', '20'],
      ],
    ),
  );
  assert.ok(orders.rows.every((row) => Number.isFinite(row.units) && row.units !== 0));
  assert.ok(orders.rows.every((row) => Number.isFinite(row.date)));
});

test('resolveSettings is total for garbage input', () => {
  const cases: Array<Record<string, unknown>> = [
    {},
    { windowDays: Number.NaN },
    { deadDays: Number.POSITIVE_INFINITY },
    { slowDays: -10, lowDays: -20 },
    { markdownTiers: [] },
    { markdownTiers: [Number.NaN, 0, 1, 2] },
    { availableCash: Number.NaN },
    { availableCash: -100 },
    { bundleDiscount: -5 },
    { topN: 0 },
  ];
  for (const input of cases) {
    const settings = resolveSettings(input as never);
    assertFinite(settings, JSON.stringify(input));
    assert.ok(settings.lowDays <= settings.slowDays);
    assert.ok(settings.slowDays <= settings.deadDays);
    assert.ok(settings.windowDays >= 1);
    assert.ok(settings.markdownTiers.length > 0);
    assert.ok(settings.availableCash === null || settings.availableCash >= 0);
  }
});
