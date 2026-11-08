#!/usr/bin/env node
/**
 * End-to-end smoke test over stdio against the built server.
 *
 *   npm run build && npm run smoke
 */
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

import { signLicensePayload } from '../dist/license.js';

const storeHome = mkdtempSync(join(tmpdir(), 'stockcash-smoke-'));
const env = Object.fromEntries(
  Object.entries(process.env).filter(([, value]) => value !== undefined),
);

// The smoke test exercises paid tools, so mint a short-lived test license with
// an ephemeral keypair. The public key is fed to the server at start.
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const now = Date.now();
const license = signLicensePayload(
  {
    v: 1,
    sub: 'smoke-sub',
    email: 'smoke@example.com',
    plan: 'pro',
    credits: 500,
    periodStart: new Date(now - 60_000).toISOString(),
    periodEnd: new Date(now + 86_400_000).toISOString(),
    issuedAt: new Date(now).toISOString(),
  },
  privatePem,
);

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ['dist/index.js'],
  stderr: 'inherit',
  env: {
    ...env,
    STOCKCASH_HOME: storeHome,
    STOCKCASH_LICENSE: license,
    STOCKCASH_LICENSE_PUBLIC_KEY: publicPem,
  },
});

const client = new Client({ name: 'stockcash-smoke', version: '0.0.0' }, { capabilities: {} });
await client.connect(transport);

const { tools } = await client.listTools();
const names = tools.map((tool) => tool.name).sort();
console.log(`tools (${names.length}): ${names.join(', ')}`);

for (const expected of [
  'analyze_inventory',
  'bundle_ideas',
  'cash_summary',
  'dead_stock_report',
  'demo_report',
  'license',
  'portfolio_digest',
  'reorder_plan',
  'snapshot',
  'store_profile',
  'trend_report',
  'validate_exports',
  'weekly_digest',
]) {
  assert.ok(names.includes(expected), `missing tool: ${expected}`);
}

const demo = await client.callTool({
  name: 'demo_report',
  arguments: { topN: 3, saveTo: 'examples/.demo' },
});
assert.ok(!demo.isError, `demo_report failed: ${demo.content?.[0]?.text ?? ''}`);
const demoText = demo.content[0].text;
assert.ok(demoText.includes('# Inventory cash report'), 'demo report missing heading');
assert.ok(demoText.includes('Sample files written'), 'demo report did not save sample files');
console.log(`demo_report: ${demoText.length} chars, saved CSVs to examples/demo/`);

const validation = await client.callTool({
  name: 'validate_exports',
  arguments: {
    inventoryPath: 'examples/sample-inventory.csv',
    ordersPath: 'examples/sample-orders.csv',
  },
});
assert.ok(!validation.isError, `validate_exports failed: ${validation.content?.[0]?.text ?? ''}`);
assert.ok(validation.content[0].text.includes('# Export validation'));
console.log('validate_exports: ok');

for (const tool of ['cash_summary', 'dead_stock_report', 'reorder_plan', 'bundle_ideas', 'analyze_inventory']) {
  const result = await client.callTool({
    name: tool,
    arguments: {
      inventoryPath: 'examples/sample-inventory.csv',
      ordersPath: 'examples/sample-orders.csv',
      topN: 5,
    },
  });
  assert.ok(!result.isError, `${tool} failed: ${result.content?.[0]?.text ?? ''}`);
  const text = result.content[0].text;
  assert.ok(text.length > 300, `${tool} returned suspiciously little text`);
  console.log(`${tool}: ${text.length} chars`);
}

const json = await client.callTool({
  name: 'analyze_inventory',
  arguments: {
    inventoryPath: 'examples/sample-inventory.csv',
    ordersPath: 'examples/sample-orders.csv',
    format: 'json',
  },
});
const parsed = JSON.parse(json.content[0].text);
assert.ok(parsed.totals.skuCount === 12, 'json totals should cover 12 SKUs');
console.log(`json format: skuCount=${parsed.totals.skuCount}, cashTied=${parsed.totals.cashTied}`);

const bad = await client.callTool({ name: 'cash_summary', arguments: {} });
assert.equal(bad.isError, true, 'missing CSV should return an error result');
console.log('missing-input error path: ok');

/* -------------------------------------------------------------------------- */
/* v0.2: store profile, snapshot, trend, digest                               */
/* -------------------------------------------------------------------------- */

const profile = await client.callTool({
  name: 'store_profile',
  arguments: {
    action: 'save',
    name: 'smoke-store',
    currency: 'USD',
    inventoryPath: 'examples/sample-inventory.csv',
    ordersPath: 'examples/sample-orders.csv',
    windowDays: 84,
  },
});
assert.ok(!profile.isError, `store_profile failed: ${profile.content?.[0]?.text ?? ''}`);
assert.ok(profile.content[0].text.includes('Store profile saved'));

const profileList = await client.callTool({ name: 'store_profile', arguments: { action: 'list' } });
assert.ok(profileList.content[0].text.includes('smoke-store'));
console.log('store_profile save + list: ok');

const trend = await client.callTool({
  name: 'trend_report',
  arguments: { store: 'smoke-store' },
});
assert.ok(!trend.isError, `trend_report failed: ${trend.content?.[0]?.text ?? ''}`);
assert.ok(trend.content[0].text.includes('# Trend report'));
assert.ok(trend.content[0].text.includes('Momentum inside the window'));
console.log(`trend_report: ${trend.content[0].text.length} chars`);

const snap = await client.callTool({ name: 'snapshot', arguments: { store: 'smoke-store' } });
assert.ok(!snap.isError, `snapshot failed: ${snap.content?.[0]?.text ?? ''}`);
assert.ok(snap.content[0].text.includes('Snapshot saved'));
assert.ok(snap.content[0].text.includes('baseline'));

const snap2 = await client.callTool({ name: 'snapshot', arguments: { store: 'smoke-store' } });
assert.ok(snap2.content[0].text.includes('What changed'), 'second snapshot should diff');
console.log('snapshot x2 (baseline + diff): ok');

const digest = await client.callTool({
  name: 'weekly_digest',
  arguments: { store: 'smoke-store' },
});
assert.ok(!digest.isError, `weekly_digest failed: ${digest.content?.[0]?.text ?? ''}`);
assert.ok(digest.content[0].text.includes('# Weekly digest — smoke-store'));
assert.ok(digest.content[0].text.includes('Since the last run'));
assert.ok(digest.content[0].text.includes("This week's moves"));
console.log(`weekly_digest: ${digest.content[0].text.length} chars`);

const portfolio = await client.callTool({ name: 'portfolio_digest', arguments: {} });
assert.ok(!portfolio.isError, `portfolio_digest failed: ${portfolio.content?.[0]?.text ?? ''}`);
assert.ok(portfolio.content[0].text.includes('# Portfolio digest'));
assert.ok(portfolio.content[0].text.includes('smoke-store'));
console.log(`portfolio_digest: ${portfolio.content[0].text.length} chars`);

const licenseStatus = await client.callTool({ name: 'license', arguments: {} });
assert.ok(!licenseStatus.isError, `license failed: ${licenseStatus.content?.[0]?.text ?? ''}`);
assert.ok(licenseStatus.content[0].text.includes('Pro'));
assert.ok(licenseStatus.content[0].text.includes('Credits:'));
console.log('license status: ok');

const removed = await client.callTool({
  name: 'store_profile',
  arguments: { action: 'delete', name: 'smoke-store', purgeHistory: true },
});
assert.ok(removed.content[0].text.includes('deleted'));
console.log('store_profile delete + purge: ok');

await client.close();
rmSync(storeHome, { recursive: true, force: true });
console.log('\nSMOKE TEST PASSED');
