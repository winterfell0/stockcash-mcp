/**
 * Issues a signed license key for a paying customer.
 *
 *   npm run license:issue -- \
 *     --sub sub_123 --email buyer@example.com --plan pro \
 *     --days 31 --credits 500
 *
 * The signing key is read from STOCKCASH_PRIVATE_KEY (PEM) or
 * keys/license-private.pem. Never commit or share the private key.
 *
 * The same payload shape is what a payment webhook (Lemon Squeezy / Polar /
 * Paddle) should sign on subscription_created and subscription_renewed.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { PLANS } from '../src/license.js';
import { signLicensePayload } from '../src/license.js';
import type { LicensePayload, PlanId } from '../src/license.js';

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  return value && !value.startsWith('--') ? value : undefined;
}

async function privateKey(): Promise<string> {
  const inline = process.env.STOCKCASH_PRIVATE_KEY?.trim();
  if (inline && inline.includes('BEGIN PRIVATE KEY')) return inline;
  const path = inline || join(process.cwd(), 'keys', 'license-private.pem');
  return readFile(path, 'utf8');
}

async function main(): Promise<void> {
  const sub = arg('sub');
  const plan = (arg('plan') ?? 'pro') as PlanId;
  const email = arg('email');
  const days = Number(arg('days') ?? '31');
  const creditsArg = arg('credits');
  const topup = Number(arg('topup') ?? '0');

  if (!sub) {
    console.error('Missing --sub (customer/subscription id).');
    process.exit(1);
  }
  if (!(plan in PLANS) || plan === 'free') {
    console.error('--plan must be pro.');
    process.exit(1);
  }
  if (!Number.isFinite(days) || days <= 0 || days > 400) {
    console.error('--days must be between 1 and 400.');
    process.exit(1);
  }

  const now = Date.now();
  const planCredits = PLANS[plan].monthlyAnalyses ?? 0;
  const credits = Number.isFinite(Number(creditsArg))
    ? Number(creditsArg)
    : planCredits + (Number.isFinite(topup) ? topup : 0);

  const payload: LicensePayload = {
    v: 1,
    sub,
    ...(email ? { email } : {}),
    plan,
    credits,
    periodStart: new Date(now).toISOString(),
    periodEnd: new Date(now + days * 86_400_000).toISOString(),
    issuedAt: new Date(now).toISOString(),
  };

  const key = signLicensePayload(payload, await privateKey());

  console.log(`plan:    ${plan}`);
  console.log(`credits: ${credits}`);
  console.log(`period:  ${payload.periodStart} -> ${payload.periodEnd}`);
  console.log('');
  console.log(key);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
