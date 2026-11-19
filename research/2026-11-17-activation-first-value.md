---
created: 2026-11-17
tags: [stockcash, activation, time-to-value, onboarding, mcp, sellers, research]
status: growing
source: web research (Anthropic, Amplitude, Lenny's Newsletter/Timen, Cursor forum, MCP spec + GitHub issues, OpenAI Apps SDK, Amazon Seller Central docs, Shopify Help, sellerboard/Spark/InventoryLab/SoStocked/RestockPro/StockTrim pricing pages) + inspection of this repo
---

# Activation & time-to-first-value for stockcash

Question: **what makes a seller reach the first real "aha" with a cash/inventory tool, and what do we build to shorten time-to-first-value?**

Scope note: this is the activation companion to `2026-11-17-retention-mcp-seller-evidence.md` (retention/pricing) and `2026-11-17-feature-audit-synthesis.md` (which tools to keep). This file is about **the first 10 minutes**, not week 6.

Confidence is marked per claim: **High** = primary source with a number, **Medium** = credible secondary or vendor page, **Low** = inference from mechanism, not measured.

---

## 0. TL;DR

1. **The industry median activation rate is 25–37% depending on how you define it; for products that need data imported before value, the realistic band is 15–30% and 7–21 days to value.** stockcash currently sits in the worst possible version of that category: value requires a file, the file cannot reach the server, and the default Amazon file format is rejected by our parser. ([Lenny/Timen](https://www.lennysnewsletter.com/p/what-is-a-good-activation-rate), [ProductQuant 2026](https://productquant.dev/blog/saas-activation-benchmarks-by-industry-2026))
2. **Amazon makes step (a) genuinely hard, not just annoying**: at least nine "inventory" reports live in three different menus, generation takes 15–45 minutes, and the delivered file is tab-delimited `.txt`. Sellers are on record asking how to get a CSV at all. ([AMZFinder](https://www.amzfinder.com/blog/seller-central-inventory-report/), [Seller Central forum](https://sellercentral.amazon.com/seller-forums/discussions/t/fee1100a-5429-4a25-8458-0b05f22a35f5))
3. **We reject the file Amazon gives by default.** `src/csv.ts:431` splits on commas only; tab-delimited input collapses to one column and we tell the user to convert it first. This is the cheapest, highest-certainty fix in the whole report.
4. **"File can't reach the connector" is host-specific, not universal.** MCP has no file-transfer primitive (open issue since Feb 2025), but ChatGPT tools *can* receive files via `_meta["openai/fileParams"]`, and local `npx` mode can read paths. Only Claude web/desktop + remote hosts are truly blocked today. ([MCP issue #155](https://github.com/modelcontextprotocol/modelcontextprotocol/issues/155), [OpenAI Plugins reference](https://developers.openai.com/plugins/reference), [sunpeak, Sep 2026](https://sunpeak.ai/blogs/file-uploads-mcp-apps/))
5. **Every incumbent shows a number before asking for a file.** sellerboard, eComEngine, StockTrim, SellerLegend all run a separate "Demo" door next to "Free trial". StockTrim explicitly rolls demo data into the real account; Spark Inventory's first screen is three doors (Connect Shopify / Upload CSV·XLSX / Assistant MCP) with an import preview. We have the opposite: signup → API key → find two files. ([StockTrim pricing](https://www.stocktrim.com/pricing), [Spark](https://sparkinventory.com/))
6. **The activation event should not be "ran a report".** It should be *"saw a dollar figure computed from their own data, plus one named SKU and one action"* — and the strongest proxy is a second session within 7 days. Reports are an acquisition artifact; decisions are the retention artifact. ([Scale Insights](https://blog.scaleinsights.com/how-our-busiest-sellers-use-the-mcp))

---

## 1. Benchmarks: what "activation" means, and how fast it has to happen

### 1.1 Published activation rates (and why they disagree)

| Benchmark | Value | Source | Confidence |
|---|---|---|---|
| Median activation, all product types (n>500) | **25%** (average 34%) | Lenny's Newsletter × Yuriy Timen | High |
| Median activation, SaaS only | **30%** (average 36%) | same | High |
| "Good" = 60th percentile, "Great" = 80th percentile | framework, not a number | same | High |
| Median B2B SaaS activation (n=547) | **37.5%** | Userpilot 2025, via ProductQuant | Medium |
| AI/ML vertical activation | 54.8% | ProductQuant | Low — definition almost certainly a low-friction first action |
| PLG activation rate / time-to-value | **34.6% / 1d 12h** | ProductQuant | Medium |
| SLG activation rate / time-to-value | 41.6% / 1d 11h | ProductQuant | Medium |
| Fast-utility (value in first session) target | activation 50–65%, TTV **< 2 hours** | ProductQuant | Medium |
| **Slow-utility (data/config needed first)** | activation **15–30%**, TTV **7–21 days** | ProductQuant | Medium |
| Median TTV across SaaS | 1.5 days; top quartile < 9 days; top decile < 10 min | Flowjam / Apptage (secondary) | Low |

The spread (25% → 37.5% → 54.8%) is a definition problem, not a data problem. The useful takeaway is the **category shape**: products that need the user's data before showing value activate at roughly half the rate of products that show value immediately, and take an order of magnitude longer. stockcash is a slow-utility product by construction. That is the number to beat, not the 37.5% median.

### 1.2 Decay: the window is days, not weeks

Amplitude's 2025 benchmark analysis (Nov 2025) is the cleanest decay curve:

- **91% of new users may drop off within 14 days.**
- **69%** of products with strong early activation were also strong at 3-month retention.
- At 3 months, top products retain **18.5%** vs **3.8%** for median — and the gap starts at how fast initial value arrived.
- At the 90th percentile: **Day 1 activation ≈ 21%, Day 7 ≈ 12%, Day 14 ≈ 9%.**

([Amplitude, Nov 2025](https://amplitude.com/blog/time-to-value-drives-user-retention))

Note the distinction Amplitude draws and we should copy: **time-to-activation** (user completes a setup action) vs **time-to-value** (user experiences the benefit). For us, "connected the MCP server" is time-to-activation. "Saw $47k of my cash is stuck in 9 SKUs and here is the one to mark down first" is time-to-value. Optimising the first will not move the second.

For MCP specifically, the closest public base rate remains AppsFlyer's 2026 AI usage report: **53% of accounts return on day 7 or later**, with the steepest drop at week 5→6 (23.3% → 13.7%). That is a *return* rate for accounts that already installed something, not an activation rate — do not compare it to the 25–37% figures. (Summarised with caveats in the retention report.)

### 1.3 What the aha plausibly is for a cash/inventory tool

There is no published "aha moment" study for inventory SaaS. What exists is seller voice, and it points at a decision, not a dashboard:

> "Figuring out that they're not selling isn't really the hard part, it's what to actually do with them after that… a couple weeks later I'm doing the whole thing again because I have no idea if what I did actually made much difference." — r/AmazonFBA (quoted in the feature audit)

Scale Insights' own MCP usage data says the same thing structurally: the "big-picture account brief" is **where most people start but isn't what brings them back**. Their retaining behaviour is ~4 tools and ~14 calls per session, narrow and numeric.

So the candidate ladder, weakest to strongest:

| Candidate activation event | Predictive? | Actionable? | Verdict |
|---|---|---|---|
| A. Installed MCP / created API key | Weak — measures setup | Yes | Vanity. Do not use. |
| B. Called any tool once | Weak — demo calls count | Yes | Instrument only. |
| C. Got a cash number from **their own** data | Medium–strong | Yes (import path) | **Use as activation.** |
| D. C + tapped/asked "what do I do about SKU X" | Strong | Yes | **Use as activation+** |
| E. Second session with own data within 7 days | Strongest (lagging) | Partly | Use as the quality check on C/D. |

**Recommendation:** define activation as **C within 10 minutes of first contact**, and define "activated and real" as **E**. Anything that does not move C will not move E, because 91% of the drop-off happens inside 14 days.

A second craft note from Lenny's survey: the most-cited activation wins were *"reducing the number of steps"*, *"removing the login gate from initial app interactions"*, *"pre-populating with relevant content"*, and *"templates that get users started easily"*. Our current funnel violates the first three at once (signup → key → find file → pick tool).

### 1.4 How long is tolerable

- Median self-serve TTV is **1.5 days**; top quartile **< 9 days**; top decile **< 10 minutes**.
- For data-required products, **7–21 days** is "normal" — which is exactly the trap. Normal here means "we lose to the competitor whose data arrives by OAuth in 30 seconds".
- Practical target for stockcash: **demo number in < 60 seconds, own-data number in < 5 minutes** from the moment they decide to try. Five minutes is achievable because the upload does not have to happen inside the chat.

---

## 2. The friction chain, step by step

Summary first, evidence after.

| Step | What actually happens | Severity | Cheapest fix |
|---|---|---|---|
| (a) Find the export | 9 reports, 3 menus, wrong-report confusion, 15–45 min queue | **High** | Give the exact click path per marketplace, per report, with the wait warning |
| (b) Format | Amazon ships tab-delimited `.txt`; **we reject it**; `.xlsx` unsupported; two different reports needed | **Critical** | Auto-detect delimiter, parse tab/semicolon, accept `.xlsx`, ship presets |
| (c) Transport | MCP has no file primitive; Claude remote blocked; ChatGPT/local not | **Critical** | Off-chat upload page + tokenized link (host-agnostic) |
| (d) Tool choice | 13 overlapping tools; the most general one wins and returns the biggest report | Medium | 4 job-shaped tools, explicit "call when / don't call when" |
| (e) Report → action | Long output, no dated plan, user re-does the analysis next month | **High** | 12-line output + dated markdown ladder + one question |

### (a) "Where do I even get this file?"

**Evidence it blocks people.**

- Amazon's own report family is genuinely ambiguous. AMZFinder (updated 2026-08-31): *"There is no single 'inventory report' in Amazon Seller Central. There are at least nine, they live in three different menus, and picking the wrong one is why a stock reconciliation can take an afternoon instead of ten minutes."* They also document that the two most load-bearing paths differ by menu (Reports → Fulfillment → Manage FBA Inventory vs Reports → Fulfillment → Inventory Ledger) and that Ledger has **summary vs detail** views that answer different questions.
- Amazon's help page for the catalog reports (G561) says reports **generally take 15 to 45 minutes to generate**, and ChannelEngine's SOP adds that previously generated reports are **removed after 30 days**. So a user who clicks "request" and comes back tomorrow may find nothing.
- Sellers ask the question in public. Seller Central forum (Oct 2024): *"how to download inventory report of active listings? I see no way to download all my active listings into a csv. Is there a way to do that?"* — the answer is a link to the help page, i.e. the product does not solve it.
- A 2026 Seller Central thread on the new reports UI: *"Why is it that we can only download a .txt file (with NO useful field delimiters that work properly to convert to a .csv)… It was SO EASY with a .csv file."*

**The structural problem we under-rate:** the two files we need come from **two different report families with different formats and different wait times**.

- Inventory/stock position: Reports → Fulfillment (snapshot, or Ledger with a date range).
- Units sold: not in the listings report at all. It comes from Business Reports / order reports (different menu, different columns).

A seller who has never done this has to learn two report locations before they see any value. That is not a "step", it's a project.

**What fixes it**

1. An in-tool `how_to_export` answer that is *specific*: exact menu path, exact report name, exact date range, expected wait ("15–45 min; Amazon will not email you"), and what the file is called. Locale-aware (US/UK/DE paths differ).
2. Accept the report the seller probably already has — including the ones we don't currently support.
3. Say the wait out loud and offer "come back when it's ready" instead of a dead end: the import link stays valid.

### (b) "The file is a tab-delimited .txt and your tool says convert it"

**This is the most concrete defect found in this research, and it is in our code.**

- Amazon's canonical delivered format is **text, tab-delimited, `*.txt`** — stated on Amazon's own help pages (G561, G200386650) and repeated by every third-party guide.
- `src/csv.ts:431` does `normalised.split(',')`. Tabs are never treated as a delimiter.
- `delimiterHint()` detects the failure and returns the advice: *"The header row looks tab-separated. Re-export as comma-separated CSV, or replace tabs with ',' before uploading."* That is us telling a seller to hand-edit Amazon's file at 11pm.
- Opening that file in Excel by double-click **silently mangles product IDs** (leading zeros stripped), which AMZBase documents explicitly: the file "looks perfectly healthy right up to the moment you try to match it against anything".
- `.xlsx` is not supported at all. Business Reports download as `.xlsx` for many sellers.

So the sequence a real user hits is: find report → wait 15–45 min → get `.txt` → upload → **error telling them to convert** → convert in Excel → IDs damaged → wrong/zero matches → conclude "this tool doesn't work with my data". The saasui.design import-pattern teardown names this exact failure mode: *"the user does not file a bug; they conclude the product cannot handle their data and they leave."*

**What fixes it**: delimiter sniffing (`\t`, `;`, `,`), `.xlsx`/`.xls` parse, header-row detection (Amazon sometimes prepends metadata rows), and a "we detected 6,412 rows, 412 SKUs, 2 columns we couldn't map" preview instead of an error.

### (c) "The file can't reach the connector"

**What is actually true, per host** (this corrects a premise in our product context):

| Host | Can a tool receive the user's file? | Evidence |
|---|---|---|
| MCP standard | **No.** No file-transfer primitive; resources flow server→client only | [Issue #155](https://github.com/modelcontextprotocol/modelcontextprotocol/issues/155) opened 2025-02-01, still open; SEP-1306 "Binary Mode Elicitation for File Uploads" unimplemented as of Mar 2026; SEP-2356 draft as of Sep 2026 |
| Claude web/desktop (remote connector) | **Not today.** Attachments live in the host's vision/document pipeline, not in tool arguments; a base64 "upload" is often model hallucination | Issue #155 maintainer comment: *"the 'attachment' is just a line to be able to stream the file to the Anthropic Vision API… even when you convince it to try to send a base64 encoding into the tool call, it's just a hallucination."* |
| Claude with MCP App UI | **Yes, via a signed upload session** (app calls `create_upload`, gets a 5-min URL, uploads bytes directly, then `finalize_upload`) | [sunpeak, Sep 2026](https://sunpeak.ai/blogs/file-uploads-mcp-apps/) |
| ChatGPT app | **Yes.** `_meta["openai/fileParams"]` passes `{download_url, file_id, mime_type, file_name}` into the tool; widget can also `window.openai.uploadFile()` | [OpenAI Plugins reference](https://developers.openai.com/plugins/reference) |
| Cursor / Codex / Claude Code (local `npx`) | **Yes** — local server reads the path off disk | Our `inventoryPath` already does this |

Two consequences:

1. The blocker is **not** "MCP can't do files". It is "the Claude remote path can't, and we have no fallback for it". A one-line upload link fixes every host at once, including the ones that *can* take files.
2. The `inventoryPath` argument on the **hosted** server is a trap: the model will happily pass `/Users/me/Downloads/inventory.txt`, and the user gets *"Could not read inventory CSV from /Users/me/Downloads/inventory.txt: ENOENT"*. That error names a file that exists on the user's machine — it reads as a bug, not as "use the upload page".

### (d) "Which of the 13 tools do I use?"

- Anthropic's own guidance: *"More tools don't always lead to better outcomes"*, tools should consolidate multi-step workflows, and responses should be token-efficient with actionable errors. ([Writing effective tools for agents](https://www.anthropic.com/research/writing-tools-for-agents))
- Claude Code docs are blunt about the ceiling: **tool selection accuracy degrades above 30–50 tools loaded at once**, and 50 tools can consume 10–20K tokens. Their fix (tool search) loads ~5 relevant tools by default. ([Claude Code tool search](https://code.claude.com/docs/en/agent-sdk/tool-search))
- Cursor silently sends **only the first 40 tools** across all servers. A user in that forum thread lost four Slack tools and only discovered it by disabling another server. ([Cursor forum](https://forum.cursor.com/t/tools-limited-to-40-total/67976)) The lesson is not "40 is our problem at 13" — it is that **hosts hide tools without telling anyone**, so a tool whose description doesn't scream its job will simply never be called.
- Selection quality collapses with overlapping definitions: LangChain's Feb 2025 ReAct benchmark had GPT-4o fall to **2%** accuracy across seven tool domains; RAG-MCP moved selection from **13.62% → 43.13%** purely by retrieving a shortlist instead of showing every schema. ([StackOne summary](https://www.stackone.com/blog/agent-tool-count-ceiling/))

At 13 tools we are under the hard caps, so the risk is **overlap, not count**. Our names form a plausible-but-ambiguous set: `analyze_inventory` (full report), `cash_summary` (one screen), `dead_stock_report`, `trend_report`, `portfolio_digest`. A model asked "how much cash is tied up in my stock?" can defensibly pick `analyze_inventory`, and will — because its description says "Full inventory cash report… cash tied per SKU… markdown ladder… reorder plan… bundle pairings". That is the **longest, most complete** description, so it wins the selection and produces the **longest** output. We have engineered the worst first response.

### (e) "I got a 3,000-word report and did nothing"

- Seller voice (feature audit): *"I'm also never really sure how aggressive to be with discounts. Sometimes 10% seems pointless, other times 30% feels like I'm just giving money away."* The missing artifact is a **dated ladder**, not more analysis.
- Scale Insights: the big-picture brief is the entry point, not the retention driver.
- Anthropic caps tool responses at **25,000 tokens** in Claude Code by default and recommends pagination/filtering/truncation with sensible defaults — a hint that long outputs degrade, not just cost money. Claude's MCP App guidance also warns very large tool results may be moved to a sandbox file instead of delivered inline.
- Our `topN` default is 10 rows per table across ~6 tables, plus prose. That is a document.

---

## 3. Competitor first-run teardown

| Product | Price | First screen / first door | Auth required? | CSV / sample data | Notes |
|---|---|---|---|---|---|
| **sellerboard** | from **$15/mo**, 1-month free trial, no card | Landing page → **"Try for free" + "Demo account"**; app nav includes **Tools → Demo** | Amazon authorization (MCP connector = paste URL, then sign in) | Demo account with sample numbers; real data via Amazon | Demo is a first-class nav item; the guide says *"the numbers are sample numbers, of course"* — labelled, not disguised |
| **Spark Inventory** | Free to start | **Three doors**: Connect Shopify · **Upload CSV · XLSX** · Assistant MCP; "Onboarding command center" with a **readiness check and import proposal before anything lands** | Shopify OAuth or file | **CSV/XLSX upload is a primary path**; sample workspace"Maple Lane Press" shown on the marketing page | Claims **"under 1 hour to forecast"**, 19% lower forecast error; MCP connect needs verified email + admin approval. **This is our closest competitor and it already does the thing we don't.** |
| **InventoryLab** | $69/mo (annual $58), **30-day trial** | Product page → Start Free Trial → connect Amazon | Amazon | No CSV-first path | Listing/shipment-centric; restocking is an add-on ($25/mo) |
| **SoStocked** | **from $175/mo**, free trial | Pricing → Start Free Trial; knob is "1-on-1 onboarding" + **"Free Data Migration"** | Amazon (onboarding step 2 is literally *"Connect Your Amazon Account"*) | Migration done for you | Sells the *absence* of setup work as the feature |
| **RestockPro (eComEngine)** | tiered | Top nav has **"Demo" and "Free Trial" as two separate buttons** | Amazon | Demo environment | Same pattern: look before you connect |
| **Ballast** | Shopify app; free plan then ~$19–99 (third-party source) | Shopify App Store install | Shopify OAuth | n/a | Install = data already there. **Zero file step.** |
| **StockTrim** | from **$298/mo** (at $3–5M revenue band), 14-day trial, **no credit card** | "Start free" | Connect a platform **or import CSV/Excel** | **"use the demo data we provide or upload your own data, which will then roll over to your StockTrim account"** | Claims **"90% of users get up and running in under an hour"**; paid onboarding $299 |
| **SellerLegend** (adjacent) | — | **"Try Demo" → "Get instant access with pre-populated sample data. No Amazon account needed."** | none for demo | Pre-populated | The cleanest articulation of the pattern |

### What this table says

1. **Nobody's first screen is empty.** Every incumbent has either OAuth (data appears) or a demo/sample door. None of them asks the user to find a file before seeing a number.
2. **Demo and trial are separate doors** at sellerboard, eComEngine, StockTrim, SellerLegend. Demo = "is this for me?" Trial = "does it work on my data?" We currently have neither; we have signup.
3. **CSV is a legitimate first-class path, and Spark is already there** — with the exact framing we should own: *"Start with the data you already trust."* Our differentiation cannot be "we accept CSV"; it must be "we turn the CSV into a decision in 5 minutes, and we tell you what to do Monday".
4. **OAuth is the TTV cheat code.** For OAuth products, time-to-value ≈ time-to-consent. That is why our CSV path must be < 5 minutes: we are competing against a 30-second consent screen.

---

## 4. Sample data / demo mode: converting, or a dead end?

### Evidence that it works

- **StockTrim** states the design that avoids the dead end: demo data **or** your own data, and *"your data… will then roll over to your StockTrim account once you sign up."* One dataset object, replaced in place.
- **SellerLegend**: *"Get instant access with pre-populated sample data. No Amazon account needed."* Explicitly removes the account gate — the same tactic Lenny's survey lists as a top activation win ("removing the login gate from initial app interactions").
- **sellerboard**: demo is in the product nav, and third-party guides teach people to *open the demo before connecting the store* to learn the layout "without feeling pressured to set everything up immediately".
- **Navattic 2026** (40,000+ interactive demos): top 1% demos hit **48% completion / 56% engagement**; the highest completion is for **1–6 step** flows; **multi-flow demos complete 48% better than single-flow**. Translation for a sample store: one short guided path beats a full sandbox.
- **eComEngine** keeps Demo and Free Trial as separate nav items, which implies both serve different funnel jobs after years of testing.

### Evidence / mechanism for the dead end

- The import step is where products lose people: *"Data import is the first genuinely consequential thing most people do in a new SaaS product, and it is the moment the tool either earns their trust or forfeits it."* ([saasui.design, Aug 2026](https://www.saasui.design/blog/saas-data-import-mapping-ux-patterns))
- A demo that is a **separate mode** (different screens, different state, "exit demo to continue") teaches the UI but never creates the data dependency that makes the product useful. The user leaves with a memory of a dashboard, not a reason to return.
- **No public conversion data exists** for demo-mode → paid in this category. sellerboard, StockTrim, Spark do not publish it. Treat any claim of "demo increases conversion by X%" as unsourced.

### Design rules that follow

1. **One dataset object.** The demo store is the user's dataset until they import; then it is replaced in place. Every subsequent tool call behaves identically. (This is StockTrim's roll-over, stated as an architecture rule.)
2. **Label it visibly, once, at the top** — "SAMPLE STORE · 32 SKUs · $286k inventory". sellerboard's guide does this; disguising sample data destroys trust the moment the user notices.
3. **The demo's job is to produce the aha number, not to teach the UI.** Make the sample store realistic for the ICP ($10k–250k/mo, 100–1,500 SKUs): enough dead stock to be alarming, enough healthy stock to be believable.
4. **The demo's last line is the import link.** Not a feature tour. One link, one sentence.
5. **Measure demo→import within 7 days.** That is the only number that tells you whether it converted or dead-ended.

---

## 5. What makes an MCP server's first session succeed

| Factor | Guidance | Source | Implication for us |
|---|---|---|---|
| **Tool count** | Accuracy degrades above **30–50 tools**; 50 tools ≈ 10–20K tokens; Cursor shows only the first **40** | Claude Code docs; Cursor forum | 13 is survivable but we're one integration away from the cliff, and hosts sum all servers |
| **Tool overlap** | Most wrong calls come from overlapping definitions; retrieval beats full schema lists (13.62% → 43.13%) | Anthropic; RAG-MCP | `analyze_inventory` vs `cash_summary` vs `dead_stock_report` is exactly this failure |
| **Descriptions** | State the job, when to call, and **when not to**; names matter more than IDs; description bugs cause silent misbehaviour | Anthropic; MCP practitioner guides | Our longest description wins the selection and returns the longest report — invert this |
| **Output length** | 25K-token response cap in Claude Code; use pagination/filtering/truncation with sensible defaults; very large results may be diverted to a sandbox file | Anthropic; Claude MCP App troubleshooting | Default to 5 rows and ~12 lines; `detail:"full"` for the rest |
| **Error recovery** | Errors must be **actionable**, not opaque codes; agents retry and compound mistakes on vague errors | Anthropic | `Could not read inventory CSV from /Users/…` is the anti-pattern; replace with "files on your computer can't reach this server — here's the upload link" |
| **First call with no data** | No published benchmark; mechanism is clear — a tool that errors on first call teaches the model and the user that the product is broken | — | Every tool's no-data branch should be the onboarding path, not an error |

Three specific things to fix in `src/tools.ts`:

1. **The no-data branch is an error**, not an invitation. `readCsvSource` throws `Missing inventory CSV…`. On hosted, that surfaces as a red tool error before the user has ever seen a number.
2. **The hosted path is indistinguishable from local.** `inventoryPath` is advertised in the schema on both. Split the surface by transport: hosted gets `dataset` + `file` + `import_url`; local gets `inventoryPath`.
3. **Descriptions are written for a human browsing docs, not for a model choosing between near-synonyms.** Each needs a one-line "call this when the user says…" with the actual phrasing, and a "do not call this for…" clause.

---

## 6. What I could not verify

| Claim | Status |
|---|---|
| A hard **30-day export window** on Amazon order/sales reports | **Not confirmed.** Amazon help pages are login-walled; SP-API report windows are not the same as Seller Central UI limits. Do not put "30-day windows" in marketing copy until tested with a real account. What *is* verified: report generation 15–45 min, reports removed after 30 days, and Shopify date-based exports are emailed rather than downloaded (400k items ≈ 4 hours). |
| Whether ChatGPT's `fileParams` works for a **plain remote MCP connector** or only for Apps with UI | **Unverified.** The docs are plugin/app-oriented. Requires a live test with a real connector. |
| Whether **Claude custom connectors** can receive file inputs today | **Unverified / likely no.** sunpeak (Sep 2026) says Claude supports MCP Apps but the ChatGPT file helpers are host extensions, not baseline; use signed upload sessions. Needs a live test. |
| Ballast pricing ($19–99) | **Third-party source** (LetsMetrix). Shopify App Store listing is the only authoritative source. |
| Any public demo-mode → paid conversion rate in this category | **Does not exist publicly.** |
| Any public MCP first-session activation benchmark | **Does not exist publicly.** AppsFlyer's 53% D7 return is the closest, and it is a different metric. |
| Reddit post bodies | Direct `reddit.com` fetches return empty to this agent (same limitation as the retention report). Quotes are from search snippets and Seller Central forums, which *are* fetchable. |

---

## 7. Recommended interventions (ranked, with effort + expected effect)

Effort = solo-founder working days, including tests. "Expected effect" is directional and paired with the metric that would prove it — **no lift percentages are claimed**, because no comparable public data exists.

### 1. Ship a host-agnostic import path (the actual unblock)
**What:** `stockcash.bond/import/<one-time-token>` page: drag-drop → preview ("6,412 rows · 412 SKUs · 2 unmapped columns") → confirm. Tool `import_status` / `dataset` tells the agent it's ready. Every tool's no-data response returns the link, not an error. Add `import@stockcash.bond` email alias for the Shopify-exported-by-email case.
**Why:** MCP has no file primitive (issue #155, open since Feb 2025); Claude remote connectors can't receive attachments; but a browser page works from *every* host including phone. ChatGPT's `fileParams` and MCP App pickers can come later — this is the only path that works today everywhere.
**Effort:** 4–6 days.
**Expected effect:** converts step (c) from a dead end into a 60-second detour. Metric: `import_link_shown → import_completed` ≥ 40%; that is the single number that gates everything else.

### 2. Parse the files sellers actually have
**What:** delimiter sniffing (`\t`, `;`, `,`), `.xlsx`/`.xls`, leading metadata rows, and **presets** for: Amazon All Listings (.txt), Amazon Manage FBA Inventory (.csv/.txt), Amazon Business Report by ASIN, Amazon Order Report by SKU, Shopify Products export, Shopify Orders export. Accept **any date range** (no 30-day assumption) and merge multiple order files.
**Why:** our parser rejects Amazon's default tab-delimited `.txt` (`src/csv.ts:431`); `delimiterHint` tells the user to hand-edit the file; `.xlsx` unsupported; inventory and sales come from two different menus. This is the highest certainty-per-hour fix in the report.
**Effort:** 2–3 days.
**Expected effect:** removes the "convert your file first" wall and the silent leading-zero corruption path. Metric: `parse_failed` rate; target < 10% of uploads, with the top failure reason printed for each.

### 3. Make the first screen a sample store, not a signup
**What:** keyless entry → 32-SKU demo dataset with ICP-realistic numbers, clearly labelled, returned by `cash_summary` in one call. Import replaces it in place (same dataset object). Move "Start free" behind the demo, or make the demo the free tier.
**Why:** every incumbent has a demo door (sellerboard nav, eComEngine nav, StockTrim roll-over, SellerLegend "no Amazon account needed"); Lenny's survey ranks "removing the login gate" and "pre-populating content" among the top activation levers; 91% churn inside 14 days means a signup wall is a 1-day delay you cannot afford.
**Effort:** 2–3 days (+ pricing-page copy).
**Expected effect:** TTV for the demo from "never" to **< 60 seconds**, and it gives the model something concrete to say on the first turn. Metric: `demo_session → import_completed` within 7 days.

### 4. Collapse 13 tools → 4, and invert the description hierarchy
**What:** `cash_summary` (default entry; ends with one action), `dead_stock_plan` (dated markdown ladder + cash recovered), `reorder_plan`, `import_data`. Keep `analyze_inventory` only as `detail:"full"` on `cash_summary`. Rewrite every description with "call this when the seller says …" + "do not call this for …".
**Why:** overlapping definitions cause wrong-tool calls; the longest, most general description currently wins and returns the biggest report — the opposite of the desired first response. Also hedges the 30–50 tool accuracy cliff and Cursor's silent 40-tool cap.
**Effort:** 2 days.
**Expected effect:** fewer wrong-tool calls, shorter first responses, cleaner credit costs. Metric: `wrong_tool_rate` (tool called ≠ requested intent, judged from transcripts) and median first-response length.

### 5. One-decision output contract
**What:** default ≤ 12 lines: total cash trapped → top 5 SKUs with $ and days of cover → **one** recommended action with expected cash recovered → one question ("want the 30-day markdown schedule?"). `detail:"full"` for everything else. The markdown plan is a dated, copy-pasteable artifact (price + date per step), not a table.
**Why:** sellers know stock is dead and don't know how aggressive to discount; the missing artifact is a dated ladder. Anthropic's 25K token cap and truncation guidance exist because long outputs degrade. Scale Insights' data says the big brief is the entry point, not the retention driver.
**Effort:** 2 days.
**Expected effect:** turns a report into a decision. Metric: `action_asked` (user replies about a specific SKU) and session-2-within-7-days.

### 6. Instrument the five events (do this in week 1, not later)
`no_data_hit` → `import_link_shown` → `import_completed` (rows, SKUs, unmapped cols) → `first_own_cash` (value, seconds since first contact) → `second_session_7d`.
**Why:** without this, 1–5 are unfalsifiable and the activation definition in §1.3 stays a hypothesis.
**Effort:** 1 day.
**Expected effect:** the ability to tell which intervention moved C, and whether C predicts E.

### 7. ChatGPT `fileParams` + MCP App file picker
**What:** accept `{download_url, file_id, file_name}` in the tool schema with `_meta["openai/fileParams"]`, fetch server-side, validate. Later: MCP App UI with `create_upload`/`finalize_upload`.
**Why:** ChatGPT can already pass files to tools; Claude MCP Apps can host a picker. This removes the browser hop on the two biggest hosts.
**Effort:** 1–2 days (fileParams); 5–10 days (MCP App picker).
**Expected effect:** one less tab. Do it *after* #1 proves the import page converts, because the page also serves Cursor/Codex/phone.

### 8. OAuth connect (Shopify first, then Amazon SP-API)
**What:** Shopify OAuth (days) → Amazon SP-API app review (weeks, plus PII review).
**Why:** OAuth is why incumbents have a ~30-second TTV. Spark already offers Shopify OAuth + CSV + MCP; sellerboard has Amazon OAuth. Our CSV-only wedge is structurally slower forever.
**Effort:** 3–5 days Shopify; 2–4 weeks Amazon.
**Expected effect:** the only intervention that makes TTV competitive with OAuth products rather than merely tolerable.

### 9. Weekly digest email anchored to the 15th
**What:** email with SKUs crossing aged-inventory tiers this month, the cost of waiting, and the removal deadline (order by 11:59pm PT on the 14th).
**Why:** retention, not activation — but it is the mechanism that converts a week-5 user into a week-6 user (AppsFlyer's steepest drop), and it works because MCP cannot push.
**Effort:** 2–3 days.
**Expected effect:** week-5→6 retention. Measure separately from activation.

### Sequencing (2 weeks)

- **Week 1:** #2 (format tolerance) → #3 (sample store + keyless) → #6 (instrumentation). These three make the product *work* for the first time on a real Amazon file.
- **Week 2:** #1 (import page) → #4 (tool collapse) → #5 (output contract). Measure `import_completed` and `first_own_cash` against the slow-utility benchmark (15–30% activation, 7–21 days) and against our own < 5-minute target.

### Do not build (yet)

- A dashboard-first UI. It contradicts the product thesis and the buyer's context (they live in Claude/ChatGPT).
- More tools. We have a selection problem, not a coverage problem.
- An interactive product tour before the import path exists — you'd be perfecting the walkthrough to a door that doesn't open.
- A credits system tuned before activation is measured. 20 free credits is a reasonable leash; the signup wall is the bigger tax.

---

## Sources

- Lenny's Newsletter × Yuriy Timen, *What is a good activation rate* — https://www.lennysnewsletter.com/p/what-is-a-good-activation-rate
- Amplitude, *Time to value: the key to driving user retention* (Nov 2025) — https://amplitude.com/blog/time-to-value-drives-user-retention
- ProductQuant, *SaaS Activation Benchmarks by Industry 2026* — https://productquant.dev/blog/saas-activation-benchmarks-by-industry-2026
- Flowjam, *SaaS Onboarding 2026* (secondary) — https://flowjam.com/blog/saas-onboarding-best-practices-2025-guide-checklist
- Anthropic, *Writing effective tools for agents* — https://www.anthropic.com/research/writing-tools-for-agents
- Claude Code docs, *Scale to many tools with tool search* — https://code.claude.com/docs/en/agent-sdk/tool-search
- Cursor forum, *Tools limited to 40 total* — https://forum.cursor.com/t/tools-limited-to-40-total/67976
- MCP, *Passing attachments to MCP servers* (issue #155) — https://github.com/modelcontextprotocol/modelcontextprotocol/issues/155
- sunpeak, *File Uploads in MCP Apps* (Sep 2026) — https://sunpeak.ai/blogs/file-uploads-mcp-apps/
- OpenAI, *Plugins reference* (`openai/fileParams`, `uploadFile`) — https://developers.openai.com/plugins/reference
- Claude, *Interactive connectors and MCP Apps* (Jan 2026) — https://claude.com/resources/articles/interactive-tools-in-claude
- Claude docs, *Submit a connector* (OAuth 2.0 + annotations required) — https://claude.com/docs/connectors/building/submission
- Amazon Seller Central, *Download an inventory report* (G561) — https://sellercentral.amazon.com/help/hub/reference/external/G561
- AMZFinder, *How to Get an Inventory Report in Amazon Seller Central (2026)* — https://www.amzfinder.com/blog/seller-central-inventory-report/
- AMZBase, *How to Export Amazon Listings to Excel* — https://amzbase.com/guides/export-amazon-listings-to-excel
- ChannelEngine, *Amazon: how to find inventory and processing reports* — https://support.channelengine.com/hc/en-us/articles/4409514463389
- Seller Central forum, *how to download inventory report of active listings?* — https://sellercentral.amazon.com/seller-forums/discussions/t/fee1100a-5429-4a25-8458-0b05f22a35f5
- Shopify Help, *Exporting orders* — https://help.shopify.com/en/manual/fulfillment/managing-orders/exporting-orders
- sellerboard — https://sellerboard.com/ ; MCP — https://sellerboard.com/mcp
- Spark Inventory — https://sparkinventory.com/ ; connect — https://sparkinventory.com/connect-spark-to-your-assistant/
- InventoryLab — https://www.inventorylab.com/pricing
- SoStocked — https://www.sostocked.com/pricing/ ; setup — https://help.sostocked.com/category/116-initial-set-up
- eComEngine — https://www.ecomengine.com/pricing
- StockTrim — https://www.stocktrim.com/pricing
- Ballast — https://apps.shopify.com/ballast (pricing via LetsMetrix, secondary)
- SellerLegend demo — https://demo.sellerlegend.com
- Navattic, *State of the Interactive Product Demo 2026* — https://www.navattic.com/report/state-of-the-interactive-product-demo-2026
- saasui.design, *SaaS Data Import & Column-Mapping UX Patterns (2026)* — https://www.saasui.design/blog/saas-data-import-mapping-ux-patterns
- StackOne, *Why AI Agent Accuracy Drops as Tool Count Grows* (benchmark summary) — https://www.stackone.com/blog/agent-tool-count-ceiling/
- Scale Insights, *How our busiest sellers use the MCP* — https://blog.scaleinsights.com/how-our-busiest-sellers-use-the-mcp
- Repo inspection: `src/csv.ts` (comma-only split at :431, `delimiterHint` at :381), `src/tools.ts` (13 tool registrations, `dataShape` with `inventoryPath`, `errorResult` prefix), `site/index.html` (hero CTA → `signup.html`)
