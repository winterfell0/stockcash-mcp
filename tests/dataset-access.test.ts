import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runWithHostedContext } from '../src/hosted-context.js';
import { loadDataset } from '../src/datasets.js';

test('hosted private exports require a matching account email', async (t) => {
  const row = { owner_email: 'owner@example.org', expires_at: '2099-01-01', inventory: 'sku,on_hand,unit_cost,price\nA,5,2,3', orders: 'date,sku,quantity\n2026-01-01,A,1' };
  t.mock.method(globalThis, 'fetch', async () => Response.json([row]));
  const read = (email: string | null) => runWithHostedContext({ userId: 'test', plan: 'free', features: ['reports'], maxSkus: 50, maxStores: 1, analysesRemaining: 5, email }, () => loadDataset('ds_test', { SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_KEY: 'mock' }));
  assert.equal(await read(null), null);
  assert.equal(await read('other@example.org'), null);
  assert.equal((await read('OWNER@example.org'))?.inventory[0]?.sku, 'A');
});
