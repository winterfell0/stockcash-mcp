import { hostedContext } from './hosted-context.js';
import type { InventoryRow, OrderRow, CsvIssue } from './types.js';

export type DatasetRecord = {
  id: string;
  token: string;
  owner_email: string | null;
  inventory: string;
  orders: string;
  created_at: string;
  expires_at: string;
};

export async function loadDataset(
  token: string,
  env: { SUPABASE_URL: string; SUPABASE_SERVICE_KEY: string }
): Promise<{
  inventory: InventoryRow[];
  orders: OrderRow[];
  issues: CsvIssue[];
  owner_email: string | null;
} | null> {
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_KEY must be set in environment');
  }

  const res = await fetch(`${SUPABASE_URL}/rest/v1/datasets?token=eq.${encodeURIComponent(token)}&select=*`, {
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      accept: 'application/json',
    },
  });

  if (!res.ok) {
    return null;
  }

  const rows = (await res.json()) as DatasetRecord[];
  if (rows.length === 0) {
    return null;
  }

  const row = rows[0]!;
  const caller = hostedContext();
  if (caller && row.owner_email !== null) {
    const email = caller.email?.trim().toLowerCase();
    if (!email || email !== row.owner_email?.trim().toLowerCase()) return null;
  }
  const now = new Date();
  const expires = new Date(row.expires_at);
  if (expires < now) {
    return null;
  }

  // Parse the stored CSV text
  const { parseInventoryCsv, parseOrdersCsv } = await import('./csv.js');
  const inventoryResult = parseInventoryCsv(row.inventory);
  const ordersResult = parseOrdersCsv(row.orders);

  return {
    inventory: inventoryResult.rows,
    orders: ordersResult.rows,
    issues: [...inventoryResult.issues, ...ordersResult.issues],
    owner_email: row.owner_email,
  };
}

export async function deleteDataset(
  token: string,
  env: { SUPABASE_URL: string; SUPABASE_SERVICE_KEY: string }
): Promise<boolean> {
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_KEY must be set in environment');
  }

  const res = await fetch(`${SUPABASE_URL}/rest/v1/datasets?token=eq.${token}`, {
    method: 'DELETE',
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      accept: 'application/json',
    },
  });

  return res.ok;
}

export async function purgeExpiredDatasets(
  env: { SUPABASE_URL: string; SUPABASE_SERVICE_KEY: string }
): Promise<number> {
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    return 0;
  }

  const nowIso = new Date().toISOString();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/datasets?expires_at=lt.${nowIso}`, {
    method: 'DELETE',
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      accept: 'application/json',
      prefer: 'return=representation',
    },
  });

  if (!res.ok) {
    return 0;
  }

  const deleted = await res.json();
  return Array.isArray(deleted) ? deleted.length : 0;
}