# stockcash Revenue Hunter (Hermes Agent)

Autonomous revenue-operator loop for stockcash (`https://stockcash.bond`), running on the installed Hermes Agent.

## Architecture (V2.1)

| Piece | Where / cadence |
| --- | --- |
| Persona / standing role | `~/.hermes/SOUL.md` |
| Operating manual | `revenue-hunter/PLAYBOOK.md` |
| Skill | `stockcash-revenue-hunter` (`~/.hermes/skills/business/...`, repo copy in `revenue-hunter/skill/`) |
| Repo rules | `AGENTS.md` |
| Hermes project + board | `stockcash-revenue` |
| MCP server | `stockcash` local stdio (`dist/index.js`, 4 visible tools) |
| Live metrics | `scripts/revenue-hunter/collect.mjs` |
| Deterministic queue | `stockcash-queue` (`bc6e86ecd560`) — every 10 min, **no AI** |
| Budget-gated AI worker | `stockcash-ai-worker` (`15017ffc0387`) — every 30 min, **no-agent script**, one focused `hermes -z` max |
| Old daily/weekly/watch AI jobs | paused — superseded by the gated worker |

### Deterministic queue (`queue.mjs`)
- Every 10 min: health checks (site/gateway/license).
- Every 30 min: 6 HN Algolia searches + 4 Shopify Community Discourse searches (throttled 2.5s).
- Every 6h: page checks (`upload.html` link counts).
- Writes `reports/live.md` and `runtime/queue.json`; signals expire after 30 days, 7-day window.
- Reddit is **not** scraped: public JSON returns 403; requires approved API credentials.
- Scoring = base pain/seller/ask + freshness + small-sample won/lost learning from `state.json.hunterFeedback` and CRM outcomes.
- Optional owner feedback: `"hunterFeedback": {"<id>":"dismissed|contacted|won|lost"}` in `state.json`.

### Budget-gated AI worker (`work.mjs`)
- Task priority: unhealthy service → missing daily report → Monday missing weekly report → due CRM follow-up → next `open` backlog item.
- Budget gate: reads OpenRouter `/api/v1/key`; fails closed if unreadable; blocks at daily/monthly cap, reserve, or min interval.
- Config: `revenue-hunter/config.json` (`daily_cap_usd` 0.30, `monthly_cap_usd` 3.00, reserve 0.05, min interval 900s, timeout 420s).
- Each run calls `hermes -z ... --usage-file` and records actual cost (`total_including_auxiliary`) in `runtime/ai-runs.json` / `runtime/ai-status.json`.
- `node scripts/revenue-hunter/work.mjs --dry-run` shows the next task and budget state without spending.

### CRM (`crm.mjs`) — local, private, never sends
Data: `revenue-hunter/runtime/crm.json` (gitignored).
```bash
node scripts/revenue-hunter/crm.mjs summary
node scripts/revenue-hunter/crm.mjs add --key <discussion-id> --source shopify --topic stock --consent granted --stage qualified --next 2026-12-24
node scripts/revenue-hunter/crm.mjs set <key> --stage contacted --next 2026-12-28
node scripts/revenue-hunter/crm.mjs due
```
Consent must be `granted` before stage `contacted`; `suppressed` forces consent denied. Due follow-ups are drafted by the worker into `outbox/`, never sent. Outcomes `won`/`lost` feed queue scoring.

## Commands

```bash
node scripts/revenue-hunter/collect.mjs          # live snapshot (MRR vs burn)
node scripts/revenue-hunter/queue.mjs            # run deterministic queue now
node scripts/revenue-hunter/work.mjs --dry-run   # next AI task + budget (no spend)
bash ~/.hermes/scripts/stockcash-ai-worker.sh    # run gated worker now
hermes cron list
hermes cron runs 15017ffc0387                    # AI worker history
npm run revenue:test                             # queue/CRM/budget tests
```

## Still requires owner action / credentials

- **Deploy patches & posts**: 3 pipeline items remain `needs_approval` (`deploy-cheat-sheet-cta`, `post-reddit-cliff-value-post`, `post-x-cliff-thread`).
- **Telegram control (configured 2026-12-22)**: bot @worker1407_bot, `TELEGRAM_ALLOWED_USERS` set to owner id; gateway connected; queue + AI worker alarms deliver to Telegram (silent unless error/run).
- **Stripe MRR (configured 2026-12-22)**: read-only restricted `STRIPE_SECRET_KEY` in `~/.hermes/.env`; collector uses Stripe active subscriptions/MRR as authoritative when readable, else falls back to `state.json.revenue`.
- **Conversion measurement (Option B, deployed 2026-12-22)**: first-party anonymous funnel via `site/track.js` → `POST https://stockcash-leads.petchag7.workers.dev/event` → KV (`e:<day>:<event>:<hashed-visitor>`, 90-day TTL, no IP/email/cookie). `GET /funnel?days=7` returns per-day unique visitors per event; `collect.mjs` prints it as `First-party funnel`. Events: page_view, cta_click, upload_start, upload_run_click, first_result_view, upload_complete, report_pro_click, lead_capture, signup_view, signup_start, signup_complete, checkout_start. Plausible script still present on site, no API key needed.
- **Self-sustaining rule**: `MRR >= fixed costs + inference`; currently $0 MRR vs ~$1.04 burn (break-even = 1 Pro customer at $19/mo).
