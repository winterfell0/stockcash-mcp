# stockcash-mcp

<p align="center"><img src="site/assets/logo-mark.svg" width="110" alt="stockcash logo" /></p>

**Your inventory is a bank account you can't withdraw from. This tells you how much is stuck, where, and what to do this week.**

**Project status: [`INDEX.md`](INDEX.md) · step-by-step deployment: [`DEPLOY.md`](DEPLOY.md).**

An MCP server that reads two CSV exports you already have — **inventory** and **orders** — and turns them into cash decisions:

- how much cash is tied in stock that is not moving
- which SKUs to mark down, by how much, before you sell below cost
- what to reorder, when it will stock out, and how much cash that needs
- which dead SKUs can ride along with your best sellers as bundles
- one net number: cash in from clearing vs cash out for restocking
- **what changed since last week** — it remembers your store, keeps snapshots, and reports the diff

No API keys. No OAuth. No scraping. No government data. Two CSV files in, arithmetic out, everything on your machine.

Works with any store that can export a CSV: Amazon Seller Central, Shopify, Etsy, WooCommerce, Walmart, TikTok Shop, or a spreadsheet you maintain by hand.

---

## Why this exists

Most inventory dashboards tell you what happened. This one answers the question sellers actually ask: **"I have $50k of stock and no cash — what do I do on Monday?"**

Every number is derived from your own rows with a formula you can check by hand. Nothing is estimated from third-party benchmarks, and nothing is sent anywhere.

---

## Install

```bash
git clone <your-repo> stockcash-mcp
cd stockcash-mcp
npm install
npm run build
```

Requires Node 20+.

### Add it to an MCP client

Claude Desktop / Cursor / most clients (`mcpServers`):

```json
{
  "mcpServers": {
    "stockcash": {
      "command": "node",
      "args": ["/absolute/path/to/stockcash-mcp/dist/index.js"]
    }
  }
}
```

OpenCode (`opencode.json`):

```json
{
  "mcp": {
    "servers": {
      "stockcash": {
        "type": "local",
        "command": ["node", "/absolute/path/to/stockcash-mcp/dist/index.js"]
      }
    }
  }
}
```

### HTTP mode

For a hosted or web client:

```bash
npm run build
node dist/index.js --http --port 8787
# POST http://127.0.0.1:8787/mcp   (stateless Streamable HTTP)
# GET  http://127.0.0.1:8787/health
```

### Try it with no data

```bash
npm run demo          # prints a full report on a built-in demo store
```

Or call the `demo_report` tool from your client. It can also write
`demo-inventory.csv` and `demo-orders.csv` to a folder you choose, so you can
run the real CSV path immediately.

---

## Tools

| Tool | Use it when the seller asks |
| --- | --- |
| `analyze_inventory` | "Where is my cash stuck?" / full report |
| `cash_summary` | "How much cash is in my inventory?" (one screen) |
| `dead_stock_report` | "What isn't selling, and what should I discount?" |
| `reorder_plan` | "What do I reorder, and how much cash do I need?" |
| `bundle_ideas` | "How do I clear dead stock without giving it away?" |
| `trend_report` | "What just stopped selling? What is recovering?" (no history needed) |
| `store_profile` | "Remember this store so I don't paste paths every time" |
| `snapshot` | "Save this run and tell me what changed" |
| `weekly_digest` | "Give me Monday's one-page update" (saves a snapshot by default) |
| `portfolio_digest` | "Show me every store at once" (multi-store) |
| `license` | "What plan am I on? Activate my key" |
| `validate_exports` | "It says a column is missing" / first run |
| `demo_report` | "Show me what this does" (no files needed) |

### The part a chat window cannot do: memory

`trend_report` needs nothing but the CSVs — it splits the window in half and
compares each SKU with itself, so it can tell **"just stopped selling"** apart
from **"dead for a year"**.

`store_profile` + `snapshot` + `weekly_digest` add the part that requires state:

```text
1. store_profile {"action":"save","name":"cedar-clay",
                  "inventoryPath":"/data/inventory.csv",
                  "ordersPath":"/data/orders.csv"}
2. snapshot       {"store":"cedar-clay"}      → baseline
3. weekly_digest  {"store":"cedar-clay"}      → "since last week: ..."
```

Profiles and snapshots are plain JSON under `~/.stockcash-mcp/` (override with
`STOCKCASH_HOME`). Nothing leaves the machine, and `store_profile
{"action":"delete","name":"cedar-clay","purgeHistory":true}` removes both.

`portfolio_digest` puts every saved store in one table — cash tied, dead cash,
dead SKUs, newly-dead count, change since that store's last snapshot, reorder
capital and net plan — plus the single best move per store. Money is never summed
across currencies.

Every report accepts `format: "json"` for the full structured analysis, plus
settings overrides (`windowDays`, `deadDays`, `leadTimeDays`, `markdownTiers`,
`currency`, `topN`, `availableCash`, …). Any report also accepts
`{"store":"cedar-clay"}` instead of repeating the file paths.

Data can be passed as **text** (`inventoryCsv`, `ordersCsv`) or as **file paths**
(`inventoryPath`, `ordersPath`).

---

## Hosted mode (one URL)

The published product installs from a single endpoint:

```
https://mcp.yourdomain.com/mcp
Authorization: Bearer sc_live_...
```

```
claude mcp add --transport http stockcash https://mcp.yourdomain.com/mcp \
  --header "Authorization: Bearer sc_live_..."
```

The hosted gateway authenticates the key, charges credits in Supabase, and
forwards to the MCP backend; the backend refuses direct traffic without the
internal token. Signup, sign-in, the API key and usage live in the dashboard.
Local stdio with an offline license key still works for anyone who prefers it.

Deployment pieces live in `site/`: `mcp-gateway.js`, `license-worker.js`,
`supabase/schema.sql`, the two `wrangler.*.toml` files, and `Dockerfile` /
`railway.json` (or `fly.toml`) for the backend. Hosted state lives on a 0.5 GB
Railway volume mounted at `/data`. You need one domain; `mcp.` and `api.` subdomains
are free.

## Plans, credits and activation

Static analysis is free. The paid boundary is **state**: snapshots, digests and
multi-store views.

| | Free | Pro |
| --- | --- | --- |
| Price | $0 | $19/mo (reg. $29) |
| Credits / period | 20 | 1,000 |
| SKUs | 50 | unlimited |
| Store profiles | 1 | unlimited |
| Snapshot + weekly digest | — | ✓ |
| Portfolio digest | — | ✓ |

Credits: 1 for a quick call, 2 for a report, 3 for a weekly digest, 5 for a
portfolio digest. `demo_report`, `validate_exports`, `store_profile` and
`license` are free. Only successful calls are charged.

A license is a signed key, verified **offline** — no billing API is called at
runtime. Stripe handles checkout, invoices and tax; our webhook signs the key.
Activate it once:

```json
{"action":"activate","key":"sc_..."}
```

or set `STOCKCASH_LICENSE` in the server environment. `license {}` shows the
plan, credits, limits and period end. See the website in `site/` for the
pricing/docs pages and the payment-webhook worker that issues keys
automatically.

---

## What your CSVs need

Only four inventory columns and three order columns are strictly required.
Common aliases are detected automatically.

**Inventory**

| Field | Required | Accepted header names |
| --- | --- | --- |
| SKU | yes | `sku`, `seller_sku`, `MSKU`, `item_sku`, `ASIN`, `fnsku`, … |
| Quantity on hand | yes | `quantity`, `qty`, `on_hand`, `stock`, `available`, `AFN Fulfillable Quantity`, … |
| Inbound / on order | optional | `inbound`, `in_transit`, `on_order`, `open_po`, `incoming`, `AFN Inbound`, … |
| Unit cost | strong | `unit_cost`, `cost`, `landed_cost`, `cogs`, `average_cost`, … |
| Price | strong | `price`, `sale_price`, `list_price`, `selling_price`, … |
| Title / category / lead time | optional | `title`, `product_name`, `category`, `lead_time_days`, … |

**Orders**

| Field | Required | Accepted header names |
| --- | --- | --- |
| Order date | yes | `date`, `order_date`, `purchase_date`, `shipped_date`, … |
| SKU | yes | same aliases as inventory |
| Units | yes | `quantity`, `qty`, `units`, `units_sold`, `ordered_units`, … |
| Revenue | optional | `revenue`, `sales`, `item_total`, `order_total`, … |
| Order id | optional | `order_id`, `amazon_order_id`, `order_number`, … |

If revenue is missing, it is estimated as `units × price` and the report says so.
Negative quantities are treated as **returns** and netted against sales; exactly
duplicated order rows (same order id, SKU, date, units and revenue) are counted
once. Inbound units are subtracted from reorder quantities, so a second purchase
order is never recommended for stock already on its way.

Not sure? Call `validate_exports` with the two files — it prints detected
columns, missing fields, parsed row counts, and SKUs that appear in orders but
not in inventory.

Run `npm run examples` to regenerate the small sample files in `examples/`.

### Data safety rails

Real exports are messy, so the server refuses to guess quietly:

- **Zero SKU matches** (inventory says `SKU`, orders say `ASIN`) prints a
  warning as the first insight — every "dead" number below it would be fiction.
- **A single order dated years in the future** cannot drag "today" forward;
  when the file straddles the machine clock, the clock wins. An explicit
  `referenceDate` always wins over both.
- **Impossible dates** (`2026-02-31`, month 13, hour 25) are rejected instead of
  silently rolling into the next month.
- **Semicolon- or tab-separated files** get an explicit hint, not just
  "column not found".
- **European numbers** (`1.234,56`, `12,5`) parse correctly alongside US ones.
- **SKUs that differ only by case** are merged, with a note.
- **Returns and cancellations**: negative quantities are netted against sales,
  and zero-unit rows are skipped and reported.
- **Duplicate order rows** from a re-export are counted once.
- **Inbound stock**: an `inbound` / `on_order` / `in_transit` column is
  subtracted from reorder quantities.
- **Cash budget**: pass `availableCash` and reorder rows that do not fit are
  marked deferred instead of silently dropped.
- **Invalid thresholds** (`slowDays` after `deadDays`, negative lead times) are
  clamped into a consistent order so statuses cannot silently invert.

---

## How the math works

All of this is visible in `src/core.ts` and covered by tests.

| Metric | Formula |
| --- | --- |
| Velocity | units sold in window ÷ `windowDays` |
| Days of cover | units on hand ÷ velocity (`never` if no sales) |
| Cash tied | units on hand × unit cost — money already spent, not a loss |
| Status | `out` (0 stock, had sales) · `low` (≤30d cover) · `healthy` (30–120d) · `slow` (120–180d) · `overstock` (still selling, >180d cover) · `dead` (zero sales in the window) |
| Break-even discount | 1 − (unit cost ÷ price) — the deepest discount before you sell below cost |
| Revenue if cleared | units on hand × (price × (1 − discount)) |
| Reorder point | velocity × (lead time + safety days) |
| Order quantity | velocity × (lead time + `targetCoverDays`) − on hand − on order |
| Cash budget | rows are funded by priority until `availableCash` runs out; the rest are marked deferred |
| Bundle capacity | min(dead units on hand, partner units sold in window) — capped by real demand, not a guess |
| Trend | window split in half: `declining` (−30%+) · `rising` (+30%+) · `new` · `stopped` (no sales now, sold in the previous window) · `long-dead` · `stable` |

Default window is 90 days of orders. "Today" is the newest order date in your
export, so old files still produce sane reports.

### What it deliberately does not do

- **No price-elasticity model.** It shows the markdown ladder and the lift you
  would need; it does not pretend to know how many units a 20% cut sells. Step
  one tier at a time and re-run.
- **No fees, shipping, or storage costs** beyond unit cost. Add them to your
  cost column if you want a landed-cost view.
- **No seasonality** inside the window.
- **No forecasts from other sellers' data.** Every number comes from your rows.

---

## Example output

```
## The numbers
| Metric                                | Value        |
| ------------------------------------- | ------------ |
| Cash tied in inventory                | $75,124      |
| Cash committed to inbound stock       | $768         |
| Cash in dead stock (no sales)         | $2,100 (2 SKUs) |
| Cash in slow stock                    | $17,479 (3 SKUs) |
| Cash in overstock (still selling)     | $37,844 (14 SKUs) |
| Sluggish share of cash (dead + slow + overstock) | 76% |
| Cash in if sluggish stock clears      | $122,272     |
| Reorder capital needed                | $26,551      |
| Net cash plan (in − out)              | $95,721      |

## Do this week
1. Start the markdown ladder on 19 SKUs holding $57,423…
2. Place 2 urgent reorders — KC-006, HM-104. Capital needed: $8,095.
3. Fix pricing before discounting — 1 SKU sells below cost at any markdown.
4. Build one bundle: FT-208 + HM-102 at $41.64…
```

A weekly digest looks like this:

```
# Weekly digest — Cedar & Clay
**2026-11-06** · Window 2026-08-09 → 2026-11-06 (90 days)

## Since the last run (7 day(s) ago)
| Metric                 | Before   | Now      | Change   |
| Cash in dead stock     | $2,100   | $3,430   | +$1,330  |
| Dead SKUs              | 2        | 3        | +1       |

### Just stopped selling
- HM-108 — Ceramic Vase Set (2pc) · $1,330 · stopped selling inside the window
```

---

## Privacy and risk

- Inputs are files the seller downloads from their own store. Nothing is scraped.
- The server makes **zero network calls**. There are no API keys to leak.
- Saved profiles and snapshots are plain JSON under `~/.stockcash-mcp/` — local
  files the seller can read, back up, or delete.
- No third-party accounts, no OAuth, no ToS surface, no regulated data.
- Worst-case failure is a wrong number from a wrong CSV — and every formula is
  printed in the report so it can be checked by hand.

---

## Development

```bash
npm run typecheck     # tsc --noEmit
npm test              # node:test via tsx (75 tests)
npm run build         # dist/
npm run smoke         # end-to-end stdio client against dist/ (13 tools)
npm run smoke:hosted  # hosted headers, per-user state, plan gates
npm run smoke:gateway # gateway OAuth, credits, refunds, limits
npm run demo          # full report on demo data
```

Layout:

```
src/
  csv.ts            CSV parser, header aliases, number/date normalisation
  core.ts           all inventory math (pure, no I/O)
  format.ts         markdown reports for the analysis tools
  format-history.ts trend report, weekly digest, snapshot receipt, profiles
  history.ts        snapshot shape, persistence, diff vs the previous run
  store.ts          store profiles under ~/.stockcash-mcp/stores/
  money.ts          currency formatting
  demo.ts           deterministic demo store (32 SKUs)
  license.ts        offline license keys, plans, credits, local ledger
  tools.ts          13 MCP tool definitions
  server.ts         McpServer wiring
site/               static landing, pricing, docs, account preview + worker
  index.ts          stdio / HTTP entry point
tests/              csv, core, format, trend, state, portfolio, license, invariants
scripts/            example generator, stdio smoke test
examples/           small sample CSVs
```

## License

MIT
