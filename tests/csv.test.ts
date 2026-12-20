import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  MS_PER_DAY,
  normaliseHeader,
  parseCsv,
  detectDelimiter,
  parseDate,
  parseInventoryCsv,
  parseNumber,
  parseOrdersCsv,
  resolveColumns,
  toCsv,
  INVENTORY_ALIASES,
} from '../src/csv.js';

test('parseCsv handles quotes, embedded commas, newlines, CRLF and BOM', () => {
  const text =
    '\uFEFFsku,title,quantity,unit_cost,price\r\n' +
    'A-1,"Mug, 12oz",10,4.5,15\r\n' +
    'A-2,"He said ""hi""\nsecond line",2,3,9\r\n';

  const { headers, rows, issues } = parseCsv(text);
  assert.deepEqual(headers, ['sku', 'title', 'quantity', 'unit_cost', 'price']);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.[1], 'Mug, 12oz');
  assert.equal(rows[1]?.[1], 'He said "hi"\nsecond line');
  assert.deepEqual(issues, []);
});

test('parseCsv reports an unterminated quoted field', () => {
  const { issues } = parseCsv('sku,title\nA,"never closed\n');
  assert.equal(issues.length, 1);
  assert.match(issues[0]?.message ?? '', /Unterminated/);
});

test('parseCsv skips fully empty rows', () => {
  const { rows } = parseCsv('sku,quantity\n\nA,1\n,\nB,2\n');
  assert.equal(rows.length, 2);
});

test('normaliseHeader strips punctuation and case', () => {
  assert.equal(normaliseHeader('  On Hand  '), 'on_hand');
  assert.equal(normaliseHeader('(Child) ASIN'), 'child_asin');
  assert.equal(normaliseHeader('unit-cost ($)'), 'unit_cost');
});

test('parseNumber handles currency, thousands separators and negatives', () => {
  assert.equal(parseNumber('$1,234.50'), 1234.5);
  assert.equal(parseNumber('1,234'), 1234);
  assert.equal(parseNumber('12 pcs'), 12);
  assert.equal(parseNumber('(12.00)'), -12);
  assert.equal(parseNumber(''), null);
  assert.equal(parseNumber('sold out'), null);
  assert.equal(parseNumber('0'), 0);
});

test('parseNumber handles European decimals and thousands', () => {
  assert.equal(parseNumber('1.234,56'), 1234.56);
  assert.equal(parseNumber('1 234,56'), 1234.56);
  assert.equal(parseNumber('12,5'), 12.5);
  assert.equal(parseNumber('0,125'), 0.125);
  assert.equal(parseNumber('1.234'), 1.234); // ambiguous: decimal is the safe read
  assert.equal(parseNumber('1,234,567'), 1234567);
});

test('parseDate handles ISO, US slash dates and datetimes', () => {
  assert.equal(parseDate('2026-11-06'), Date.UTC(2026, 10, 6));
  assert.equal(parseDate('2026-11-06T12:34:56Z'), Date.UTC(2026, 10, 6, 12, 34, 56));
  assert.equal(parseDate('11/06/2026'), Date.UTC(2026, 10, 6));
  // Day first is inferred only when the first number cannot be a month.
  assert.equal(parseDate('25/12/2026'), Date.UTC(2026, 11, 25));
  assert.equal(parseDate('not a date'), null);
});

test('parseDate rejects impossible dates instead of rolling them over', () => {
  assert.equal(parseDate('2026-13-01'), null);
  assert.equal(parseDate('2026-02-31'), null);
  assert.equal(parseDate('11/31/2026'), null);
  assert.equal(parseDate('2026-11-06T25:00:00'), null);
  assert.equal(parseDate('1899-01-01'), null);
});

test('resolveColumns maps aliases and reports missing fields', () => {
  const headers = ['Seller SKU', 'Product Name', 'AFN Fulfillable Quantity', 'COGS', 'Sale Price'];
  const { map, mapped, missing } = resolveColumns(headers, INVENTORY_ALIASES);
  assert.equal(map.sku, 0);
  assert.equal(map.title, 1);
  assert.equal(map.onHand, 2);
  assert.equal(map.unitCost, 3);
  assert.equal(map.price, 4);
  assert.equal(mapped.onHand, 'AFN Fulfillable Quantity');
  assert.deepEqual(missing.sort(), ['asin', 'category', 'inbound', 'leadTimeDays']);
});

test('parseInventoryCsv normalises rows and sums duplicate SKUs', () => {
  const csv = toCsv(
    ['MSKU', 'Item Name', 'Available', 'Cost', 'Price', 'Category'],
    [
      ['SKU-1', 'Mug', '10', '4.50', '15.00', 'Kitchen'],
      ['SKU-1', 'Mug', '5', '4.50', '15.00', 'Kitchen'],
      ['SKU-2', 'Bowl', '3', '2', '7', 'Kitchen'],
      ['', 'No sku', '1', '1', '2', ''],
    ],
  );

  const report = parseInventoryCsv(csv);
  assert.equal(report.rows.length, 2);
  const first = report.rows.find((row) => row.sku === 'SKU-1');
  assert.equal(first?.onHand, 15);
  assert.equal(first?.unitCost, 4.5);
  assert.equal(first?.price, 15);
  assert.ok(report.issues.some((issue) => issue.message.includes('Missing SKU')));
  assert.ok(report.issues.some((issue) => issue.message.includes('appears more than once')));
});

test('parseInventoryCsv merges SKUs that differ only by case', () => {
  const csv = toCsv(
    ['sku', 'on_hand', 'unit_cost', 'price'],
    [
      ['ABC', '10', '5', '20'],
      ['abc', '5', '5', '20'],
    ],
  );
  const report = parseInventoryCsv(csv);
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0]?.sku, 'ABC');
  assert.equal(report.rows[0]?.onHand, 15);
  assert.ok(report.issues.some((issue) => issue.message.includes('differing only by case')));
});

test('parseInventoryCsv flags a missing cost column instead of silently zeroing', () => {
  const report = parseInventoryCsv('sku,quantity,price\nA,5,10\n');
  assert.ok(report.missing.includes('unitCost'));
  assert.ok(
    report.issues.some(
      (issue) => issue.message.includes('No unit cost column') || issue.message.includes('Required column'),
    ),
  );
});

test('parseOrdersCsv aggregates rows and skips unreadable dates', () => {
  const csv = toCsv(
    ['order_date', 'seller_sku', 'quantity', 'revenue'],
    [
      ['2026-11-01', 'A', '2', '20'],
      ['2026-11-02', 'A', '1', '10'],
      ['garbage', 'B', '5', '50'],
      ['2026-11-03', 'B', '0', '0'],
    ],
  );

  const report = parseOrdersCsv(csv);
  assert.equal(report.rows.length, 2);
  assert.equal(report.rows[0]?.units, 2);
  assert.equal(report.rows[0]?.revenue, 20);
  assert.ok(report.issues.some((issue) => issue.message.includes('unreadable date')));
  assert.ok(report.issues.some((issue) => issue.message.includes('zero units')));
});

test('parseInventoryCsv now reads a semicolon-separated file', () => {
  const report = parseInventoryCsv('sku;title;on_hand;unit_cost;price\nA;Alpha;10;5;20\n');
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0]?.sku, 'A');
  assert.equal(report.rows[0]?.onHand, 10);
  assert.ok(!report.issues.some((issue) => /semicolon|only one column/i.test(issue.message)));
});

test('parseInventoryCsv reads inbound/on-order stock', () => {
  const report = parseInventoryCsv(
    toCsv(
      ['sku', 'on_hand', 'inbound', 'unit_cost', 'price'],
      [['A', '10', '40', '5', '20']],
    ),
  );
  assert.equal(report.rows[0]?.onHand, 10);
  assert.equal(report.rows[0]?.inbound, 40);
  const aliased = parseInventoryCsv(
    toCsv(['sku', 'quantity', 'AFN Inbound', 'cost', 'price'], [['A', '10', '7', '5', '20']]),
  );
  assert.equal(aliased.rows[0]?.inbound, 7);
});

test('parseOrdersCsv keeps returns and drops exact duplicate rows', () => {
  const report = parseOrdersCsv(
    toCsv(
      ['order_id', 'order_date', 'sku', 'quantity', 'revenue'],
      [
        ['O-1', '2026-11-01', 'A', '2', '20'],
        ['O-1', '2026-11-01', 'A', '2', '20'], // re-exported row
        ['O-2', '2026-11-02', 'A', '-1', '-10'], // return
        ['O-3', '2026-11-02', 'A', '0', '0'],
      ],
    ),
  );
  assert.equal(report.rows.length, 2);
  assert.equal(report.rows.find((row) => row.orderId === 'O-2')?.units, -1);
  assert.ok(report.issues.some((issue) => issue.message.includes('duplicate order row')));
  assert.ok(report.issues.some((issue) => issue.message.includes('negative units')));
});

test('parseOrdersCsv treats a dateless export as undated (date 0)', () => {
  const report = parseOrdersCsv('sku,quantity\nA,3\n');
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0]?.date, 0);
  assert.ok(report.missing.includes('date'));
});

test('toCsv round-trips values that need quoting', () => {
  const csv = toCsv(['sku', 'title'], [['A', 'Mug, "large"']]);
  const { rows } = parseCsv(csv);
  assert.equal(rows[0]?.[1], 'Mug, "large"');
});

test('MS_PER_DAY is a whole day', () => {
  assert.equal(MS_PER_DAY, 86_400_000);
});

/* -------------------------------------------------------------------------- */
/* Delimiter detection (Amazon .txt is tab-delimited by default)              */
/* -------------------------------------------------------------------------- */

test('detectDelimiter recognises tab, semicolon, pipe and comma', () => {
  assert.equal(detectDelimiter('sku\tproduct-name\tavailable\tprice\nFT-208\tDumbbell\t40\t89\n'), '\t');
  assert.equal(detectDelimiter('sku;name;qty\nA;B;1\n'), ';');
  assert.equal(detectDelimiter('sku|name|qty\nA|B|1\n'), '|');
  assert.equal(detectDelimiter('sku,name,qty\nA,B,1\n'), ',');
});

test('detectDelimiter ignores delimiters inside quoted headers', () => {
  assert.equal(detectDelimiter('"Name, with comma"\tqty\tprice\nA\t1\t9\n'), '\t');
});

test('detectDelimiter skips blank leading lines and defaults to comma', () => {
  assert.equal(detectDelimiter('\n\nsku\tqty\nA\t1\n'), '\t');
  assert.equal(detectDelimiter('single\n'), ',');
});

test('parseCsv splits tab-separated text (no manual conversion needed)', () => {
  const text = 'sku\tproduct-name\tavailable\tprice\nFT-208\tDumbbell\t40\t89.00\n';
  const { headers, rows, issues, delimiter } = parseCsv(text);
  assert.equal(delimiter, '\t');
  assert.deepEqual(headers, ['sku', 'product-name', 'available', 'price']);
  assert.deepEqual(rows, [['FT-208', 'Dumbbell', '40', '89.00']]);
  assert.deepEqual(issues, []);
});

test('parseCsv keeps a quoted field that contains the delimiter', () => {
  const text = 'sku\tname\tqty\nA-1\t"Mug\t12oz"\t10\n';
  const { rows } = parseCsv(text);
  assert.equal(rows[0]?.[1], 'Mug\t12oz');
  assert.equal(rows[0]?.[2], '10');
});

test('parseCsv honours an Excel sep= directive', () => {
  const { headers, delimiter } = parseCsv('sep=;\nsku;qty\nA;1\n');
  assert.equal(delimiter, ';');
  assert.deepEqual(headers, ['sku', 'qty']);
});

test('parseCsv can be forced to a delimiter', () => {
  const { headers } = parseCsv('sku,qty\nA,1\n', ';');
  assert.deepEqual(headers, ['sku,qty']);
});

test('parseInventoryCsv reads a tab-delimited Amazon export end to end', () => {
  const text =
    'seller-sku\tproduct-name\tavailable\tprice\tunit-cost\n' +
    'FT-208\tDumbbell\t40\t89.00\t32.50\n' +
    'HM-102\tYoga Mat\t0\t45.00\t18.00\n';
  const parsed = parseInventoryCsv(text);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0]?.sku, 'FT-208');
  assert.equal(parsed.rows[0]?.onHand, 40);
  assert.equal(parsed.rows[0]?.unitCost, 32.5);
  assert.equal(parsed.rows[0]?.price, 89);
  assert.ok(!parsed.issues.some((issue) => /single column|tab-separated/i.test(issue.message)));
});

test('a one-column file gets a helpful message, not a "convert it yourself"', () => {
  const parsed = parseInventoryCsv('sku\nFT-208\n');
  const messages = parsed.issues.map((issue) => issue.message).join(' | ');
  assert.match(messages, /Only one column/);
  assert.doesNotMatch(messages, /replace tabs|Re-export as comma/i);
});

test('parseInventoryCsv recognises variant_sku alias (Shopify)', () => {
  const csv = 'variant_sku,title,quantity,unit_cost,price\nSKU1,Item,10,5,20\n';
  const report = parseInventoryCsv(csv);
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0].sku, 'SKU1');
  assert.equal(report.rows[0].unitCost, 5);
});

test('parseInventoryCsv recognises cost_per_item alias (Shopify "Cost per item")', () => {
  const csv = 'sku,title,quantity,cost_per_item,price\nSKU1,Item,10,7,25\n';
  const report = parseInventoryCsv(csv);
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0].unitCost, 7);
});

test('parseInventoryCsv recognises item_cost alias', () => {
  const csv = 'sku,title,quantity,item_cost,price\nSKU1,Item,10,8,30\n';
  const report = parseInventoryCsv(csv);
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0].unitCost, 8);
});

test('parseNumber handles European thousands, scientific notation and trailing minus', () => {
  assert.equal(parseNumber('1.234.567'), 1234567);
  assert.equal(parseNumber('-1.234.567,89'), -1234567.89);
  assert.equal(parseNumber('1e3'), 1000);
  assert.equal(parseNumber('1.2E+3'), 1200);
  assert.equal(parseNumber('12.50-'), -12.5);
  assert.equal(parseNumber('1.234'), 1.234);
});

test('parseCsv warns about rows that do not match the header width', () => {
  const { rows, issues } = parseCsv('sku,title,quantity\nA,Mug,10\nB,Bowl\nC,Plate,5,extra\n');
  assert.equal(rows.length, 3);
  const message = issues.map((i) => i.message).join(' | ');
  assert.match(message, /2 row\(s\) do not match the header width/);
  assert.match(message, /row 2 has 2 of 3/);
  assert.match(message, /row 3 has 4 of 3/);
});

test('duplicate SKUs with conflicting cost or price are flagged and use the first row values', () => {
  const report = parseInventoryCsv(
    'sku,on_hand,unit_cost,price\nA,10,5,20\nA,5,7,25\nB,4,2,8\n',
  );
  const a = report.rows.find((r) => r.sku === 'A');
  assert.equal(a?.onHand, 15);
  assert.equal(a?.unitCost, 5);
  assert.equal(a?.price, 20);
  assert.ok(report.issues.some((i) => /different unit cost or price/.test(i.message)));
});

test('negative inventory numbers are clamped with a visible warning', () => {
  const report = parseInventoryCsv('sku,on_hand,unit_cost,price\nA,-4,5,-20\n');
  assert.equal(report.rows[0]?.onHand, 0);
  assert.equal(report.rows[0]?.price, 0);
  const messages = report.issues.map((i) => i.message).join(' | ');
  assert.match(messages, /negative quantity/);
  assert.match(messages, /negative price/);
});

test('Shopify inventory export headers map to cash fields', () => {
  const csv =
    'Handle,Title,Variant SKU,Variant Price,Variant Inventory Qty,Cost per item\n' +
    'mug,Mechanical Mug,MUG-1,24.00,12,7.50\n';
  const report = parseInventoryCsv(csv);
  for (const field of ['sku', 'onHand', 'unitCost', 'price']) assert.equal(report.missing.includes(field), false);
  assert.equal(report.rows[0]?.sku, 'MUG-1');
  assert.equal(report.rows[0]?.onHand, 12);
  assert.equal(report.rows[0]?.unitCost, 7.5);
  assert.equal(report.rows[0]?.price, 24);
});

test('Amazon FBA inventory report headers (Your Price, afn quantities) map to cash fields', () => {
  const csv =
    'sku\tproduct-name\tafn-fulfillable-quantity\tafn-inbound-working\tafn-inbound-shipped\tyour-price\tunit-cost\n' +
    'FT-1\tDumbbell\t40\t10\t5\t$89.00\t32.50\n';
  const report = parseInventoryCsv(csv);
  for (const field of ['sku', 'onHand', 'inbound', 'unitCost', 'price']) assert.equal(report.missing.includes(field), false);
  assert.equal(report.rows[0]?.onHand, 40);
  assert.equal(report.rows[0]?.price, 89);
  assert.equal(report.rows[0]?.unitCost, 32.5);
});

test('Shopify line-item orders export imports and derives revenue from lineitem price', () => {
  const csv =
    'Name,Created at,Lineitem sku,Lineitem quantity,Lineitem price\n' +
    '#1001,2026-12-01 10:00:00 +0700,MUG-1,2,19.99\n' +
    '#1002,2026-12-02 09:00:00 +0700,MUG-1,1,19.99\n';
  const report = parseOrdersCsv(csv);
  assert.equal(report.rows.length, 2);
  assert.equal(report.rows[0]?.orderId, '#1001');
  assert.equal(report.rows[0]?.sku, 'MUG-1');
  assert.equal(report.rows[0]?.units, 2);
  assert.equal(report.rows[0]?.revenue, 39.98);
});

test('Amazon order report headers map and item-price is multiplied by quantity', () => {
  const csv =
    'order-id\torder-purchase-date\tsku\tquantity\titem-price\n' +
    '111-222\t2026-12-01T08:15:00Z\tFT-1\t3\t12.50\n';
  const report = parseOrdersCsv(csv);
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0]?.orderId, '111-222');
  assert.equal(report.rows[0]?.units, 3);
  assert.equal(report.rows[0]?.revenue, 37.5);
});

test('an explicit revenue column wins over unit price', () => {
  const report = parseOrdersCsv('date,sku,quantity,unit_price,revenue\n2026-12-01,A,2,10,17.50\n');
  assert.equal(report.rows[0]?.revenue, 17.5);
});

test('Shopify multi-SKU orders do not attribute the entire checkout to one line', () => {
  const result = parseOrdersCsv(`Name,Created at,Total,Subtotal,Lineitem sku,Lineitem quantity,Lineitem price
#42,2026-12-01,47,40,A,2,15
#42,2026-12-01,,,B,1,10`);
  assert.deepEqual(result.rows.map(row => row.revenue), [30, 10]);
});
