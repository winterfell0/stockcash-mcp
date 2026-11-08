import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { analyze } from '../src/core.js';
import { MS_PER_DAY } from '../src/csv.js';
import {
  buildSnapshot,
  computeDiff,
  emptyDiff,
  latestSnapshot,
  saveSnapshot,
  snapshotCount,
} from '../src/history.js';
import {
  formatProfileList,
  formatProfileSaved,
  formatSnapshotSaved,
  formatWeeklyDigest,
} from '../src/format-history.js';
import {
  deleteStore,
  listStores,
  loadStore,
  normaliseStoreName,
  saveStore,
} from '../src/store.js';
import type { InventoryRow, OrderRow } from '../src/types.js';

const REF = Date.UTC(2026, 10, 6);

async function withTempHome<T>(fn: () => Promise<T>): Promise<T> {
  const home = await mkdtemp(join(tmpdir(), 'stockcash-test-'));
  const previous = process.env.STOCKCASH_HOME;
  process.env.STOCKCASH_HOME = home;
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env.STOCKCASH_HOME;
    else process.env.STOCKCASH_HOME = previous;
    await rm(home, { recursive: true, force: true });
  }
}

function inventory(sku: string, onHand: number): InventoryRow {
  return {
    sku,
    title: sku,
    onHand,
    inbound: 0,
    unitCost: 5,
    price: 20,
    category: '',
    asin: '',
    leadTimeDays: null,
  };
}

function daily(sku: string, units: number, days = 90): OrderRow[] {
  return Array.from({ length: days }, (_, i) => ({
    date: REF - i * MS_PER_DAY,
    sku,
    units,
    revenue: null,
    orderId: null,
  }));
}

/* -------------------------------------------------------------------------- */
/* Store profiles                                                             */
/* -------------------------------------------------------------------------- */

test('store profiles save, merge, list and delete', async () => {
  await withTempHome(async () => {
    const saved = await saveStore({
      name: 'Cedar & Clay',
      currency: 'usd',
      inventoryPath: '/tmp/inventory.csv',
      ordersPath: '/tmp/orders.csv',
      settings: { windowDays: 60, leadTimeDays: 21 },
      notes: 'first store',
    });

    assert.equal(saved.slug, 'cedar-clay');
    assert.equal(saved.currency, 'USD');
    assert.equal(saved.settings.windowDays, 60);

    const loaded = await loadStore('cedar-clay');
    assert.equal(loaded?.name, 'Cedar & Clay');
    assert.equal(loaded?.inventoryPath, '/tmp/inventory.csv');

    const updated = await saveStore({ name: 'cedar-clay', settings: { safetyDays: 7 } });
    assert.equal(updated.settings.windowDays, 60, 'existing settings survive a partial update');
    assert.equal(updated.settings.safetyDays, 7);
    assert.equal(updated.inventoryPath, '/tmp/inventory.csv');
    assert.equal(updated.currency, 'USD');
    assert.equal(updated.createdAt, saved.createdAt);

    const list = await listStores();
    assert.equal(list.length, 1);
    assert.equal(list[0]?.slug, 'cedar-clay');

    const removed = await deleteStore('cedar-clay', { purgeHistory: true });
    assert.equal(removed.removed, true);
    assert.deepEqual(await listStores(), []);
  });
});

test('store names cannot escape the stores directory', () => {
  assert.equal(normaliseStoreName('../../etc/passwd').slug, 'etc-passwd');
  assert.equal(normaliseStoreName('Cedar & Clay').slug, 'cedar-clay');
  assert.throws(() => normaliseStoreName('---'), /no letters or numbers/);
  assert.throws(() => normaliseStoreName('  '), /cannot be empty/);
});

test('loading an unknown profile explains how to create one', async () => {
  await withTempHome(async () => {
    await assert.rejects(() => loadStore('ghost'), /No store profile named "ghost"/);
  });
});

test('profile views render ids and paths', async () => {
  await withTempHome(async () => {
    const empty = formatProfileList([]);
    assert.ok(empty.includes('None yet'));

    const saved = await saveStore({
      name: 'cedar-clay',
      currency: 'USD',
      inventoryPath: '/data/inv.csv',
    });
    const view = formatProfileSaved(saved);
    assert.ok(view.includes('`cedar-clay`'));
    assert.ok(view.includes('/data/inv.csv'));
    assert.ok(view.includes('snapshot'));

    const list = formatProfileList(await listStores());
    assert.ok(list.includes('cedar-clay'));
    assert.ok(list.includes('USD'));
  });
});

/* -------------------------------------------------------------------------- */
/* Snapshots + diff                                                           */
/* -------------------------------------------------------------------------- */

test('snapshots persist and diff reports what changed', async () => {
  await withTempHome(async () => {
    const first = analyze({
      inventory: [inventory('A', 100), inventory('B', 10)],
      orders: [...daily('A', 1), ...daily('B', 3)],
    });
    const second = analyze({
      inventory: [inventory('A', 500), inventory('B', 10)],
      orders: daily('B', 3),
    });

    assert.equal(first.skus.find((sku) => sku.sku === 'A')?.status, 'healthy');
    assert.equal(second.skus.find((sku) => sku.sku === 'A')?.status, 'dead');

    const a = await saveSnapshot('cedar', first, new Date('2026-11-01T00:00:00Z'));
    assert.equal(a.previous, null);
    assert.ok(a.path.endsWith('.json'));

    const b = await saveSnapshot('cedar', second, new Date('2026-11-08T00:00:00Z'));
    assert.equal(b.previous?.takenAt, '2026-11-01T00:00:00.000Z');

    const diff = computeDiff(b.previous, b.snapshot);
    assert.equal(diff.previousAt, '2026-11-01T00:00:00.000Z');
    assert.equal(diff.daysBetween, 7);

    const cashTied = diff.metrics.find((metric) => metric.key === 'cashTied');
    assert.equal(cashTied?.before, 550); // 100*5 + 10*5
    assert.equal(cashTied?.after, 2550); // 500*5 + 10*5
    assert.equal(cashTied?.delta, 2000);

    const deadCash = diff.metrics.find((metric) => metric.key === 'deadCash');
    assert.equal(deadCash?.delta, 2500);

    assert.equal(diff.becameDead.length, 1);
    assert.equal(diff.becameDead[0]?.sku, 'A');

    assert.equal(await snapshotCount('cedar'), 2);
    const latest = await latestSnapshot('cedar');
    assert.equal(latest?.takenAt, '2026-11-08T00:00:00.000Z');

    const view = formatSnapshotSaved('Cedar', b.snapshot, diff, b.path);
    assert.ok(view.includes('# Snapshot saved — Cedar'));
    assert.ok(view.includes('What changed'));
    assert.ok(view.includes('became dead since the last run'));
  });
});

test('diff detects recoveries, new and removed SKUs, and movers', async () => {
  await withTempHome(async () => {
    const before = analyze({
      inventory: [inventory('DEAD', 300), inventory('OLD', 10), inventory('MOVER', 10)],
      orders: [...daily('OLD', 2), ...daily('MOVER', 1)],
    });
    const after = analyze({
      inventory: [inventory('DEAD', 100), inventory('MOVER', 10), inventory('FRESH', 5)],
      orders: [...daily('DEAD', 2), ...daily('MOVER', 4)],
    });

    const diff = computeDiff(
      buildSnapshot('s', before, new Date('2026-11-01T00:00:00Z')),
      buildSnapshot('s', after, new Date('2026-11-02T00:00:00Z')),
    );

    assert.ok(diff.recovered.some((change) => change.sku === 'DEAD'));
    assert.ok(diff.newSkus.some((change) => change.sku === 'FRESH'));
    assert.ok(diff.removedSkus.some((change) => change.sku === 'OLD'));
    assert.ok(diff.fasterMovers.some((mover) => mover.sku === 'MOVER'));
    assert.ok((diff.fasterMovers.find((mover) => mover.sku === 'MOVER')?.changePct ?? 0) > 2.5);
  });
});

test('empty diff is honest about having no baseline', () => {
  const diff = emptyDiff('EUR');
  assert.equal(diff.previousAt, null);
  assert.equal(diff.daysBetween, null);
  assert.equal(diff.metrics.length, 0);
  assert.equal(diff.currency, 'EUR');
});

/* -------------------------------------------------------------------------- */
/* Digest                                                                     */
/* -------------------------------------------------------------------------- */

test('digest shows a baseline on the first run and a diff afterwards', async () => {
  await withTempHome(async () => {
    const first = analyze({
      inventory: [inventory('A', 100), inventory('B', 10)],
      orders: [...daily('A', 1), ...daily('B', 3)],
    });
    const baseline = formatWeeklyDigest(first, emptyDiff('USD'), 'Cedar & Clay');
    assert.ok(baseline.includes('# Weekly digest — Cedar & Clay'));
    assert.ok(baseline.includes('First run'));
    assert.ok(baseline.includes("This week's moves"));
    assert.ok(baseline.includes('Net cash plan'));

    const second = analyze({
      inventory: [inventory('A', 500), inventory('B', 10)],
      orders: daily('B', 3),
    });
    const a = await saveSnapshot('cedar', first, new Date('2026-11-01T00:00:00Z'));
    const b = await saveSnapshot('cedar', second, new Date('2026-11-08T00:00:00Z'));
    const digest = formatWeeklyDigest(second, computeDiff(b.previous, b.snapshot), 'Cedar & Clay');

    assert.ok(digest.includes('Since the last run (7 day(s) ago)'));
    assert.ok(digest.includes('Just stopped selling'));
    assert.ok(digest.includes('**A**'));
    assert.ok(!digest.includes('First run'));
    assert.equal(a.previous, null);
  });
});
