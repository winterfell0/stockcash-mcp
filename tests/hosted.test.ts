import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { runWithHostedContext } from '../src/hosted-context.js';
import type { HostedContext } from '../src/hosted-context.js';
import { listStores, saveStore, stockcashHome } from '../src/store.js';
import { saveSnapshot, latestSnapshot } from '../src/history.js';
import { analyze } from '../src/core.js';
import type { InventoryRow, OrderRow } from '../src/types.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

function context(userId: string): HostedContext {
  return {
    userId,
    plan: 'pro',
    features: ['reports', 'trend', 'snapshot', 'digest', 'portfolio', 'json'],
    maxSkus: null,
    maxStores: null,
    analysesRemaining: 100,
    email: null,
  };
}

async function withHome<T>(fn: () => Promise<T>): Promise<T> {
  const home = await mkdtemp(join(tmpdir(), 'stockcash-hosted-'));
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

function dataset(): { inventory: InventoryRow[]; orders: OrderRow[] } {
  return {
    inventory: [
      {
        sku: 'A',
        title: 'Alpha',
        onHand: 100,
        inbound: 0,
        unitCost: 5,
        price: 20,
        category: '',
        asin: '',
        leadTimeDays: null,
      },
    ],
    orders: [],
  };
}

test('hosted users get separate store and snapshot directories', async () => {
  await withHome(async () => {
    await runWithHostedContext(context(USER_A), async () => {
      assert.ok(stockcashHome().endsWith(join('users', USER_A)));
      await saveStore({ name: 'a-store', inventoryPath: '/a.csv', ordersPath: '/a-orders.csv' });
      const analysis = analyze(dataset());
      await saveSnapshot('a-store', analysis, new Date('2026-11-01T00:00:00Z'));
      assert.equal((await listStores()).length, 1);
    });

    await runWithHostedContext(context(USER_B), async () => {
      assert.equal((await listStores()).length, 0, 'B must not see A stores');
      assert.equal(await latestSnapshot('a-store'), null, 'B must not see A snapshots');
      await saveStore({ name: 'b-store', inventoryPath: '/b.csv', ordersPath: '/b-orders.csv' });
      assert.deepEqual((await listStores()).map((store) => store.slug), ['b-store']);
    });

    await runWithHostedContext(context(USER_A), async () => {
      assert.deepEqual((await listStores()).map((store) => store.slug), ['a-store']);
      assert.equal((await latestSnapshot('a-store'))?.takenAt, '2026-11-01T00:00:00.000Z');
    });
  });
});

test('hosted storage refuses a malformed user id instead of escaping the base path', async () => {
  await withHome(async () => {
    await runWithHostedContext(context('../../etc/passwd'), async () => {
      assert.throws(() => stockcashHome(), /malformed|storage path/i);
    });
  });
});

test('local mode keeps using the flat directory', async () => {
  await withHome(async () => {
    assert.ok(!stockcashHome().includes(join('users')));
  });
});
