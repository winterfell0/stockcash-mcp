import assert from 'node:assert/strict';
import { test } from 'node:test';

import { analyze } from '../src/core.js';
import { parseInventoryCsv, parseOrdersCsv } from '../src/csv.js';
import { buildDemoDataset } from '../src/demo.js';
import {
  formatBundles,
  downsideScenario,
  formatBriefReport,
  formatCashSummary,
  formatDeadStock,
  formatFullReport,
  formatJson,
  formatReorderPlan,
} from '../src/format.js';
import type { InventoryRow, OrderRow } from '../src/types.js';

const REF = Date.UTC(2026, 10, 6);

const inventory: InventoryRow[] = [
  { sku: 'DEAD-1', title: 'Dead Thing', onHand: 100, inbound: 0, unitCost: 10, price: 30, category: 'Kitchen', asin: '', leadTimeDays: null },
  { sku: 'FAST-1', title: 'Fast Thing', onHand: 10, inbound: 0, unitCost: 5, price: 20, category: 'Kitchen', asin: '', leadTimeDays: null },
];

const orders: OrderRow[] = Array.from({ length: 90 }, (_, i) => ({
  date: REF - (89 - i) * 86_400_000,
  sku: 'FAST-1',
  units: 2,
  revenue: 40,
  orderId: null,
}));

const analysis = analyze({ inventory, orders });

test('zero demand keeps cash bounded and cannot infer FBA age from sales', () => {
  const report = downsideScenario(analysis, 100);
  assert.doesNotMatch(report, /NaN|Infinity|271-day|net of fees/);
  assert.match(report, /\$1,050/);
  assert.match(report, /Reorder capital before budget cap .*\$0[^|]*\|/);
  for (const sku of analysis.skus) {
    assert.equal(sku.daysUntilAgedThreshold, null);
    assert.equal(sku.agedSurchargeMonthly, null);
  }
});

test('full report contains every section and real numbers', () => {
  const report = formatFullReport(analysis);

  for (const heading of [
    '# Inventory cash report',
    '## Recovery Receipt',
    '## The numbers',
    '## What the data says',
    '## Do this week',
    '## Dead, slow & overstocked',
    '## Markdown ladder',
    '## Reorder plan',
    '## Bundle ideas',
    '## Provenance',
    '## Assumptions',
  ]) {
    assert.ok(report.includes(heading), `missing heading: ${heading}`);
  }

  assert.ok(report.includes('$1,000'), 'dead cash should be $1,000');
  assert.ok(report.includes('DEAD-1'));
  assert.ok(report.includes('2026-'), 'report should show the window dates');
});

test('dead stock report focuses on stuck cash', () => {
  const report = formatDeadStock(analysis);
  assert.ok(report.includes('## Dead, slow & overstocked stock'));
  assert.ok(report.includes('DEAD-1'));
  assert.ok(report.includes('Break-even') || report.includes('break-even'));
});

test('reorder plan report shows capital and stockout dates', () => {
  const report = formatReorderPlan(analysis);
  assert.ok(report.includes('## Reorder plan'));
  assert.ok(report.includes('FAST-1'));
  assert.ok(report.includes('Total capital'));
  assert.ok(report.includes('2026-11-'));
});

test('bundle report pairs dead stock with a seller', () => {
  const report = formatBundles(analysis);
  assert.ok(report.includes('## Bundle ideas'));
  assert.ok(report.includes('DEAD-1'));
  assert.ok(report.includes('FAST-1'));
});

test('cash summary fits on one screen and states the net plan', () => {
  const report = formatCashSummary(analysis);
  assert.ok(report.includes('## Cash summary'));
  assert.ok(report.includes('Net cash plan'));
  assert.ok(!report.includes('## Markdown math'));
});

test('json format round-trips to the same totals', () => {
  const parsed = JSON.parse(formatJson(analysis)) as typeof analysis;
  assert.equal(parsed.totals.cashTied, analysis.totals.cashTied);
  assert.equal(parsed.skus.length, 2);
  assert.equal(parsed.plan.recoveryCeiling, analysis.plan.recoveryCeiling);
});

test('formatters survive an empty inventory without throwing', () => {
  const empty = analyze({ inventory: [], orders: [] });
  for (const render of [
    formatFullReport,
    formatDeadStock,
    formatReorderPlan,
    formatBundles,
    formatCashSummary,
  ]) {
    const text = render(empty);
    assert.ok(text.length > 0);
  }
});

test('demo dataset is deterministic and produces every status', () => {
  const a = buildDemoDataset();
  const b = buildDemoDataset();
  assert.equal(a.orders.length, b.orders.length);
  assert.equal(a.inventoryCsv, b.inventoryCsv);
  assert.equal(a.ordersCsv, b.ordersCsv);
  assert.equal(a.inventory.length, 32);
  assert.ok(a.orders.length > 500);

  const result = analyze({
    inventory: a.inventory,
    orders: a.orders,
    referenceDate: a.referenceDate,
  });

  const statuses = new Set(result.skus.map((sku) => sku.status));
  assert.ok(statuses.has('out'), 'expected an out-of-stock SKU');
  assert.ok(statuses.has('dead'), 'expected dead stock');
  assert.ok(statuses.has('slow'), 'expected slow stock');
  assert.ok(statuses.has('overstock'), 'expected overstocked stock');
  assert.ok(statuses.has('healthy'), 'expected healthy stock');
  assert.ok(result.totals.deadCash > 0, 'dead cash must be real money, not zero');
  assert.ok(result.trends.newlyDeadCount > 0, 'expected at least one SKU that just stopped');
  assert.ok(result.dataQuality.ordersWithoutInventory.length >= 2);
  assert.ok(result.totals.cashTied > 10_000);
  assert.ok(result.markdownPlan.length > 0);
  assert.ok(result.reorderPlan.length > 0);
  assert.ok(result.bundles.length > 0);
});

test('demo CSVs reparse into the same dataset', () => {
  const demo = buildDemoDataset();
  // The CSV path is what real users hit; parsing is exercised here end to end.
  const inventoryParse = parseInventoryCsv(demo.inventoryCsv);
  const ordersParse = parseOrdersCsv(demo.ordersCsv);
  assert.equal(inventoryParse.rows.length, demo.inventory.length);
  assert.equal(ordersParse.rows.length, demo.orders.length);
  for (const required of ['sku', 'onHand', 'unitCost', 'price']) {
    assert.ok(!inventoryParse.missing.includes(required), `demo inventory missing ${required}`);
  }
  for (const required of ['sku', 'units', 'date']) {
    assert.ok(!ordersParse.missing.includes(required), `demo orders missing ${required}`);
  }
});

test('full tool reports surface parsing issues so bad exports are not silent', () => {
  const inv = parseInventoryCsv(
    'sku,title,on_hand,inbound,unit_cost,price\nA,Mug,10,0,5,20\nA,Mug,5,0,7,25\nB,Lid,-2,0,,15\n',
  );
  const ords = parseOrdersCsv('date,sku,quantity,revenue\n2026-11-01,A,2,40\n2026-11-02,A,-1,-20\n');
  const withIssues = analyze({
    inventory: inv.rows,
    orders: ords.rows,
    issues: [...inv.issues, ...ords.issues],
  });
  assert.ok(withIssues.dataQuality.issues.length > 0);
  for (const render of [formatCashSummary, formatDeadStock, formatReorderPlan]) {
    const text = render(withIssues);
    assert.match(text, /## Data quality/);
    assert.match(text, /Parsing notes/);
  }
  const brief = formatBriefReport(withIssues);
  assert.match(brief, /⚠️ \d+ parsing note\(s\)/);
  assert.ok(brief.split('\n').length <= 12, `brief contract exceeded: ${brief.split('\n').length} lines`);
});
