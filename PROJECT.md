# PROJECT — stockcash-mcp

Internal working doc. Product surface lives in `README.md`; this file is about
**why it exists, who pays, and what would make us kill it.**

Last updated: 2026-11-08 · live status and open tasks: [`INDEX.md`](INDEX.md)

---

## 1. One-liner

> An MCP server that reads a seller's own inventory + order CSV exports and
> tells them how much cash is trapped in dead stock, what to mark down, and
> what to reorder — with every formula on the page.

## 2. The problem

E-commerce sellers in 2026 are squeezed from three sides at once:

| Pressure | Evidence |
| --- | --- |
| Fees | Amazon referral 15% baseline; FBA fulfilment +$0.08/unit (Jan 2026); 3.5% fuel surcharge (Apr 2026) |
| Returns | Return processing $2.16–$11.35/unit, and returns are rising |
| Cash | Dead stock converts working capital into shelf space; restock seasons demand cash up front |

A 149-post analysis of r/ecommerce pain points scored **"dead stock / sales
dropped off a cliff" at 83/100** and returns at 85/100. Sellers do not lack
dashboards — they lack a decision. Existing tools (Sellerboard, TrueProfit,
Inventory Planner, $19–$99/mo) are reporting UIs: good at charts, silent on
"what do I do this week".

The MCP layer for e-commerce is crowded with **API wrappers** (68 servers in
the topic, 8 of the top 10 stale for 90+ days). None of them own the
**money-math decision layer**. That is the gap.

## 3. Why this shape

Constraints: 0 budget, one person, US market, legal/ToS downside as close to
zero as possible.

| Decision | Reason |
| --- | --- |
| CSV exports, not APIs | No OAuth, no key sharing, no rate limits, no platform ToS surface. Works for every platform at once. |
| Pure math core | Auditable, testable, no liability from third-party data. Numbers can be checked by hand. |
| MCP-first | The distribution channel (AI agents) is where sellers already ask "what should I do". Ships before any landing page. |
| Inventory cash, not tariffs/compliance | Deliberately avoids government data and regulatory exposure. |
| Memory, not just math | A single report is a feature any AI can reproduce. Store profiles, snapshots and the weekly diff are state the chat window does not have. |
| Demo mode built in | A seller can see real output in 10 seconds with zero setup — the hardest step in any analytics product. |

### Rejected paths (recorded so we don't loop)

- **SAM.gov / federal data MCP** — built, tested, then abandoned. SAM.gov ToS
  forbids sharing a system account API key outside the organisation; multi-tenant
  hosting puts the account and the customers at risk. Deleted.
- **Tariff / landed-cost calculator** — needs government schedule data; legal and
  freshness exposure.
- **Compliance checker** — regulated-advice risk.
- **Refund / returns recovery** — high liability if a claim is wrong, and tied to
  one platform's policy churn.

## 4. Ideal customer

**Primary:** solo/small Amazon FBA or Shopify seller, $10k–$250k/month revenue,
100–1,500 SKUs, buys inventory 30–60 days ahead, feels cash-poor while sitting
on stock. Already exports CSVs (Business Reports, inventory ledger, Shopify
product export).

**Secondary:** agencies / VAs managing 5–30 stores who want a repeatable weekly
inventory review they can run per client.

**Not for:** dropshippers (no owned inventory), enterprise 3PLs (need ERP
integration), anyone who will not export a CSV.

## 5. Value math (what the seller gets)

For a store with $75k tied in inventory and 76% of it dead, slow or overstocked:

- cash identified as dead + slow + overstock: **$57k**
- cash in if cleared at recommended markdowns: **up to $122k** (ceiling, not a forecast)
- reorder capital required: **$26.5k**
- net cash plan: **+$95.7k**

Even at a 10% realisation rate, the first run finds more than a year of the
$29/mo price. The honest pitch is not "we will recover $95k" — it is
**"here is exactly which SKUs are holding your cash, and what the ladder
costs."**

## 6. Product surface

Twelve tools. Seven answer a static question; five require memory, which is the
part a chat window cannot reproduce:

| Tool | Question |
| --- | --- |
| `validate_exports` | "Why did it fail / what columns do I need?" |
| `cash_summary` | "How much cash is stuck?" |
| `dead_stock_report` | "What isn't selling, what do I discount?" |
| `reorder_plan` | "What do I buy, when, with how much cash?" |
| `bundle_ideas` | "How do I clear dead stock without nuking margin?" |
| `analyze_inventory` | All of the above in one report |
| `demo_report` | "Show me" — no files required |
| `trend_report` | "What just stopped selling?" — SKU vs its own past, no history needed |
| `store_profile` | "Remember this store's files and thresholds" — state on disk |
| `snapshot` | "Save this run, tell me what changed" — history |
| `weekly_digest` | "Give me Monday's one page" — diff + moves + watchlist |
| `portfolio_digest` | "Show me all my stores" — agency view, no cross-currency sums |

Transports: stdio (local clients) and stateless Streamable HTTP (hosted/web).
All inputs are the seller's own files. Zero outbound network calls. State lives
in `~/.stockcash-mcp/` as plain JSON.

### Status semantics (fixed in v0.2)

The first version called any SKU above `deadDays` of cover "dead", which
labelled SKUs that sold the day before as dead stock. Now:

- **dead** = zero sales in the window (true dead stock)
- **overstock** = still selling, but more than `deadDays` of cover
- **newlyDead** = on hand, zero sales in the recent half, sales in the older half

This matters commercially: overstock is a buying problem (trim the next PO),
dead stock is a liquidation problem (markdown, bundle, write-off).

## 7. Pricing

| Tier | Price             | Includes                                                                                |
| ---- | ----------------- | --------------------------------------------------------------------------------------- |
| Free | $0                | 20 credits/mo, all static reports, 50 SKUs, 1 store, no snapshots or digest             |
| Pro  | $19/mo (reg. $29) | 1,000 credits/mo, unlimited SKUs and stores, every tool including portfolio digest      |

Credits: 1 per quick call, 2 per report, 3 for a weekly digest, 5 for a
portfolio digest; `demo_report`, `validate_exports`, `store_profile` and
`license` are free. Failed calls are not charged. Top-ups: 100/$5, 500/$19,
2,000/$59, expiring with the current period. Checkout, invoices and tax run
through Stripe; the license key is signed by our webhook, not by Stripe.

Rationale: below Sellerboard/Inventory Planner entry price, above "free tool"
so support is funded. The paid boundary sits exactly at **state**: static
analysis is free, anything that remembers last week is paid. That is also the
boundary an AI chat cannot cross by itself.

## 8. Distribution (zero budget)

Order matters — each step feeds the next:

1. **MCP directories** (mcp.so, Smithery, Glama, awesome-mcp-servers). Free,
   permanent, and where agent users search. Ship README + demo output.
2. **Reddit**: r/ecommerce, r/FulfillmentByAmazon, r/shopify, r/AmazonSeller.
   Post the *finding*, not the product: "I split 90 days of orders in half for
   32 SKUs: 76% of the cash sat in SKUs with 180+ days of cover, and 2 SKUs had
   sold zero units in 90 days — here's the formula."
3. **X / LinkedIn**: one chart per week from the demo store; the markdown-ladder
   table is inherently screenshot-able.
4. **Indie Hackers / Product Hunt**: launch after 100 real runs, not before.
5. **Free lead magnet**: "Dead Stock Calculator" — a single-page HTML that runs
   the same math client-side. No email gate; link to the MCP.
6. **Agency outreach**: 20 DMs/week to e-com VAs offering a free 10-store audit.

No paid ads until organic shows a conversion signal.

## 9. Moat (honest)

Weak. The math is copyable in a weekend. What compounds:

- **Distribution + name** in MCP directories (first-mover in this niche).
- **Trust artifacts**: every formula printed, 75 tests, no network calls.
- **Report quality**: the "do this week" list is the product; polish there.
- **State boundary**: history, trend and digest need storage the chat window
  does not have. Copying one report is trivial; copying a weekly habit is not.
- **Workflow lock-in**: saved profiles per store, snapshots, weekly digest,
  agency multi-store.

Do not pretend the algorithm is defensible. Win on clarity and speed.

## 10. Risks

| Risk | Severity | Mitigation |
| --- | --- | --- |
| Sellers won't export CSVs | High | `validate_exports` + demo + copy-paste header list; one-click export guides per platform |
| Wrong numbers from messy exports | Medium | Header aliases, per-row parsing notes, revenue-estimate flag, zero-match warning, impossible-date rejection, threshold clamping, 75 tests |
| Returns / cancellations overstate sales | Low | Negative quantities are netted; zero-unit rows and duplicate order rows are reported |
| Out-of-stock hidden by inbound stock | Low | `inbound` / `on_order` columns are subtracted from reorder quantities |
| Platform changes export format | Medium | Alias table is one file; add aliases on report |
| MCP protocol v2 migration | Low | SDK v1.32 pinned; migrate when v2 stabilises |
| Copycat | Medium | Speed + distribution, not secrecy |
| Support load from 0-budget pricing | Medium | Free tier capped at 50 SKUs; docs-first support |
| Legal/ToS | **Very low** | User's own files, no scraping, no third-party API, no regulated data |

### Downside scorecard

| Downside | Score |
| --- | --- |
| Legal / regulatory | 0 |
| Platform ToS | 0 |
| Data breach surface | ~0 (no credentials, no server storage) |
| Liability from wrong math | Low (formulas published, labelled ceilings) |
| Cash cost to run | $0 |
| Time to first revenue | Weeks |

## 11. Kill criteria

Stop or pivot if, after **60 days**:

- fewer than 200 demo runs, or
- fewer than 20 sellers actually run it on their own CSV, or
- zero of those convert to a paid conversation.

Then the problem is distribution, not math — pivot to the free calculator as
the front door, or move to the agency segment.

## 12. Roadmap

**Now (done)**
- CSV parser with aliases, pure math core, demo mode, stdio + HTTP.
- 13 tools: 7 analysis + `store_profile`, `snapshot`, `trend_report`, `weekly_digest`, `portfolio_digest`, `license`.
- Store profiles + snapshot history under `~/.stockcash-mcp/` (plain JSON,
  `STOCKCASH_HOME` override), diff vs last run, weekly digest.
- Correct status semantics: `dead` (zero sales) vs `overstock` (still selling).
- Single Pro plan ($19/mo, 1,000 credits) after the plan simplification.
- Offline licensing, plus hosted mode: Supabase accounts and API keys, gateway
  with server-side credits, Stripe webhook, Fly/Docker backend, one-URL install.
- 75 tests, end-to-end stdio smoke test over all 13 tools, sample CSVs.

**Next 30 days**
- Deploy the static site, Supabase project, gateway and backend; point
  `mcp.<domain>` at the gateway and `api.<domain>` at the billing worker.
- Connect Stripe (Checkout + Tax + webhook) and test a real payment end to end.
- Add OAuth 2.1 discovery for Claude web/mobile (API key header covers CLI).
- One-click export guides: Amazon inventory ledger, Shopify products/orders.
- `npm publish` + MCP directory submissions.
- `export_markdown_csv` artifact tool — deferred until Shopify/Amazon bulk
  format is confirmed against a real export, not guessed.

**60–90 days**
- Hosted portfolio digest with per-account usage history and invoices.
- Optional COGS columns: fees, shipping, storage — full landed-cost view.
- Paid tier wiring (license key, no account required).
- Subscription portal, renewal reminders and a self-serve top-up flow.
- Shopify order export quirks: refunds and cancellations as negative units.

**Explicitly later**
- Any live platform API. It reintroduces exactly the ToS/key risk we designed out.

## 13. Metrics that matter

1. Demo runs → real CSV runs (activation).
2. Real CSV runs → second run within 30 days (retention).
3. Reports with a non-empty `Do this week` (usefulness).
4. Paid conversion per 100 activated sellers.
5. Median time from install to first report (target < 5 minutes).
