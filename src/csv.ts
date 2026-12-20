import type {
  CsvIssue,
  InventoryRow,
  OrderRow,
  ParseReport,
} from './types.js';

/* -------------------------------------------------------------------------- */
/* Low level CSV reader                                                       */
/* -------------------------------------------------------------------------- */

export type ParsedCsv = {
  headers: string[];
  rows: string[][];
  issues: CsvIssue[];
  /** Delimiter that was used (explicit or auto-detected). */
  delimiter: CsvDelimiter;
};

export type CsvDelimiter = ',' | '\t' | ';' | '|';

const DELIMITERS: readonly CsvDelimiter[] = [',', '\t', ';', '|'];

/**
 * Guess the delimiter from the first non-empty line.
 * Amazon Seller Central exports tab-delimited `.txt` by default, Shopify uses
 * commas, and Excel in some locales writes semicolons — so we never assume `,`.
 * Ties fall back to comma.
 */
export function detectDelimiter(text: string): CsvDelimiter {
  const input = text.replace(/^\uFEFF/, '');
  let line = '';
  for (const candidate of input.split(/\r?\n/)) {
    if (candidate.trim() !== '') {
      line = candidate;
      break;
    }
  }
  if (line === '') return ',';

  const counts = new Map<CsvDelimiter, number>();
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] as string;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i += 1;
        continue;
      }
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) continue;
    for (const candidate of DELIMITERS) {
      if (ch === candidate) counts.set(candidate, (counts.get(candidate) ?? 0) + 1);
    }
  }

  let best: CsvDelimiter = ',';
  let bestCount = 0;
  for (const candidate of DELIMITERS) {
    const count = counts.get(candidate) ?? 0;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

/**
 * RFC 4180-ish parser. Handles quoted fields, embedded commas/newlines,
 * doubled quotes, CRLF, and a UTF-8 BOM. Splits on the detected delimiter, so
 * tab-separated Amazon reports and semicolon-separated Excel files work
 * without the seller having to convert anything.
 */
export function parseCsv(text: string, forcedDelimiter?: CsvDelimiter): ParsedCsv {
  let input = text.replace(/^\uFEFF/, '');

  // Excel writes a "sep=;" directive as the first line for some exports.
  const directive = input.match(/^sep=(.)\r?\n/i);
  let delimiter = forcedDelimiter ?? detectDelimiter(input);
  if (directive && !forcedDelimiter) {
    const declared = directive[1];
    if (declared && (DELIMITERS as readonly string[]).includes(declared)) {
      delimiter = declared as CsvDelimiter;
    }
    input = input.slice(directive[0].length);
  }

  const rows: string[][] = [];
  const issues: CsvIssue[] = [];

  let field = '';
  let row: string[] = [];
  let inQuotes = false;
  let quotedFieldStart = -1;
  let index = 0;

  const pushField = () => {
    row.push(field);
    field = '';
    quotedFieldStart = -1;
  };

  const pushRow = () => {
    pushField();
    const isEmptyRow = row.every((value) => value.trim() === '');
    if (!isEmptyRow) rows.push(row);
    row = [];
  };

  while (index < input.length) {
    const ch = input[index] as string;

    if (inQuotes) {
      if (ch === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      field += ch;
      index += 1;
      continue;
    }

    if (ch === delimiter) {
      pushField();
      index += 1;
      continue;
    }

    switch (ch) {
      case '"': {
        if (field.trim() === '') {
          inQuotes = true;
          quotedFieldStart = index;
          field = '';
          index += 1;
          continue;
        }
        // A stray quote inside an unquoted field: keep it verbatim.
        field += ch;
        index += 1;
        continue;
      }
      case '\r':
        index += 1;
        continue;
      case '\n':
        pushRow();
        index += 1;
        continue;
      default:
        field += ch;
        index += 1;
        continue;
    }
  }

  if (inQuotes) {
    issues.push({
      at: 'file',
      message: `Unterminated quoted field starting at character ${quotedFieldStart}`,
    });
  }
  if (field !== '' || row.length > 0) pushRow();

  const headers = (rows.shift() ?? []).map((h) => h.trim());
  while (headers.length > 0 && headers[headers.length - 1] === '') headers.pop();
  if (headers.length === 0) {
    issues.push({ at: 'header', message: 'No header row found' });
  }
  if (headers.length > 0) {
    const ragged: string[] = [];
    let raggedCount = 0;
    rows.forEach((row, i) => {
      if (row.length < headers.length) {
        raggedCount += 1;
        if (ragged.length < 5) ragged.push(`row ${i + 1} has ${row.length} of ${headers.length}`);
      } else if (row.length > headers.length && !row.slice(headers.length).every((v) => v.trim() === '')) {
        raggedCount += 1;
        if (ragged.length < 5) ragged.push(`row ${i + 1} has ${row.length} of ${headers.length}`);
      }
    });
    if (raggedCount > 0) {
      issues.push({
        at: 'data',
        message: `${raggedCount} row(s) do not match the header width (${ragged.join('; ')}${raggedCount > ragged.length ? '; …' : ''}). Missing fields are treated as blank — check for truncated or mis-delimited rows.`,
      });
    }
  }
  const seen = new Map<string, number>();
  headers.forEach((h, i) => {
    const key = normaliseHeader(h);
    if (!key) return;
    const previous = seen.get(key);
    if (previous !== undefined) {
      issues.push({
        at: 'header',
        message: `Duplicate column "${h}" (positions ${previous + 1} and ${i + 1}); using the first`,
      });
      return;
    }
    seen.set(key, i);
  });

  return { headers, rows, issues, delimiter };
}

/** "On Hand" -> "on_hand", "AFN Fulfillable Quantity" -> "afn_fulfillable_quantity". */
export function normaliseHeader(header: string): string {
  return header
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/* -------------------------------------------------------------------------- */
/* Header aliases                                                             */
/* -------------------------------------------------------------------------- */

export const INVENTORY_ALIASES = {
  sku: [
    'sku',
    'seller_sku',
    'merchant_sku',
    'msku',
    'item_sku',
    'product_sku',
    'child_sku',
    'asin',
    'asin_child',
    'child_asin',
    'fnsku',
    'variant_sku',
    'product_id',
    'item_id',
    'identifier',
    'code',
  ],
  title: [
    'title',
    'product_name',
    'item_name',
    'item_title',
    'product_title',
    'child_product_name',
    'name',
    'item',
    'description',
  ],
  onHand: [
    'quantity',
    'qty',
    'on_hand',
    'onhand',
    'stock',
    'stock_level',
    'stock_qty',
    'in_stock',
    'available',
    'available_quantity',
    'inventory',
    'current_stock',
    'afn_fulfillable_quantity',
    'fulfillable_quantity',
    'variant_inventory_qty',
    'afn_available_quantity',
    'total_quantity',
    'total_inventory',
    'units_on_hand',
    'ending_inventory',
    'beginning_inventory',
  ],
  inbound: [
    'inbound',
    'inbound_quantity',
    'in_transit',
    'in_transit_quantity',
    'on_order',
    'on_order_quantity',
    'onorder',
    'open_po',
    'open_po_quantity',
    'purchase_order_quantity',
    'incoming',
    'incoming_quantity',
    'incoming_stock',
    'replenishment',
    'afn_inbound',
    'afn_inbound_working',
    'afn_inbound_shipped',
    'afn_inbound_receiving',
    'units_inbound',
  ],
  unitCost: [
    'unit_cost',
    'cost',
    'cost_per_unit',
    'landed_cost',
    'buy_cost',
    'purchase_cost',
    'cogs',
    'unit_cogs',
    'avg_cost',
    'average_cost',
    'cost_basis',
    'unit_cost_usd',
    'cost_per_item',
    'item_cost',
  ],
  price: [
    'price',
    'sale_price',
    'sell_price',
    'selling_price',
    'list_price',
    'retail_price',
    'current_price',
    'our_price',
    'unit_price',
    'standard_price',
    'msrp',
    'price_usd',
    'your_price',
    'your_price_usd',
    'variant_price',
    'listing_price',
  ],
  category: [
    'category',
    'product_category',
    'product_type',
    'type',
    'collection',
    'department',
    'niche',
  ],
  asin: ['asin', 'asin_child', 'child_asin', 'product_id'],
  leadTimeDays: [
    'lead_time_days',
    'lead_time',
    'leadtime',
    'restock_days',
    'supplier_lead_time',
    'supplier_lead_time_days',
  ],
} as const;

export const ORDER_ALIASES = {
  date: [
    'date',
    'order_date',
    'purchase_date',
    'order_date_utc',
    'shipment_date',
    'shipped_date',
    'transaction_date',
    'created_at',
    'order_datetime',
    'order_purchase_date',
    'day',
    'time',
  ],
  sku: [
    'sku',
    'seller_sku',
    'merchant_sku',
    'msku',
    'item_sku',
    'product_sku',
    'child_sku',
    'asin',
    'asin_child',
    'child_asin',
    'fnsku',
    'product_id',
    'item_id',
    'lineitem_sku',
    'identifier',
    'code',
  ],
  units: [
    'quantity',
    'qty',
    'units',
    'units_sold',
    'unit_count',
    'quantity_purchased',
    'quantity_ordered',
    'ordered_units',
    'item_quantity',
    'total_units',
    'items_shipped',
    'lineitem_quantity',
  ],
  revenue: [
    'revenue',
    'sales',
    'gross_sales',
    'net_sales',
    'sales_amount',
    'sales_revenue',
    'amount',
    'order_total',
    'item_total',
    'line_total',
    'total',
    'subtotal',
  ],
  unitPrice: [
    'item_price',
    'lineitem_price',
    'unit_price',
    'sale_price',
    'price',
  ],
  orderId: [
    'order_id',
    'amazon_order_id',
    'order_number',
    'order_name',
    'name',
    'order_no',
    'transaction_id',
    'id',
    'order',
  ],
} as const;

/* -------------------------------------------------------------------------- */
/* Header resolution                                                          */
/* -------------------------------------------------------------------------- */

export type ColumnMap = Record<string, number>;

export function resolveColumns(
  headers: string[],
  aliases: Record<string, readonly string[]>,
): { map: ColumnMap; mapped: Record<string, string>; missing: string[] } {
  const byNormalised = new Map<string, number>();
  headers.forEach((header, i) => {
    const key = normaliseHeader(header);
    if (key && !byNormalised.has(key)) byNormalised.set(key, i);
  });

  const map: ColumnMap = {};
  const mapped: Record<string, string> = {};
  const missing: string[] = [];

  for (const [canonical, candidates] of Object.entries(aliases)) {
    let found: number | undefined;
    let foundHeader: string | undefined;
    for (const candidate of candidates) {
      const idx = byNormalised.get(normaliseHeader(candidate));
      if (idx !== undefined) {
        found = idx;
        foundHeader = headers[idx];
        break;
      }
    }
    if (found === undefined) {
      missing.push(canonical);
      continue;
    }
    map[canonical] = found;
    mapped[canonical] = (foundHeader ?? '').trim();
  }

  return { map, mapped, missing };
}

function cell(row: string[], columns: ColumnMap, field: string): string | undefined {
  const idx = columns[field];
  if (idx === undefined) return undefined;
  return row[idx];
}

/**
 * If the whole header landed in one cell, we could not find any delimiter.
 * That is either a genuinely single-column export or a broken download — say
 * so plainly, without asking the seller to convert anything.
 */
function delimiterHint(headers: string[]): CsvIssue | null {
  const only = headers.length === 1 ? (headers[0] ?? '') : '';
  if (!only) return null;
  return {
    at: 'header',
    message:
      'Only one column was found in the header row. Check that you exported the whole report (the first row should contain several column names) — or send us the file and we will add support for it.',
  };
}

/* -------------------------------------------------------------------------- */
/* Value parsing                                                              */
/* -------------------------------------------------------------------------- */

/** "$1,234.50" -> 1234.5, "(12.00)" -> -12, "12 pcs" -> 12, "" -> null. */
export function parseNumber(raw: string | undefined | null): number | null {
  if (raw == null) return null;
  let text = String(raw).trim();
  if (!text) return null;
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)[eE][+-]?\d+$/.test(text)) {
    const scientific = Number(text);
    return Number.isFinite(scientific) ? scientific : null;
  }

  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.endsWith('-') && !text.startsWith('-')) {
    negative = !negative;
    text = text.slice(0, -1).trim();
  }

  const cleaned = text.replace(/[^0-9.,+\-]/g, '');
  if (!/[0-9]/.test(cleaned)) return null;

  let normalised = cleaned;
  const lastDot = normalised.lastIndexOf('.');
  const lastComma = normalised.lastIndexOf(',');

  if (lastDot >= 0 && lastComma >= 0) {
    // Both separators: the right-most one is the decimal point.
    if (lastComma > lastDot) {
      normalised = normalised.replace(/\./g, '').replace(/,/g, '.');
    } else {
      normalised = normalised.replace(/,/g, '');
    }
  } else if (lastDot >= 0) {
    // "1.234.567" (European thousands without a decimal comma). A single
    // dot stays decimal: "1.234" is 1.234, never 1234.
    if (/^[+-]?\d{1,3}(\.\d{3}){2,}$/.test(normalised)) {
      normalised = normalised.replace(/\./g, '');
    }
  } else if (lastComma >= 0) {
    const parts = normalised.split(',');
    // "1,234" / "1,234,567" are thousands; "12,5" / "1,23" are decimals.
    const looksThousands =
      parts.length > 2 ||
      (parts.length === 2 &&
        (parts[1] ?? '').length === 3 &&
        (parts[0] ?? '').length <= 3 &&
        parts[0] !== '0');
    normalised = looksThousands ? parts.join('') : parts.join('.');
  }

  const value = Number(normalised);
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}

const MS_PER_DAY = 86_400_000;

/**
 * Accepts ISO dates, ISO datetimes, and US-style M/D/Y. Bare dates are
 * treated as UTC midnight so day diffs stay whole.
 */
export function parseDate(raw: string | undefined | null): number | null {
  if (raw == null) return null;
  const text = String(raw).trim();
  if (!text) return null;

  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(text);
  if (iso) {
    const [, y, m, d, hh, mm, ss] = iso;
    const parts = [Number(y), Number(m), Number(d), Number(hh ?? 0), Number(mm ?? 0), Number(ss ?? 0)] as const;
    const stamp = utcStamp(parts);
    return stamp;
  }

  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ T].*)?$/.exec(text);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    let year = Number(slash[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    // US default (M/D/Y) unless the first part cannot be a month.
    const month = a > 12 ? b : a;
    const day = a > 12 ? a : b;
    return utcStamp([year, month, day, 0, 0, 0]);
  }

  const dotted = /^(\d{4})\.(\d{1,2})\.(\d{1,2})$/.exec(text);
  if (dotted) {
    return utcStamp([Number(dotted[1]), Number(dotted[2]), Number(dotted[3]), 0, 0, 0]);
  }

  const fallback = Date.parse(text);
  return Number.isFinite(fallback) ? fallback : null;
}

/**
 * Date.UTC silently rolls 2026-02-31 over into March, which would move a typo
 * into a different month without telling anyone. Round-trip the parts instead.
 */
function utcStamp(parts: readonly [number, number, number, number, number, number]): number | null {
  const [year, month, day, hour, minute, second] = parts;
  if (year < 1970 || year > 2200) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > 31) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    return null;
  }
  const stamp = Date.UTC(year, month - 1, day, hour, minute, second);
  const check = new Date(stamp);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute ||
    check.getUTCSeconds() !== second
  ) {
    return null;
  }
  return stamp;
}

export function toIsoDate(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

/* -------------------------------------------------------------------------- */
/* Domain parsers                                                             */
/* -------------------------------------------------------------------------- */

export type InventoryParse = ParseReport<InventoryRow>;
export type OrderParse = ParseReport<OrderRow>;

export function parseInventoryCsv(text: string): InventoryParse {
  const { headers, rows, issues } = parseCsv(text);
  const { map, mapped, missing } = resolveColumns(headers, INVENTORY_ALIASES);

  const local: CsvIssue[] = [];
  for (const field of ['sku', 'onHand'] as const) {
    if (map[field] === undefined) {
      local.push({ at: 'header', message: `Required column "${field}" not found` });
    }
  }
  if (map.unitCost === undefined) {
    local.push({
      at: 'header',
      message:
        'No unit cost column found — cash-tied math needs it. Accepted names include unit_cost, cost, landed_cost, cogs.',
    });
  }
  if (map.price === undefined) {
    local.push({
      at: 'header',
      message: 'No price column found — markdown and margin math needs it.',
    });
  }
  const inventoryDelimiter = delimiterHint(headers);
  if (inventoryDelimiter) local.push(inventoryDelimiter);

  const bySku = new Map<string, InventoryRow>();
  const byLower = new Map<string, InventoryRow>();
  const duplicates = new Set<string>();
  const conflicts = new Set<string>();
  const caseMerges: string[] = [];
  let rowsRead = 0;

  rows.forEach((row, i) => {
    rowsRead += 1;
    const at = `row ${i + 2}`;
    const sku = (cell(row, map, 'sku') ?? '').trim();
    if (!sku) {
      local.push({ at, message: 'Missing SKU — row skipped' });
      return;
    }

    const onHandRaw = cell(row, map, 'onHand');
    const onHand = parseNumber(onHandRaw);
    const inbound = parseNumber(cell(row, map, 'inbound'));
    const unitCost = parseNumber(cell(row, map, 'unitCost'));
    const price = parseNumber(cell(row, map, 'price'));

    if (onHand === null) {
      local.push({ at, message: `SKU ${sku}: unreadable quantity "${onHandRaw ?? ''}" — treated as 0` });
    }
    if (map.inbound !== undefined && inbound === null) {
      local.push({ at, message: `SKU ${sku}: unreadable inbound quantity — treated as 0` });
    }
    if (map.unitCost !== undefined && unitCost === null) {
      local.push({ at, message: `SKU ${sku}: unreadable unit cost — treated as 0` });
    }
    if (map.price !== undefined && price === null) {
      local.push({ at, message: `SKU ${sku}: unreadable price — treated as 0` });
    }
    if (onHand !== null && onHand < 0) {
      local.push({ at, message: `SKU ${sku}: negative quantity (${onHand}) — treated as 0` });
    }
    if (inbound !== null && inbound < 0) {
      local.push({ at, message: `SKU ${sku}: negative inbound quantity (${inbound}) — treated as 0` });
    }
    if (unitCost !== null && unitCost < 0) {
      local.push({ at, message: `SKU ${sku}: negative unit cost (${unitCost}) — treated as 0` });
    }
    if (price !== null && price < 0) {
      local.push({ at, message: `SKU ${sku}: negative price (${price}) — treated as 0` });
    }

    const existing = bySku.get(sku) ?? byLower.get(sku.toLowerCase());
    if (existing) {
      duplicates.add(existing.sku);
      if (existing.sku !== sku) caseMerges.push(`${sku} → ${existing.sku}`);
      if (
        (unitCost !== null && Math.max(0, unitCost) !== existing.unitCost) ||
        (price !== null && Math.max(0, price) !== existing.price)
      ) {
        conflicts.add(existing.sku);
      }
      existing.onHand += Math.max(0, onHand ?? 0);
      existing.inbound += Math.max(0, inbound ?? 0);
      return;
    }

    const entry: InventoryRow = {
      sku,
      title: (cell(row, map, 'title') ?? '').trim() || sku,
      onHand: Math.max(0, onHand ?? 0),
      inbound: Math.max(0, inbound ?? 0),
      unitCost: Math.max(0, unitCost ?? 0),
      price: Math.max(0, price ?? 0),
      category: (cell(row, map, 'category') ?? '').trim(),
      asin: (cell(row, map, 'asin') ?? '').trim(),
      leadTimeDays: parseNumber(cell(row, map, 'leadTimeDays')),
    };
    bySku.set(sku, entry);
    if (!byLower.has(sku.toLowerCase())) byLower.set(sku.toLowerCase(), entry);
  });

  for (const sku of duplicates) {
    local.push({ at: 'data', message: `SKU ${sku} appears more than once — quantities summed` });
  }
  for (const sku of conflicts) {
    local.push({
      at: 'data',
      message: `SKU ${sku} appears more than once with different unit cost or price — quantities were summed using the first row's cost and price. Split the rows or fix the cost before relying on cash totals.`,
    });
  }
  if (caseMerges.length > 0) {
    local.push({
      at: 'data',
      message: `SKUs differing only by case were merged: ${caseMerges.slice(0, 5).join(', ')}${caseMerges.length > 5 ? ', …' : ''}`,
    });
  }

  return {
    rows: [...bySku.values()],
    issues: [...issues, ...local],
    headers,
    mapped,
    missing,
    rowsRead,
  };
}

export function parseOrdersCsv(text: string): OrderParse {
  const { headers, rows, issues } = parseCsv(text);
  const { map, mapped, missing } = resolveColumns(headers, ORDER_ALIASES);

  const local: CsvIssue[] = [];
  if (map.sku === undefined) {
    local.push({ at: 'header', message: 'Required column "sku" not found in orders file' });
  }
  if (map.units === undefined) {
    local.push({ at: 'header', message: 'Required column "units" not found in orders file' });
  }
  if (map.date === undefined) {
    local.push({
      at: 'header',
      message: 'No date column found — every order is counted in the window',
    });
  }
  const ordersDelimiter = delimiterHint(headers);
  if (ordersDelimiter) local.push(ordersDelimiter);

  const parsed: OrderRow[] = [];
  const seenRows = new Set<string>();
  let rowsRead = 0;
  let badDates = 0;
  let unreadableUnits = 0;
  let zeroUnits = 0;
  let duplicateRows = 0;
  let returnRows = 0;

  rows.forEach((row, i) => {
    rowsRead += 1;
    const at = `row ${i + 2}`;
    const sku = (cell(row, map, 'sku') ?? '').trim();
    if (!sku) return;

    const units = parseNumber(cell(row, map, 'units'));
    if (units === null) {
      unreadableUnits += 1;
      if (unreadableUnits <= 3) local.push({ at, message: `SKU ${sku}: unreadable quantity — row skipped` });
      return;
    }
    if (units === 0) {
      zeroUnits += 1;
      return;
    }
    // Negative units are returns/refunds. They are kept so sales can be netted.
    if (units < 0) returnRows += 1;

    // No date column at all: date 0 means "undated", counted in the window.
    const date = map.date === undefined ? 0 : parseDate(cell(row, map, 'date'));
    if (date === null) {
      badDates += 1;
      if (badDates <= 5) local.push({ at, message: `SKU ${sku}: unreadable date — row skipped` });
      return;
    }

    const orderId = (cell(row, map, 'orderId') ?? '').trim() || null;
    // Shopify Total and Subtotal describe the order, not each SKU.
    const lineItem = map.unitPrice !== undefined && normaliseHeader(headers[map.unitPrice] ?? '') === 'lineitem_price';
    const orderTotal = map.revenue !== undefined && ['total', 'subtotal', 'order_total'].includes(normaliseHeader(headers[map.revenue] ?? ''));
    const directRevenue = lineItem && orderTotal ? null : parseNumber(cell(row, map, 'revenue'));
    const unitPrice = parseNumber(cell(row, map, 'unitPrice'));
    const revenue = directRevenue ?? (unitPrice === null ? null : Math.round(unitPrice * units * 100) / 100);

    // Re-exporting the same order twice must not double-count it. Only exact
    // duplicate rows are dropped, and only when there is an order id to key on.
    if (orderId) {
      const key = `${orderId}|${sku}|${date}|${units}|${revenue ?? ''}`;
      if (seenRows.has(key)) {
        duplicateRows += 1;
        return;
      }
      seenRows.add(key);
    }

    parsed.push({ date, sku, units, revenue, orderId });
  });

  if (badDates > 5) {
    local.push({ at: 'data', message: `${badDates - 5} more rows skipped for unreadable dates` });
  }
  if (unreadableUnits > 3) {
    local.push({ at: 'data', message: `${unreadableUnits - 3} more rows skipped for unreadable quantities` });
  }
  if (zeroUnits > 0) {
    local.push({ at: 'data', message: `${zeroUnits} row(s) had zero units and were skipped.` });
  }
  if (returnRows > 0) {
    local.push({
      at: 'data',
      message: `${returnRows} row(s) had negative units (returns/refunds) and were netted against sales.`,
    });
  }
  if (duplicateRows > 0) {
    local.push({
      at: 'data',
      message: `${duplicateRows} exact duplicate order row(s) were ignored (same order id, SKU, date, units and revenue).`,
    });
  }

  return {
    rows: parsed,
    issues: [...issues, ...local],
    headers,
    mapped,
    missing,
    rowsRead,
  };
}

/* -------------------------------------------------------------------------- */
/* Serialiser (used by demo data + tests)                                     */
/* -------------------------------------------------------------------------- */

export function toCsv(headers: string[], rows: Array<Array<string | number | null>>): string {
  const escape = (value: string | number | null): string => {
    const text = value === null ? '' : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [headers.map(escape).join(',')];
  for (const row of rows) lines.push(row.map(escape).join(','));
  return `${lines.join('\n')}\n`;
}

export { MS_PER_DAY };
