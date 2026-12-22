#!/usr/bin/env node
/**
 * stockcash revenue-hunter collector.
 *
 * Pulls live, public signals for the stockcash SaaS funnel and combines them
 * with the local revenue ledger (revenue-hunter/state.json).
 *
 * Usage:
 *   node scripts/revenue-hunter/collect.mjs           # full snapshot (cron --script)
 *   node scripts/revenue-hunter/collect.mjs --monitor # stable output for --monitor-script
 *   node scripts/revenue-hunter/collect.mjs --json    # machine-readable snapshot
 *
 * No secrets are required. Optional env vars:
 *   OPENROUTER_API_KEY  (falls back to ~/.hermes/.env) for inference cost tracking
 *   STRIPE_SECRET_KEY   (optional) adds active subscription count / MRR from Stripe
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
const HUNTER_DIR = join(REPO, 'revenue-hunter');
const STATE_PATH = join(HUNTER_DIR, 'state.json');
const METRICS_DIR = join(HUNTER_DIR, 'metrics');
const LATEST_PATH = join(METRICS_DIR, 'latest.json');
const HISTORY_PATH = join(METRICS_DIR, 'history.jsonl');

const ARGS = process.argv.slice(2);
const MODE = ARGS.includes('--monitor') ? 'monitor' : ARGS.includes('--json') ? 'json' : 'full';

const ENDPOINTS = {
  site: 'https://stockcash.bond/',
  pricing: 'https://stockcash.bond/pricing.html',
  sitemap: 'https://stockcash.bond/sitemap.xml',
  gateway_health: 'https://mcp.stockcash.bond/health',
  license_health: 'https://api.stockcash.bond/health',
  leads_count: 'https://stockcash-leads.petchag7.workers.dev/count',
  funnel: 'https://stockcash-leads.petchag7.workers.dev/funnel?days=7',
};

function readEnvFile(path) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

async function get(url, { timeoutMs = 12000, headers = {} } = {}) {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      headers: { 'user-agent': 'stockcash-revenue-hunter/1.0', ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, ms: Date.now() - started, text };
  } catch (err) {
    return { ok: false, status: 0, ms: Date.now() - started, error: String(err?.message || err) };
  }
}

function loadState() {
  const fallback = {
    revenue: { mrr_usd: 0, paying_customers: 0, one_time_usd: 0 },
    costs: { fixed_monthly_usd: 1 },
    experiments: [],
    pipeline: [],
  };
  try {
    return { ...fallback, ...JSON.parse(readFileSync(STATE_PATH, 'utf8')) };
  } catch {
    return fallback;
  }
}

async function openrouterUsage() {
  const env = { ...process.env, ...readEnvFile(join(process.env.HOME || '', '.hermes/.env')) };
  const key = env.OPENROUTER_API_KEY;
  if (!key) return null;
  const r = await get('https://openrouter.ai/api/v1/key', { headers: { authorization: `Bearer ${key}` } });
  if (!r.ok) return null;
  try {
    const d = JSON.parse(r.text).data || {};
    if (!Number.isFinite(d.usage_monthly) || !Number.isFinite(d.usage_daily)) return null;
    return {
      usage_total_usd: round(d.usage),
      usage_monthly_usd: round(d.usage_monthly ?? d.usage),
      usage_weekly_usd: round(d.usage_weekly ?? 0),
      usage_daily_usd: round(d.usage_daily ?? 0),
    };
  } catch {
    return null;
  }
}

async function stripeSignals() {
  const env = { ...process.env, ...readEnvFile(join(process.env.HOME || '', '.hermes/.env')) };
  const key = env.STRIPE_SECRET_KEY;
  if (!key) return null;
  const r = await get('https://api.stripe.com/v1/subscriptions?status=active&limit=100', {
    headers: { authorization: `Bearer ${key}` },
  });
  if (!r.ok) return { configured: true, error: `stripe_http_${r.status}` };
  try {
    const body = JSON.parse(r.text);
    const active = (body.data || []).length;
    const mrrCents = (body.data || []).reduce((sum, sub) => {
      const item = sub.items?.data?.[0]?.price;
      if (!item?.unit_amount) return sum;
      const amount = item.unit_amount;
      const interval = item.recurring?.interval;
      const count = item.recurring?.interval_count || 1;
      if (interval === 'year') return sum + amount / (12 * count);
      if (interval === 'week') return sum + (amount * 52) / (12 * count);
      if (interval === 'day') return sum + (amount * 30) / count;
      return sum + amount / count;
    }, 0);
    return { configured: true, active_subscriptions: active, stripe_mrr_usd: round(mrrCents / 100) };
  } catch {
    return { configured: true, error: 'stripe_parse_error' };
  }
}

async function plausibleSignals() {
  const env = { ...process.env, ...readEnvFile(join(process.env.HOME || '', '.hermes/.env')) };
  const key = env.PLAUSIBLE_API_KEY;
  if (!key) return null;
  const siteId = env.PLAUSIBLE_SITE_ID || 'stockcash.bond';
  try {
    const r = await fetch('https://plausible.io/api/v2/query', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ site_id: siteId, date_range: '7d', metrics: ['visitors', 'pageviews', 'events'] }),
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) return { configured: true, error: `plausible_http_${r.status}` };
    const body = await r.json();
    const row = body.results?.[0]?.metrics || [];
    return { configured: true, site_id: siteId, range: '7d', visitors: row[0] ?? null, pageviews: row[1] ?? null, events: row[2] ?? null };
  } catch {
    return { configured: true, error: 'plausible_request_error' };
  }
}

function round(n, digits = 4) {
  const f = 10 ** digits;
  return Math.round((Number(n) || 0) * f) / f;
}

function countTagUrls(xml) {
  return (xml.match(/<url>/g) || []).length;
}

async function collect() {
  const state = loadState();
  const [site, pricing, sitemap, gateway, license, leads, funnelRes, openrouter, stripe, analytics] = await Promise.all([
    get(ENDPOINTS.site),
    get(ENDPOINTS.pricing),
    get(ENDPOINTS.sitemap),
    get(ENDPOINTS.gateway_health),
    get(ENDPOINTS.license_health),
    get(ENDPOINTS.leads_count),
    get(ENDPOINTS.funnel),
    openrouterUsage(),
    stripeSignals(),
    plausibleSignals(),
  ]);

  let leadCount = null;
  try {
    leadCount = JSON.parse(leads.text).count ?? null;
  } catch {}
  let funnelData = null;
  try {
    funnelData = JSON.parse(funnelRes.text);
  } catch {}
  let healthy = { gateway: false, license: false };
  try {
    healthy.gateway = JSON.parse(gateway.text).ok === true;
  } catch {}
  try {
    healthy.license = JSON.parse(license.text).ok === true;
  } catch {}

  const pricingOk = pricing.ok && /\$19/.test(pricing.text) && /\$190/.test(pricing.text);
  const sitemapUrls = sitemap.ok ? countTagUrls(sitemap.text) : null;

  const stripeLive = stripe?.configured && !stripe.error;
  const mrr = stripeLive ? Number(stripe.stripe_mrr_usd || 0) : Number(state.revenue?.mrr_usd || 0);
  const fixed = Number(state.costs?.fixed_monthly_usd || 0);
  const variable = openrouter?.usage_monthly_usd ?? null;
  const totalCosts = variable === null ? null : round(fixed + variable, 2);
  const net = totalCosts === null ? null : round(mrr - totalCosts, 2);
  const paying = stripeLive ? Number(stripe.active_subscriptions || 0) : Number(state.revenue?.paying_customers || 0);

  const snapshot = {
    ts: new Date().toISOString(),
    services: {
      site: { ok: site.ok, status: site.status, ms: site.ms },
      pricing: { ok: pricing.ok, status: pricing.status, pricing_ok: pricingOk },
      sitemap: { ok: sitemap.ok, urls: sitemapUrls },
      gateway: { ok: gateway.ok, healthy: healthy.gateway, status: gateway.status },
      license: { ok: license.ok, healthy: healthy.license, status: license.status },
      leads: { ok: leads.ok, count: leadCount },
    },
    revenue: {
      mrr_usd: mrr,
      paying_customers: paying,
      one_time_usd: Number(state.revenue?.one_time_usd || 0),
      active_experiments: (state.experiments || []).filter((e) => !['killed', 'done', 'archived'].includes(e.status)).length,
      pending_approval: (state.pipeline || []).filter((p) => p.status === 'needs_approval').length,
      pipeline_open: (state.pipeline || []).filter((p) => ['draft', 'queued', 'sent', 'replied', 'needs_approval'].includes(p.status)).length,
    },
    costs: {
      fixed_monthly_usd: fixed,
      inference_monthly_usd: variable,
      total_monthly_usd: totalCosts,
    },
    funnel: funnelData,
    openrouter,
    stripe,
    analytics,
    unit_economics: {
      net_monthly_usd: net,
      self_sustaining: totalCosts === null ? null : mrr >= totalCosts && mrr > 0,
      customers_to_cover_costs: totalCosts === null ? null : Math.max(1, Math.ceil(totalCosts / 19)),
      gap_to_break_even_usd: totalCosts === null ? null : Math.max(0, round(totalCosts - mrr, 2)),
    },
  };
  return snapshot;
}

function deltaText(prev, snap) {
  if (!prev) return '- No prior snapshot; baseline recorded.';
  const lines = [];
  const dl = (prev.services?.leads?.count ?? 0);
  const nl = (snap.services?.leads?.count ?? 0);
  if (dl !== nl) lines.push(`- Leads: ${dl} -> ${nl} (${nl - dl >= 0 ? '+' : ''}${nl - dl})`);
  if ((prev.revenue?.mrr_usd ?? 0) !== snap.revenue.mrr_usd) {
    lines.push(`- MRR: $${prev.revenue?.mrr_usd ?? 0} -> $${snap.revenue.mrr_usd}`);
  }
  if ((prev.services?.sitemap?.urls ?? 0) !== (snap.services?.sitemap?.urls ?? 0)) {
    lines.push(`- Indexed pages: ${prev.services?.sitemap?.urls ?? '?'} -> ${snap.services?.sitemap?.urls ?? '?'}`);
  }
  for (const key of ['gateway', 'license']) {
    const was = prev.services?.[key]?.healthy;
    const now = snap.services[key].healthy;
    if (was !== now) lines.push(`- ${key} health: ${was ? 'up' : 'down'} -> ${now ? 'up' : 'down'}`);
  }
  return lines.length ? lines.join('\n') : '- No material change since previous snapshot.';
}

function monitorFingerprint(snap) {
  return JSON.stringify({
    site: snap.services.site.ok,
    gateway: snap.services.gateway.healthy,
    license: snap.services.license.healthy,
    pricing_ok: snap.services.pricing.pricing_ok,
    leads: snap.services.leads.count,
    mrr: snap.revenue.mrr_usd,
    paying: snap.revenue.paying_customers,
  });
}

function formatFull(snap, prev, state) {
  const s = snap.services;
  const u = snap.unit_economics;
  const lines = [];
  lines.push(`# stockcash Revenue Hunter Snapshot — ${snap.ts}`);
  lines.push('');
  lines.push('## Live services');
  lines.push(`- site stockcash.bond: ${s.site.ok ? `UP (${s.site.ms}ms)` : `DOWN (${s.site.status})`}`);
  lines.push(`- pricing page ($19/$190 present): ${s.pricing.pricing_ok ? 'OK' : 'CHECK FAILED'}`);
  lines.push(`- sitemap pages: ${s.sitemap.urls ?? 'unknown'}`);
  lines.push(`- MCP gateway health: ${s.gateway.healthy ? 'OK' : 'FAIL'} | License API health: ${s.license.healthy ? 'OK' : 'FAIL'}`);
  lines.push(`- Leads captured: ${s.leads.count ?? 'unknown (endpoint failed)'}`);
  lines.push('');
  lines.push('## Money');
  lines.push(`- MRR: $${snap.revenue.mrr_usd} from ${snap.revenue.paying_customers} paying customer(s) [${snap.stripe?.configured && !snap.stripe.error ? 'Stripe live' : 'owner ledger'}]; one-time: $${snap.revenue.one_time_usd}`);
  if (!snap.openrouter) lines.push('- Key usage unavailable; costs, net and break-even unknown.');
  else {
  lines.push(`- Fixed estimate + shared key month-to-date usage: $${snap.costs.total_monthly_usd} (fixed $${snap.costs.fixed_monthly_usd} + inference $${snap.costs.inference_monthly_usd})`);
  lines.push(`- Net monthly: $${u.net_monthly_usd} | Self-sustaining: ${u.self_sustaining ? 'YES' : 'NO'}`);
  lines.push(`- Break-even: ${u.customers_to_cover_costs} Pro customer(s) at $19/mo; gap $${u.gap_to_break_even_usd}`);
  lines.push(`- OpenRouter usage: daily $${snap.openrouter.usage_daily_usd} / weekly $${snap.openrouter.usage_weekly_usd} / monthly $${snap.openrouter.usage_monthly_usd}`);
  }
  if (snap.funnel?.days) {
    const totals = {};
    let visitors = 0;
    for (const d of snap.funnel.days) {
      visitors += d.visitors || 0;
      for (const [k, v] of Object.entries(d.events || {})) totals[k] = (totals[k] || 0) + v;
    }
    lines.push(`- First-party funnel (7d, daily unique visitors summed): visitors=${visitors} ${Object.entries(totals).map(([k, v]) => `${k}=${v}`).join(' ') || '(no events yet)'}`);
  } else lines.push('- First-party funnel: unavailable (leads worker /funnel failed)');
  if (snap.analytics?.configured) lines.push(snap.analytics.error ? `- Analytics: ${snap.analytics.error}` : `- Analytics (7d): visitors=${snap.analytics.visitors} pageviews=${snap.analytics.pageviews} events=${snap.analytics.events}`);
  else lines.push('- Plausible API: not configured (first-party funnel above is the primary source)');
  if (snap.stripe?.configured) lines.push(`- Stripe: active=${snap.stripe.active_subscriptions ?? '?'} mrr=${snap.stripe.stripe_mrr_usd ?? '?'} ${snap.stripe.error || ''}`);
  lines.push(`- Active experiments: ${snap.revenue.active_experiments}; open pipeline items: ${snap.revenue.pipeline_open} (needs_approval: ${snap.revenue.pending_approval ?? 0})`);
  lines.push('');
  lines.push('## Since last snapshot');
  lines.push(deltaText(prev, snap));
  lines.push('');
  lines.push('## Current top plays (from state.json)');
  const top = (state.backlog || []).slice(0, 5);
  if (top.length) for (const item of top) lines.push(`- [${item.status || 'open'}] ${item.title}${item.hypothesis ? ` — ${item.hypothesis}` : ''}`);
  else lines.push('- (none recorded)');
  return lines.join('\n');
}

const snap = await collect();
mkdirSync(METRICS_DIR, { recursive: true });

let prev = null;
if (existsSync(LATEST_PATH)) {
  try {
    prev = JSON.parse(readFileSync(LATEST_PATH, 'utf8'));
  } catch {}
}

if (MODE === 'monitor') {
  // Stable output: no timestamps, so identical state yields identical bytes and the
  // Hermes --monitor-script hash suppresses unnecessary agent runs.
  process.stdout.write(monitorFingerprint(snap));
  process.exit(0);
}

if (MODE === 'json') {
  process.stdout.write(JSON.stringify(snap, null, 2) + '\n');
  process.exit(0);
}

const state = loadState();
writeFileSync(LATEST_PATH, JSON.stringify(snap, null, 2) + '\n');
appendFileSync(HISTORY_PATH, JSON.stringify({ ...snap, services: snap.services }) + '\n');
process.stdout.write(formatFull(snap, prev, state) + '\n');
