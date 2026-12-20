import { createPublicKey, sign, verify } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { stockcashHome } from './store.js';

/**
 * Offline licensing.
 *
 * The server never calls home. A license is a signed, short-lived token:
 *
 *   sc_<base64url(payload)>.<base64url(ed25519 signature)>
 *
 * The private key stays with the seller (the business) and signs keys whenever a
 * payment webhook fires. The MCP server only carries the public key, so it can
 * verify a key with zero network access.
 */

/** Public half of the license-signing key. Rotate together with keys/private. */
export const LICENSE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAgf6TRRbk3fiKUliG4fk9MLAgedt8T7aAZ2FifZAhxKo=
-----END PUBLIC KEY-----`;

/** Test/self-host override, read at call time. */
export function activePublicKey(): string {
  const override = process.env.STOCKCASH_LICENSE_PUBLIC_KEY?.trim();
  return override && override.includes('BEGIN PUBLIC KEY') ? override : LICENSE_PUBLIC_KEY;
}

export type PlanId = 'free' | 'pro';

export type LicensePayload = {
  v: 1;
  /** Customer / subscription id. Used to keep credit ledgers apart. */
  sub: string;
  email?: string;
  plan: PlanId;
  /** Legacy field: nothing is metered by credits any more. Ignored on read. */
  credits?: number;
  /** ISO timestamps. periodEnd is also the hard expiry for offline use. */
  periodStart: string;
  periodEnd: string;
  issuedAt: string;
};

export type Feature =
  | 'reports'
  | 'trend'
  | 'reorder'
  | 'snapshot'
  | 'digest'
  | 'portfolio'
  | 'json';

export type PlanDefinition = {
  id: PlanId;
  label: string;
  priceUsd: number;
  /** Full analyses included per calendar month. null = unlimited. */
  monthlyAnalyses: number | null;
  /** null = unlimited. */
  maxSkus: number | null;
  maxStores: number | null;
  features: Feature[];
};

/** Full analyses a seller gets each month for free. */
export const FREE_ANALYSES_PER_MONTH = 5;

export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: 'free',
    label: 'Free',
    priceUsd: 0,
    monthlyAnalyses: FREE_ANALYSES_PER_MONTH,
    maxSkus: 50,
    maxStores: 1,
    features: ['reports', 'trend', 'json'],
  },
  pro: {
    id: 'pro',
    label: 'Pro',
    priceUsd: 19,
    monthlyAnalyses: null,
    maxSkus: null,
    maxStores: null,
    features: ['reports', 'trend', 'reorder', 'snapshot', 'digest', 'portfolio', 'json'],
  },
};

/** Older keys (solo/agency) map onto the single paid plan. */
export function normalisePlan(value: unknown): PlanId | null {
  if (value === 'free' || value === 'pro') return value;
  if (value === 'solo' || value === 'agency') return 'pro';
  return null;
}

/**
 * Tools that never count against the monthly allowance: they either tell the
 * seller what is wrong with their file, or report the plan itself.
 */
const UNMETERED_TOOLS = new Set(['validate_exports', 'license', 'store_profile', 'demo_report']);

/** 1 = uses one of the included analyses. 0 = always free to call. */
export function analysisCost(tool: string): number {
  return UNMETERED_TOOLS.has(tool) ? 0 : 1;
}

export const TOOL_FEATURES: Record<string, Feature> = {
  trend_report: 'trend',
  reorder_plan: 'reorder',
  snapshot: 'snapshot',
  weekly_digest: 'digest',
  portfolio_digest: 'portfolio',
};

export type CreditsLedger = {
  sub: string;
  periodStart: string;
  periodEnd: string;
  used: number;
};

export type Entitlements = {
  plan: PlanDefinition;
  licensed: boolean;
  /** Where the entitlement came from. 'hosted' is supplied by the gateway. */
  source: 'env' | 'file' | 'none' | 'hosted';
  sub: string | null;
  email: string | null;
  /** null = unlimited (Pro). */
  analysesTotal: number | null;
  analysesUsed: number;
  /** null = unlimited (Pro). */
  analysesRemaining: number | null;
  periodStart: string;
  periodEnd: string;
  /** Human-readable reason the license was rejected, if any. */
  warning: string | null;
  rawLicense: string | null;
};

/* -------------------------------------------------------------------------- */
/* Key format                                                                 */
/* -------------------------------------------------------------------------- */

function b64urlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function b64urlDecode(input: string): Buffer {
  return Buffer.from(input, 'base64url');
}

export function signLicensePayload(payload: LicensePayload, privateKeyPem: string): string {
  const body = b64urlEncode(JSON.stringify(payload));
  const signature = sign(null, Buffer.from(body), privateKeyPem);
  return `sc_${body}.${b64urlEncode(signature)}`;
}

export type VerifiedLicense = { payload: LicensePayload; warning: null } | { payload: null; warning: string };

export function verifyLicense(
  key: string,
  publicKeyPem: string = activePublicKey(),
  now: number = Date.now(),
): VerifiedLicense {
  const trimmed = key.trim();
  if (!trimmed.startsWith('sc_')) return { payload: null, warning: 'License key does not start with sc_.' };
  const [body, signature] = trimmed.slice(3).split('.');
  if (!body || !signature) return { payload: null, warning: 'License key is malformed.' };

  let payload: LicensePayload;
  try {
    const ok = verify(
      null,
      Buffer.from(body),
      createPublicKey(publicKeyPem),
      b64urlDecode(signature),
    );
    if (!ok) return { payload: null, warning: 'License signature is invalid.' };
    payload = JSON.parse(b64urlDecode(body).toString('utf8')) as LicensePayload;
  } catch {
    return { payload: null, warning: 'License key could not be verified.' };
  }

  if (payload.v !== 1) return { payload: null, warning: 'Unsupported license version.' };
  const plan = normalisePlan(payload.plan);
  if (!plan) return { payload: null, warning: `Unknown plan "${payload.plan}".` };
  payload.plan = plan;
  const end = Date.parse(payload.periodEnd);
  const start = Date.parse(payload.periodStart);
  if (!Number.isFinite(end) || !Number.isFinite(start)) {
    return { payload: null, warning: 'License period is invalid.' };
  }
  if (now >= end) return { payload: null, warning: `License expired on ${payload.periodEnd}.` };
  if (now < start) return { payload: null, warning: 'License is not active yet.' };

  return { payload, warning: null };
}

/* -------------------------------------------------------------------------- */
/* Local state                                                                */
/* -------------------------------------------------------------------------- */

function licensePath(): string {
  return join(stockcashHome(), 'license.json');
}

function creditsPath(): string {
  return join(stockcashHome(), 'credits.json');
}

function currentMonth(now: number): { start: string; end: string } {
  const date = new Date(now);
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}

async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function loadLedger(): Promise<CreditsLedger | null> {
  const raw = await readText(creditsPath());
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CreditsLedger;
  } catch {
    return null;
  }
}

async function saveLedger(ledger: CreditsLedger): Promise<void> {
  await mkdir(stockcashHome(), { recursive: true });
  await writeFile(creditsPath(), `${JSON.stringify(ledger, null, 2)}\n`, 'utf8');
}

/* -------------------------------------------------------------------------- */
/* Entitlements                                                               */
/* -------------------------------------------------------------------------- */

export async function getEntitlements(now: number = Date.now()): Promise<Entitlements> {
  const envKey = process.env.STOCKCASH_LICENSE?.trim();
  const fileKey = envKey ? null : await readLicenseFile();
  const rawLicense = envKey || fileKey || null;
  const source: Entitlements['source'] = envKey ? 'env' : fileKey ? 'file' : 'none';

  const month = currentMonth(now);
  let warning: string | null = null;

  if (rawLicense) {
    const result = verifyLicense(rawLicense, activePublicKey(), now);
    if (result.payload) {
      const payload = result.payload;
      const plan = PLANS[payload.plan];
      let ledger = await loadLedger();
      if (
        !ledger ||
        ledger.sub !== payload.sub ||
        ledger.periodStart !== payload.periodStart ||
        ledger.periodEnd !== payload.periodEnd
      ) {
        ledger = {
          sub: payload.sub,
          periodStart: payload.periodStart,
          periodEnd: payload.periodEnd,
          used: 0,
        };
        await saveLedger(ledger);
      }
      const total = plan.monthlyAnalyses;
      return {
        plan,
        licensed: true,
        source,
        sub: payload.sub,
        email: payload.email ?? null,
        analysesTotal: total,
        analysesUsed: ledger.used,
        analysesRemaining: total === null ? null : Math.max(0, total - ledger.used),
        periodStart: payload.periodStart,
        periodEnd: payload.periodEnd,
        warning: null,
        rawLicense,
      };
    }
    warning = result.warning;
  }

  // No valid license: free plan on a calendar month, same ledger shape.
  let ledger = await loadLedger();
  if (!ledger || ledger.sub !== 'free' || ledger.periodStart !== month.start) {
    ledger = { sub: 'free', periodStart: month.start, periodEnd: month.end, used: 0 };
    await saveLedger(ledger);
  }
  const plan = PLANS.free;
  return {
    plan,
    licensed: false,
    source,
    sub: null,
    email: null,
    analysesTotal: plan.monthlyAnalyses,
    analysesUsed: ledger.used,
    analysesRemaining:
      plan.monthlyAnalyses === null ? null : Math.max(0, plan.monthlyAnalyses - ledger.used),
    periodStart: month.start,
    periodEnd: month.end,
    warning,
    rawLicense,
  };
}

export type LicenseGate =
  | { ok: true; cost: number }
  | { ok: false; message: string; cost: number };

export function checkToolAccess(ent: Entitlements, tool: string): LicenseGate {
  const cost = analysisCost(tool);
  const required = TOOL_FEATURES[tool];
  if (required && !ent.plan.features.includes(required)) {
    return {
      ok: false,
      cost,
      message: `The ${ent.plan.label} plan does not include \`${tool}\` (it needs the "${required}" feature, which comes with Pro at $19/month).`,
    };
  }
  // Hosted accounts are enforced at the gateway; the backend only gates features.
  if (ent.source !== 'hosted' && cost > 0 && ent.analysesRemaining !== null && ent.analysesRemaining <= 0) {
    return {
      ok: false,
      cost,
      message: `You have used all ${ent.analysesTotal} free analyses for this month (${ent.periodStart.slice(0, 10)} → ${ent.periodEnd.slice(0, 10)}). Upgrade to Pro ($19/month, unlimited analyses) to keep going, or wait for next month's reset. This attempt cost you nothing.`,
    };
  }
  return { ok: true, cost };
}

/** Records one used analysis after a successful call. Never throws for a metering write. */
export async function consumeAnalyses(
  tool: string,
  now: number = Date.now(),
): Promise<void> {
  const cost = analysisCost(tool);
  if (cost <= 0) return;
  const ent = await getEntitlements(now);
  if (ent.analysesRemaining === null) return; // unlimited plan: nothing to count
  await saveLedger({
    sub: ent.sub ?? 'free',
    periodStart: ent.periodStart,
    periodEnd: ent.periodEnd,
    used: ent.analysesUsed + cost,
  });
}

export async function activateLicense(key: string, now: number = Date.now()): Promise<Entitlements> {
  const result = verifyLicense(key, activePublicKey(), now);
  if (!result.payload) throw new Error(result.warning);
  await mkdir(stockcashHome(), { recursive: true });
  await writeFile(licensePath(), `${JSON.stringify({ key: key.trim() }, null, 2)}\n`, 'utf8');

  const ledger = await loadLedger();
  if (
    !ledger ||
    ledger.sub !== result.payload.sub ||
    ledger.periodStart !== result.payload.periodStart
  ) {
    await saveLedger({
      sub: result.payload.sub,
      periodStart: result.payload.periodStart,
      periodEnd: result.payload.periodEnd,
      used: 0,
    });
  }
  return getEntitlements(now);
}

export async function deactivateLicense(): Promise<void> {
  await rm(licensePath(), { force: true });
  await rm(creditsPath(), { force: true });
}

/** Reads the stored key (file only; env wins at runtime). */
export async function readLicenseFile(): Promise<string | null> {
  const raw = await readText(licensePath());
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { key?: string };
    return typeof parsed.key === 'string' ? parsed.key : raw.trim();
  } catch {
    return raw.trim() || null;
  }
}

export function encodeLicensePayload(payload: LicensePayload, privateKeyPem: string): string {
  return signLicensePayload(payload, privateKeyPem);
}
