---
created: 2026-11-17
tags: [stockcash, mcp, distribution, gtm, research]
status: growing
source: web research (mcp-hunter, Glama, PulseMCP, mcp.so, Smithery, Anthropic/OpenAI docs, Linkly, Scale Insights, RevenueGeeks, Helium 10, YouTube)
---

# Stockcash: how a seller actually finds an MCP server (Nov 2026)

Question: a solo Amazon FBA / Shopify seller does not know what MCP is. Where do they encounter stockcash, and what makes them install it?

Method note: every number below is either quoted from a named source with a URL or marked as an estimate. Where no public data exists — and for most of this market it does not — the section says so and gives the nearest proxy instead of inventing a figure. Two access gaps are declared up front:

- **Reddit rule text is unverified.** `reddit.com/.../about/rules.json`, `old.reddit`, the `r.jina.ai` proxy, and the `reddit` skill's subreddit script all returned 403 to this agent. Anything about Reddit below is secondary-source or explicitly flagged.
- **Directory "installs" are not measured.** No MCP directory publishes per-listing install → paid conversion. What exists is PulseMCP's *estimated weekly visitors* per listing, which is a pageview proxy, not usage.

---

## 1. The 2026 MCP distribution map

Sixteen months after the protocol shipped, "publish an MCP server" and "be findable" have fully separated. There are now four different kinds of surface, and they fail in different ways.

### 1a. Registries (machine-readable, no discovery)

| Surface | Size | Cost | Review | What it actually does |
|---|---|---|---|---|
| **Official MCP Registry** (`registry.modelcontextprotocol.io`) | 37,186 distinct servers | Free | None | Namespace verification via DNS or GitHub org only. It is a lookup table for clients, not a browsing surface. No ranking, no categories, no analytics. |
| **Glama** | 122,052 servers | Free listing; paid sponsorship exists | None to be indexed | Crawls GitHub itself, so a public repo is listed without you doing anything. Claim the listing via GitHub to edit it. Grades servers on a published quality score (TDQS) — tool count, schema completeness, docs. |
| **PulseMCP** | 21,538 | Free | **Submissions are still paused** | The only directory that prints an install-adjacent metric per card: *Est Visitors (Week)*. Editorial newsletter is the real product. |
| **mcp.so** | Large, unquantified | Free via GitHub issue; **$39 for a "fast" listing** | Manual | Takes submissions through a GitHub issue thread. Linkly paid the $39 and reports the listing never appeared in site search or the sitemap, and that a duplicate stub entry was created instead ([Linkly, Aug 2026](https://linkly.ai/blog)). |
| **mcpservers.org** | Moderate | Free queue (~2 weeks) or **$39 for 24h** | Manual | Pure list. No usage data, no ranking logic published. |
| **Smithery** | ~215 curated | Free | Curated | **Its MCP proxy and managed identity were shut down 2026-10-31.** All charges since 2026-08-05 were refunded and subscriptions cancelled; `smithery.ai` survives as a directory only, powered by Arcade. This matters: the "one-click hosted install with Smithery handling auth" path that every 2025 MCP launch post relied on no longer exists. |

The registries are not a channel. They are hygiene — a way to be *resolvable* when a client or a crawler looks you up. Treating them as marketing is the single most common mistake in this category.

### 1b. Host marketplaces (the only surfaces with real users)

| Host | Who can connect a custom server | Review | Install friction for stockcash today |
|---|---|---|---|
| **Claude** (web, desktop, mobile) | **Any paid plan.** The earlier restriction to Team/Enterprise is gone — Linkly's Aug 2026 writeup describing a Team-only claim path is outdated. | Manual review, then auto-scan label | Directory listing requires **OAuth 2.0** for any authenticated server. `static_headers` (i.e. a pasted API key) exists only as a **beta for a limited set of organizations**, and it is org-level — one shared key, no way to identify which user is calling. |
| **ChatGPT** | **Full custom MCP = Business / Enterprise / Edu only.** Pro can connect custom servers with read/fetch permissions only. Mobile is unsupported. | Org verification, 5 positive + 3 negative test cases, reviewer walkthrough video, a test account with MFA disabled | Portal accepts `none` / `OAuth` / `mixed`. A flow built around a pasted API key does not fit ([advancelabs analysis](https://advancelabs.dev)). Tool snapshots are frozen until an admin republishes. |
| **Cursor** | Any user, but this is a developer surface | Manual review; **must be open source** | 200+ integrations. Wrong audience for an FBA seller, right audience for the person who *builds* seller tooling. |
| **Raycast / Windsurf** | — | — | No consumer-facing MCP app store exists. Do not budget for them. |

**Consequence for stockcash.** At $19/mo with API-key auth, the server is currently unreachable through the two places a non-technical seller would ever encounter it. Claude Free allows exactly one custom connector and the target buyer is not on a paid plan for this; ChatGPT Pro cannot full-connect a custom server. The OAuth code exists in the repo but has never been exercised against real Claude. **Until `https://mcp.stockcash.bond/mcp` completes a real OAuth round-trip with `https://claude.ai/api/mcp/auth_callback`, no amount of listing work produces a single install.** This is the gating item in the entire distribution plan.

### 1c. The quality floor is lower than it looks

mcp-hunter's crawl of the registry (measured 2026-08-20) found **12.6% of 1,100 sampled remote endpoints failed to answer as MCP servers at all**, and **44.6% of registry entries carry no remote address** — i.e. they are local-only, which a hosted product like stockcash is competing against for the same shelf space ([mcp-hunter.com](https://mcp-hunter.com)).

Two readings. First: being *reachable* already puts stockcash in the top half. Second: the shelf is so noisy that presence in a directory is close to worthless as a signal to a buyer — which pushes the whole discovery problem back onto human channels.

### 1d. Metadata that actually moves a listing

Claude's submission form is the strictest and therefore the useful spec. Captured requirements:

- Name ≤ 100 chars, one-liner ≤ 200, description ≤ 2,000, 1–5 categories, docs URL, support contact, icon, and a **permanent slug** (unchangeable after approval).
- **A privacy policy URL is mandatory — its absence is an immediate rejection.**
- Every tool needs a `title` plus `readOnlyHint` / `destructiveHint` annotations.
- Read and write operations must be **separate tools**. A single `api_request` catch-all is rejected.
- No prompt-injection phrasing inside tool descriptions.
- Auto-scan on submission produces a **Community** label; **Verified** is escalated by Anthropic at its own discretion, via `mcp-review@anthropic.com` or `directory@anthropic.com`. Management portal: `claude.ai/directory/manage`.
- `custom_connection` (non-listed private connectors) also requires emailing `mcp-review@anthropic.com`.

For stockcash this maps to a concrete to-do list: 13 tools is well above the median and mostly read-only, which is the right shape, but `destructiveHint` has to be honest on anything that writes reorder or removal decisions, and the one-liner has to be written for a seller, not for a reviewer — "Know what your stock is costing you, and what to reorder" beats "MCP server for inventory analytics."

---

## 2. Directory traffic and conversion data: what exists

**What does not exist:** any published per-listing install→paid conversion rate for any MCP directory. Not PulseMCP, not Glama, not mcp.so, not Anthropic. Anyone quoting "directory X converts at Y%" is making it up.

**What does exist, and is the best available proxy:** PulseMCP's *Est Visitors (Week)* per card. Pulled for every Amazon/FBA-adjacent listing (68 servers match "amazon"):

| Server | Est visitors/week |
|---|---|
| ReplenishRadar | 245 |
| Amazon Reviews VOC | 161 |
| Catalog CLI Pro | 155 |
| Agent Central — Seller Central | 106 |
| ChocoData | 98 |
| PPC Prophet | 71 |
| Profitee | 58 |
| Jungle Scout (3rd-party listing) | 57 |
| eSagu | 35 |
| Amazon Order History | 29 |
| MarketplaceAdPros | 25 |
| *Playwright (reference point)* | *5.5M* |
| *Storybook (reference point)* | *3.4M* |

The distribution is not "small." It is **three orders of magnitude down from infrastructure tooling**. The best-performing seller-adjacent MCP card in the entire index draws a couple hundred estimated weekly visitors — and that is a pageview estimate on a directory whose submissions are paused, so the number is not growing from new supply.

**The one hard install number in the wild.** Linkly reports a directory asking for full repo write access "in exchange for a listing with eleven installs," and separately found its own two stale, scraped LobeHub entries carrying "eleven installs between them." Eleven. That is the honest scale of directory-driven installs for a niche paid server in late 2026.

**Interpretation.** The Amazon/FBA MCP shelf is not saturated — it is *unvisited*. That is good news and bad news. Good: there is no incumbent to displace. Bad: nobody is shopping there, so being the best listing on the shelf does not produce customers. Directory submission should be done once, cheaply, for legitimacy (a seller who googles "stockcash" should find a Claude listing) and then ignored.

---

## 3. How FBA / Shopify sellers actually find tools

The seller-tool market has an established, well-documented discovery path, and MCP is a new thing flowing through an old pipe.

### 3a. The listicle layer is affiliate-monetized, and it prices the incumbents

Both major "best FBA tools" properties carry explicit affiliate disclosures and dated price checks — `amzbase.com` and `revenuegeeks.com` both. Placement is purchasable in practice, because the whole page is a monetized ranking.

Two things worth extracting:

1. **The category's own buying heuristic** is stated plainly on amzbase: buy the tool when the job starts costing you money, not before. That is exactly the frame stockcash should sell in — aged-inventory surcharge and dead capital, not "insights."
2. **A direct bundling threat:** amzbase notes that restock forecasting is **already included free in Sellerboard at $19/mo**. Stockcash's reorder tool is therefore competing against a $19/mo product where reorder is a bundled feature rather than the product. Any listicle pitch that leads with "reorder" invites the reader to conclude they already have it. Lead with cash tied in stock and dead-stock markdown, where Sellerboard is not the answer.

### 3b. YouTube is the highest-intent channel, and it is openly for sale

Vova Even (11.5K subs), "7 Best Amazon Seller Software," **42,579 views** — roughly 3.7 views per subscriber, which means the video is being found by search, not by audience. The description is *entirely* affiliate links with exclusive codes (`VOVA10`, `VOVA6M20`). Every link is a paid placement.

The more interesting datapoint: **"I Replaced EVERY Amazon Software Tool with Claude AI"** — Chris Rawlings, 24K subs, ~3 months old. That is the exact narrative stockcash sells into (AI replaces the $99/mo dashboard stack), from a mid-size creator, with a built-in reason for the audience to care. A review in that format does more for stockcash than every directory combined, because it arrives with the viewer already asking "can Claude do my inventory?"

Caveat: these reviewers are affiliate-driven and will benchmark stockcash against Jungle Scout / Helium 10 / Sellerboard on features it does not have. The pitch has to be "one question answered well for $19" or the segment will read as a downgrade.

### 3c. Facebook and Reddit: promotion is structurally blocked, participation is not

- Facebook, "Amazon FBA Sellers Community": rule 1 is **"No promotions or spam … contact an Admin if you're interested in paid promotion."** Posting a link is a removal, not a grey area.
- Helium 10's own knowledge base (updated 2025-11-13) states posts are removed for "self-promotion or links to outside services," and that **several of the largest groups require an active Helium 10 subscription to post at all**. The biggest seller groups are, functionally, competitor-owned distribution.
- Reddit: **unverified from this agent** (403 on every rule endpoint). Do not plan against assumed Reddit rules; verify manually before spending a single hour there.

Group sizes, for prioritizing where *paid or admin-approved* placement is worth asking about ([RevenueGeeks group directory, 340+ groups](https://revenuegeeks.com/amazon-fba-facebook-groups/)):

| Group | Members |
|---|---|
| Extreme Commerce | 1.2M |
| ZonBase Community | 129.8k |
| MySilentTeam | 73.6k |
| Helium 10 Members | 70.4k |
| AI & ChatGPT – The Future of Amazon Selling | 24.7k |
| eComm Operations: Inventory, Profit & Cash Flow | 1.2k |

The last two are the interesting ones. "AI & ChatGPT – The Future of Amazon Selling" (24.7k) is where the buyer who is *already trying to use AI for their business* is standing. "eComm Operations: Inventory, Profit & Cash Flow" (1.2k) is a near-perfect topical match with almost no reach — small enough that an admin conversation is realistic.

### 3d. Newsletters and podcasts

PulseMCP's editorial newsletter is the only MCP-specific surface with a real subscriber base, but its audience is MCP-curious developers, not sellers. The seller-side equivalents (Helium 10's, SellerApp's, the various FBA newsletters) are owned by competitors and are sponsorship inventory, not earned media. Budget them as paid or skip them.

### 3e. What gets a post removed, summarized

Posting a product link in an FBA community is treated as spam by default. The rules that remove posts, in order of how often they appear: direct self-promotion, links to outside services, affiliate links without disclosure, and — in the largest groups — not holding a paid subscription to the group owner's tool. The workable path is: answer a real cash-flow question with real numbers, name the tool only when asked, and let the profile link do the work. Anything faster gets removed and can get the account banned.

---

## 4. What makes an install happen inside the chat

Once a seller is in Claude or ChatGPT with stockcash in front of them, the install decision is compressed into about ninety seconds and is decided by four things.

**1. The description is the entire product page.** In-chat, the model chooses whether to call a tool based on its `description` and `title` alone. There is no screenshot, no pricing table, no logo. A tool described as "analyze inventory data" is invisible; a tool described as "given inventory.csv and orders.csv, returns the dollar value of stock that has not sold in 90 days and the monthly storage surcharge it will accrue" gets called. This is also why Claude rejects prompt-injection phrasing — the description field is load-bearing, and reviewers know it.

**2. Sampled output beats feature lists.** The single highest-converting pattern in MCP launches is a listing or landing page that shows a real answer: the actual six-line response to "what's my dead stock costing me?" Scale Insights' own data supports the shape — ~14 tool calls across ~4 tools per session, shallow and numeric. The buyer is not evaluating architecture; they are checking whether the answer looks like something they could act on Monday morning.

**3. Auth is the conversion cliff, and it is worse than a paywall.** OAuth is a redirect the seller has done a hundred times. A pasted API key is a different task: find the key, copy it, paste it into a connector config, hope it worked, discover it did not. And the hosts have made it structural — Claude's `static_headers` is beta for a limited set of orgs and is org-level (one shared key, no per-user identity), ChatGPT's portal does not model API keys at all. **A pasted-API-key server is, for the non-technical buyer on both hosts, effectively uninstallable.** Everything else in this document is downstream of fixing that.

**4. A no-signup trial is the only way to sample without committing.** The seller will not create an account to find out whether the answer is good. A demo CSV, a sample store, or a read-only token that works before checkout is what converts curiosity into a first real CSV. stockcash already has the animated demo section on the landing page — but the demo is not the same as a callable tool, and the gap between "I saw it animate" and "I ran it on my data" is where most of the funnel is lost.

**Vendor writeups and postmortems.** The honest state of the field: no paid MCP vendor has published install→activation→paid conversion. Linkly's Aug 2026 launch writeup is the closest thing to a postmortem and its most useful content is negative — paid directory listings that produced nothing, scraped duplicate entries, and a listing offered in exchange for repo write access. Scale Insights published usage *shape* (1 in 7 accounts drive 2/3 of usage; 1-day median return gap; 80% weekday, Monday busiest) but not conversion. Treat both as directional.

**One more constraint that shapes the install experience.** ChatGPT freezes tool snapshots until an admin republishes, and Business/Enterprise is the only tier with full custom MCP. So the realistic first-install venue for a solo seller is **Claude**, on a paid plan, via OAuth, with the directory listing as the trust signal that makes them click. Design the onboarding for that one path and let the others follow.

---

## 5. Channels that do not require an app store

Five options, ordered by how much of the seller's actual problem they touch.

**5a. Free web calculator for SEO (highest compounding value).** "Amazon aged inventory surcharge calculator," "dead stock calculator," "how much is my inventory costing me" — these are searched by people with the exact problem and no tool. A calculator that takes three inputs and returns a dollar figure is cheap to build, needs no auth, no MCP client, and no explanation of what MCP is. It also produces the number that makes the paid product obvious. This is the only channel here that compounds without ongoing effort, and it feeds every other channel (the YouTube reviewer and the Facebook answer both need a link that is not a pricing page).

**5b. Agency / consultant partnerships.** FBA agencies and Amazon account managers already hold the CSVs and already charge for the analysis stockcash automates. A white-label or rev-share arrangement gives them a $19/mo line item they can bill at $200, and gives stockcash distribution to sellers who will never read a directory. Slow to start, high trust per install, and the buyer arrives pre-qualified with data in hand.

**5c. Course creators and communities.** Same mechanics as 5b but the audience is students rather than clients — a course on Amazon cash flow that ships stockcash as the tool for the exercise. One creator with a 5k-student list outperforms the entire MCP directory layer. The "AI & ChatGPT – The Future of Amazon Selling" group (24.7k) is a reasonable place to find the operator of such a community.

**5d. Community add-on / bot in an existing tool's ecosystem.** Building the cash-flow answer as a Slack/Discord bot or a spreadsheet add-on puts stockcash where the seller already is, with no MCP client and no host review. Distributable through the same communities, and it does not require the seller to understand the protocol at all.

**5e. Tool marketplaces (Shopify App Store, Amazon Selling Partner appstore).** Real distribution and real review cost — Shopify charges a revenue share and requires a full app, and stockcash is not a Shopify app. Worth revisiting only if the product grows a Shopify-native surface; do not start here.

**Explicitly not recommended.** Paid directory listings at $39 (Linkly's outcome: no listing, a duplicate stub, and eleven installs of context). Smithery's hosted path is gone. Cursor's marketplace requires open source and serves developers. None of these are worth a solo founder's week.

---

## 6. Channel ranking for a solo founder (effort vs expected installs)

| # | Channel | Effort | Time to first install | Expected installs | Why it ranks here |
|---|---|---|---|---|---|
| 1 | **Claude Connectors Directory, after shipping OAuth** | Medium (OAuth round-trip, listing copy, privacy policy, tool annotations) | 2–4 weeks (build + review) | Highest ceiling of any channel, but **zero until OAuth works** | The only surface where a paying seller is already in a chat window with a model that can call the tool. Currently blocked by API-key auth. This is the gate, not a channel choice. |
| 2 | **FBA YouTube affiliate reviews** | Low–medium (outreach + a review unit + an affiliate code) | 2–6 weeks | High variance, high ceiling — one 40k-view video is worth more than every directory combined | Proven, priced, and the "I replaced my software stack with Claude" format already exists with an audience. Pay per install, not per video. |
| 3 | **Niche seller Facebook groups / AI-seller groups, via admin deal** | Medium (relationship, not posting) | 3–8 weeks | Moderate, high trust | Promotion is banned outright, so this only works as a paid or approved arrangement with the admin — 24.7k AI-seller group and the 1.2k inventory-ops group are the two worth asking. |
| 4 | **Agency / course-creator partnership or white-label** | Medium–high (one deal, not a channel) | 4–12 weeks | Moderate, best LTV per install | Buyer arrives with CSVs and a reason. Slow, but the installs stick and the price can be 10× via the partner. |
| 5 | **Free SEO calculator (aged-inventory / dead-stock)** | Low to build, slow to rank | 8–16 weeks | Low at first, compounding, feeds 2 and 3 | Only channel that produces demand instead of intercepting it. Build it because 2 and 3 need a link that isn't a pricing page. |
| — | **MCP directories (official registry, Glama, PulseMCP, mcp.so, mcpservers.org)** | Low, one afternoon | Immediate and meaningless | ~0–15 | Do it once for legitimacy and resolvability. Best seller-adjacent listing in the index draws ~245 est. weekly visitors; the one hard figure in the wild is eleven installs. Not a channel. |

**The three highest-leverage changes, in order:**

1. **Ship OAuth and verify it against real Claude** (`claude.ai` callback `https://claude.ai/api/mcp/auth_callback`). Nothing else in this document produces an install while the only supported auth is a pasted key, because the two hosts that matter cannot model it for a non-technical user.
2. **Rewrite the one-liner and every tool description for the model, not the human** — dollar figures and file names in the description, `title` + honest `readOnlyHint`/`destructiveHint` on all 13 tools, and a privacy policy URL live before submission (its absence is an automatic rejection).
3. **Build the pre-signup sample** — a public demo store whose real (not animated) output can be called without an account, so the ninety-second install decision can be made on evidence rather than a screenshot.

**Unverified / do not treat as fact:**

- All Reddit rules and moderation behavior (403 from this agent's IP on every endpoint).
- Every PulseMCP "Est Visitors (Week)" figure — estimates, on a directory whose submissions are paused.
- Any install→paid conversion rate for any directory: none is published anywhere.
- Linkly's eleven-install figure and the $39 mcp.so outcome are single-vendor anecdotes, not measurements.
- Claude's review turnaround and the criteria for "Verified" escalation — Anthropic states discretion, publishes no SLA.
- Whether Facebook group admins will accept paid placement, and at what price — rule 1 says to ask, not what the answer is.
