import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { MS_PER_DAY } from './csv.js';
import { round2 } from './money.js';
import { normaliseStoreName, snapshotsDir } from './store.js';
import { hostedContext } from './hosted-context.js';
import type {
  Analysis,
  CashPlan,
  SkuStatus,
  Trend,
  TrendSummary,
  Totals,
} from './types.js';

/* -------------------------------------------------------------------------- */
/* Hosted snapshot storage (Cloudflare KV)                                    */
/*                                                                            */
/* Workers have no filesystem, so hosted accounts persist weekly-digest       */
/* snapshots in a KV namespace the worker entrypoint stashes on globalThis.   */
/* Keyed `snap:<userId>:<slug>:<takenAt>` (+ `:latest`), userId already       */
/* validated as a UUID, so two customers can never read each other's data.    */
/* -------------------------------------------------------------------------- */

type SnapKV = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  list?(options: { prefix: string }): Promise<{ keys: Array<{ name: string }> }>;
};

function hostedSnapshotsKV(): SnapKV | null {
  const kv = (globalThis as Record<string, unknown>).__STOCKCASH_SNAPSHOTS_KV;
  if (!kv || typeof (kv as SnapKV).get !== 'function' || typeof (kv as SnapKV).put !== 'function') {
    return null;
  }
  return kv as SnapKV;
}

function hostedUserKey(): string | null {
  const hosted = hostedContext();
  if (!hosted) return null;
  const id = hosted.userId;
  if (!/^[0-9a-fA-F-]{36}$/.test(id)) return null;
  return id;
}

/* -------------------------------------------------------------------------- */
/* Snapshot shape                                                             */
/* -------------------------------------------------------------------------- */

export type SnapshotSku = {
  sku: string;
  title: string;
  status: SkuStatus;
  trend: Trend;
  onHand: number;
  inbound: number;
  cashTied: number;
  velocity: number;
  daysOfCover: number | null;
  price: number;
  unitCost: number;
  unitsSold: number;
  unitsReturned: number;
  newlyDead: boolean;
};

export type Snapshot = {
  version: 1;
  store: string;
  takenAt: string;
  window: { start: string; end: string; days: number };
  currency: string;
  totals: Totals;
  plan: CashPlan;
  trends: TrendSummary;
  skus: SnapshotSku[];
};

export function buildSnapshot(store: string, analysis: Analysis, takenAt = new Date()): Snapshot {
  return {
    version: 1,
    store,
    takenAt: takenAt.toISOString(),
    window: analysis.window,
    currency: analysis.currency,
    totals: analysis.totals,
    plan: analysis.plan,
    trends: analysis.trends,
    skus: analysis.skus.map((sku) => ({
      sku: sku.sku,
      title: sku.title,
      status: sku.status,
      trend: sku.trend,
      onHand: sku.onHand,
      inbound: sku.inbound,
      cashTied: sku.cashTied,
      velocity: round2(sku.velocity * 1000) / 1000,
      daysOfCover: sku.daysOfCover === null ? null : round2(sku.daysOfCover),
      price: sku.price,
      unitCost: sku.unitCost,
      unitsSold: sku.unitsSold,
      unitsReturned: sku.unitsReturned,
      newlyDead: sku.newlyDead,
    })),
  };
}

/* -------------------------------------------------------------------------- */
/* Persistence                                                                */
/* -------------------------------------------------------------------------- */

function fileName(takenAt: string): string {
  return `${takenAt.replace(/[:.]/g, '-')}.json`;
}

export async function saveSnapshot(
  store: string,
  analysis: Analysis,
  takenAt = new Date(),
): Promise<{ snapshot: Snapshot; path: string; previous: Snapshot | null }> {
  const { slug } = normaliseStoreName(store);
  const previous = await latestSnapshot(slug);
  const snapshot = buildSnapshot(slug, analysis, takenAt);

  const kv = hostedSnapshotsKV();
  const userKey = hostedUserKey();
  if (kv && userKey) {
    const body = JSON.stringify(snapshot, null, 2);
    const base = `snap:${userKey}:${slug}`;
    await kv.put(`${base}:${snapshot.takenAt}`, body);
    await kv.put(`${base}:latest`, body);
    return { snapshot, path: `kv:${base}:${snapshot.takenAt}`, previous };
  }

  const dir = snapshotsDir(slug);
  await mkdir(dir, { recursive: true });
  const path = join(dir, fileName(snapshot.takenAt));
  await writeFile(path, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  return { snapshot, path, previous };
}

export async function latestSnapshot(store: string): Promise<Snapshot | null> {
  const { slug } = normaliseStoreName(store);

  const kv = hostedSnapshotsKV();
  const userKey = hostedUserKey();
  if (kv && userKey) {
    let raw: string | null = null;
    try {
      raw = await kv.get(`snap:${userKey}:${slug}:latest`);
    } catch {
      return null;
    }
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Snapshot;
    } catch {
      return null;
    }
  }

  const dir = snapshotsDir(slug);
  let files: string[];
  try {
    files = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }

  const candidates = files.filter((file) => file.endsWith('.json')).sort();
  const newest = candidates[candidates.length - 1];
  if (!newest) return null;

  try {
    return JSON.parse(await readFile(join(dir, newest), 'utf8')) as Snapshot;
  } catch {
    return null;
  }
}

export async function snapshotCount(store: string): Promise<number> {
  const { slug } = normaliseStoreName(store);
  try {
    const files = await readdir(snapshotsDir(slug));
    return files.filter((file) => file.endsWith('.json')).length;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* Diff                                                                       */
/* -------------------------------------------------------------------------- */

export type MetricDelta = {
  key: string;
  label: string;
  before: number;
  after: number;
  delta: number;
  kind: 'money' | 'number' | 'percent';
};

export type SkuChange = {
  sku: string;
  title: string;
  before: SkuStatus | 'new';
  after: SkuStatus | 'gone';
  cashTied: number;
  note: string;
};

export type VelocityChange = {
  sku: string;
  title: string;
  before: number;
  after: number;
  changePct: number;
};

export type SnapshotDiff = {
  previousAt: string | null;
  daysBetween: number | null;
  currency: string;
  metrics: MetricDelta[];
  becameDead: SkuChange[];
  recovered: SkuChange[];
  newSkus: SkuChange[];
  removedSkus: SkuChange[];
  fasterMovers: VelocityChange[];
  slowerMovers: VelocityChange[];
};

const EMPTY_DIFF: SnapshotDiff = {
  previousAt: null,
  daysBetween: null,
  currency: 'USD',
  metrics: [],
  becameDead: [],
  recovered: [],
  newSkus: [],
  removedSkus: [],
  fasterMovers: [],
  slowerMovers: [],
};

export function emptyDiff(currency = 'USD'): SnapshotDiff {
  return { ...EMPTY_DIFF, currency };
}

export function computeDiff(previous: Snapshot | null, current: Snapshot): SnapshotDiff {
  if (!previous) return emptyDiff(current.currency);

  const daysBetween = Math.max(
    0,
    Math.round((Date.parse(current.takenAt) - Date.parse(previous.takenAt)) / MS_PER_DAY),
  );

  const money = (key: string, label: string, before: number, after: number): MetricDelta => ({
    key,
    label,
    before,
    after,
    delta: round2(after - before),
    kind: 'money',
  });
  const count = (key: string, label: string, before: number, after: number): MetricDelta => ({
    key,
    label,
    before,
    after,
    delta: after - before,
    kind: 'number',
  });

  const metrics: MetricDelta[] = [
    money('cashTied', 'Cash tied in inventory', previous.totals.cashTied, current.totals.cashTied),
    money('inboundCash', 'Cash committed to inbound', previous.totals.inboundCash, current.totals.inboundCash),
    count('unitsReturned', 'Units returned', previous.totals.unitsReturned, current.totals.unitsReturned),
    money('deadCash', 'Cash in dead stock (no sales)', previous.totals.deadCash, current.totals.deadCash),
    money('slowCash', 'Cash in slow stock', previous.totals.slowCash, current.totals.slowCash),
    money('overstockCash', 'Cash in overstock (still selling)', previous.totals.overstockCash, current.totals.overstockCash),
    money('sluggishCash', 'Dead + slow + overstock cash', previous.totals.sluggishCash, current.totals.sluggishCash),
    count('deadSkuCount', 'Dead SKUs', previous.totals.deadSkuCount, current.totals.deadSkuCount),
    count('overstockSkuCount', 'Overstocked SKUs', previous.totals.overstockSkuCount, current.totals.overstockSkuCount),
    count('outOfStockSkuCount', 'Out of stock', previous.totals.outOfStockSkuCount, current.totals.outOfStockSkuCount),
    money('recoveryCeiling', 'Cash in if sluggish clears', previous.plan.recoveryCeiling, current.plan.recoveryCeiling),
    money('reorderCapital', 'Reorder capital needed', previous.plan.reorderCapital, current.plan.reorderCapital),
    count('newlyDead', 'SKUs that just stopped selling', previous.trends.newlyDeadCount, current.trends.newlyDeadCount),
  ];

  const beforeBySku = new Map(previous.skus.map((sku) => [sku.sku, sku]));
  const afterBySku = new Map(current.skus.map((sku) => [sku.sku, sku]));

  const becameDead: SkuChange[] = [];
  const recovered: SkuChange[] = [];
  const newSkus: SkuChange[] = [];
  const removedSkus: SkuChange[] = [];
  const fasterMovers: VelocityChange[] = [];
  const slowerMovers: VelocityChange[] = [];

  for (const after of current.skus) {
    const before = beforeBySku.get(after.sku);
    if (!before) {
      newSkus.push({
        sku: after.sku,
        title: after.title,
        before: 'new',
        after: after.status,
        cashTied: after.cashTied,
        note: 'appeared in the inventory export',
      });
      continue;
    }

    if (before.status !== 'dead' && after.status === 'dead') {
      becameDead.push({
        sku: after.sku,
        title: after.title,
        before: before.status,
        after: after.status,
        cashTied: after.cashTied,
        note: after.newlyDead ? 'stopped selling inside the window' : 'crossed the dead threshold',
      });
    }

    if (before.status === 'dead' && after.status !== 'dead' && after.status !== 'out') {
      recovered.push({
        sku: after.sku,
        title: after.title,
        before: before.status,
        after: after.status,
        cashTied: after.cashTied,
        note: after.status === 'overstock' ? 'selling again but overstocked' : 'selling again',
      });
    }

    if (before.velocity > 0.02) {
      const changePct = (after.velocity - before.velocity) / before.velocity;
      if (Math.abs(changePct) >= 0.25) {
        const entry = {
          sku: after.sku,
          title: after.title,
          before: before.velocity,
          after: after.velocity,
          changePct: round2(changePct),
        };
        if (changePct > 0) fasterMovers.push(entry);
        else slowerMovers.push(entry);
      }
    }
  }

  for (const before of previous.skus) {
    if (!afterBySku.has(before.sku)) {
      removedSkus.push({
        sku: before.sku,
        title: before.title,
        before: before.status,
        after: 'gone',
        cashTied: 0,
        note: 'no longer in the inventory export',
      });
    }
  }

  fasterMovers.sort((a, b) => b.changePct - a.changePct);
  slowerMovers.sort((a, b) => a.changePct - b.changePct);
  becameDead.sort((a, b) => b.cashTied - a.cashTied);
  recovered.sort((a, b) => b.cashTied - a.cashTied);

  return {
    previousAt: previous.takenAt,
    daysBetween,
    currency: current.currency,
    metrics,
    becameDead,
    recovered,
    newSkus,
    removedSkus,
    fasterMovers: fasterMovers.slice(0, 5),
    slowerMovers: slowerMovers.slice(0, 5),
  };
}
