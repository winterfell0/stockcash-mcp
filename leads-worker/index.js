/**
 * stockcash-leads — email capture and first-party funnel analytics for stockcash.bond.
 *
 * POST /subscribe  { email, source? }
 *   → stores { email, source, country, ua, ts } in KV under lead:<ts>:<hash>
 *   → 200 { ok: true }
 * GET /count → { count } (rough, for a sanity check only)
 *
 * POST /event { name, v, p? }
 *   → whitelisted funnel event, stored per day per hashed anonymous visitor:
 *     e:<YYYY-MM-DD>:<name>:<visitor-hash> (90 day TTL)
 *   → no IP, email, or raw visitor id stored.
 * GET /funnel?days=7 → per-day unique visitors per event (aggregate only).
 *
 * No secrets required: the KV binding is the only dependency.
 */

const CORS = {
  'access-control-allow-origin': 'https://stockcash.bond',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'vary': 'Origin',
};

export const EVENTS = [
  'page_view',
  'cta_click',
  'upload_start',
  'upload_complete',
  'upload_run_click',
  'first_result_view',
  'own_report_success',
  'report_pro_click',
  'lead_capture',
  'signup_view',
  'signup_start',
  'signup_complete',
  'checkout_start',
];

function corsFor(request) {
  const origin = request.headers.get('origin') || '';
  const allowed =
    origin === 'https://stockcash.bond' ||
    origin === 'https://www.stockcash.bond' ||
    /^https:\/\/[a-z0-9-]+\.stockcash-mcp\.pages\.dev$/.test(origin);
  return allowed ? { ...CORS, 'access-control-allow-origin': origin } : CORS;
}

function json(body, status = 200, cors = CORS) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors },
  });
}

function validEmail(value) {
  if (typeof value !== 'string') return false;
  const email = value.trim();
  if (email.length < 5 || email.length > 254) return false;
  if (/\s/.test(email)) return false;
  return /^[^@]+@[^@.]+\.[^@]{2,}$/.test(email);
}

async function hash(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function dayString(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function safeProps(props) {
  const out = {};
  if (!props || typeof props !== 'object') return out;
  for (const [k, v] of Object.entries(props)) {
    if (!/^[a-z_]{1,24}$/.test(k)) continue;
    out[k] = String(v ?? '').slice(0, 80).replace(/[^\w .:/@-]/g, '');
    if (Object.keys(out).length >= 8) break;
  }
  return out;
}

export async function handleEvent(payload, env, now = new Date()) {
  const name = String(payload?.name || '');
  if (!EVENTS.includes(name)) return { ok: false, error: 'invalid_event' };
  const visitor = String(payload?.v || '').slice(0, 128);
  if (!/^[\w-]{8,128}$/.test(visitor)) return { ok: false, error: 'invalid_visitor' };
  const day = dayString(now);
  const vid = await hash(`${day}:${visitor}`);
  const key = `e:${day}:${name}:${vid}`;
  const record = { name, page: String(payload?.p?.page || '').slice(0, 64), props: safeProps(payload?.p), ts: now.toISOString() };
  await env.LEADS.put(key, JSON.stringify(record), { expirationTtl: 90 * 86400 });
  return { ok: true };
}

export async function funnel(env, days = 7, now = new Date()) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    const day = dayString(d);
    const counts = {};
    let cursor;
    let visitors = new Set();
    do {
      const page = await env.LEADS.list({ prefix: `e:${day}:`, cursor });
      for (const k of page.keys) {
        const parts = k.name.split(':');
        const name = parts[2];
        if (!name) continue;
        counts[name] = (counts[name] || 0) + 1;
        visitors.add(parts[3] || k.name);
      }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    out.push({ date: day, events: counts, visitors: visitors.size });
  }
  return { days: out };
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsFor(request);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method === 'GET' && url.pathname === '/count') {
      let count = 0;
      let cursor;
      do {
        const page = await env.LEADS.list({ prefix: 'lead:', cursor });
        count += page.keys.length;
        cursor = page.list_complete ? undefined : page.cursor;
      } while (cursor);
      return json({ count }, 200, cors);
    }

    if (request.method === 'GET' && url.pathname === '/funnel') {
      const raw = Number(url.searchParams.get('days') || 7);
      const days = Math.min(30, Math.max(1, Number.isFinite(raw) ? Math.floor(raw) : 7));
      return json(await funnel(env, days), 200, cors);
    }

    if (request.method !== 'POST') {
      return json({ ok: false, error: 'method_not_allowed' }, 405, cors);
    }

    if (url.pathname === '/event') {
      const payload = await readBody(request);
      if (!payload) return json({ ok: false, error: 'invalid_json' }, 400, cors);
      const result = await handleEvent(payload, env);
      return json(result, result.ok ? 200 : 400, cors);
    }

    if (url.pathname !== '/subscribe' && url.pathname !== '/') {
      return json({ ok: false, error: 'not_found' }, 404, cors);
    }

    const payload = await readBody(request);
    if (!payload) return json({ ok: false, error: 'invalid_json' }, 400, cors);

    const email = String(payload?.email || '').trim().toLowerCase();
    if (!validEmail(email)) {
      return json({ ok: false, error: 'invalid_email' }, 400, cors);
    }

    const source = String(payload?.source || 'cheat-sheet').slice(0, 64).replace(/[^\w.-]/g, '');
    const id = await hash(email);
    const dedupeKey = `email:${id}`;

    const existing = await env.LEADS.get(dedupeKey);
    if (existing) {
      // Already on the list — pretend success so the form never leaks list membership.
      return json({ ok: true, existing: true }, 200, cors);
    }

    const record = {
      email,
      source,
      country: request.headers.get('cf-ipcountry') || '',
      ua: (request.headers.get('user-agent') || '').slice(0, 180),
      ts: new Date().toISOString(),
    };

    await env.LEADS.put(`lead:${record.ts}:${id}`, JSON.stringify(record));
    await env.LEADS.put(dedupeKey, record.ts);

    return json({ ok: true }, 200, cors);
  },
};
