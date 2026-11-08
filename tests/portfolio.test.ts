import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatPortfolioDigest } from '../src/format-history.js';
import type { PortfolioRow } from '../src/format-history.js';

function row(partial: Partial<PortfolioRow> & { name: string }): PortfolioRow {
  return {
    name: partial.name,
    slug: partial.name.toLowerCase(),
    currency: 'USD',
    cashTied: 0,
    deadCash: 0,
    deadSkuCount: 0,
    overstockSkuCount: 0,
    sluggishCashShare: 0,
    newlyDeadCount: 0,
    recoveryCeiling: 0,
    reorderCapital: 0,
    netCashPlan: 0,
    deadCashDelta: null,
    previousAt: null,
    topAction: null,
    error: null,
    ...partial,
  };
}

test('portfolio digest orders stores by dead cash and keeps currencies apart', () => {
  const report = formatPortfolioDigest(
    [
      row({ name: 'Small', deadCash: 100, cashTied: 1000, topAction: 'Bundle A' }),
      row({ name: 'Big', currency: 'EUR', deadCash: 5000, cashTied: 9000, deadCashDelta: 250 }),
      row({ name: 'Broken', error: 'missing file' }),
    ],
    new Date('2026-11-08T09:00:00Z'),
  );

  assert.ok(report.includes('# Portfolio digest'));
  assert.ok(report.indexOf('**Big**') < report.indexOf('**Small**'));
  assert.ok(report.includes('€'));
  assert.ok(report.includes('+€250'));
  assert.ok(report.includes('The one move per store'));
  assert.ok(report.includes('Bundle A'));
  assert.ok(report.includes('Stores that could not be analysed'));
  assert.ok(report.includes('missing file'));
});

test('portfolio digest is honest when no store has paths', () => {
  const report = formatPortfolioDigest([
    row({ name: 'Empty', error: 'profile has no inventory/orders paths saved' }),
  ]);
  assert.ok(report.includes('No store profile has both CSV paths set yet'));
  assert.ok(report.includes('could not be analysed'));
});
