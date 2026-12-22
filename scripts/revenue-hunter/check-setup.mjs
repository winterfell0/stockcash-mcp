#!/usr/bin/env node
/** Check which optional integrations are configured, without printing secrets. */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const envPath = join(process.env.HOME || '', '.hermes/.env');
function readEnv(name) {
  if (existsSync(envPath)) {
    const line = readFileSync(envPath, 'utf8').split('\n').find((l) => l.startsWith(name + '='));
    if (line) return line.slice(name.length + 1).trim().replace(/^["']|["']$/g, '');
  }
  return process.env[name] || '';
}
async function check(url, opts) {
  try {
    const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(10000) });
    const text = await r.text();
    return { ok: r.ok, status: r.status, body: text.slice(0, 1000) };
  } catch (e) {
    return { ok: false, status: 0, error: String(e.message) };
  }
}

const out = {};

// Telegram
{
  const token = readEnv('TELEGRAM_BOT_TOKEN');
  const users = readEnv('TELEGRAM_ALLOWED_USERS');
  if (!token) out.telegram = 'missing TELEGRAM_BOT_TOKEN + TELEGRAM_ALLOWED_USERS (+ optional TELEGRAM_HOME_CHANNEL)';
  else {
    const r = await check(`https://api.telegram.org/bot${token}/getMe`);
    let name = null;
    try { name = JSON.parse(r.body).result?.username; } catch {}
    out.telegram = r.ok ? `ok (bot @${name}) allowed_users=${users ? 'set' : 'MISSING'}` : `invalid token (http ${r.status})`;
  }
}

// Stripe (read-only restricted key recommended)
{
  const key = readEnv('STRIPE_SECRET_KEY');
  if (!key) out.stripe = 'missing STRIPE_SECRET_KEY';
  else {
    const r = await check('https://api.stripe.com/v1/subscriptions?status=active&limit=1', { headers: { authorization: `Bearer ${key}` } });
    out.stripe = r.ok ? `ok (${key.startsWith('rk_') ? 'restricted' : 'secret'} key, subscriptions readable)` : `error http ${r.status}: ${r.body.replace(/\s+/g, ' ').slice(0, 140)}`;
  }
}

// Plausible
{
  const key = readEnv('PLAUSIBLE_API_KEY');
  const site = readEnv('PLAUSIBLE_SITE_ID') || 'stockcash.bond';
  if (!key) out.plausible = 'missing PLAUSIBLE_API_KEY';
  else {
    const r = await check('https://plausible.io/api/v2/query', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ site_id: site, date_range: '7d', metrics: ['visitors', 'events'] }),
    });
    out.plausible = r.ok ? `ok (site ${site}, 7d query works)` : `error http ${r.status}: ${r.body.replace(/\s+/g, ' ').slice(0, 160)}`;
  }
}

// X / Reddit
{
  let xurl = false;
  try { execFileSync('which', ['xurl'], { stdio: 'ignore' }); xurl = true; } catch {}
  const xCreds = existsSync(join(process.env.HOME || '', '.xurl'));
  out.x_twitter = xurl && xCreds ? 'ok (xurl + ~/.xurl)' : `not ready (xurl_installed=${xurl}, creds=${xCreds}) — install xurl and authorize owner X account`;
  out.reddit = 'not configured — manual only (sub rules require owner rewrite + mod approval)';
}

console.log(JSON.stringify(out, null, 2));
