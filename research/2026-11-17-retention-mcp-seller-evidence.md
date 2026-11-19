---
created: 2026-11-17
tags: [stockcash, mcp, retention, pricing, research]
status: growing
source: web research (AppsFlyer, Scale Insights, FutureSearch, Anthropic/OpenAI docs, Reddit, Growth Unhinged)
---

# Stockcash: retention, MCP usage, pricing and trust evidence

Scope: a $19/mo MCP server that reads a seller's `inventory.csv` + `orders.csv` and returns cash-tied-in-stock, a dead-stock markdown plan, a reorder buy-list, and a weekly digest. Target buyer: solo Amazon FBA / Shopify seller.

Method note: primary sources only where possible. Where a number does not exist publicly, the section says so instead of inventing one. Reddit is quoted via search snippets — direct `reddit.com` fetches return empty to this agent.

---

## Retention evidence (weekly-use drivers, churn benchmarks)

**The benchmark stockcash is fighting.** SMB SaaS monthly logo churn sits at 3–7% ([Vena, 2025](https://www.venasolutions.com/blog/saas-churn-rate)). ChartMogul-derived 2026 data puts the median at 6.5%/mo for companies under $300K ARR, and — the number that matters here — **6.1%/mo median churn for products with ARPA under $25/mo** ([SaaS Flywheel, 2026](https://saasflywheel.io/blog/saas-churn-rate-benchmarks-2026)). At $19 stockcash is in the worst statistical bucket. A 6.1% monthly churn rate is a ~53% annual logo loss; roughly 1 in 16 customers must be replaced every month just to stand still.

**Why week 2 decides it.** Amplitude's 2025 product benchmark work found 98% of new users are inactive by week two for fully half of products, that 7% D7 retention marks the top quartile, and that early activation correlates ~0.69 with 3-month retention ([summary of the Amplitude benchmarks](https://breme.com.au/insights/is-churn-decided-in-the-first-two-weeks-what-product-data-shows)). OnRamp's 2025 onboarding survey found 48% of users abandon onboarding when they don't hit value quickly. Interpretation for stockcash: the product will be judged on whether the *second* session produces a decision, not on whether the first session impressed.

**MCP-specific retention base rates.** AppsFlyer's 2026 AI usage report is the closest thing to a public MCP retention curve ([appsflyer.com](https://www.appsflyer.com/resources/reports/ai-usage-report-2026)):

- 53% of accounts return on day 7 or later.
- The **week-5 → week-6 step is the steepest single-step drop in the dataset: 23.3% → 13.7%**. Not week 1. Week 5–6.
- 84% of accounts connect through a single MCP host — one client, one mental model, one set of limits.
- Weekends are ~70% of weekday volume, i.e. this is off-hours work, not desk work.

That week-5→6 cliff is the single most actionable number in this report. It says MCP tools survive the novelty phase and die at the "is this part of my month now?" phase. A weekly digest lands exactly on that boundary — it is the mechanism most likely to convert a week-5 user into a week-6 user, because it re-enters the user's attention without requiring them to remember the tool exists.

**The seller-specific version of the curve.** Scale Insights published usage analysis of their own seller-facing MCP on 2026-08-31 ([blog.scaleinsights.com](https://blog.scaleinsights.com/how-our-busiest-sellers-use-the-mcp)):

- ~1 in 7 accounts drive ~2/3 of all usage. The distribution is brutally top-heavy; median usage is low.
- Typical gap between visits: **1 day**. 4 in 5 users return the next day.
- ~14 tool calls across ~4 distinct tools per session — shallow, repeated, narrow.
- 80% weekday use, Monday busiest. (Note the tension with AppsFlyer's weekend figure: seller ops is a business-hours habit, general AI use is not. Trust the seller number for stockcash.)
- Sales data is the #1 run type (>1/3 of calls); **inventory is #2**.
- The `si-analyst` big-picture account brief is run by more than 8 in 10 users — and it is *not* what retains them: "The big-picture account brief … is where most people start … but it isn't what brings them back."
- The top revenue tier is 2.3× more likely to form a habit.

Two conclusions. First, a one-shot "here's your whole business" report is an acquisition artifact, not a retention artifact. Second, retention comes from the recurring, narrow, numeric question — which is precisely what a cash/dead-stock/reorder tool is, if it is framed that way.

**What actually drives weekly return for a seller.** The answer is not engagement mechanics, it is the calendar of the marketplace:

- Amazon's aged-inventory surcharge is assessed on a **monthly snapshot on the 15th**; a removal order placed by 11:59pm PT on the 14th avoids that month's charge ([ecomsellertool](https://ecomsellertool.com/glossary/aged-inventory-surcharge), [myprofit.co](https://www.myprofit.co/guides/amazon-aged-inventory-surcharge)).
- The surcharge tiers step hard: 181–210 days $0.50/cu ft, 271–300 days $5.45/cu ft, 456+ days $7.90/cu ft or $0.35/unit. **The rate more than triples at day 271.**
- Feb 1 2027 flattens this to a single age-based rate — a real, dated event that stockcash can build a campaign around.

So the natural weekly rhythm is: which SKUs cross a tier boundary this month, what does waiting 30 more days cost, and which of them should I remove before the 14th. That is a recurring question with a deadline attached, which is the strongest retention primitive available for $19/mo.

**Flag: no evidence found.** No paid MCP server has published churn, D30, or cohort data. AppsFlyer's curve is cross-product, not per-vendor. Scale Insights publishes usage shape but not retention. Any claim that "MCP products retain at X%" beyond the AppsFlyer step-function is unsupported.

---

## How MCP users actually work day-to-day (with client-specific limitations)

**The transport reality.** A hosted MCP server cannot push. MCP is request/response: the host calls, the server answers. But the SaaS behind the server can absolutely send email on a schedule — the digest does not need the protocol's permission. This is the crucial architectural point: **the weekly digest must be an email, and the MCP tool must be the thing the email links back into.** Any design where retention depends on the model initiating a weekly check-in is dead on arrival, because Claude/ChatGPT will never spontaneously call a tool on a schedule.

**Session shape.** From the Scale Insights numbers above: ~4 tools, ~14 calls, shallow and repeatable. Design implication: the tool surface must be small and the answers must be short. A 4-tool server that answers in 6 lines each beats a 14-tool server that returns essays.

**Hard client limits that shape any CSV-ingesting tool:**

- Claude chat: 500MB per file, 20 files per chat; Claude Projects: 30MB per file; XLSX requires code execution enabled ([Anthropic support](https://support.anthropic.com/en/articles/8241126-what-kinds-of-documents-can-i-upload-to-claude)).
- Claude tool results are capped around **150,000 characters**, and tool calls time out at **240s**. Inlining a 20k-row order export into a tool result blows the first limit.
- Claude's Free plan allows **1 custom connector** ([support.claude.com](https://support.claude.com/en/articles/11176164-pre-built-web-connectors-using-remote-mcp)). A user with a Notion connector already installed has no slot for stockcash. This is a real funnel constraint on the free tier.
- Claude connects to remote MCP servers from Anthropic's cloud, not the user's machine — the server must be publicly reachable HTTPS. Local MCP is Desktop/Claude Code only, and does not work for a non-technical seller.
- The seller's real input is worse than a clean CSV: Amazon inventory reports take **15–45 min to generate, expire after 30 days, arrive tab-delimited as `.txt`, and are capped at 4 Inventory Reports per day**; order reports are limited to 60-day windows. Professional selling plan required.

**The large-file pattern that works.** FutureSearch documented the only approach that survives at scale: the tool returns a **presigned URL**, and Claude's code sandbox does `curl` on it, so the CSV never enters the context window ([futuresearch.ai](https://futuresearch.ai/blog/mcp-large-dataset-upload/)). Their post also documents the friction: the domain must be whitelisted in Settings → Capabilities → code execution, and behaviour differs across Claude Code, Claude.ai and Claude Desktop. Independent measurement of public MCP traffic shows the same asymmetry — most "MCP calls" in the wild are metadata/list calls, not real tool executions ([dev.to analysis of 16,074 requests](https://dev.to/botgathering/16074-mcp-requests-in-7-days-1-real-tool-call-from-an-ide-what-actually-hits-a-public-mcp-server-4koc)), so a server that requires a working file-transfer dance is filtering out most of its traffic before the first number is returned.

**Practical read for stockcash.** The winning shape is not "paste 20k rows into chat." It is: seller connects a store or uploads once at a URL, stockcash stores the parsed rows server-side, and every tool call returns a *small computed answer* (a number, a five-row table, a link). The CSV is an ingest problem, not a conversation.

---

## Generative UI state of the art (what renders where, in 2026)

**Status.** MCP Apps (SEP-1865) went stable on 2026-01-26 ([modelcontextprotocol.io](https://modelcontextprotocol.io/extensions/apps/overview), [announcement](https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps)). It lets a tool return an interactive HTML surface that the host renders inline, instead of only text.

**Hosts that render MCP Apps today:** Claude web, desktop, mobile and Cowork; Claude Desktop standalone; ChatGPT (fully compatible as of 2026-02-22); VS Code Copilot; Cursor; Microsoft 365 Copilot; Goose; Postman; MCPJam; Archestra.AI; PostHog Code; Kiro Crew.

**Hosts that do not:** JetBrains IDEs, Kiro, Antigravity.

**The rule that matters:** a tool must still return usable text for hosts that don't support UI. Shipping a view-only tool that degrades to an empty string is how you lose the Cursor and JetBrains cohort silently.

**What to actually render.** There is no public engagement-lift data for MCP Apps — nobody has published a before/after. The usable heuristic (from aioproductos-style analysis of which tools deserve a surface) is: **many items + a shape + a next action = UI**. That means:

- Dead-stock list with 40+ SKUs → UI (table, sortable by days-of-cover, markdown % as a column).
- Cash-tied-in-stock with a breakdown → UI (a small bar or waterfall: cost, freight, storage accrual, aging exposure).
- Reorder buy-list → UI *if* it has a checkbox per SKU and an "export PO" action. Otherwise text.
- Weekly digest → email, not UI. Do not put the digest inside a client.

The trap is treating UI as a retention feature. In 2026 it is a *comprehension* feature: it makes a 40-row answer readable, which raises the chance the user acts, which is what retention actually keys off.

**Flag: no evidence found.** No vendor or protocol maintainer has published MCP Apps engagement, activation, or retention lift numbers. Claims that generative UI improves retention are, today, unmeasured.

---

## Pricing evidence ($19 vs $29 vs $49; credits; caps)

**The category price ladder.** From published 2026 pricing:

- **sellerboard**: $19 / $29 / $39 / $79 at 3k / 6k / 15k / 50k orders per month, 1-month free trial with no card, annual −20% ([amztoolset](https://amztoolset.com/sellerboard-pricing)).
- **Jungle Scout**: Starter $49.
- **Helium 10**: Platinum $129 list / $99 promo.
- **SellerAmp**: $19.95 / $29.95 / $49.95.
- Category survey: [retailpresso](https://retailpresso.com/blog/amazon-seller-tool-prices-2026).

So $19 is the accepted entry point for a *single-job* seller tool, and the market already normalises an order-volume ladder at that entry price. **$19 with an order-count cap is the highest-trust configuration available**, because it matches a product the buyer already knows and prices on the same axis (volume), not on a made-up unit (credits).

**The credit backlash is documented and specific.** Reddit threads show the pattern repeatedly: Notion AI credits **expiring in 7 days** ([r/Notion](https://www.reddit.com/r/Notion/comments/1x7hu63/)), Manus users ([r/ManusOfficial](https://www.reddit.com/r/ManusOfficial/comments/1ruvmqp/)), LeadGen "credits BS" ([r/LeadGeneration](https://www.reddit.com/r/LeadGeneration/comments/1mtgoe3/)). Elena Verna's widely-shared argument is that credits feel unfair because the customer cannot predict the bill. Growth Unhinged's 230-company pricing survey finds the market converging on hybrids (37%), with 29% already using credits and +33% planning to — but the same body of work contains the sentence that should govern stockcash's choice: **"customers deliberately use less than they want to, because they do not trust what the bill will look like."** A $19 tool cannot afford suppressed usage; suppressed usage is invisible churn.

Counter-signal, stated honestly: Futurum's 1H2026 data finds 42.9% of buyers prefer consumption pricing for GenAI. That preference exists — but it belongs to buyers with variable, spiky workloads and finance teams. A solo FBA seller with 4,000 orders/month is neither.

**Recommendation.** Flat $19/mo, one plan, fair-use cap at a generous order volume (3,000 orders/mo, matching sellerboard's entry tier), overage handled by a human email rather than a hard stop. Publish the cap in plain sentences. Do not ship credits.

**Flag: thin evidence.** No public data exists on willingness-to-pay specifically for a paid MCP server. There is also no published churn comparison between flat and credit pricing at this price point; the argument above is inference from adjacent evidence, not a measured result.

---

## Trust + explainability requirements

**The trust deficit is measured, and it is about oversight, not capability.**

- Simply Business 2026: accuracy (36%), data security (34%) and learning curve (31%) are the top blockers to adoption; 86% want a human in the loop ([simplybusiness.com](https://www.simplybusiness.com/resource/small-businesses-are-using-ai-but-theyre-not-letting-it-run-the-show-2026-outlook)).
- Bluevine 2026: 78% of small businesses don't fully trust AI without oversight; data security named by 33% ([bluevine.com](https://www.bluevine.com/blog/small-business-ai-trends-report-2026)).
- Miss Investigate 2025: 47% use AI weekly; the *same* 47% don't fully trust it.
- Esker 2026: only 14% completely trust AI recommendations.
- Tipalti: 55% want to "see and review the action AI takes."

Read together: the buyer is not asking "is the model smart," they are asking "can I check this before I spend money on it." For a tool whose entire output is a money number, that is the whole product.

**LLMs get arithmetic wrong on exactly this task.** A 12-run test had ChatGPT count duplicate orders correctly 2 out of 3 times when asked plainly, and 3 out of 3 when first asked to describe the data ([aiupick](https://aiupick.com/guides/office-work/spreadsheets-with-ai)). Reconciliation commentary is blunt about the failure mode that matters: no audit trail, amounts that look calculated but aren't ([reconcileonline](https://reconcileonline.com)). A cash-tied-in-stock figure that is off by 8% is worse than no figure, because the seller will reorder against it.

**Non-negotiable design rules.**

1. **Deterministic arithmetic.** Every number computed in code over the parsed rows. The model's job is narration, never calculation. Refuse to answer "what's my trapped cash" from prose if the dataset isn't loaded.
2. **A per-SKU ledger behind every total.** "Show me the math" must return rows: SKU, units, unit cost, days of cover, storage accrual, aging tier, and the resulting contribution. Totals without rows are untrusted by default.
3. **State the assumption, not just the answer.** Tru-Stock AI's `estimate_trapped_capital` returns a **range with its assumptions surfaced**, not a point estimate ([glama.ai listing](https://glama.ai/mcp/connectors/ai.tru-stock/inventory)) — that is the correct pattern for an estimate and a direct competitor to stockcash's core tool. Ranges with visible inputs beat false precision.
4. **Date-stamp the data and say when it expires.** Amazon inventory reports expire after 30 days; a stale-data warning is trust infrastructure, not a nag.
5. **Deadline math, done explicitly.** "This SKU is at day 264. In 7 days the surcharge goes from $0.50 to $5.45/cu ft. Holding it 30 more days costs ~$X." That single sentence is the product.

---

## Onboarding activation patterns

**What the evidence supports.**

- No-signup first value: **+40%** activation. Pre-filled example state: **+18%**. Target TTFV ≤10s for utilities, ≤60s for dashboards ([growthfriction.com](https://growthfriction.com/how-to/improve-activation)).
- An Indie Hackers activation writeup reports pre-filling state cutting time-to-value from 10+ minutes to under 60 seconds, and — the retention-relevant finding — **event-triggered emails are the biggest return driver while generic weekly digests get ignored** ([indiehackers.com](https://www.indiehackers.com/post/you-dont-need-more-traffic-you-need-better-activation-QNyVJkq3lSJU044bHoFo)).
- A Vmobify invoicing case study: TTFV 3 days → under 20 min, activation 38% → 64%, trial→paid 4% → 11%.
- A 412K-signup study: TTV fell from 8.1 days (2022) to 4.2 days (2026); **7 touches over 14 days yields 38.7% D30 retention, while 15+ touches degrades to 27.1%.**

**The specific friction to design around.** The seller cannot produce the input on demand. Amazon inventory reports take 15–45 minutes to generate and are capped at 4/day. Asking a new user to go fetch a report before seeing output is asking them to leave and probably not come back. Any onboarding that begins with "upload your inventory.csv" has a multi-hour, multi-tab failure mode baked in.

**The 60-second flow that follows from the evidence.**

- 0–10s: sample data already loaded — a real-looking 60-SKU store with a $14,200 trapped-cash number and three SKUs past day 264. No signup, no upload, no OAuth.
- 10–40s: one question rendered as UI — "which three SKUs should I mark down this week, and what does waiting cost me?" Answer with the ledger rows visible.
- 40–60s: "Add your store" — one sentence explaining the 15–45 minute report wait, with an email capture that says *we'll email you when your numbers are ready*, which converts the dead time into an event-triggered email rather than a bounce.
- Then: the first digest fires on a real event (a SKU crossing day 271), not on a generic Tuesday.

**Caution on the digest.** The Indie Hackers finding cuts against the obvious plan: generic weekly digests get ignored. The digest must be event-triggered content in a scheduled envelope — "SKU X crosses the day-271 cliff on the 14th" — not a restatement of the dashboard. Ship the digest as the *deadline* channel, and keep it under the 7-touches/14-days line.

---

## 10 recommendations for stockcash

### Add (week-2 retention)

1. **Event-triggered digest email, not a dashboard recap.** Fire on tier crossings (day 181 / 271 / 456), the 14th-of-month removal deadline, and cash-tied-in-stock moving more than 10% week over week. AppsFlyer's week-5→6 cliff (23.3%→13.7%) is the drop this targets; generic digests are documented as ignored. This is the single highest-leverage retention build.
2. **A "waiting costs you $X" per-SKU line, computed from the real surcharge ladder** ($0.50 → $5.45/cu ft at day 271; $7.90 at 456+). This converts an abstract inventory report into a dated money decision, and gives the Monday habit Scale Insights describes a reason to exist.
3. **A per-SKU ledger tool (`explain_sku`) returning rows, not prose** — units, unit cost, days of cover, tier, accrual, contribution to total. Tipalti's 55% "show me the action" and the reconcileonline audit-trail critique both point here. Make "show me the math" a first-class tool, not a footnote.
4. **Ranges with visible assumptions for trapped capital**, matching Tru-Stock AI's `estimate_trapped_capital` pattern. Publish the formula; let the seller override unit cost and storage rate. False precision loses to honest ranges in this category.
5. **An MCP App view for the two list answers** (dead stock, reorder) — 40+ rows, sortable, export button — with full text fallback for hosts that don't render UI. Do not build UI for the digest.

### Remove (friction)

6. **Kill the credits model before it ships.** Flat $19/mo, one plan, 3,000 orders/mo fair-use cap matching sellerboard's entry tier, overage by human email. The Reddit credit backlash and Growth Unhinged's "customers use less because they don't trust the bill" both argue that a $19 tool cannot afford suppressed usage.
7. **Remove CSV-in-chat as the primary path.** Presigned-URL ingest (FutureSearch pattern) with server-side parsing and small computed answers. Keeps every response under Claude's ~150k-char result cap, avoids the 240s timeout, and survives the 20k-row reality of a real order export.
8. **Remove the signup wall before first value.** Sample store pre-loaded, output before identity (+40% / +18% evidence), email capture only at "we'll email you when your numbers are ready."

### First 60 seconds

9. **Sample-data demo with a real number and a real deadline**, then one question, then "add your store." No OAuth, no report-fetch instructions, no empty states. The user must see $14,200 and a day-264 SKU before being told Amazon takes 45 minutes to produce a report.
10. **Convert the 15–45 minute report wait into an event, not a bounce.** Explicit expectation-setting ("Amazon takes 15–45 min; we'll email you"), a saved partial state, and a first digest fired on real data arrival. This is the highest-friction step in the entire funnel and the one most likely to be where trials die.

### Explicit evidence gaps

- No paid MCP server has published churn, D30, or cohort retention. AppsFlyer's curve is cross-product.
- No MCP Apps engagement or retention lift has been published by any vendor or by the protocol maintainers.
- No willingness-to-pay study exists for paid MCP servers specifically; the $19 recommendation is inferred from the seller-tool ladder and credit-backlash evidence.
- Claude's own docs contradict each other on directory eligibility — [submission docs](https://claude.com/docs/connectors/building/submission) describe a Team/Enterprise requirement for the portal, while other Anthropic pages say any paid plan. Verify before planning distribution around it.

### Competitive note (affects all of the above)

Amazon ships a **free** official Selling Partner Connector MCP (`sellingpartner-ai.amazon.com/mcp`, OAuth via Seller Central, human-in-the-loop writes, plus the open-source [amzn/selling-partner-agentic-toolkit](https://github.com/amzn/selling-partner-agentic-toolkit)). Agent Central offers 35 inventory tools with a 14-day trial; Seller Labs and Tru-Stock AI are also live. Stockcash cannot win on "access to your Amazon data" — that is becoming free and first-party. It can only win on the **cash decision and the deadline math** on top of it, which is why recommendations 1, 2 and 3 are the product.
