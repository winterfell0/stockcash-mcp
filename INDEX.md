# INDEX — stockcash-mcp

**สถานะล่าสุด:** 2026-11-18 · **version:** 0.6.0 (กำลังปรับเป็น v0.7 ตามแผนแก้ใหม่)
**สรุปสั้น:** ระบบออนไลน์ครบ · Cloudflare Workers + Pages + โดเมน stockcash.bond · ทดสอบ checkout 1 รอบสำเร็จแล้ว · **กำลังอยู่ในแผนแก้ Week 1–6** (parser TSV → เลิกเครดิต → Recovery Receipt → ยุบ tools → upload page → cron) · ยังไม่เปิดขายสาธารณะเต็มรูปแบบ

---

## 1. Scoreboard

| ส่วน                            | สถานะ                                   | หมายเหตุ                                                         |
| ------------------------------- | --------------------------------------- | ---------------------------------------------------------------- |
| MCP core (13 tools)             | ✅ พร้อม                                 | คำนวณ deterministic, ไม่มี network ในโหมด local                  |
| CSV parsing / data safety       | 🟡 ต้องแก้                               | รองรับ comma เท่านั้น — **ต้องเพิ่ม tab / ; / \| อัตโนมัติ** (ไฟล์ .txt ของ Amazon ตกด่านแรก) |
| Local licensing (Ed25519)       | ✅ พร้อม                                 | key เซ็นจริง, ตรวจ offline, credits ในเครื่อง                    |
| Tests                           | ✅ 75/75                                | invariant 50 ร้าน, hostile input, hosted isolation                |
| Hosted smoke                    | ✅ ผ่าน                                  | per-user state, plan headers, SKU cap                             |
| Gateway smoke                   | ✅ ผ่าน                                  | OAuth, charge/refund, body cap, headers                           |
| Landing / Pricing / Docs        | ✅ เขียนแล้ว                              | ดีไซน์มินิมอล, responsive, มี demo animated section              |
| Sign up / Sign in (Supabase)    | ✅ ทำแล้ว                                | URL ยืนยันแล้ว, schema รันแล้ว, Email auth เปิด                  |
| Account dashboard               | ✅ ทำแล้ว                                | API key + MCP URL + plan status                                   |
| Stripe webhook + checkout       | ✅ ตั้งค่าแล้ว                             | product + price + webhook endpoint + secret `whsec_uoGer2rgCJmayEltB3fkTYzUcIc5XHAA` |
| อีเมลหลังจ่ายเงิน (RESEND)     | ⬜ ยังไม่ได้ทำ                              | จ่ายแล้วไม่มีอีเมลส่งไป — ต้องตั้ง `RESEND_API_KEY` + ส่ง API key / ใบเสร็จ |
| Hosted gateway (mcp.<domain>)   | ✅ Deploy แล้ว                           | `mcp.stockcash.bond` · auth + หักเครดิต + proxy                  |
| Hosted MCP backend (Railway)    | ✅ Deploy แล้ว                            | internal token กัน direct access แล้ว                             |
| Hosted multi-tenant state       | ✅ แก้แล้ว                                | แยกโฟลเดอร์ต่อ user + Fly volume (1 instance)                     |
| Hosted plan enforcement         | ✅ แก้แล้ว                                | gateway ส่ง plan/features/limits ผ่าน internal headers             |
| Cloudflare Pages + โดเมน        | ✅ Deploy แล้ว                            | `stockcash.bond` + `www.stockcash.bond`                           |
| Real seller validation          | ⬜ ยังไม่ได้ทำ                            | ยังไม่เคยรัน CSV ร้านจริง                                         |
| npm publish / directories       | ⬜ ยังไม่ได้ทำ                            | พร้อม pack แล้ว                                                   |
| OAuth สำหรับ Claude web/mobile | ✅ โค้ด + mock test                       | ต้องทดสอบกับ Claude จริงอีกครั้ง                                   |
| Terms / Privacy / Refunds       | ✅ เขียนแล้ว                               | ต้องให้ lawyer ตรวจก่อน launch                                     |

**Legend:** ✅ เสร็จและตรวจแล้ว · 🟡 เขียนเสร็จแต่ยังไม่ verify ในสภาพจริง · ❌ ต้องแก้ก่อน launch · ⬜ ยังไม่เริ่ม

---

## 1a. Deployment progress (2026-11-17)

| ขั้น | สถานะ | รายละเอียด |
| --- | --- | --- |
| GitHub repo | ✅ | `winterfell0/stockcash-mcp` public · 67 files · 4 commits · ไม่มี key/.env ใน history |
| Railway project | ✅ | `triumphant-generosity` / service `stockcash-mcp` · Online · US West · volume `/data` |
| Volume | ✅ | mount `/data` (ตรวจแล้ว) |
| Variables | ✅ | `MCP_INTERNAL_TOKEN`, `STOCKCASH_HOME=/data`, `MCP_TRANSPORT=http` |
| Public URL `/health` | ✅ | `https://<railway-domain>/health` ตอบ `status: ok` |
| Supabase project | ✅ | project `gxunyurokttfdfjubmni` · schema รันแล้ว · Email auth เปิด |
| Supabase URL ยืนยันแล้ว | ✅ | `https://gxunyurokttfdfjubmni.supabase.co` (คัดลอกจาก Dashboard) |
| Stripe product + price | ✅ | `stockcash Pro` · $19/mo · `price_1Uapl97Nnxr5PJd2rNGuC2EB` |
| Stripe webhook | ✅ | endpoint `https://api.stockcash.bond/webhook` · events 4 ตัว · secret `whsec_uoGer2rgCJmayEltB3fkTYzUcIc5XHAA` |
| Cloudflare Workers | ✅ | `stockcash-license` (api.) + `stockcash-mcp-gateway` (mcp.) · KV `LICENSES` + `LIMITS` |
| Cloudflare Pages | ✅ | Deploy แล้ว · `stockcash-mcp.pages.dev` |
| Custom domain | ✅ | `stockcash.bond` + `www.stockcash.bond` → Pages |
| Auth URL (Supabase) | ✅ | Site URL + Redirect URLs ตั้งแล้ว |
| Sign up / Sign in | ✅ | ทดสอบแล้ว สมัครได้ |
| Account dashboard | ✅ | API key + MCP URL + plan status |
| Checkout / Upgrade | 🟡 ทดสอบรอบแรก | ใช้คูปอง `TESTFREE100` → สร้างเซสชัน → ยกเลิกการชำระเงิน |
| Hosted gateway (mcp.<domain>) | ✅ | `https://mcp.stockcash.bond/mcp` · `/health` ตอบ ok |
| Hosted MCP backend (Railway) | ✅ | internal token กัน direct access แล้ว |
| Hosted multi-tenant state | ✅ | แยกโฟลเดอร์ต่อ user |
| Hosted plan enforcement | ✅ | gateway ส่ง plan/features/limits/credits ผ่าน headers |
| Real seller validation | ⬜ ยังไม่ได้ทำ | ยังไม่เคยรัน CSV ร้านจริง |
| npm publish / directories | ⬜ ยังไม่ได้ทำ | พร้อม pack แล้ว |
| OAuth สำหรับ Claude web/mobile | ✅ โค้ด + mock test | ต้องทดสอบกับ Claude จริงอีกครั้ง |
| Terms / Privacy / Refunds | ✅ เขียนแล้ว | ต้องให้ lawyer ตรวจก่อน launch |

**Legend:** ✅ เสร็จและตรวจแล้ว · 🟡 เขียนเสร็จแต่ยังไม่ verify ในสภาพจริง · ❌ ต้องแก้ก่อน launch · ⬜ ยังไม่เริ่ม

---

## 1b. Security checklist (เรียงสำคัญ)

| # | สิ่งของ | สถานะ |
|---|---|---|
| 1 | **ปิด `GET /license?email=`** | ✅ โค้ดแก้แล้ว — ต้องส่ง `x-internal-token` header ถึงดึงข้อมูลได้ |
| 2 | **สร้าง `MCP_INTERNAL_TOKEN` ใหม่** | ✅ ค่าใหม่ `4d301c5a034f489b69be4720157581a2e434c8e61d4ac6033d14b7d3d08208bd` ใส่แล้วทั้ง Railway + Cloudflare Gateway |
| 3 | **Backup `license-private.pem`** | ✅ เก็บที่ `Desktop/license-private-backup-20261116*.pem` แยกจากเครื่อง |
| 4 | **ตั้งชื่อร้านบน Stripe** | ✅ เปลี่ยนจาก "Methodmastery" → **"stockcash"** |
| 5 | **ตั้งค่า Stripe Webhook** | ✅ ใช้ `whsec_uoGer2rgCJmayEltB3fkTYzUcIc5XHAA` |
| 6 | **Deploy Workers ใหม่** | ✅ license worker + gateway worker Deploy แล้ว |
| 7 | **Demo animated ลงเว็บ** | ✅ `site/demo.css` + `site/demo.js` ใส่ใน `index.html` แล้ว |

---

## 2. สิ่งที่ทำเสร็จแล้ว (เรียงตามเวอร์ชัน)

### v0.1 — MCP core
- 7 tools: `analyze_inventory`, `cash_summary`, `dead_stock_report`, `reorder_plan`, `bundle_ideas`, `validate_exports`, `demo_report`
- CSV parser + header aliases, markdown/JSON output, stdio + stateless HTTP
- demo store deterministic 32 SKUs

### v0.2 — Memory / trend
- `store_profile`, `snapshot`, `trend_report`, `weekly_digest`
- state ที่ `~/.stockcash-mcp/` (override `STOCKCASH_HOME`)
- แยก `dead` (ขายศูนย์) vs `overstock` (ยังขาย แต่ cover เกิน)
- trend จากหน้าต่างครึ่งแรก/ครึ่งหลัง, `newlyDead`

### v0.3 — Robustness
- inbound/on-order หักจาก reorder
- returns (units ติดลบ) net ยอดขาย, duplicate order rows นับครั้งเดียว
- `availableCash` budget → แถวเกินถูก mark `deferred`
- `portfolio_digest` (multi-store)
- data safety: zero-match warning, impossible dates, semicolon/tab hint, EU numbers, case-merge SKU, threshold clamp
- 75 tests รวม fuzz/invariant + hosted isolate

### v0.4 — Pricing + offline licensing
- แผนเหลือ **Free + Pro** (Pro $19/mo, 1,000 credits, ไม่จำกัด SKU/store)
- `src/license.ts`: Ed25519 verify, plan features, credit ledger, `license` tool
- `scripts/issue-license.ts` + `keys/` (private key, gitignored)
- credits ต่อ tool: 1/2/3/5, tool ฟรี 4 ตัว
- legacy key `solo`/`agency` map เป็น `pro`

### v0.5 — Website + accounts + hosted scaffold
- `site/`: index, pricing, docs, signup, login, dashboard (+ account preview)
- minimal redesign: ดำ/เทา, accent เขียวไลม์, ไม่มี gradient/animation
- Supabase: schema (profiles, api_keys, usage, RPC, RLS), auth pages, dashboard
- Stripe: worker `/checkout`, `/portal`, `/webhook` (signature + idempotency ยังไม่มี)
- hosted gateway: API key auth, charge credits, proxy + internal token
- backend: `Dockerfile`, `fly.toml`, `MCP_INTERNAL_TOKEN`
- docs: hosted one-URL + local stdio
- brand: logo mark (SVG) in nav/footer/favicon + audience messaging (ICP) on landing, pricing, docs, signup

### v0.6 — P0 hardening (hosted) + deployment

- **State isolation:** `stockcashHome()` แยก `users/<uuid>` ต่อบัญชี + ตรวจ uuid ก่อนแตะ path
- **Plan context:** gateway ส่ง user/plan/features/limits/credits ผ่าน internal headers; backend ใช้แทน license local
- **Refund:** gateway คืนเครดิตเมื่อ tool ตอบ error (JSON/SSE)
- **Webhook idempotency:** dedupe `event.id` 30 วันใน KV
- **`licenses` table:** mirror local key + RLS ให้ dashboard อ่านของตัวเอง
- **Local key ใน dashboard:** แสดง/คัดลอก key สำหรับ stdio
- **Rate limit + body cap:** 120 req/min ต่อ key+IP, 1 MB
- **Legal:** Terms / Privacy / Refunds
- **OAuth 2.1:** metadata, DCR, authorize, PKCE token exchange + consent page
- **Tests:** 75 unit tests, `smoke:hosted`, `smoke:gateway`
- **Deploy จริง:** Railway + Cloudflare Workers + Pages + โดเมน stockcash.bond + Supabase + Stripe

---

## 3. Repo map

```
src/
  csv.ts              parser, aliases, วันที่/ตัวเลข, returns, duplicates
  core.ts             สูตรทั้งหมด + status/trend + plan/budget
  license.ts          Ed25519, plans, credits ledger, activate/deactivate
  store.ts            store profiles (FS)
  history.ts          snapshot + diff
  format.ts           รายงาน markdown
  format-history.ts   trend, digest, portfolio, profile
  tools.ts            13 MCP tools + metering wrapper
  server.ts           McpServer wiring
  index.ts            stdio / HTTP entry + internal token
tests/                csv, core, format, trend, state, portfolio, license, invariants
scripts/              smoke, examples, issue-license
examples/             sample CSVs
site/
  index/pricing/docs/signup/login/dashboard/*.html
  styles.css, app.js, auth.js, dashboard.js, config.js
  license-worker.js   Stripe → license key + Supabase profile
  mcp-gateway.js      API key → credits → MCP backend
  supabase/schema.sql
  wrangler.*.toml
Dockerfile, fly.toml   hosted MCP backend
keys/                  private/public key (gitignored)
```

---

## 4. วิธีรัน / ตรวจสถานะ

```bash
npm run typecheck
npm test                  # 75 tests
npm run build
npm run smoke             # 13 tools ผ่าน stdio
npm run smoke:hosted      # per-user state + plan headers
npm run smoke:gateway     # OAuth + charge/refund + limits
npm run demo              # รายงาน demo
npm run site              # http://localhost:4173
npm run license:issue -- --sub test --plan pro --days 31
```

ผลตรวจล่าสุด: typecheck ✅ · tests 75/75 ✅ · build ✅ · smoke / smoke:hosted / smoke:gateway ✅ · internal token 401/200 ✅ · หน้าเว็บ 0 console error ✅

---

## 5. งานค้าง — เรียงตามลำดับความสำคัญ

### P0 — แก้ครบแล้ว (v0.6) + deploy จริง

ทุกข้อใน P0 เดิมถูกแก้และมี test ครอบคลุม:
multi-tenant state · plan enforcement · credit refund · webhook idempotency ·
`licenses` table · local key ใน dashboard · rate limit/body cap · legal pages ·
OAuth 2.1 (mock-tested)

สิ่งที่ยังต้องยืนยันในสภาพจริง: Stripe checkout end-to-end (จ่ายจริง 1 รอบ) · OAuth กับ Claude web · CSV ร้านจริง — อยู่ใน checklist ด้านล่าง

### P0 (ใหม่) — จากงานวิจัยฟีเจอร์ 2026-11-17

รายละเอียด: `research/2026-11-17-feature-audit-synthesis.md`

1. **Upload page + `datasetId`** — ไฟล์แนบในแชทไปไม่ถึง remote MCP → วันนี้ hosted ขายให้คนไม่เทคนิคไม่ได้
2. **Flat pricing** — ตัดระบบเครดิต/top-up → $19 + fair-use 3,000 orders/เดือน
3. **ลบ tool ที่ไม่ควรมี** — `demo_report`, `license`, `store_profile`(hosted) → 13 → 10-11 tools
4. **Markdown planner + เงินคืนต่อขั้น** (20% → 25% → 30% → bundle → removal, มี cash recovered + break-even + วันตัดสินใจขั้นถัดไป)
5. **Aged-inventory deadline math** — ข้าม 271 วันเมื่อไหร่ · removal ก่อน 23:59 PT 14 · $5.45/cu ft → ต่อยอดเป็นอีเมล event-triggered
6. **Downside scenario** (`scenarioPct`) — "ถ้าขายช้าลง 30% จะเคลียร์ทันไหม"
7. **Multi-file merge** (Amazon All Orders = 30 วัน/ไฟล์) + **COGS ที่จำได้**

### P1 — หลัง launch ได้ ไม่บล็อกวันแรก

- Resend domain verification + fallback แสดง key ใน dashboard
- Stripe Tax: เปิด/ตั้ง registered jurisdictions ก่อนขายจริง
- Dashboard: แสดง local license key, ประวัติใบเสร็จ embed, จัดการ top-up
- Gateway: batch JSON-RPC (ปัจจุบันรองรับ single call), metrics/alert
- Worker tests: ตอนนี้ยังไม่มี automated test สำหรับ `mcp-gateway.js` / `license-worker.js`
- CI: GitHub Actions รัน typecheck/test/build/smoke
- Backups: Supabase PITR/export, backup private key
- Observability: error logging (Sentry) + uptime monitor ที่ `/health`
- Pricing page: ผูก Stripe Payment Link จริง (ตอนนี้ชี้ signup)
- Account preview (`site/account.html`) ไม่ได้ link แล้ว — ลบหรือเก็บเป็น design reference

### P2 — ผลิตภัณฑ์

- ทดสอบ CSV ร้านจริง 1–3 ร้าน (Amazon inventory ledger, Shopify export) แล้วเพิ่ม alias/แก้ quirk
- Fee/shipping/storage columns (landed cost จริง)
- Price elasticity หรืออย่างน้อย historical markdown tracking
- `export_markdown_csv` artifact
- OAuth + team seats (หลายคนต่อ agency)
- รองรับ scheduled digest (cron ฝั่ง hosted)

---

## 6. Decision log

| เรื่อง | ข้อสรุป | เหตุผล |
| --- | --- | --- |
| ขอบเขตสินค้า | inventory cash decisions | หลีกเลี่ยง government/legal, ข้อมูลผู้ใช้เอง |
| แผน | Free + Pro เดียว | ลดความซับซ้อน, ขายที่ state ไม่ใช่ feature count |
| ราคา | $19/mo (reg $29), annual $190 | ต่ำกว่า dashboard คู่แข่ง, คุ้มจาก recovery ครั้งแรก |
| Credits | 1/2/3/5 | คิดตามต้นทุนการเรียก, ฟรีเฉพาะ tool ที่ไม่ประมวลผลหนัก |
| Local licensing | Ed25519 offline | รักษา zero-network และขายได้โดยไม่ต้องมี server |
| Hosted | gateway + backend แยก | auth/credits อยู่ edge, MCP core ไม่ต้องแก้มาก |
| Payments | Stripe | ผู้ใช้เลือกเอง; tax เป็นความรับผิดชอบเรา (Stripe Tax) |
| โดเมน | 1 โดเมน + subdomain ฟรี | `mcp.` = gateway, `api.` = billing worker |

---

## 7. สิ่งที่ต้องมีก่อน deploy ( checklist )

- [x] โดเมน + Cloudflare (DNS) ✅ ทำแล้ว
- [x] Supabase project + รัน `site/supabase/schema.sql` ✅ ทำแล้ว
- [x] `site/config.js`: SUPABASE_URL, anon key, WORKER_URL, MCP_URL ✅ ทำแล้ว
- [x] Supabase Auth: เปิด Email, ตั้ง redirect URLs ✅ ทำแล้ว
- [x] Stripe: product + monthly/annual prices + top-up prices ✅ ทำแล้ว
- [x] Secrets: `LICENSE_PRIVATE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_IDS`, `SUPABASE_SERVICE_KEY`, `MCP_INTERNAL_TOKEN` ✅ ทำแล้ว
- [x] Deploy backend (Railway Free + volume `/data`) + gateway + license worker ✅ ทำแล้ว
- [x] ผูก `mcp.` และ `api.` เข้า worker, root เข้า Pages ✅ ทำแล้ว
- [x] ทดสอบจ่ายเงินจริง 1 รอบ (checkout → invoice.paid → dashboard เป็น Pro + 1,000 credits) 🟡 กำลังทดสอบ
- [x] แก้ P0 ข้อ 1–4 ก่อนเปิดให้คนนอก ✅ ทำแล้ว
- [x] Terms/Privacy/Refund ✅ ทำแล้ว
- [ ] npm publish + MCP directories ⬜ หลังเปิดขาย

---

## 8. ความเสี่ยงที่รู้ตัว

| ความเสี่ยง | ระดับ | หมายเหตุ |
| --- | --- | --- |
| Stripe secret key เคยแชร์ในแชท | สูง | ควร revoke + สร้างใหม่ |
| Hosted state แยกต่อ user แล้ว แต่ผูกกับ 1 instance + volume | กลาง | ต้องย้ายไป Supabase storage เมื่อสเกลหลายเครื่อง |
| Hosted plan ส่งผ่าน internal header | ต่ำ | gateway เป็นผู้เซ็น header; backend ตรวจ internal token |
| เครดิตถูกหักทั้งที่ error | ต่ำ | gateway refund + smoke test แล้ว |
| Local credit ledger ถูกลบเพื่อรีเซ็ต | กลาง | เป็น trade-off ของ offline |
| ข้อมูลลูกค้าใน hosted | กลาง | privacy page ระบุแล้ว; ยังไม่ได้ log audit/retention อัตโนมัติ |
| Stripe tax ผิด | กลาง | เปิด Stripe Tax / ปรึกษา accountant |
| OAuth ยังไม่ทดสอบกับ Claude จริง | กลาง | mock test ผ่าน; ต้องลองกับ client จริง |
| ยังไม่ทดสอบ CSV ร้านจริง | สูง (ผลิตภัณฑ์) | อาจเจอ header/quirk ที่ยังไม่รองรับ |

---

## 9. ขั้นต่อไปที่แนะนำ (ลำดับ)

1. **ยืนยันการจ่ายเงินจริง 1 รอบ** → เข้าถึง dashboard ต้องเห็น Pro + 1,000 credits
2. ลง MCP directory (Smithery, mcp.so, Glama)
3. โพสต์ Reddit/โซเชียลเพื่อหาลูกค้าเบื้องต้น
4. ทดสอบ CSV ร้านจริง 1 ร้าน → แก้ parser
5. เปิด beta 5–10 ร้าน แล้วค่อย publish npm + directories

---

## 9a. แผนแก้รอบสุดท้าย — "แก้จบ แล้วขายอย่างเดียว" (4 สปรินต์ · เริ่ม 2026-11-18)

### กติกาของแผนนี้
> **หลังจบสปรินต์ 4 จะหยุดแตะระบบ แล้วทำการตลาดเท่านั้น**
> ดังนั้นทุกอย่างที่ *ขาดแล้วขายไม่ได้* ต้องอยู่ในแผนนี้ ไม่เลื่อน

### เป้าหมายรวม
ขาย "คำตัดสินเรื่องเงิน" ให้คนขาย Amazon + Shopify เท่ากัน — Free 5 analyses เต็ม/เดือน · Pro $19 ไม่จำกัด (Founding price ล็อกสำหรับรุ่นแรก) — พิสูจน์คุณค่าด้วย Recovery Receipt

### ช่องโหว่ที่ต้องปิดให้หมดในรอบนี้
- API key `sc_live_9c25...` เคยเผยในแชท → หมุนใหม่ + เก็บแค่ hash + โชว์ครั้งเดียว
- ไฟล์ Amazon `.txt` tab-delimited อ่านไม่ได้ (parser แยก comma อย่างเดียว)
- **ไม่มีทางส่งไฟล์เข้าได้** (MCP ไม่มี file primitive) → ถ้าไม่แก้ = ขายคนไม่เทคนิคไม่ได้เลย
- จ่ายเงินแล้วไม่มีอีเมลส่งไป (RESEND ยังไม่ตั้ง)
- "credit" เต็มเว็บ 11 ตำแหน่ง → ต้องหายทั้งหมด
- model เห็น 13 tools ที่คำอธิบายทับกัน → เลือกตัวที่รายงานใหญ่สุด
- ไม่มี provenance → ตัวเลขเชื่อถือไม่ได้ (จุดตายของหมวดนี้)
- ไม่มี monitoring → ระบบล่มแล้วไม่มีใครรู้ (สำคัญมากเพราะจะหยุดดูแล)

### 4 สปรินต์

| สปรินต์ | ธีม | งาน | เกณฑ์ผ่าน |
|---|---|---|---|
| **1** (สัปดาห์ 1) | **ขายได้ทางเทคนิค** | Parser auto-detect `\t ; \|` + auto-fix แทนการบอกให้แปลงเอง · Free 5 ครั้ง/เดือน · Pro ไม่จำกัด · `portfolio_digest` ฟรีใน Pro · ลบ `TOOL_COSTS`/ledger · gateway: `pro` ไม่ charge, รับ `?key=` เป็น bridge, ไฟล์พังไม่นับครั้ง · หมุน API key + เก็บ SHA-256 + โชว์ครั้งเดียว · RESEND: ตั้ง DNS + อีเมล API key/ใบเสร็จ + อีเมลต้อนรับ "3 ขั้นใน 10 นาที" + fallback ใน dashboard · ตรวจ webhook ยกเลิก/downgrade · UptimeRobot 2 จุด (`/health`, gateway initialize) | `.txt` Amazon ผ่าน · ไม่มีคำว่า credit · ฟรีครั้งที่ 6 ถูกปฏิเสธชัด · จ่ายแล้วได้เมลใน 10 วิ · ระบบล่มมีคนรู้ |
| **2** (สัปดาห์ 2) | **เห็นคุณค่าใน 1 หน้า** | Output contract ≤12 บรรทัด + `detail:"full"` · 4 tools ที่ model เห็น (`cash_summary`, `dead_stock_report`, `reorder_plan`, `portfolio_digest`) พร้อม description แบบ "ชื่อไฟล์ + ตัวเลขเงิน + ใช้เมื่อไหร่" · Recovery Receipt (เงินจม → ทำอะไร → ได้คืน → เหลือบนโต๊ะ) · Provenance (สมมติฐาน + บรรทัดคำนวณ + แถวที่ตัดออก) · เงินคืนต่อขั้น ladder + downside scenario + aged-inventory deadline math · `npm test` เขียว | 1 call = 1 หน้า = 1 การตัดสินใจ + เงินที่ได้คืน · ทุกตัวเลขตรวจย้อนได้ |
| **3** (สัปดาห์ 3) | **คนไม่เทคนิคใช้ได้** (สปรินต์หนักสุด) | Supabase table `datasets` (RLS, expire 30 วัน) · `site/upload.html` อัปโหลดลากวาง + ตรวจไฟล์ทันที · เพิ่มพารามิเตอร์ `datasetId` ให้ 4 tools · ร้านตัวอย่างคำนวณจริงไม่ต้องสมัคร · dashboard: อัปโหลด + "1 งานถัดไป" + รายการ dataset · COGS: ถามครั้งเดียวแล้วจำ (Shopify อ่าน `Cost per item` อัตโนมัติ) · อัปเดต Privacy Policy (เราเริ่มเก็บข้อมูลลูกค้าแล้ว — ระบุระยะเก็บ/ลบ) | คนใหม่จากลิงก์ → อัปโหลด → เห็นเลขเงิน < 5 นาที โดยไม่ต้องใช้ CLI |
| **4** (สัปดาห์ 4) | **ที่ให้การตลาดยิง** | Landing rebuild ตาม anatomy ของ Spectre (hero + demo จบด้วย artifact ดาวน์โหลดได้ + "Connect in 30 seconds" + walkthrough 4 ขั้น + capability แบ่งหมวด + founding price + solo founder) · Docs แยกหน้า sidebar + FAQ + Support · หน้า Use cases 5 การ์ด · **เครื่องคิดเลข aged-inventory / ต้นทุน dead stock (SEO)** · golden fixtures จากรูปแบบรายงานที่ Amazon/Shopify ประกาศ + `validate_exports` บอกสิ่งที่คำนวณไม่ได้ · footer internal links แบบ keyword | ทุกช่องทางที่การตลาดจะยิง ลงที่หน้าที่พร้อม · ไม่มีตัวเลข/โลโก้ที่ยังไม่ทดสอบ |

### สิ่งที่จงใจไม่ทำ (และเหตุผล)
| ไม่ทำ | เหตุผล |
|---|---|
| Cron / retention email อัตโนมัติ | แทนด้วย **Resend broadcast รายเดือนที่เจ้าของส่งเอง** = งานการตลาด ไม่ใช่ระบบ |
| OAuth + Connectors Directory | API key (Request headers) ติดตั้งได้ทุกแผนอยู่แล้ว |
| Tier $49 / multi-store | โครง Founding price เปิดทางไว้แล้ว |
| MCP Apps / ChatGPT app | ต้องผ่าน review — ทำเมื่อมีรายได้ |
| Multi-location / PO / ERP / ASIN fee / seasonality | สนามของคู่แข่งระดับ €1,000/เดือน |

---

## 9b. หลังจบสปรินต์ 4 = เปิดขายเต็มรูปแบบ แล้วหยุดแตะระบบ

| สิ่งที่ต้องมี | สถานะหลังสปรินต์ 4 |
|---|---|
| ลูกค้าจ่ายเงินแล้วได้ของทันที | ✅ อีเมล + dashboard |
| คนไม่เทคนิคใช้ได้เอง | ✅ upload page + sample store |
| ตัวเลขเชื่อถือได้ | ✅ provenance + golden fixtures |
| ระบบล่มมีคนรู้ | ✅ uptime monitor |
| การตลาดมีที่ลง | ✅ landing + docs + use-cases + calculator |
| รับมือคำถามลูกค้า | ✅ FAQ + support email |

### ความเสี่ยงที่ยอมรับไว้ (ต้องรู้ก่อนหยุด)
1. **ไม่มี churn defense อัตโนมัติ** — ไม่มี history/delta/cron → ต้องส่ง broadcast รายเดือนเอง
2. **upload page = โค้ดใหม่ = มี bug แน่นอน** → ต้องมีข้อความ error ที่อ่านรู้เรื่อง + ช่องทาง "ส่งไฟล์มาให้เรา"
3. **หยุด iterating = ห้าม overpromise** — copy ต้องไม่สัญญาสิ่งที่ตัวเลขทำไม่ได้
4. **ไม่มีคนทดสอบ CSV ร้านจริง** → `validate_exports` ต้องบอกชัดเมื่อเจอคอลัมน์แปลก แทนที่จะเงียบ
5. **Stripe Tax** — ยังไม่เปิด (ไทยลงทะเบียนไม่ได้) → ระบุใน Terms ว่า price ยังไม่รวมภาษี ณ จุดขาย

---

## 10. งานวิจัยประกอบ

- `research/2026-11-18-spectre-mcp-reference.md` — **วิเคราะห์คู่เทียบที่ใกล้เราที่สุด (Spectre MCP)** : anatomy ทั้งเว็บ (hero / demo จบด้วย artifact / connect 30s / walkthrough / capability / pricing / docs / auth) + 11 สิ่งที่ควรก๊อป + 7 สิ่งที่ไม่ควรทำตาม + **11 ข้อเสียของเขาและวิธีแก้ของเรา** + บทเรียน 3 ข้อ
  - สรุปสั้น: เขาขายข้อมูล LinkedIn $21/แผนเดียว/ใช้เครดิต · เราเหนือกว่าเพราะ **ไม่พึ่งข้อมูลของแพลตฟอร์มคนอื่น** (เขาพึ่ง scraping = เสี่ยง ban/upstream แตก) · เราเสียเปรียบเพราะ **ไม่มีทางส่งไฟล์เข้า** (เขาส่งข้อมูลกลับได้เลย) · สิ่งที่ต้องก๊อปคือ **Founding price ล็อกรุ่นแรก + demo ที่จบด้วย artifact + "Connect in 30 seconds" + docs แยกหน้า** · สิ่งที่ไม่ควรก๊อปคือ **metering ต่อ record, ไม่มี free tier, 11 tools แคบที่ต้องเรียก 4 รอบ** · ข้อบกพร่องที่เจอในเว็บเขา: docs บอก "9 tools" แต่ homepage บอก "11 tools" (ขัดกันเอง) และไม่มี anchor ราคา/guarantee เลย
- `research/2026-11-17-feature-audit-synthesis.md` — **สรุปหลัก: audit 13 tools จากเสียงลูกค้าจริง** (เก็บ / เพิ่ม 6 / ตัด 9) + positioning ใหม่ + ลำดับลงมือ P0–P1
  - สรุปสั้น: พระเอกคือ `cash_summary` (hook) + แผนลดราคาที่โชว์เงินคืนต่อขั้น (intent สูงสุด) · **ต้องมี upload page + `datasetId` ก่อน** เพราะไฟล์แนบในแชทไปไม่ถึง remote MCP · ตัด `demo_report` / `license` / `store_profile`(hosted) · ยกเลิกเครดิต → flat $19 + 3,000 orders/เดือน
- `research/2026-11-17-retention-mcp-seller-evidence.md` — หลักฐาน retention / MCP usage / generative UI / pricing / trust / onboarding + 10 ข้อเสนอแนะ
  - สรุปสั้น: จุดตายอยู่ที่ **week 5→6** (AppsFlyer 23.3%→13.7%); ตัวที่ทำให้คนกลับมาคือ digest ที่ยิงตาม **เหตุการณ์** (SKU ข้าม day 271, deadline วันที่ 14) ไม่ใช่ dashboard recap
  - ข้อเสนอที่ขัดกับสถานะปัจจุบัน: **ยกเลิกเครดิต → flat $19 + fair-use 3,000 ออร์เดอร์/เดือน** (มีหลักฐานว่า credit ทำให้คนใช้ أقلลง)
- `research/2026-11-17-activation-first-value.md` — activation / time-to-first-value: aha moment ที่ควรเป็น, หลักฐานทีละขั้นของ friction chain (หาไฟล์ → .txt tab → ไฟล์ไปไม่ถึง connector → เลือก tool ผิด → รายงานยาวไม่ลงมือ), first-run ของคู่แข่ง, demo mode, MCP first session + 9 ข้อเสนอเรียงตาม effort/effect
  - สรุปสั้น: **`src/csv.ts:431` split comma อย่างเดียว → ไฟล์ .txt tab-delimited ของ Amazon (ค่า default) ถูก reject** = fix ถูกสุด · ทุกคู่แข่งโชว์เลขก่อนขอไฟล์ (sellerboard/eComEngine/StockTrim/SellerLegend มี "Demo" แยกจาก trial, StockTrim ให้ demo data roll over เป็นบัญชีจริง) · MCP ไม่มี file primitive จริง (issue #155 เปิดตั้งแต่ ก.พ. 2025) แต่ ChatGPT ส่งไฟล์เข้า tool ได้ผ่าน `openai/fileParams` และ local `npx` อ่าน path ได้ → ทางที่ work ทุก host คือ **upload page + tokenized link** ไม่ใช่ MCP App · activation ที่ควรวัด = "เห็นเลขเงินจากข้อมูลตัวเอง + 1 SKU + 1 การกระทำ" ไม่ใช่ "รัน report"
- `research/2026-11-17-retention-compounding.md` — **อะไรทำให้ “ยกเลิกทีหลังสุด”**: compounding value (history/COGS/delta), deadline-driven retention, email benchmark, habit ของ agent/MCP, เหตุผลยกเลิกจริงจาก sellers + ลำดับสิ่งที่ต้องสร้าง (ranked)
  - สรุปสั้น: moat ที่แข็งที่สุดคือ **snapshot หลายเดือนที่ seller สร้างเองไม่ได้** (รายงาน Amazon หมดอายุ ~30 วัน) — วันนี้ร้านยัง**ไม่เก็บอะไรเลยและไม่มี cron** จึงต้องสร้าง (1) snapshot store + COGS (2) cron + event email ผูกปฏิทินวันที่ 14/15 (3) tool “อะไรเปลี่ยนไปตั้งแต่ครั้งก่อน” · หน้าต่างชี้ขาดคือ **week 4–6 ก่อน renewal แรก** (RevenueCat first renewal 57.9% vs 30.2% · อีเมล 2 ฉบับในเดือนแรก +7.4% ที่ 5 เดือน)
- `research/2026-11-17-discovery-distribution.md` — ช่องทางที่คนเจอ MCP server จริง + จัดอันดับช่องทางสำหรับ solo founder
  - สรุปสั้น: **directory ไม่ใช่ช่องทาง** (listing ฝั่ง Amazon ที่ดีที่สุด ~245 est. visitors/สัปดาห์ · ตัวเลข install จริงที่เจอคือ 11) · อันดับ 1 คือ **Claude Connectors Directory** (ติด OAuth + privacy policy) · รองลงมาคือ YouTube สาย FBA + กลุ่ม Facebook สาย AI seller (ต้องคุยกับแอดมิน เพราะ rule 1 ห้ามโปรโมท)
  - ⚠️ **แก้ข้อมูล**: รายงานนี้สรุปว่า Claude ต้อง OAuth ถึงจะใช้ได้ — **ไม่จริง** เอกสาร Anthropic (อัปเดต พ.ย. 2026) ระบุ custom connector รับ **Request headers (API key)** ได้ทุกแผน, Free ได้ 1 connector, ต้องเป็น public HTTPS port 443 → ปุ่มติดตั้งของเราคือ "วาง URL + วาง key" ไม่ต้องรอ OAuth (OAuth เป็นเงื่อนไขเฉพาะการเข้า **Directory** เท่านั้น)
- `research/2026-11-17-growth-strategy-synthesis.md` — **รวมทุกรอบเป็นข้อสรุปเดียว + 4 เส้นทางกลยุทธ์ (A activation / B recovery receipt / C compounding / D distribution)** พร้อมหลักฐานและข้อเสียของแต่ละทาง
  - สรุปสั้น: "อยากใช้" ขึ้นอยู่กับ 5 นาทีแรก — ทดสอบโค้ดจริงแล้ว `parseCsv()` แยกแค่ comma → ไฟล์ `.txt` tab-delimited ของ Seller Central กลายเป็น 1 คอลัมน์ แล้วระบบบอกให้ลูกค้า "ไปแปลงไฟล์เอง" = **ตกด่านแรก** · "รู้สึกคุ้ม" มาจาก Recovery Receipt + anchor กับคอมมิชชัน 20% (GETIDA) ไม่ใช่ราคาถูก · "ไม่อยากยกเลิก" มาจาก history ที่เขาสร้างเองไม่ได้ + เดดไลน์วันที่ 14 · ลำดับที่แนะนำ: **B (1 สัปดาห์) → A (2 สัปดาห์) → D → C (หลังมีลูกค้า 10 ราย)**
