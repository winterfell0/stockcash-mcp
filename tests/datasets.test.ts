import { test, describe, before, after, mock } from 'node:test';
import assert from 'node:assert';
import { loadDataset, deleteDataset, purgeExpiredDatasets } from '../src/datasets.js';

// Save/restore global fetch
const originalFetch = globalThis.fetch;

describe('datasets.ts', () => {
  before(() => {
    globalThis.fetch = async (...args) => {
      const url = args[0]?.toString() || '';
      if (url.includes('/rest/v1/datasets')) {
        if (url.includes('method=DELETE') || (args[1] && args[1].method === 'DELETE')) {
          return new Response(JSON.stringify([{ id: 'test-id', token: 'ds_test', owner_email: null, inventory: 'sku,title,on_hand,unit_cost,price\nTEST,Test,10,5,20', orders: 'sku,date,units\nTEST,2024-01-01,5', created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 86400000).toISOString() }]), { ok: true, status: 200 });
        }
        if (url.includes('expires_at=lt.')) {
          return new Response(JSON.stringify([]), { ok: true, status: 200 });
        }
        // Check for token
        if (url.includes('token=eq.ds_valid')) {
          return new Response(JSON.stringify([{ id: 'test-uuid-1234', token: 'ds_valid', owner_email: 'user@example.com', inventory: 'sku,title,on_hand,unit_cost,price\nTEST,Test,10,5,20', orders: 'sku,date,units\nTEST,2024-01-01,5', created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 86400000).toISOString() }]), { ok: true, status: 200 });
        }
        if (url.includes('token=eq.ds_expired')) {
          return new Response(JSON.stringify([{ id: 'test-uuid-1234', token: 'ds_expired', owner_email: 'user@example.com', inventory: 'sku,title,on_hand,unit_cost,price\nTEST,Test,10,5,20', orders: 'sku,date,units\nTEST,2024-01-01,5', created_at: new Date().toISOString(), expires_at: new Date(Date.now() - 86400000).toISOString() }]), { ok: true, status: 200 });
        }
        if (url.includes('token=eq.ds_missing')) {
          return new Response(JSON.stringify([]), { ok: true, status: 200 });
        }
        return new Response(JSON.stringify([]), { ok: true, status: 200 });
      }
      return new Response('', { status: 404 });
    };
  });

  after(() => {
    globalThis.fetch = originalFetch;
  });

  test('loadDataset throws when env vars missing', async () => {
    await assert.rejects(
      loadDataset('ds_test', { SUPABASE_URL: '', SUPABASE_SERVICE_KEY: '' }),
      /SUPABASE_URL and SUPABASE_SERVICE_KEY must be set/
    );
  });

  test('loadDataset returns null when dataset not found', async () => {
    const result = await loadDataset('ds_missing', { SUPABASE_URL: 'https://test.supabase.co', SUPABASE_SERVICE_KEY: 'key' });
    assert.strictEqual(result, null);
  });

  test('loadDataset returns null when dataset expired', async () => {
    const result = await loadDataset('ds_expired', { SUPABASE_URL: 'https://test.supabase.co', SUPABASE_SERVICE_KEY: 'key' });
    assert.strictEqual(result, null);
  });

  test('loadDataset returns parsed data for valid dataset', async () => {
    const result = await loadDataset('ds_valid', { SUPABASE_URL: 'https://test.supabase.co', SUPABASE_SERVICE_KEY: 'key' });
    assert.ok(result);
    assert.strictEqual(result?.owner_email, 'user@example.com');
    assert.ok(Array.isArray(result?.inventory));
    assert.ok(Array.isArray(result?.orders));
    assert.strictEqual(result?.inventory.length, 1);
    assert.strictEqual(result?.orders.length, 1);
    assert.strictEqual(result?.inventory[0].sku, 'TEST');
    assert.strictEqual(result?.inventory[0].unitCost, 5);
  });

  test('deleteDataset returns true on success', async () => {
    const result = await deleteDataset('ds_test', { SUPABASE_URL: 'https://test.supabase.co', SUPABASE_SERVICE_KEY: 'key' });
    assert.strictEqual(result, true);
  });

  test('purgeExpiredDatasets returns count', async () => {
    const count = await purgeExpiredDatasets({ SUPABASE_URL: 'https://test.supabase.co', SUPABASE_SERVICE_KEY: 'key' });
    assert.ok(typeof count === 'number');
  });

  test('loadDataset throws when env missing (partial)', async () => {
    await assert.rejects(
      loadDataset('ds_test', { SUPABASE_URL: 'https://test.supabase.co', SUPABASE_SERVICE_KEY: '' }),
      /SUPABASE_URL and SUPABASE_SERVICE_KEY must be set/
    );
  });
});