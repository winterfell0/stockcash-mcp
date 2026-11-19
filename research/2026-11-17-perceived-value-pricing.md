---
created: 2026-11-17
tags: [stockcash, pricing, value-proof, trust, research, mcp]
status: growing
source: web research (Stack Overflow 2026 survey, Sonar 2026, Grant Thornton 2026, Stripe Radar, GitHub Copilot billing coverage, Baremetrics, sellerboard.com, sparkinventory.com, reimburseops.com, getida.com, AMZFinder review corpus)
---

# What makes a $19/month seller tool feel worth it — and what earns the right to charge more

Scope: `stockcash`, a $19/mo MCP server that turns two CSV exports (inventory + orders) into cash decisions: trapped cash per SKU, dead/slow classification, a markdown ladder with expected recovery per step, a reorder plan with capital needed, bundle ideas, a weekly digest. Used inside Claude / ChatGPT / Cursor. Current plans: Free 20 credits/mo, Pro $19 = 1,000 credits/mo, tools cost 1–5 credits each (`src/license.ts`).

## Method and evidence grading

Everything below is labelled, because the pricing-content internet is now mostly synthetic and several "2026 benchmark" stats circulating in this niche are untraceable. I use four grades:

- **[Primary]** — the company's own page, its own numbers, or a named survey with a published method and n.
- **[Vendor claim]** — the seller's own marketing; directionally useful, unaudited.
- **[Secondary]** — an aggregator or review site quoting a primary source; treat as a pointer, verify before publishing.
- **[Unverified]** — could not trace to any dataset. Do not put this on a pricing page.

Two things I deliberately did **not** use, though they rank well: the cluster of posts claiming "3-tier pricing pages convert 41% better" / "anchoring lifts conversion 18%" / "annual toggles lift annual signups 27% but cut total conversion 6%" (e.g. `visionary-marketing.co.uk`), and the cluster claiming "18% of SaaS use usage-based pricing" vs "38%" vs "61% hybrid" (`blog.mean.ceo`, `valueaddvc.com`, `zylos.ai`). They contradict each other, cite no dataset, and the numbers move depending on which content farm you land on. If stockcash quotes them it inherits their credibility problem.

---

## 1. Value framing: "found money", ROI receipts, guarantees

### 1.1 The in-category proof that "found money" is the right frame

This is not a hypothesis in the Amazon seller market — it is the dominant business model of an adjacent category. Reimbursement recovery is sold almost entirely as found money:

- **GETIDA** charges a pure success fee: "performance-based pricing starting at 20%", **first $400 recovered free**, no monthly subscription ([getida.com](https://getida.com/pricing/), [Primary]). They claim 63% of previously unsuccessful claims get approved and >90% of claims they open get reimbursed [Vendor claim].
- **ReimburseOps** — the closest product analogue to stockcash on the market — is a CSV-upload auditor at **$0 free / $19 per month, "no commission, ever"** ([reimburseops.com](https://reimburseops.com/), [Primary]). Their pricing page does the arithmetic for the buyer:

  > "Recover $10,000 this year? A 20% managed service takes **$2,000**. ReimburseOps costs **$228**. Same money recovered — you keep **$1,772 more**."

That single comparison block is the most important pricing artifact I found in this research. It does four things at once: it names the real alternative (a commission service), it puts a dollar on the gap, it justifies $19 as obviously cheap, and it makes the price feel like a fee rather than a subscription. It is also entirely arithmetic on numbers the buyer supplies — no invented statistic.

A second, more credible version of the same thing: sellerboard's own testimonial wall carries an unpaid-looking review that reads *"I have been reimbursed $60 from Amazon. It's not a big sum, but it paid nearly 2 months' subscription"* ([sellerboard.com](https://sellerboard.com/), [Primary, user quote]). Specific, small, and self-financing. That is what an ROI receipt looks like before you have case studies.

**Read for stockcash:** the frame should not be "inventory analytics." It should be: *the markdown ladder recovers $X of cash you already paid for; the subscription is a rounding error against it.* The competitor set already trained the buyer to think this way, which means stockcash gets the frame for free — and gets compared to a 20–25% commission if it doesn't state the comparison itself.

### 1.2 The "1–3% of revenue" number is folklore, and that is an opening

Every reimbursement vendor and content site repeats a variant of: *FBA sellers lose 1–3% of annual revenue to inventory errors and unclaimed reimbursements* ([refunzo](https://www.refunzo.com/insights/fba-reimbursement-faqs-expert-answers-for-sellers), [webgility](https://www.webgility.com/blog/amazon-lost-inventory-reimbursement), [sageseller](https://sageseller.com/blog/navigating-the-maze-of-amazon-fba-reimbursements-a-comprehensive-guide/), sellerboard's own blog, and five others). ReimburseOps repeats it while explicitly hedging: *"These are industry averages, not guarantees."*

I could not find the originating audit. No vendor links to a dataset. The number is cited *by* people selling recovery services *to* people buying recovery services. **[Unverified]**

Two implications:

1. **Do not build a headline on it.** If a seller asks "where does 1–3% come from," stockcash has no answer, and the trust loss is permanent.
2. **The absence is a wedge.** Every competitor opens with a number they can't defend. A tool that instead says "here is *your* number, computed from *your* two files, with the rows shown" is making a categorically different claim — and it is a claim the incumbents cannot copy without giving up their lead magnet.

### 1.3 Guarantee evidence: real lift numbers, wrong category

Guarantee/risk-reversal copy reliably lifts conversion in **direct-response ecommerce**. The best-documented tests:

| Source | Test | Result | Caveat |
|---|---|---|---|
| [Blend Commerce](https://blendcommerce.com/blogs/ab-tests-shopify/30-33-increase-in-conversion-rate) | "No Reaction Money Back Guarantee" under ATC, 2 weeks | **+30.33% CR**, +20.03% revenue, +2% ATC, desktop only | Small store; mobile underperformed |
| [Conversion Rate Experts](https://conversion-rate-experts.com/button-microcopy-win-report/) | Button microcopy: value reminder vs 60-day guarantee | value reminder **+10%** sales; guarantee **+29%** sales | Single client, course product |
| [Conversion Fanatics](https://conversionfanatics.com/does-a-money-back-guarantee-matter/) | Add 30-day guarantee to sales page | **+26%** conversions | Agency anecdote, 2014, no n |
| Same | 90-day → 1-year guarantee | conversion **doubled**; refund rate **+3%** | Same; refunds mostly inside 90 days anyway |
| [LiftArchive](https://liftarchive.com/test/added-30-day-money-back-guarantee-under-checkout/) | Guarantee line under checkout, 30 days | **+18% RPV**, **+17% CR** (3.77%→4.41%) | CI **−18% to +71%** on RPV; sample size not shown |
| [Conversion Ideas](https://conversionideas.com/wp-content/uploads/2024/01/Example-report.pdf) | "90-Day Money-Back Guarantee" sentence in cart | **+4.39%** transactions (57,430 vs 57,170 users) | Smallest effect of the set; consistent desktop/mobile |
| [GoodUI #103](https://goodui.org/patterns/103/) | Guarantee, 5-test meta-analysis, **488,288 visitors** | Effect size paywalled | Best-designed dataset here; free page hides the number |

Direction: **+4% to +30%, clustering around +15–26%.** But every one of these is a one-off consumer purchase with a visible price and a physical product. None is a B2B subscription where the buyer can cancel monthly anyway. **There is no published A/B test of a guarantee on a micro-SaaS pricing page that I could find [Unverified].** Transferring a +20% lift to stockcash is an assumption, not a finding.

### 1.4 What backfires: guarantees and free tiers are abuse magnets in 2026

The strongest counter-evidence is Stripe's own fraud telemetry ([Stripe, 2026-03-10](https://stripe.com/blog/analyzing-first-party-fraud-trends-account-free-trial-and-refund-abuse), [Primary]):

- Free-trial abuse rose materially across Stripe's network **Nov 2025 – Feb 2026**.
- **7.4% of customer sign-ups at AI companies** are implicated in suspected multi-account abuse.
- AI startups offering **self-serve free trials + direct API access see ~10× more attempted abuse** than enterprise AI solutions.
- **62% of merchants** report more first-party-fraud disputes; managing it costs **$35 per $100 of disputes**.
- Refund abuse costs an estimated **$100B/year** globally.
- ~1 in 5 consumers admit to reusing emails/contact details to get a promo more than once (451 Research, via Stripe); 29% of Gen Z.

For a $19, compute-backed tool this is the real risk of "we find $500 or refund." Not the honest buyer — the 7.4% who will re-upload a stripped demo CSV four times to farm refunds and burn your inference budget.

**How to bound it, based on the above:**
- Promise on the **analysis**, not the outcome: *"your first real upload either surfaces ≥$500 of actionable trapped cash, or we refund it and you keep the report."* Recovery depends on the seller acting; promising recovery is promising something you don't control.
- One guarantee per customer/workspace, tied to a verified first upload (real row count, real date range), not per email.
- Require the store profile to be saved before the guarantee applies — that's the same anti-abuse move Stripe describes (make the account expensive to recreate).
- Never guarantee on the free tier. Free tier gets a real report, not a promise.

---

## 2. Pricing psychology for a $19 micro-SaaS

### 2.1 Anchor against the alternative, not against other SaaS

The buyer's real alternatives, in their own units:

| Alternative | Cost | Source | What it is |
|---|---|---|---|
| Commission recovery service | **20–25% of recovered cash** | [GETIDA](https://getida.com/pricing/) [Vendor] | Money-back on $10k = $2,000–$2,500 |
| Inventory planner (mid) | **$175/mo** = $2,100/yr | SoStocked, order-volume priced ([sostocked.com](https://www.sostocked.com/pricing/) [Primary: structure]) | Forecast + PO planning |
| Inventory planner (top) | **$349–$749/mo** | [Spark Inventory](https://sparkinventory.com/pricing/) [Primary] | Planning + POs + multi-warehouse |
| Bookkeeping/listing tool | **$69/mo** ($58 annual) | InventoryLab / Seller 365 [Secondary: [3dsellers](https://www.3dsellers.com/marketplace-apps/inventorylab), [sellersonar](https://sellersonar.com/blog/compare/inventorylab-pricing/)] | COGS, shipments, P&L |
| Accountant | $150–$400/mo typical SMB | — | [Unverified range; category common knowledge] |
| A VA, part-time | **$50/hr** | — | [Unverified; the buyer knows their own rate] |

$19 sits at **1/9th of the cheapest planner** and **1/100th of the commission on a $10k recovery year**. That gap is the entire pricing argument and it is currently invisible on stockcash's page.

The one number I would not use is the VA rate or the accountant rate without the buyer's own figure. "A VA costs $50/hr" invites an argument about geography. "$2,000 of a $10,000 recovery" does not.

### 2.2 Annual prepay: 2 months free is the category standard, not a discount strategy

- sellerboard: **−20% annual**, $179/yr vs $228 monthly-equivalent (saves $49 on entry tier) ([Primary](https://sellerboard.com/); arithmetic confirmed by [sellersonar](https://sellersonar.com/blog/compare/sellerboard-pricing/)).
- InventoryLab / Seller 365: annual saves **$48 / $120 / $192** across its three tiers [Secondary].
- Spark: 14-day trial, no annual discount published [Primary].

−20% (two months free) is the norm in this category. Offering less looks stingy next to a direct comparable; offering more trains the market to wait for a sale. There is also a 2026 macro reason to push annual: Cledara's spend data reports **list prices up 8–12% in 2026 while spend per company on core seat tools stayed flat** ([cledara.com](https://www.cledara.com/blog/saas-price-increases-2026-data), [Secondary]) — buyers are capping exposure by moving to annual, so annual is where the retention is.

### 2.3 The meter question: orders vs seats vs credits

What the category actually meters, checked directly:

| Product | Entry | Meter | Seats | Annual |
|---|---|---|---|---|
| sellerboard | $19 | **3,000 orders/mo** + 150 emails + **125 MCP calls/user/day** | 1 extra user, 4 accounts | −20% |
| sellerboard top | $79 | 50,000 orders + 30,000 emails + 1,000 MCP calls/day | 4 users, 16 accounts | −20% |
| Spark | $0 → $99 | 2,500 orders/mo, **+$49 per 2,500 block**; free = monthly refresh, 3,000 one-time AI credits | **unlimited on paid** | none |
| InventoryLab (Seller 365) | $69 | seats: $69 / $129 (10 users) / $199 (10 users, Pro apps) | **priced by seats** | −$48…$192 |
| SoStocked | $175 | **orders/month** | — | — |
| Inventory Planner | quote | quote | — | — |
| ReimburseOps | $0 / $19 | **records shown + history + re-scan** | n/a | — |
| stockcash today | $0 / $19 | **1,000 credits/mo**, 1–5 credits per call | unlimited | none |

Three observations.

**(a) The category meters volume, not effort.** Every mature seller tool prices on orders/month. That is a unit the seller already knows (it's on their Seller Central dashboard), it grows with their business, and it makes an upgrade feel like a consequence of success rather than a punishment for curiosity.

**(b) The one product that meters MCP calls is the incumbent at the same price.** sellerboard's pricing table has a row literally titled *"AI assistant (MCP) calls per user per day"* — **125 / 250 / 500 / 1,000** across $19/$29/$39/$79 ([Primary](https://sellerboard.com/)). So the market has already priced MCP usage, and the $19 norm is ~125 calls/day (a ceiling, not usage). stockcash Pro is **1,000 credits/month** where the cheapest calls cost 1 credit. Even allowing for the fact that caps ≠ consumption, on the headline numbers stockcash reads as **3–4× stingier than the $19 incumbent it will be compared to** — and that comparison takes ten seconds on two open tabs.

**(c) Seats are a growth lever here, not a revenue lever.** Spark gives unlimited users on every paid plan. sellerboard gates only *permissions* (Enterprise). InventoryLab is the outlier and prices seats explicitly. For a solo-founder product, fighting on seats is fighting the wrong battle; fighting on order volume is fighting on the axis the buyer already uses.

### 2.4 The credit backlash is now a documented, dated event

This is no longer vibes. On **1 June 2026** GitHub moved Copilot to metered "AI Credits" ([github.blog announcement, 2026-04-27](https://github.blog/news-insights/company-news/github-copilot-is-moving-to-usage-based-billing/), [Primary]). Base prices did not change: Pro $10 / 1,500 credits, Pro+ $39 / 7,000, Max 20,000, Business $19/user, Enterprise $39.

What followed ([The Register](https://www.theregister.com/ai-and-ml/2026/06/02/github-copilot-users-threaten-exit-as-metered-billing-kicks-in/5249826), [Visual Studio Magazine, June](https://visualstudiomagazine.com/articles/2026/06/04/copilot-billing-shock-hits-developers.aspx) and [August](https://visualstudiomagazine.com/articles/2026/08/07/copilot-credit-complaints-keep-coming-too-expensive-to-use.aspx), [Secondary but quoting dated forum posts]):

- Pro+ user burned **~8% of a 7,000-credit allowance in two hours** — on pace to exhaust in two days.
- One "single change request" cost **$6.23** (622.97 credits) — *"Not after a day of usage. Not after dozens of prompts. After ONE request."*
- 1,180 credits (**16% of a Pro+ month**) for suggestions the user called mediocre and mostly did himself.
- A developer on a Max account: **~60% of budget in two days** of "assistance work."
- r/technology thread: **16,000+ upvotes**, ~1,500 comments; HN front page. The line that travelled: **"Pay the same, get anxiety for free."**
- GitHub shipped dashboards, budgets, session limits, discounts and a 10% Auto-model discount — and **did not reverse the model**. Complaints continued into August.

The most useful diagnosis is not "metering is bad." It is UsageBox's: *the bill started moving in real time while the dashboard, the caps, and the cost-per-action estimate did not* ([usagebox.com](https://usagebox.com/articles/metered-ai-billing-developer-trust-2026), [Secondary/opinion, but consistent with the primary threads]). The complaint in every thread is **"I had no way to see it coming,"** not "I refuse to pay for what I use."

**Applied to stockcash:** the credit model is not fatal, but it is currently the product's biggest perceived-value tax, for three reasons:

1. The buyer cannot predict the cost of a question. "Analyze my inventory" is 2 credits; "how bad is my dead stock" is 2; a digest is 3; portfolio is 5. Nobody models that. Unpredictable units suppress usage, and suppressed usage is invisible churn — the adjacent research file already found the Growth Unhinged line that customers *"deliberately use less than they want to, because they do not trust what the bill will look like."*
2. **The free tier can't finish the job.** 20 credits ≈ four full sessions (summary 1 + analyze 2 + reorder 2 = 5). Compare ReimburseOps' free tier, which runs the **full** audit and shows *three records in full* — a real answer with an obvious next step — or sellerboard's **one month free, no card, whole product**. A thin free tier means the buyer's first impression is a paywall, not a number.
3. It competes on the axis where stockcash looks worst (per-call stinginess vs sellerboard's 125/day) instead of the axis where it looks best (cash found vs a $2,000 commission).

**Recommendation:** meter orders/month at the entry tier (3,000, matching sellerboard), keep seats unlimited, and treat overage as a conversation, not a wall. If credits must stay for cost control, make **1 credit = 1 report** (not 1–5), set Pro at a number that cannot bind in month one (≥100 reports), and show a live "reports left" counter *before* the call, not after. The Copilot lesson is specific: meter visibly or don't meter.

### 2.5 Buyer preference data, with a caveat

Futurum's 1H 2026 enterprise software decision-maker survey reports preferred AI pricing as **consumption 30%, outcome 22%, traditional per-user-per-month 20%** ([futurumgroup.com](https://futurumgroup.com/insights/will-pegas-flat-rate-ai-model-force-a-rethink-of-token-based-pricing-in-enterprise-automation/), [Secondary]). Bain's position is that **capacity, rather than consumption, is emerging as the preferred model** ([bain.com](https://www.bain.com/insights/ai-pricing-a-reality-check-on-effort-usage-and-outcomes/)).

Caveat: both are **enterprise** buyers. A solo FBA seller is not running a procurement process; they are deciding whether $19 is worth it before their coffee. I would not let enterprise preference data drive this decision. The useful part is directional: preference is shifting *away* from per-seat and *toward* capacity/outcome — which supports "orders/month cap" over "credits" and over "seats."

---

## 3. Making AI output trustworthy enough to pay for

### 3.1 The demand for verifiability is now measured, and it is the majority position

- **Stack Overflow Developer Survey 2026**, n = **14,304** ([survey.stackoverflow.co](https://survey.stackoverflow.co/2026/ai/data/ai-trust), [Primary], ODbL):

  | Stance | Share |
  |---|---|
  | Trust it **when I can easily verify the output** | **48.0%** |
  | Trust for many tasks, **not** important decisions | 16.3% |
  | Trust for low-risk tasks only | 16.3% |
  | Do not trust for most work tasks | 12.3% |
  | Trust for many tasks **including important decisions** | **6.6%** |

  Nearly half of all respondents will pay attention *only if they can check it*, and fewer than 1 in 15 extend trust to consequential decisions. A cash decision is a consequential decision. The product's job is therefore not to be trusted — it is to be **checkable**.

- **Sonar State of Code 2026**, n > 1,100 ([sonarsource.com](https://www.sonarsource.com/company/press-releases/sonar-data-reveals-critical-verification-gap-in-ai-coding/), [Primary]): **96%** do not fully trust AI-generated output is correct, yet only **48%** always check it; **38%** say reviewing AI output takes *more* effort than reviewing a colleague's. This is the "verification debt" framing — output that can't be checked cheaply creates work instead of removing it.

- **Grant Thornton 2026 AI Impact Survey**, n = **950** C-suite/senior leaders, fielded Feb 23 – Mar 18 2026 ([grantthornton.com](https://www.grantthornton.com/services/advisory-services/artificial-intelligence/2026-ai-impact-survey), [Primary]):
  - **78%** lack strong confidence they could pass an independent AI governance audit within 90 days.
  - **46%** cite governance failures as a leading cause of AI underperformance.
  - **20%** have a tested AI incident response plan, while ~3 in 4 give agents access to data and processes.
  - Organisations with fully integrated AI are **~4× more likely to report AI-driven revenue growth (58% vs 15%)**.

  That last line is the one to internalise: *explainability correlates with revenue*, per this survey. Provenance is not a compliance chore you bolt on at $99/mo; it is the thing that separates tools that get renewed from tools that get cancelled.

### 3.2 The category's #1 complaint is already "your number is wrong"

AMZFinder's review corpus for sellerboard — 20 critical reviews, dated 2020-03-18 to 2026-05-13, drawn from Trustpilot, Capterra and the Chrome Web Store ([amzfinder.com](https://www.amzfinder.com/blog/sellerboard-review/), [Secondary; explicitly a complaint sample, not a rating]):

- **7 of 20** are "wrong or missing numbers" — the theme that matters for a tool whose whole job is arithmetic. Verbatim: *"Didn't work. Showing everything 0 for all products."* / *"constantly inaccurately showing our costs"* / *"All our marketing expenses are wrongly imported. Making this tool unuable."*
- **9 of 20** are support going quiet, usually riding alongside an accuracy complaint.
- The review also notes what sellerboard does **not** publish: no stated data-refresh cadence, no error rate, no SLA — only "maximum accuracy." And that *"a blank COGS field raises no error. It just yields a profit figure that is really gross revenue minus fees."*

This is the exact failure mode stockcash must not reproduce. A silent wrong number in a cash-decision tool is worse than no number, because the seller will act on it — mark down the wrong SKU, reorder the wrong quantity.

### 3.3 The pattern, verbatim, from the closest competitor

ReimburseOps states its whole trust model in four lines ([reimburseops.com](https://reimburseops.com/), [Primary]):

> *"Four reimbursement issues. All transparent. No black box."*
> *"Every flag shows the rule name, severity, and exact trigger condition."*
> `missing_cost` HIGH — *"Triggers when: No sourcing cost found for reimbursed FNSKU or ASIN"*
> `under_reimbursed` MED–HIGH — *"Triggers when: Payout < 90% × sourcing cost × quantity"*
> `inconsistent_valuation` MED — *"Triggers when: Max/min payout ratio > 1.25 within same FNSKU + event group"`
> *"These are industry averages, not guarantees… Upload your reimbursement CSV to see your real numbers — not estimates."*

Plus a rule (`cost_definition_warning`) whose entire purpose is to warn the user that *their own input* may be wrong — a landed-cost entry will overstate the comparison and produce false positives. That is a product admitting its inputs can be bad, in public, on the marketing page. It is the single most trust-building paragraph I found in this category, and it costs nothing to copy.

The design principle is codified, not invented: Microsoft's *Guidelines for Human-AI Interaction* (18 evidence-based guidelines synthesized from 20+ years of research, CHI 2019) include **"Make clear why the system did what it did"** and support for efficient correction ([microsoft.com/haxtoolkit](https://www.microsoft.com/en-us/haxtoolkit/ai-guidelines/), [Primary]).

### 3.4 Seven concrete output patterns for stockcash

Ranked by trust-per-unit-of-work:

1. **Derivation line on every number.** `Trapped cash = on_hand (412) × unit_cost ($6.20) − expected recovery at 30% off ($1,789)`. One line, directly under the figure. If there is no derivation line, the number is a claim.
2. **Assumption ledger at the top of every report.** Velocity window (90d), return rate, markdown ladder %, currency, and **the as-of date of the CSV**. Sellers upload stale exports constantly; the report must say so before it says anything else.
3. **Ranges, not points.** "$4,100–$6,800 trapped; ~$2,600 of that is actionable in the next 30 days." A range is honest about the input noise and still gives a decision. ReimburseOps does this on its estimator and labels it "not a guarantee."
4. **Show the input rows, and the rows you excluded.** A five-row table of the exact columns used (SKU, on_hand, unit_cost, units_90d, last_sale_date) plus "14 SKUs excluded: no cost basis." The exclusion count is the tell that the maths is real.
5. **State the deterministic/LLM split explicitly.** "All arithmetic is computed in code from your two files. The model only writes the sentences. Re-run the same CSVs and you get identical numbers." Then make it true, and hash the report (`report_id` + input checksum) so two runs can be compared.
6. **Per-SKU confidence, with the reason.** "velocity from 11 sales in 90 days — low confidence" beats a confident-looking number derived from noise. Where confidence is low, downgrade the recommendation (watch, don't markdown).
7. **"What would change this answer."** One line per major conclusion: *"If your unit cost includes inbound freight, trapped cash is overstated by ~8%."*

Anti-patterns to ban: a single "total cash trapped" figure with no breakdown; a markdown plan with no discount rationale; any sentence that sounds like a forecast the data can't support ("this SKU will sell out in 3 weeks" from 4 sales).

---

## 4. Upgrade triggers and tier structure

### 4.1 What actually triggers an upgrade in this category

Documented mechanics, and why each works:

| Trigger | Example | Why it works |
|---|---|---|
| **Order volume cap** | sellerboard 3k→6k for **+$8/mo** ([Primary](https://sellerboard.com/)) | The seller knows their order count. Crossing it is a fact, not a judgment. |
| **A secondary allowance set below the primary one** | sellerboard Standard: 3,000 orders but only **150 review emails** (5% coverage). Professional = 6,000 orders / 6,000 emails for **+$8** — *"40× the review requests"* ([bagengine analysis](https://bagengine.com/articles/what-amazon-seller-tools-actually-meter-2026), [Secondary]) | The cap binds on the job they're doing, weeks before the headline cap does. Cheapest documented upgrade lever in the category. |
| **Records hidden, not features** | ReimburseOps free = full audit, **3 records in full**; Pro unlocks all records + exports + monthly re-scan + 60-day alerts + **cross-month history** ([Primary](https://reimburseops.com/)) | The free user sees a real answer and a specific reason to pay. No guessing. |
| **History / trend** | ReimburseOps gates cross-month history | History compounds and is not reconstructable. Strongest retention gate available. |
| **Workflow depth, not features** | Spark: Free (forecast) → Solo $99 (live) → Operate $349 (POs) → Scale $749 (manufacturing) ([Primary](https://sparkinventory.com/pricing/)) | Each step is "now actually do the thing," not "unlock a checkbox." |
| **Permissions** | sellerboard gates role-based access to Enterprise only | Only matters to teams; monetises the top 1%. |
| **Seats** | InventoryLab $69 / $129 (10 users) / $199 | Works when the tool is a shared workspace. Spark gives seats away free. |

The unifying principle: **an upgrade fires when a cap blocks a decision the buyer was already about to make.** sellerboard's 150-email cliff works because the seller knows exactly how many orders shipped. A credits cliff does not, because nobody knows how many credits "is my dead stock bad?" costs.

### 4.2 Tier structure and ARPA: what is actually public

**What is public:** list prices and meters. sellerboard: $19/$29/$39/$79 (a **4.2×** spread, entry tier carries the entire feature set, only permissions gated at top). Spark: $0/$99/$349/$749 (**7.6×** spread, gated by workflow depth + order blocks at +$49/2,500). InventoryLab: $69/$129/$199 (**2.9×**, gated by seats).

**What is not public: ARPA.** None of these vendors publish ARPA, tier mix, or revenue. Any "seller tools have ARPA of $X" figure you see is somebody's guess. **[Unverified — do not repeat.]** sellerboard does publish "20K+ sellers" [Vendor claim], but multiplying that by $19 would be arithmetic on an unaudited number and would tell you nothing about mix.

The defensible structural read: **in this category the entry tier is a complete product, and the ladder is priced on volume/breadth, with a 3–7× spread from entry to top.** stockcash currently has a **1×** spread (one paid plan) — there is no ladder to climb, which is the single biggest structural reason it cannot grow ARPA without a price increase.

### 4.3 Proposed ladder for stockcash

| Tier | Price | Gate | Rationale |
|---|---|---|---|
| Free | $0 | 1 store, 50 SKUs, **one complete verdict per month** (not 20 credits) | Must deliver the "found money" moment. ReimburseOps/sellerboard both do. |
| **Pro** | **$19** | 1 store, 3,000 orders/mo, unlimited seats, full reports, weekly digest | Matches sellerboard entry; the volume unit the buyer already knows. |
| Portfolio | **$49** | Multi-store (up to 5), cross-month history, trend, exports, portfolio digest | $49 sits between sellerboard Business $39 and Spark Solo $99. History + exports are the two things buyers demonstrably pay for. |
| Agency / VA | **$99** | 10+ stores, shared workspace, white-label export, permissions | Matches InventoryLab Teams $129 / Pro $199 band; only tier where seats and permissions are worth charging for. |

Annual: **−20% on every tier** (sellerboard parity). Do not discount deeper.

$49 is the credible next tier because it bundles three things the evidence says people pay for — **multi-store, history, exports** — and none of them requires write access to Amazon, which stockcash doesn't have.

---

## 5. Raising the price later, with a small base

### 5.1 The best-documented micro-SaaS case: Baremetrics, +250%

Baremetrics raised prices in **April 2022** — the first increase since launching in 2013 — by **250%**, and published the whole thing ([baremetrics.com](https://baremetrics.com/blog/we-raised-prices-by-250-the-good-the-bad-and-what-we-would-have-done-differently), [Primary]). The parts that transfer:

**Price discovery first, and the market said go higher.** They A/B/C'd landing pages: current vs +25% vs +50% → **+50% won**. Re-ran 50/100/150 → **150% won**. Re-ran 150/250/300 → **300% won**. They settled on 250% partly out of nerve, not data. The whole experiment took **8 months**, and the process start-to-finish took **over a year**.

> "If you're not testing your price, you're under priced, and if you aren't updating prices regularly, you're under priced."

**Result:** MRR **+86% overnight** (crossing $200k MRR); user churn subsequently fluctuated **4%–6.9%**.

**The mistake they name first:** they announced only **one month** before the increase. Their own post-mortem recommends multiple emails over a longer window, **90 days before annual renewals** ("any pain a monthly customer feels with the increase is 10x higher for an annual customer"), and Netflix-style notice measured in months. They also failed to **put the new price in the email** — reasoning that a call would explain it better. Result: people felt ambushed, and the default reaction became *"Just cancel me."*

**And the counter-case, in their own words:** a customer told them *"What's most important to me is maintaining stability"* — and Baremetrics notes they were glad that customer chose to raise prices on new customers only. They also observed that the loudest anger came from people who *had* been emailed and hadn't read it, which is an argument for redundancy, not for more explanation.

### 5.2 Grandfathering: what is known, what is not

**Known:** grandfathering is standard practice and the tooling industry treats it as a loyalty instrument rather than a leak ([chargebee glossary](https://www.chargebee.com/resources/glossaries/what-is-grandfathering/), [parseur](https://parseur.com/blog/grandfathering-b2b-saas)). The common pattern is: new price for new customers immediately; existing customers held for a defined window (6–12 months) then migrated with notice.

**Not known:** I could not find a single published dataset comparing churn under grandfathering vs immediate migration for small SaaS. The frequently-quoted "grandfathering reduces churn 67%, sacrifices 23% uplift" line comes from `knowledgelib.io`, an unattributed aggregation page with no visible dataset. **[Unverified — do not cite.]**

**What the evidence does support for a small base:** the risk is not the price, it is **information asymmetry**. Baremetrics' most painful feedback was *"it's not what you did, it's how you did it."* Their customers who got a call in advance mostly stayed; the ones who discovered it on an invoice cancelled.

### 5.3 A raise sequence that fits a solo founder with <500 customers

1. **Raise the list price for new customers first.** Zero churn risk, immediate ARPU lift on new logos, and it tells you whether conversion holds before you touch anyone's bill. Baremetrics effectively did this by running new prices in production for several months before notifying the base.
2. **Ship the thing the higher price pays for, before the email.** In stockcash's case: history + exports + the Recovery Receipt. A raise attached to a shipped capability survives the "this is just a dashboard" objection; a raise attached to nothing does not.
3. **Then migrate the base on a dated schedule**, with: the new price **in** the email (not "contact us"), 90 days' notice for annual customers, a founder-signed note, and a one-click path to downgrade rather than cancel.
4. **Grandfather the first ~50–100 customers permanently** if the base is tiny. At that size the revenue forgone is trivial, the goodwill is not, and they are your only source of testimonials and referrals.
5. **Never raise on someone mid-guarantee or mid-trial.** It is the cheapest possible way to generate a public complaint.

**Timing signal:** Cledara's 2026 data shows list prices up 8–12% across SaaS while per-company spend stayed flat — the market tolerates increases, and buyers respond by consolidating and moving to annual. The window for a modest raise is open; the response to a large one is a downgrade, not a churn, which is worse for a product with only one paid tier.

---

## 6. What would let stockcash credibly charge $49+

The honest ceiling today is **read-only decision support**: stockcash cannot write to Amazon, cannot create a removal order, cannot file a claim, cannot place a PO. Spark charges **$349** for "act on the plan"; ReimburseOps charges **$19** for "here is what to claim." The price follows the action, not the analysis.

So the path to $49+ is not a bigger report. It is **owning more of the loop**, in this order of willingness-to-pay evidence:

1. **History + trend** (already a tool, `trend_report`). "What did I say last month, and was I right?" This is the cheapest moat: it compounds, it can't be reconstructed from one CSV, and ReimburseOps gates it. → the $49 gate.
2. **Exports that a human or VA will act on.** A markdown plan someone can hand to a VA, a reorder sheet someone can hand to a supplier. ReimburseOps' "claim-ready exports + ready-to-file case text" is the model. Artifacts get paid for; screenshots don't.
3. **Multi-store / portfolio.** Already a tool (`portfolio_digest`, 5 credits). A seller with 3 stores has 3× the trapped cash and 1/3 the time. → the second $49 gate.
4. **Acted-on tracking / Recovery Receipt.** "You acted on 9 of 14 recommendations; $3,200 recovered; $1,880 still on the table." This is simultaneously the ROI receipt (section 1) and the most natural upgrade hook in the product, because it makes the un-recovered balance visible every week.
5. **Execution** — removal-order drafts, PO drafts, a VA-shared queue. This is what unlocks $99+. It is also the point where the product stops being a CSV reader, which is a different company decision.

---

## Recommended pricing & value-proof design (ranked)

Ordered by leverage per unit of work. Each item names the evidence it rests on and what would falsify it.

**1. Replace credits with an orders/month fair-use cap on Pro, and make the Free tier deliver one complete verdict.**
*What:* Pro $19 = 1 store, 3,000 orders/mo, unlimited seats, all reports; Free = 1 store, 50 SKUs, one full report set per month (no credits). If credits must stay, make 1 credit = 1 report, Pro ≥ 100 reports, and show "reports left" *before* the call.
*Why:* every mature comparable meters orders (sellerboard 3k/6k/15k/50k, Spark 2,500 + $49 blocks, SoStocked); the $19 incumbent already meters MCP at 125 calls/user/day, so 1,000 credits reads as stingier; the Copilot revolt shows metering without a visible meter destroys trust ("pay the same, get anxiety for free", 16k upvotes); a 20-credit free tier can't complete a first session, while ReimburseOps' free tier runs the full audit and sellerboard gives a month free with no card.
*Falsified if:* paid conversion is higher among users who hit the credit wall than among users who never see it.

**2. Ship a monthly "Recovery Receipt" — the artifact that makes $19 look like a fee, not a subscription.**
*What:* one page: cash found this month, what you acted on, cash recovered, cash still on the table, and the arithmetic for each line. Email it. Link the digest to it.
*Why:* the entire adjacent category sells found money on commission (GETIDA 20–25%, first $400 free); ReimburseOps converts that into an explicit receipt — *"$10,000 recovered → 20% service takes $2,000 → we cost $228, you keep $1,772 more"*; sellerboard's most credible testimonial is a customer saying a $60 reimbursement "paid nearly 2 months' subscription." A receipt is also the upgrade hook for item 1 of §6.
*Falsified if:* receipt recipients churn at the same rate as non-recipients.

**3. Put a provenance layer on every number: derivation line, assumption ledger, ranges, excluded rows, stated deterministic math.**
*What:* the seven patterns in §3.4, minimum viable version = derivation line + assumptions header + input-row table + "rows excluded: 14 (no cost basis)".
*Why:* 48% of 14,304 developers trust AI only when they can verify it and just 6.6% trust it for important decisions (SO 2026); 96% don't fully trust AI output while only 48% check (Sonar, n>1,100); 78% of 950 execs couldn't pass an AI governance audit and explainable orgs are ~4× likelier to report revenue growth (Grant Thornton); and in this exact category, **7 of 20 critical sellerboard reviews are "wrong numbers,"** with no published error rate or SLA. ReimburseOps publishes rule name + exact trigger condition for every flag — copy that shape.
*Falsified if:* adding derivations doesn't change trust ratings or refund requests in user testing.

**4. Anchor the price against the commission alternative, not against other software.**
*What:* one comparison block on the pricing page and in the README: "A 20% recovery service takes $2,000 of a $10,000 year. stockcash is $228. You keep $1,772 — and you keep the SKU-level reasoning." Then the planner anchor ($175/mo SoStocked, $349 Spark) as a second line.
*Why:* ReimburseOps' page is built on exactly this arithmetic and it is the strongest pricing move in the category; GETIDA's 20–25% success fee is the buyer's actual reference point. It is also arithmetic on the buyer's own numbers, so it needs no unverifiable statistic.
*Falsified if:* conversion is unchanged when the block is A/B'd out.

**5. Put a bounded guarantee on the analysis, not on the recovery.**
*What:* "First real upload either surfaces ≥$500 of actionable trapped cash, or we refund it and you keep the report." One per workspace, requires a saved store profile, not available on Free.
*Why:* guarantee copy lifts conversion +4% to +30% in ecommerce tests (Blend +30.33% CR; CRE +29% sales; LiftArchive +18% RPV; Conversion Ideas +4.39%), but every one of those is a one-off consumer purchase — **no SaaS equivalent exists [Unverified]**. Meanwhile Stripe reports 7.4% of AI-company signups implicated in multi-account abuse and ~10× more attempted abuse for self-serve free trials plus API access, so an unbounded "we'll find you money" promise is a refund-farming surface. Bound it to a verifiable first upload, and promise the finding, not the recovery.
*Falsified if:* guarantee refunds exceed ~3% of new paid signups.

**6. Add annual prepay at −20% (two months free), positioned as capping exposure.**
*Why:* sellerboard −20% ($179 vs $228), InventoryLab saves $48–$192/yr — it is the category norm, offering less looks stingy beside a direct comparable. Cledara 2026: list prices +8–12% while per-company spend stayed flat, i.e. buyers are moving to annual to cap.
*Falsified if:* annual uptake stays under ~15% after 90 days.

**7. Introduce the $49 Portfolio tier now, gated on multi-store + history + exports — not on features.**
*Why:* stockcash has a 1× price spread; comparables run 2.9×–7.6×. Spark gates workflow depth; ReimburseOps gates history, exports and re-scan; sellerboard's cheapest documented upgrade is $8 for 40× a secondary allowance. $49 sits between sellerboard Business $39 and Spark Solo $99. History and exports are the two things buyers demonstrably pay for and neither needs write access.
*Falsified if:* fewer than ~5% of Pro users touch a second store or export in a quarter.

**8. Publish the deterministic-math claim and make it checkable.**
*What:* "All arithmetic is computed in code from your two files; the model only writes sentences. Same CSVs → identical numbers." Add `report_id` + input checksum so a user can re-run and diff.
*Why:* it is the cheapest possible answer to the 96%/48% verification gap, it distinguishes stockcash from every LLM-summarises-your-CSV wrapper, and it is the one claim a competitor can't copy without rebuilding their pipeline.
*Falsified if:* reports are not actually reproducible (test this before publishing).

**9. Raise list price for new customers first; migrate the base later with 90 days' notice and the number in the email.**
*Why:* Baremetrics ran new prices for months before notifying the base, then announced one month ahead — their named regret. Their loudest anger came from people who hadn't read the email, and the default reaction when the price wasn't in the email was *"just cancel me."* Annual customers feel a raise ~10× more; start 90 days before renewal.
*Falsified if:* the new-customer conversion rate drops more than the ARPU gain.

**10. Delete every statistic stockcash cannot source, starting with "sellers lose 1–3% of revenue."**
*Why:* that number is repeated by ~8 vendors selling recovery services and traces to no audit **[Unverified]**. ReimburseOps repeats it but hedges ("industry averages, not guarantees"). The first time a skeptical seller asks for the source, an unsourced headline converts a trust asset into a liability. Replace it with the customer's own computed number — which is also the product's whole differentiator.
*Falsified if:* a primary audit surfaces. Then cite it, with the link.

**One-line summary:** charge for the decision, price against the commission, prove the number, and never let the meter be the thing the buyer is thinking about.

---

## Open questions and things I could not verify

- **No published ARPA, tier mix, or revenue** for sellerboard, Spark, InventoryLab, SoStocked or Inventory Planner. Any ARPA figure in this niche is invented.
- **No SaaS-specific guarantee A/B test.** All lift data in §1.3 is DTC ecommerce, mostly small-n, one with a CI spanning −18% to +71%.
- **The 1–3% of revenue loss figure** is category folklore with no traceable origin.
- **No published churn comparison** between grandfathering and immediate migration for small SaaS; the "67% churn reduction" line is unattributed.
- **No data on whether an MCP brand carries price premium** — i.e. whether "works inside Claude" is worth more, less, or the same as a dashboard. This is the single biggest unknown for stockcash's positioning.
- **Enterprise AI-pricing preference surveys** (Futurum, Bain) may not transfer to a solo seller; treat as directional only.
- **Amazon's own free SP-API MCP wrappers** exist (e.g. [ailumia/amazon-sp-api-mcp](https://github.com/ailumia/amazon-sp-api-mcp), 353 operations across 49 API domains; [bhavykhatri/amazon-seller-mcp](https://github.com/bhavykhatri/amazon-seller-mcp)), and SP-API itself is free. This is a permanent price ceiling on "just read my Amazon data" and the reason stockcash's value has to sit in the *decision*, not the connection. Worth a dedicated follow-up.
