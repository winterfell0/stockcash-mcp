#!/usr/bin/env node
/**
 * Local, private CRM for stockcash Revenue Hunter.
 * Never sends anything. Tracks consent, stages, outcomes and due follow-ups.
 * Data lives in revenue-hunter/runtime/crm.json (gitignored).
 */
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const STAGES = ['lead', 'qualified', 'contacted', 'replied', 'trial', 'customer', 'lost', 'suppressed'];
export const CONSENTS = ['unknown', 'granted', 'denied'];
export const OUTCOMES = ['', 'won', 'lost'];
const FILE = join(dirname(fileURLToPath(import.meta.url)), '../../revenue-hunter/runtime/crm.json');

function load(path = FILE) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return { contacts: [] };
    throw e;
  }
}

function save(db, path = FILE) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path + '.tmp', JSON.stringify(db, null, 2) + '\n', { mode: 0o600 });
  renameSync(path + '.tmp', path);
}

export function upsertContact(db, input, now = new Date().toISOString()) {
  const key = String(input.key || '').trim();
  if (!key) throw Error('key is required');
  const existing = db.contacts.find((c) => c.key === key);
  const contact = existing || { key, created_at: now, consent: 'unknown', stage: 'lead', outcome: '', next_follow_up: null, notes: '' };
  for (const field of ['source', 'topic', 'consent', 'stage', 'outcome', 'next_follow_up', 'notes']) {
    if (input[field] !== undefined) contact[field] = input[field];
  }
  if (!CONSENTS.includes(contact.consent)) throw Error('invalid consent');
  if (!STAGES.includes(contact.stage)) throw Error('invalid stage');
  if (!OUTCOMES.includes(contact.outcome || '')) throw Error('invalid outcome');
  if (contact.next_follow_up && !/^\d{4}-\d{2}-\d{2}$/.test(contact.next_follow_up)) throw Error('next_follow_up must be YYYY-MM-DD');
  if (['denied', 'unknown'].includes(contact.consent) && input.stage === 'contacted') throw Error('consent must be granted before contacted');
  if (contact.stage === 'suppressed') contact.consent = 'denied';
  contact.updated_at = now;
  if (!existing) db.contacts.push(contact);
  return contact;
}

export function dueFollowUps(db, today = new Date().toISOString().slice(0, 10)) {
  return db.contacts.filter(
    (c) =>
      c.consent === 'granted' &&
      !['suppressed', 'lost', 'customer', 'lead'].includes(c.stage) &&
      c.next_follow_up &&
      c.next_follow_up <= today
  );
}

export function summarize(db) {
  const byStage = {};
  for (const c of db.contacts) byStage[c.stage] = (byStage[c.stage] || 0) + 1;
  return {
    contacts: db.contacts.length,
    by_stage: byStage,
    customers: db.contacts.filter((c) => c.stage === 'customer').length,
    won: db.contacts.filter((c) => c.outcome === 'won').length,
    lost: db.contacts.filter((c) => c.outcome === 'lost').length,
    due: dueFollowUps(db).length,
  };
}

function arg(name, fallback = undefined) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cmd = process.argv[2] || 'summary';
  if (cmd === 'summary') {
    console.log(JSON.stringify(summarize(load()), null, 2));
  } else if (cmd === 'list') {
    console.log(JSON.stringify(load().contacts, null, 2));
  } else if (cmd === 'due') {
    console.log(JSON.stringify(dueFollowUps(load()), null, 2));
  } else if (cmd === 'add' || cmd === 'set') {
    const db = load();
    const key = cmd === 'add' ? arg('key') : process.argv[3];
    if (!key) throw Error('provide --key <key> (add) or set <key>');
    const fields = {};
    for (const f of ['source', 'topic', 'consent', 'stage', 'outcome', 'next_follow_up', 'notes']) {
      if (process.argv.includes(`--${f}`)) fields[f] = arg(f);
    }
    console.log(JSON.stringify(upsertContact(db, { key, ...fields }), null, 2));
    save(db);
  } else {
    console.error('usage: crm.mjs [summary|list|due|add --key ...|set <key> --stage ...]');
    process.exitCode = 1;
  }
}
