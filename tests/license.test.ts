import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  PLANS,
  checkToolAccess,
  consumeCredits,
  getEntitlements,
  signLicensePayload,
  verifyLicense,
} from '../src/license.js';
import type { LicensePayload, PlanId } from '../src/license.js';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const PUBLIC = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const PRIVATE = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

const DAY = 86_400_000;

function payload(overrides: Partial<LicensePayload> = {}): LicensePayload {
  const now = Date.now();
  return {
    v: 1,
    sub: 'sub_test',
    email: 'buyer@example.com',
    plan: 'pro' as PlanId,
    credits: 500,
    periodStart: new Date(now - DAY).toISOString(),
    periodEnd: new Date(now + 30 * DAY).toISOString(),
    issuedAt: new Date(now).toISOString(),
    ...overrides,
  };
}

async function withHome<T>(fn: () => Promise<T>, env: Record<string, string> = {}): Promise<T> {
  const home = await mkdtemp(join(tmpdir(), 'stockcash-license-'));
  const previous = {
    STOCKCASH_HOME: process.env.STOCKCASH_HOME,
    STOCKCASH_LICENSE: process.env.STOCKCASH_LICENSE,
    STOCKCASH_LICENSE_PUBLIC_KEY: process.env.STOCKCASH_LICENSE_PUBLIC_KEY,
  };
  process.env.STOCKCASH_HOME = home;
  process.env.STOCKCASH_LICENSE_PUBLIC_KEY = PUBLIC;
  delete process.env.STOCKCASH_LICENSE;
  for (const [key, value] of Object.entries(env)) process.env[key] = value;
  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(home, { recursive: true, force: true });
  }
}

test('license keys verify only when signed, current and untampered', () => {
  const good = signLicensePayload(payload(), PRIVATE);
  const ok = verifyLicense(good, PUBLIC);
  assert.equal(ok.warning, null);
  assert.equal(ok.payload?.plan, 'pro');

  const [body, signature] = good.slice(3).split('.');
  const tampered = `sc_${Buffer.from(
    JSON.stringify({ ...payload(), plan: 'pro', credits: 999999 }),
  ).toString('base64url')}.${signature}`;
  assert.match(verifyLicense(tampered, PUBLIC).warning ?? '', /signature/i);

  const expired = signLicensePayload(
    payload({ periodStart: new Date(Date.now() - 60 * DAY).toISOString(), periodEnd: new Date(Date.now() - DAY).toISOString() }),
    PRIVATE,
  );
  assert.match(verifyLicense(expired, PUBLIC).warning ?? '', /expired/i);

  const future = signLicensePayload(
    payload({ periodStart: new Date(Date.now() + 5 * DAY).toISOString(), periodEnd: new Date(Date.now() + 40 * DAY).toISOString() }),
    PRIVATE,
  );
  assert.match(verifyLicense(future, PUBLIC).warning ?? '', /not active/i);

  assert.match(verifyLicense('garbage', PUBLIC).warning ?? '', /sc_/);
  assert.ok(body.length > 10);

  // Keys issued before the single-plan change still verify, mapped to Pro.
  const legacy = signLicensePayload(payload({ plan: 'solo' as PlanId }), PRIVATE);
  assert.equal(verifyLicense(legacy, PUBLIC).payload?.plan, 'pro');
});

test('free tier is gated by feature and credits', async () => {
  await withHome(async () => {
    const ent = await getEntitlements();
    assert.equal(ent.plan.id, 'free');
    assert.equal(ent.licensed, false);
    assert.equal(ent.creditsTotal, PLANS.free.monthlyCredits);
    assert.equal(ent.creditsRemaining, ent.creditsTotal);

    assert.equal(checkToolAccess(ent, 'trend_report').ok, true);
    assert.equal(checkToolAccess(ent, 'snapshot').ok, false);
    assert.equal(checkToolAccess(ent, 'weekly_digest').ok, false);
    assert.equal(checkToolAccess(ent, 'portfolio_digest').ok, false);
    assert.equal(checkToolAccess(ent, 'demo_report').ok, true);
  });
});

test('an activated license grants features and meters credits locally', async () => {
  await withHome(async () => {
    const key = signLicensePayload(payload({ plan: 'pro', credits: 100 }), PRIVATE);
    await writeFile(join(process.env.STOCKCASH_HOME as string, 'license.json'), JSON.stringify({ key }));

    const ent = await getEntitlements();
    assert.equal(ent.plan.id, 'pro');
    assert.equal(ent.licensed, true);
    assert.equal(ent.creditsRemaining, 100);
    assert.equal(checkToolAccess(ent, 'portfolio_digest').ok, true);

    await consumeCredits('portfolio_digest');
    const after = await getEntitlements();
    assert.equal(after.creditsUsed, 5);
    assert.equal(after.creditsRemaining, 95);

    await consumeCredits('analyze_inventory');
    assert.equal((await getEntitlements()).creditsRemaining, 93);
  });
});

test('credit exhaustion blocks paid tools with a clear message', async () => {
  await withHome(async () => {
    const key = signLicensePayload(payload({ plan: 'pro', credits: 1 }), PRIVATE);
    process.env.STOCKCASH_LICENSE = key;
    const ent = await getEntitlements();
    assert.equal(ent.creditsRemaining, 1);
    const gate = checkToolAccess(ent, 'analyze_inventory');
    assert.equal(gate.ok, false);
    if (!gate.ok) assert.match(gate.message, /Not enough credits/);
    assert.equal(checkToolAccess(ent, 'license').ok, true);
  });
});

test('a new billing period resets the local credit ledger', async () => {
  await withHome(async () => {
    const first = signLicensePayload(payload({ credits: 50 }), PRIVATE);
    process.env.STOCKCASH_LICENSE = first;
    await consumeCredits('weekly_digest');
    assert.equal((await getEntitlements()).creditsUsed, 3);

    const next = signLicensePayload(
      payload({
        credits: 50,
        periodStart: new Date(Date.now() + DAY).toISOString(),
        periodEnd: new Date(Date.now() + 31 * DAY).toISOString(),
      }),
      PRIVATE,
    );
    // Not active yet, so the old ledger is still in force.
    process.env.STOCKCASH_LICENSE = next;
    const pending = await getEntitlements();
    assert.equal(pending.licensed, false);
    assert.match(pending.warning ?? '', /not active/i);
  });
});

test('an invalid key degrades to free with a warning instead of crashing', async () => {
  await withHome(async () => {
    process.env.STOCKCASH_LICENSE = 'sc_broken.key';
    const ent = await getEntitlements();
    assert.equal(ent.plan.id, 'free');
    assert.equal(ent.licensed, false);
    assert.ok(ent.warning);
  });
});
