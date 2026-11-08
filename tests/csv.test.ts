import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  MS_PER_DAY,
  normaliseHeader,
  parseCsv,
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

test('parseInventoryCsv explains a semicolon-separated file', () => {
  const report = parseInventoryCsv('sku;title;on_hand;unit_cost;price\nA;Alpha;10;5;20\n');
  assert.equal(report.rows.length, 0);
  assert.ok(report.issues.some((issue) => issue.message.includes('semicolon-separated')));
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
