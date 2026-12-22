#!/usr/bin/env node
/**
 * Budget-gated continuous AI worker for stockcash Revenue Hunter.
 * Runs at most one focused Hermes one-shot per tick, only when:
 *   - OpenRouter usage is readable and within daily + monthly caps
 *   - remaining budget covers the configured reserve
 *   - minimum seconds between runs elapsed
 *   - there is a task (incident, daily/weekly review, due follow-up, backlog)
 * Tracks actual one-shot cost via --usage-file. Fails closed.
 */
import { readFileSync, writeFileSync, mkdirSync, renameSync, rmSync, statSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../revenue-hunter');
const RUNTIME = join(ROOT, 'runtime');
const HERMES = '/Users/kritsanaphontawalai/.local/bin/hermes';
const DRY = process.argv.includes('--dry-run');

export function budgetDecision(usage, cfg, now = Date.now()) {
  const c = cfg.ai || {};
  if (!c.enabled) return { ok: false, reason: 'disabled' };
  if (!usage || !Number.isFinite(usage.usage_daily) || !Number.isFinite(usage.usage_monthly)) {
    return { ok: false, reason: 'usage_unavailable_fail_closed' };
  }
  if (usage.usage_daily >= c.daily_cap_usd) return { ok: false, reason: `daily_cap_reached (${usage.usage_daily}/${c.daily_cap_usd})` };
  if (usage.usage_monthly >= c.monthly_cap_usd) return { ok: false, reason: `monthly_cap_reached (${usage.usage_monthly}/${c.monthly_cap_usd})` };
  if (c.daily_cap_usd - usage.usage_daily < c.min_remaining_usd) return { ok: false, reason: 'daily_reserve_required' };
  if (c.monthly_cap_usd - usage.usage_monthly < c.min_remaining_usd) return { ok: false, reason: 'monthly_reserve_required' };
  return { ok: true, remaining_daily: +(c.daily_cap_usd - usage.usage_daily).toFixed(4) };
}

function readJson(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw e;
  }
}

function writeJson(path, data) {
  writeFileSync(path + '.tmp', JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  renameSync(path + '.tmp', path);
}

function readEnv(name) {
  const envPath = join(process.env.HOME || '', '.hermes/.env');
  if (existsSync(envPath)) {
    const line = readFileSync(envPath, 'utf8').split('\n').find((l) => l.startsWith(name + '='));
    if (line) return line.slice(name.length + 1).trim().replace(/^["']|["']$/g, '');
  }
  return process.env[name] || '';
}

async function usage() {
  const key = readEnv('OPENROUTER_API_KEY');
  if (!key) return null;
  try {
    const r = await fetch('https://openrouter.ai/api/v1/key', { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const d = (await r.json()).data || {};
    if (!Number.isFinite(d.usage_daily) || !Number.isFinite(d.usage_monthly)) return null;
    return { usage_daily: d.usage_daily, usage_monthly: d.usage_monthly };
  } catch {
    return null;
  }
}

function chooseTask(state, crm, queue, now) {
  const d = new Date(now);
  const today = d.toISOString().slice(0, 10);
  const unhealthy = Object.entries(queue.health || {}).filter(([, ok]) => ok === false).map(([k]) => k);
  if (unhealthy.length) return { kind: 'incident', id: 'incident', detail: `Unhealthy: ${unhealthy.join(', ')}. Diagnose from latest snapshot; do not deploy.` };
  if (!existsSync(join(ROOT, 'reports', `${today}.md`))) return { kind: 'daily', id: 'daily', detail: 'Run the DAILY HUNT per PLAYBOOK section 5 and write reports/' + today + '.md.' };
  const day = d.getUTCDay();
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((day + 6) % 7))).toISOString().slice(0, 10);
  if (day === 1 && !existsSync(join(ROOT, 'reports', `weekly-${monday}.md`))) {
    return { kind: 'weekly', id: 'weekly', detail: 'Run the WEEKLY REVIEW per PLAYBOOK section 6 and write reports/weekly-' + monday + '.md.' };
  }
  const due = (crm.contacts || []).filter((c) => c.consent === 'granted' && c.next_follow_up && c.next_follow_up <= today && !['suppressed', 'lost', 'customer', 'lead'].includes(c.stage));
  if (due.length) return { kind: 'followup', id: 'followup', detail: `Draft follow-ups for consent-granted contacts due: ${due.map((c) => c.key).join(', ')}. Save drafts in outbox/; never send.` };
  const open = (state.backlog || []).find((b) => b.status === 'open');
  if (open) return { kind: 'backlog', id: open.id, detail: `Execute the autonomous part of backlog item "${open.id}": ${open.title}. Hypothesis: ${open.hypothesis || ''}. Next action: ${open.next_action || ''}` };
  return null;
}

async function main() {
  mkdirSync(RUNTIME, { recursive: true, mode: 0o700 });
  const now = Date.now();
  const cfg = readJson(join(ROOT, 'config.json'), {});
  const statusPath = join(RUNTIME, 'ai-status.json');
  const status = (extra) => writeJson(statusPath, { ts: new Date(now).toISOString(), ...extra });
  const lock = join(RUNTIME, 'work.lock');
  try {
    mkdirSync(lock);
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    if (now - statSync(lock).mtimeMs < (cfg.ai?.timeout_seconds || 420) * 1000 + 60000) {
      return;
    }
    rmSync(lock, { recursive: true, force: true });
    mkdirSync(lock);
  }
  try {
    const state = readJson(join(ROOT, 'state.json'), {});
    const crm = readJson(join(RUNTIME, 'crm.json'), { contacts: [] });
    const queue = readJson(join(RUNTIME, 'queue.json'), {});
    const runs = readJson(join(RUNTIME, 'ai-runs.json'), { last_ts: 0 });
    const minGap = (cfg.ai?.min_seconds_between_runs || 900) * 1000;
    if (now - (runs.last_ts || 0) < minGap) {
      status({ action: 'skip', reason: 'min_interval' });
      return;
    }
    const u = await usage();
    const decision = budgetDecision(u, cfg, now);
    if (!decision.ok) {
      status({ action: 'skip', reason: decision.reason, usage: u });
      return;
    }
    const task = chooseTask(state, crm, queue, now);
    if (!task) {
      status({ action: 'idle', usage: u });
      return;
    }
    if (DRY) {
      console.log(JSON.stringify({ dry_run: true, task, usage: u, budget: decision }, null, 2));
      status({ action: 'dry_run', task, usage: u, budget: decision });
      return;
    }
    const snap = spawnSync('node', [join(dirname(fileURLToPath(import.meta.url)), 'collect.mjs')], { cwd: join(ROOT, '..'), encoding: 'utf8', timeout: 30000 }).stdout || '';
    const prompt = [
      'Load the stockcash-revenue-hunter skill and act as stockcash Revenue Hunter.',
      `TASK (${task.kind} ${task.id}): ${task.detail}`,
      'Operate only inside /Users/kritsanaphontawalai/stockcash-mcp. Read revenue-hunter/PLAYBOOK.md and state.json first.',
      'HARD RULES: never post, email, DM, deploy, git push, spend, or change prices/products. Write drafts in revenue-hunter/outbox/, reports in revenue-hunter/reports/, queue external actions in state.json.pipeline as needs_approval. No fabricated claims or spam.',
      'When a backlog task is done, update its backlog status in state.json (done or in_progress) and record artifacts in the report.',
      'This run is budget-capped and single-purpose. Do the task, update files, and reply with at most 8 lines: artifacts, pipeline changes, decisions needed.',
      'LIVE SNAPSHOT:\n' + snap.slice(0, 6000),
    ].join('\n\n');
    const backlogItem = task.kind === 'backlog' ? state.backlog.find((b) => b.id === task.id) : null;
    if (backlogItem) {
      backlogItem.status = 'in_progress';
      writeJson(join(ROOT, 'state.json'), state);
    }
    const usageFile = join(RUNTIME, `usage-${now}.json`);
    const res = spawnSync(HERMES, ['-z', prompt, '--usage-file', usageFile], {
      cwd: join(ROOT, '..'),
      encoding: 'utf8',
      timeout: (cfg.ai?.timeout_seconds || 420) * 1000,
    });
    let report = {};
    try {
      report = JSON.parse(readFileSync(usageFile, 'utf8'));
    } catch {}
    const cost = Number(report.total_including_auxiliary?.estimated_cost_usd ?? report.estimated_cost_usd ?? 0) || 0;
    const ok = res.status === 0 && !res.error;
    if (!ok && backlogItem) {
      backlogItem.status = 'open';
      writeJson(join(ROOT, 'state.json'), state);
    }
    runs.last_ts = Date.now();
    runs.runs = (runs.runs || 0) + 1;
    runs.spent_today = runs.spent_date === new Date(runs.last_ts).toISOString().slice(0, 10) ? (runs.spent_today || 0) + cost : cost;
    runs.spent_date = new Date(runs.last_ts).toISOString().slice(0, 10);
    writeJson(join(RUNTIME, 'ai-runs.json'), runs);
    const summary = { action: 'ran', task, ok, cost_usd: +cost.toFixed(5), model: report.model, output_tail: String(res.stdout || '').slice(-1800), error: res.error ? String(res.error.message) : undefined };
    status({ ...summary, usage: u });
    console.log(`ran ${task.kind}:${task.id} ok=${ok} cost=$${summary.cost_usd} spent_today=$${runs.spent_today.toFixed(4)}`);
    console.log(summary.output_tail);
    if (!ok) process.exitCode = 1;
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
