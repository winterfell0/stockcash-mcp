#!/usr/bin/env node
/**
 * Reddit posting helper for stockcash Revenue Hunter.
 * Uses a Reddit "script" app (password grant OAuth).
 *
 * Env (in ~/.hermes/.env or process env):
 *   REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET, REDDIT_USERNAME, REDDIT_PASSWORD
 * Optional: REDDIT_USER_AGENT (default: stockcash-revenue-hunter/1.0)
 *
 * Commands:
 *   whoami
 *   submit --subreddit FulfillmentByAmazon --title "..." --body-file <path> [--send]
 *   modmail --subreddit FulfillmentByAmazon --subject "..." --body-file <path> [--send]
 *
 * Safe by default: never posts/sends unless --send is passed.
 * Respects subreddit rules: owner must rewrite content; link only after mod approval.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

function readEnv(name) {
  const envPath = join(process.env.HOME || '', '.hermes/.env');
  if (existsSync(envPath)) {
    const line = readFileSync(envPath, 'utf8').split('\n').find((l) => l.startsWith(name + '='));
    if (line) return line.slice(name.length + 1).trim().replace(/^["']|["']$/g, '');
  }
  return process.env[name] || '';
}

function arg(name, fallback = undefined) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

const UA = readEnv('REDDIT_USER_AGENT') || 'stockcash-revenue-hunter/1.0 (+https://stockcash.bond)';

async function token() {
  const id = readEnv('REDDIT_CLIENT_ID');
  const secret = readEnv('REDDIT_CLIENT_SECRET');
  const username = readEnv('REDDIT_USERNAME');
  const password = readEnv('REDDIT_PASSWORD');
  if (!id || !secret || !username || !password) {
    throw Error('Missing Reddit credentials: set REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET, REDDIT_USERNAME, REDDIT_PASSWORD');
  }
  const basic = Buffer.from(`${id}:${secret}`).toString('base64');
  const r = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: {
      authorization: `Basic ${basic}`,
      'content-type': 'application/x-www-form-urlencoded',
      'user-agent': UA,
    },
    body: new URLSearchParams({ grant_type: 'password', username, password }),
    signal: AbortSignal.timeout(15000),
  });
  const text = await r.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error(`Reddit token error http ${r.status}: ${text.slice(0, 120)}`);
  }
  if (!r.ok || !data.access_token) throw Error(`Reddit auth failed: ${JSON.stringify(data).slice(0, 200)}`);
  return data.access_token;
}

async function api(path, body, accessToken) {
  const r = await fetch(`https://oauth.reddit.com${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${accessToken}`,
      'content-type': 'application/x-www-form-urlencoded',
      'user-agent': UA,
    },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(20000),
  });
  const text = await r.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text.slice(0, 200) };
  }
  return { ok: r.ok, status: r.status, data };
}

async function main() {
  const cmd = process.argv[2] || 'whoami';
  const accessToken = await token();

  if (cmd === 'whoami') {
    const r = await fetch('https://oauth.reddit.com/api/v1/me', {
      headers: { authorization: `Bearer ${accessToken}`, 'user-agent': UA },
      signal: AbortSignal.timeout(15000),
    });
    const d = await r.json();
    console.log(JSON.stringify({ ok: r.ok, name: d.name, created_utc: d.created_utc, link_karma: d.link_karma, comment_karma: d.comment_karma }, null, 2));
    if (!r.ok) process.exitCode = 1;
    return;
  }

  const bodyFile = arg('body-file');
  if (!bodyFile) throw Error('provide --body-file <path>');
  const text = readFileSync(bodyFile, 'utf8');
  const subreddit = arg('subreddit');
  if (!subreddit) throw Error('provide --subreddit <name>');
  const send = process.argv.includes('--send');

  if (cmd === 'submit') {
    const title = arg('title');
    if (!title) throw Error('provide --title "..."');
    const payload = { sr: subreddit, kind: 'self', title, text, api_type: 'json', resubmit: 'false' };
    if (!send) {
      console.log(JSON.stringify({ dry_run: true, action: 'submit', subreddit, title, body_chars: text.length }, null, 2));
      return;
    }
    const res = await api('/api/submit', payload, accessToken);
    console.log(JSON.stringify({ ok: res.ok, status: res.status, response: res.data }, null, 2));
    if (!res.ok) process.exitCode = 1;
    return;
  }

  if (cmd === 'modmail') {
    const subject = arg('subject');
    if (!subject) throw Error('provide --subject "..."');
    const payload = { to: `/r/${subreddit}`, subject, text, api_type: 'json' };
    if (!send) {
      console.log(JSON.stringify({ dry_run: true, action: 'modmail', subreddit, subject, body_chars: text.length }, null, 2));
      return;
    }
    const res = await api('/api/compose', payload, accessToken);
    console.log(JSON.stringify({ ok: res.ok, status: res.status, response: res.data }, null, 2));
    if (!res.ok) process.exitCode = 1;
    return;
  }

  throw Error('usage: reddit.mjs [whoami | submit ... | modmail ...]');
}

main().catch((e) => {
  console.error('ERROR:', e.message);
  process.exitCode = 1;
});
