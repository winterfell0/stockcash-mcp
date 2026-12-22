import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreItem, classifyText, updateSignals } from './queue.mjs';
import { upsertContact, dueFollowUps, summarize } from './crm.mjs';
import { budgetDecision } from './work.mjs';

test('queue classifies seller pain and rejects promo', () => {
  assert.equal(classifyText('[Offer] Free template for dead stock'), null);
  const c = classifyText('What do you do with leftover holiday stock? My Shopify inventory is not selling');
  assert.equal(c.topic, 'stock');
  assert.ok(c.base >= 60);
});

test('queue scores fresh, learned from won/lost outcomes', () => {
  const now = Date.now();
  const item = { date: now, base: 70 };
  assert.equal(scoreItem(item, []), 80);
  assert.ok(scoreItem(item, [{ outcome: 'won' }, { outcome: 'won' }]) > scoreItem(item, [{ outcome: 'lost' }, { outcome: 'lost' }]));
});

test('queue dedupes sources and drops stale threads', () => {
  const now = Date.now();
  const db = { items: {} };
  const hits = [{ objectID: '123', created_at_i: Math.floor(now / 1000) - 60, title: 'Dead stock in Shopify, what do you do?' }];
  updateSignals(db, {}, { contacts: [] }, { now, hnBatches: [hits], shopifyBatches: [] });
  assert.ok(db.items['123']);
  const old = [{ objectID: '124', created_at_i: Math.floor(now / 1000) - 8 * 86400, title: 'Dead stock in Shopify?' }];
  updateSignals(db, {}, { contacts: [] }, { now, hnBatches: [old], shopifyBatches: [] });
  assert.equal(db.items['124'], undefined);
});

test('crm enforces consent, dedupes, finds due follow-ups and summarizes', () => {
  const db = { contacts: [] };
  assert.throws(() => upsertContact(db, { key: 'a', stage: 'contacted', consent: 'unknown' }));
  upsertContact(db, { key: 'a', consent: 'granted', stage: 'contacted', next_follow_up: '2026-12-21', topic: 'stock' });
  upsertContact(db, { key: 'a', notes: 'updated' });
  assert.equal(db.contacts.length, 1);
  assert.equal(db.contacts[0].notes, 'updated');
  assert.equal(dueFollowUps(db, '2026-12-21').length, 1);
  assert.equal(dueFollowUps(db, '2026-12-20').length, 0);
  assert.equal(summarize(db).due, 1);
  const won = upsertContact(db, { key: 'a', stage: 'customer', outcome: 'won' });
  assert.equal(won.outcome, 'won');
  assert.equal(dueFollowUps(db, '2026-12-21').length, 0);
});

test('budget gate fails closed and enforces daily/monthly caps', () => {
  const cfg = { ai: { enabled: true, daily_cap_usd: 0.3, monthly_cap_usd: 3, min_remaining_usd: 0.05 } };
  assert.equal(budgetDecision(null, cfg).reason, 'usage_unavailable_fail_closed');
  assert.equal(budgetDecision({ usage_daily: 0.26, usage_monthly: 1 }, cfg).reason, 'daily_reserve_required');
  assert.equal(budgetDecision({ usage_daily: 0.1, usage_monthly: 3 }, cfg).reason, 'monthly_cap_reached (3/3)');
  assert.equal(budgetDecision({ usage_daily: 0.1, usage_monthly: 1 }, cfg).ok, true);
});

import worker, { handleEvent, funnel, EVENTS } from '../../leads-worker/index.js';

function kv() {
  const m = new Map();
  return {
    m,
    async put(k, v, opts) { m.set(k, { v, opts }); },
    async get(k) { return m.get(k)?.v ?? null; },
    async list({ prefix = '', cursor } = {}) {
      const keys = [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name }));
      return { keys, list_complete: true };
    },
  };
}

test('analytics worker accepts whitelisted events, dedupes visitor/day, rejects bad input', async () => {
  const env = { LEADS: kv() };
  const now = new Date('2026-12-22T10:00:00Z');
  assert.equal((await handleEvent({ name: 'cta_click', v: 'visitor-123' }, env, now)).ok, true);
  assert.equal((await handleEvent({ name: 'cta_click', v: 'visitor-123' }, env, now)).ok, true);
  assert.equal((await handleEvent({ name: 'cta_click', v: 'visitor-456' }, env, now)).ok, true);
  assert.equal((await handleEvent({ name: 'evil_event', v: 'visitor-123' }, env, now)).error, 'invalid_event');
  assert.equal((await handleEvent({ name: 'page_view', v: 'x' }, env, now)).error, 'invalid_visitor');
  const f = await funnel(env, 1, now);
  assert.equal(f.days[0].events.cta_click, 2);
  assert.equal(f.days[0].visitors, 2);
  assert.ok(EVENTS.includes('upload_complete'));
});

test('analytics worker serves /funnel and rejects non-allowlisted origins without reflecting them', async () => {
  const env = { LEADS: kv() };
  const post = await worker.fetch(new Request('https://leads.example/event', {
    method: 'POST',
    headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'page_view', v: 'visitor-123' }),
  }), env);
  assert.equal(post.status, 200);
  assert.equal(post.headers.get('access-control-allow-origin'), 'https://stockcash.bond');
  const get = await worker.fetch(new Request('https://leads.example/funnel?days=1', { method: 'GET' }), env);
  assert.equal(get.status, 200);
  const body = await get.json();
  assert.equal(body.days.length, 1);
});
