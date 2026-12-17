/**
 * stockcash-leads — email capture for the free cheat sheet.
 *
 * POST /subscribe  { email, source? }
 *   → stores { email, source, country, ua, ts } in KV under lead:<ts>:<hash>
 *   → 200 { ok: true }
 * GET /count → { count } (rough, for a sanity check only)
 *
 * No secrets required: the KV binding is the only dependency.
 */

const CORS = {
  'access-control-allow-origin': 'https://stockcash.bond',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'vary': 'Origin',
};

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

    if (request.method !== 'POST') {
      return json({ ok: false, error: 'method_not_allowed' }, 405, cors);
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return json({ ok: false, error: 'invalid_json' }, 400, cors);
    }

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
