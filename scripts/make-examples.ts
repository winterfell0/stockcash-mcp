/**
 * Regenerates the small example CSVs under examples/.
 *
 * They come from the same deterministic demo store, but only 12 SKUs and
 * order lines aggregated per SKU per week, so the files stay small enough to
 * read in a diff.
 *
 *   npm run examples
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { toCsv } from '../src/csv.js';
import { buildDemoDataset } from '../src/demo.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'examples');

const KEEP = [
  'KC-001',
  'KC-002',
  'KC-003',
  'KC-006',
  'KC-007',
  'HM-101',
  'HM-102',
  'HM-104',
  'FT-201',
  'FT-202',
  'FT-203',
  'PT-301',
];

const DAYS = 84;
const WEEK_MS = 7 * 86_400_000;

const demo = buildDemoDataset({ days: DAYS });
const cutoff = demo.referenceDate.getTime() - DAYS * 86_400_000;

const inventory = demo.inventory.filter((row) => KEEP.includes(row.sku));
const orders = demo.orders.filter(
  (order) => KEEP.includes(order.sku) && order.date >= cutoff,
);

type Bucket = { weekStart: number; sku: string; units: number; revenue: number };
const buckets = new Map<string, Bucket>();

for (const order of orders) {
  const weekStart = Math.floor(order.date / WEEK_MS) * WEEK_MS;
  const key = `${weekStart}:${order.sku}`;
  const bucket = buckets.get(key) ?? { weekStart, sku: order.sku, units: 0, revenue: 0 };
  bucket.units += order.units;
  bucket.revenue += order.revenue ?? 0;
  buckets.set(key, bucket);
}

const inventoryCsv = toCsv(
  ['sku', 'title', 'category', 'on_hand', 'inbound', 'unit_cost', 'price'],
  inventory.map((row) => [
    row.sku,
    row.title,
    row.category,
    row.onHand,
    row.inbound,
    row.unitCost,
    row.price,
  ]),
);

const ordersCsv = toCsv(
  ['order_date', 'sku', 'quantity', 'revenue'],
  [...buckets.values()]
    .sort((a, b) => a.weekStart - b.weekStart || a.sku.localeCompare(b.sku))
    .map((bucket) => [
      new Date(bucket.weekStart).toISOString().slice(0, 10),
      bucket.sku,
      bucket.units,
      Math.round(bucket.revenue * 100) / 100,
    ]),
);

await mkdir(outDir, { recursive: true });
await writeFile(join(outDir, 'sample-inventory.csv'), inventoryCsv, 'utf8');
await writeFile(join(outDir, 'sample-orders.csv'), ordersCsv, 'utf8');

console.log(`wrote ${inventory.length} inventory rows and ${buckets.size} order rows to ${outDir}`);
