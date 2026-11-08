import { toCsv } from './csv.js';
import type { InventoryRow, OrderRow } from './types.js';

/**
 * Deterministic demo store: a small Amazon/Shopify-style home & fitness
 * catalogue with 32 SKUs and 120 days of orders. Same seed => same numbers,
 * so screenshots and tests never drift.
 */
export const DEMO_REFERENCE_DATE = new Date('2026-11-06T00:00:00Z');

type DemoCatalogEntry = {
  sku: string;
  title: string;
  category: string;
  price: number;
  unitCost: number;
  onHand: number;
  /** Average units per day at the reference date. */
  velocity: number;
  /** Units already ordered from the supplier but not yet received. */
  inbound?: number;
  /** Optional decay: units scale down to this multiplier by the last day. */
  decayTo?: number;
  /**
   * Stop generating orders this many days before the reference date, so the SKU
   * has genuinely zero sales inside the window (true dead stock) but a real
   * last-sale date in the file.
   */
  stoppedDaysAgo?: number;
};

export const DEMO_CATALOG: DemoCatalogEntry[] = [
  { sku: 'KC-001', title: 'Pour Over Coffee Kettle 1L', category: 'Kitchen', price: 42.99, unitCost: 17.2, onHand: 210, velocity: 3.4 },
  { sku: 'KC-002', title: 'Ceramic Mug 12oz — Matte', category: 'Kitchen', price: 18.5, unitCost: 6.1, onHand: 120, velocity: 5.2 },
  { sku: 'KC-003', title: 'Bamboo Cutting Board Set', category: 'Kitchen', price: 34, unitCost: 12, onHand: 480, velocity: 1.8 },
  { sku: 'KC-004', title: 'Silicone Spatula Set (5pc)', category: 'Kitchen', price: 22, unitCost: 7.4, onHand: 95, velocity: 2.1 },
  { sku: 'KC-005', title: 'Cast Iron Skillet 10 inch', category: 'Kitchen', price: 39, unitCost: 15.5, onHand: 330, velocity: 0.9 },
  { sku: 'KC-006', title: 'Digital Kitchen Scale', category: 'Kitchen', price: 27.5, unitCost: 9.8, onHand: 0, velocity: 4.0 },
  { sku: 'KC-007', title: '3-Stage Knife Sharpener', category: 'Kitchen', price: 19.99, unitCost: 6.2, onHand: 260, velocity: 0.35 },
  { sku: 'KC-008', title: 'Airtight Storage Jars (4pk)', category: 'Kitchen', price: 31, unitCost: 11.3, onHand: 300, velocity: 1.2 },
  { sku: 'KC-009', title: 'Dish Drying Mat — Charcoal', category: 'Kitchen', price: 16, unitCost: 4.9, onHand: 90, velocity: 0.15 },
  { sku: 'KC-010', title: 'Glass Food Containers (3pk)', category: 'Kitchen', price: 24.99, unitCost: 22.1, onHand: 160, velocity: 0.4 },
  // True dead stock: sold until 105 days ago, nothing in the 90-day window.
  { sku: 'KC-011', title: 'Bamboo Utensil Holder', category: 'Kitchen', price: 14.99, unitCost: 4.2, onHand: 180, velocity: 0.6, stoppedDaysAgo: 105 },
  { sku: 'HM-101', title: 'Linen Throw Blanket 50x60', category: 'Home', price: 58, unitCost: 21, onHand: 240, velocity: 1.6 },
  { sku: 'HM-102', title: 'Scented Candle 8oz — Cedar', category: 'Home', price: 24, unitCost: 7.8, onHand: 260, velocity: 7.5 },
  { sku: 'HM-103', title: 'Floating Wall Shelf 24in', category: 'Home', price: 45, unitCost: 16.5, onHand: 210, velocity: 0.55, decayTo: 0.2 },
  { sku: 'HM-104', title: 'LED Strip Lights 16ft', category: 'Home', price: 21.99, unitCost: 6.4, onHand: 150, velocity: 9.4, inbound: 120 },
  { sku: 'HM-105', title: 'Memory Foam Pillow — Queen', category: 'Home', price: 36, unitCost: 12.9, onHand: 410, velocity: 2.0 },
  { sku: 'HM-106', title: 'Ceramic Planter 6 inch', category: 'Home', price: 26, unitCost: 8.6, onHand: 190, velocity: 1.1 },
  { sku: 'HM-107', title: 'Foldable Laundry Basket', category: 'Home', price: 28.5, unitCost: 9.9, onHand: 140, velocity: 0.6 },
  // Fresh decay: sold through the older half of the window, then stopped 55 days ago.
  { sku: 'HM-108', title: 'Ceramic Vase Set (2pc)', category: 'Home', price: 29, unitCost: 9.5, onHand: 140, velocity: 0.5, stoppedDaysAgo: 55 },
  { sku: 'FT-201', title: 'Resistance Bands Set', category: 'Fitness', price: 29.99, unitCost: 8.2, onHand: 220, velocity: 6.1 },
  { sku: 'FT-202', title: 'Yoga Mat 6mm — Non-slip', category: 'Fitness', price: 38, unitCost: 13.4, onHand: 180, velocity: 4.6 },
  { sku: 'FT-203', title: 'High-Density Foam Roller', category: 'Fitness', price: 26, unitCost: 8.9, onHand: 380, velocity: 1.4 },
  { sku: 'FT-204', title: 'Speed Jump Rope', category: 'Fitness', price: 15.99, unitCost: 4.3, onHand: 60, velocity: 2.8 },
  { sku: 'FT-205', title: 'Adjustable Dumbbell 25lb', category: 'Fitness', price: 89, unitCost: 41, onHand: 70, velocity: 0.7 },
  { sku: 'FT-206', title: 'Massage Gun Mini', category: 'Fitness', price: 64, unitCost: 27.5, onHand: 260, velocity: 1.9 },
  { sku: 'FT-207', title: 'Ab Roller Wheel', category: 'Fitness', price: 23, unitCost: 7.1, onHand: 150, velocity: 0.05 },
  // Long-dead: last sale ~100 days ago, still 160 units on the shelf.
  { sku: 'FT-208', title: 'Ankle Weights 5lb (pair)', category: 'Fitness', price: 24.99, unitCost: 8.4, onHand: 160, velocity: 0.35, stoppedDaysAgo: 100 },
  { sku: 'PT-301', title: 'Slow Feeder Dog Bowl', category: 'Pet', price: 18, unitCost: 5.2, onHand: 130, velocity: 3.2 },
  { sku: 'PT-302', title: 'Cat Wand Toy — Feather', category: 'Pet', price: 12.99, unitCost: 3.1, onHand: 95, velocity: 5.8 },
  { sku: 'PT-303', title: 'Pet Hair Remover Roller', category: 'Pet', price: 16.5, unitCost: 5.6, onHand: 500, velocity: 2.4 },
  { sku: 'PT-304', title: 'Dog Cooling Mat — Medium', category: 'Pet', price: 32, unitCost: 12.2, onHand: 240, velocity: 0.8 },
  { sku: 'PT-305', title: 'Elevated Pet Feeder Stand', category: 'Pet', price: 44, unitCost: 15.9, onHand: 85, velocity: 1.3 },
];

/** Small deterministic PRNG (mulberry32). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function poisson(rng: () => number, lambda: number): number {
  if (lambda <= 0) return 0;
  if (lambda > 30) {
    // Normal approximation keeps big velocities cheap.
    const u1 = Math.max(rng(), 1e-12);
    const u2 = rng();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return Math.max(0, Math.round(lambda + z * Math.sqrt(lambda)));
  }
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k += 1;
    p *= rng();
  } while (p > limit);
  return k - 1;
}

const MS_PER_DAY = 86_400_000;

export type DemoDataset = {
  inventory: InventoryRow[];
  orders: OrderRow[];
  inventoryCsv: string;
  ordersCsv: string;
  referenceDate: Date;
  notes: string[];
};

export function buildDemoDataset(options: { days?: number; seed?: number } = {}): DemoDataset {
  const days = options.days ?? 120;
  const seed = options.seed ?? 20261106;
  const rng = mulberry32(seed);
  const reference = DEMO_REFERENCE_DATE.getTime();
  const start = reference - (days - 1) * MS_PER_DAY;

  const inventory: InventoryRow[] = DEMO_CATALOG.map((entry) => ({
    sku: entry.sku,
    title: entry.title,
    onHand: entry.onHand,
    inbound: entry.inbound ?? 0,
    unitCost: entry.unitCost,
    price: entry.price,
    category: entry.category,
    asin: '',
    leadTimeDays: null,
  }));

  const orders: OrderRow[] = [];
  let orderSeq = 1000;

  for (let dayIndex = 0; dayIndex < days; dayIndex += 1) {
    const date = start + dayIndex * MS_PER_DAY;
    const daysAgo = days - 1 - dayIndex;
    const dayOfWeek = new Date(date).getUTCDay();
    const weekend = dayOfWeek === 0 || dayOfWeek === 6 ? 1.28 : 1;
    const midweek = dayOfWeek === 2 || dayOfWeek === 3 ? 0.92 : 1;
    const progress = days > 1 ? dayIndex / (days - 1) : 1;

    for (const entry of DEMO_CATALOG) {
      // Orders stop `stoppedDaysAgo` days before the reference date; older days still sell.
      if (entry.stoppedDaysAgo !== undefined && daysAgo < entry.stoppedDaysAgo) continue;
      const decay = entry.decayTo === undefined ? 1 : 1 + (entry.decayTo - 1) * progress;
      const lambda = entry.velocity * weekend * midweek * decay;
      const units = poisson(rng, lambda);
      if (units <= 0) continue;

      const discount = rng() < 0.18 ? 0.05 + rng() * 0.05 : 0;
      const revenue = Math.round(units * entry.price * (1 - discount) * 100) / 100;
      orders.push({
        date,
        sku: entry.sku,
        units,
        revenue,
        orderId: `DEMO-${orderSeq++}`,
      });
    }
  }

  // Two deliberate data-quality cases, the kind real exports always have.
  orders.push({
    date: start + 40 * MS_PER_DAY,
    sku: 'KC-999',
    units: 4,
    revenue: 99.6,
    orderId: 'DEMO-ORPHAN',
  });
  orders.push({
    date: start + 55 * MS_PER_DAY,
    sku: 'PT-999',
    units: 2,
    revenue: 40,
    orderId: 'DEMO-ORPHAN-2',
  });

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
    ['order_id', 'order_date', 'sku', 'quantity', 'revenue'],
    orders
      .slice()
      .sort((a, b) => a.date - b.date)
      .map((order) => [
        order.orderId ?? '',
        new Date(order.date).toISOString().slice(0, 10),
        order.sku,
        order.units,
        order.revenue ?? '',
      ]),
  );

  return {
    inventory,
    orders,
    inventoryCsv,
    ordersCsv,
    referenceDate: DEMO_REFERENCE_DATE,
    notes: [
      'Demo store: 32 SKUs across Kitchen / Home / Fitness / Pet, 120 days of synthetic orders.',
      'Deliberately includes one out-of-stock SKU, one SKU priced near cost, two SKUs with fading demand, two SKUs with zero sales in the window (true dead stock), and two order rows whose SKU is missing from inventory.',
      'All numbers are generated locally with a fixed seed. Nothing is downloaded.',
    ],
  };
}
