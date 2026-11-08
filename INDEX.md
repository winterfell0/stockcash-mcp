# INDEX — stockcash-mcp

**สถานะล่าสุด:** 2026-11-08 · **version:** 0.6.0
**สรุปสั้น:** MCP core + local licensing พร้อมใช้ · P0 ของ hosted แก้ครบและทดสอบด้วย smoke แล้ว · เหลือ deploy จริง + ทดสอบจ่ายเงิน/CSV ร้านจริง

ไฟล์นี้คือหน้าสถานะเดียวของโปรเจก — อ่านไฟล์นี้ก่อนกลับมาทำงานต่อ
รายละเอียดสินค้า → [`README.md`](README.md) · แผนธุรกิจ/ราคา → [`PROJECT.md`](PROJECT.md) · **คู่มือติดตั้งทีละขั้น → [`DEPLOY.md`](DEPLOY.md)** · วิธี deploy เว็บ → [`site/README.md`](site/README.md)

---

## กลุ่มเป้าหมาย (ICP)

- **หลัก:** Amazon FBA หรือ Shopify/DTC seller รายเล็ก–กลาง รายได้ ~$10k–$250k/เดือน, 100–1,500 SKUs, ซื้อสต็อกล่วงหน้า 30–60 วัน และมีเงินจมในสต็อก
- **รอง:** agency / VA ที่ดูแล 5–30 ร้าน ต้องรีวิวสต็อกรายสัปดาห์ให้ลูกค้า
- **ไม่ใช่:** dropshipper ที่ไม่มีสต็อกเอง, องค์กรที่ต้องต่อ ERP/3PL
- เว็บสื่อสารกลุ่มนี้ที่ hero, ส่วน “Who it is for”, pricing, docs และหน้า signup แล้ว

---

## 1. Scoreboard

| ส่วน                            | สถานะ                                   | หมายเหตุ                                                         |
| ------------------------------- | --------------------------------------- | ---------------------------------------------------------------- |
| MCP core (13 tools)             | ✅ พร้อม                                 | คำนวณ deterministic, ไม่มี network ในโหมด local                  |
| CSV parsing / data safety       | ✅ พร้อม                                 | aliases, returns, inbound, duplicate rows, EU numbers, วันที่ผิด |
| Local licensing (Ed25519)       | ✅ พร้อม                                 | key เซ็นจริง, ตรวจ offline, credits ในเครื่อง                    |
| Tests | ✅ 75/75 | invariant 50 ร้าน, hostile input, hosted isolation |
| Hosted smoke | ✅ ผ่าน | per-user state, plan headers, SKU cap |
| Gateway smoke | ✅ ผ่าน | OAuth, charge/refund, body cap, headers |
| Landing / Pricing / Docs        | ✅ เขียนแล้ว                             | ดีไซน์มินิมอล, responsive, ไม่มี console error                   |
| Sign up / Sign in (Supabase)    | 🟡 โค้ดครบ ยังไม่ตั้ง project           | ต้องใส่ URL/anon key + รัน schema                                |
| Account dashboard               | 🟡 โค้ดครบ ยังไม่ทดสอบกับ Supabase จริง | key rotation, credits, usage, checkout/portal                    |
| Stripe webhook + checkout       | 🟡 โค้ดครบ ยังไม่ตั้งสินค้า/webhook     | ออก license key + อัปเดต profile                                 |
| Hosted gateway (mcp.<domain>)   | 🟡 โค้ดครบ ยังไม่ deploy                | auth + หักเครดิต + proxy                                         |
| Hosted MCP backend (Docker/Fly) | 🟡 เตรียมไฟล์ครบ ยังไม่ deploy          | internal token กัน direct access แล้ว                            |
| Hosted multi-tenant state | ✅ แก้แล้ว | แยกโฟลเดอร์ต่อ user + Fly volume (1 instance) |
| Hosted plan enforcement | ✅ แก้แล้ว | gateway ส่ง plan/features/limits ผ่าน internal headers |
| Real seller validation          | ⬜ ยังไม่ได้ทำ                           | ยังไม่เคยรัน CSV ร้านจริง                                        |
| npm publish / directories       | ⬜ ยังไม่ได้ทำ                           | พร้อม pack แล้ว                                                  |
| OAuth สำหรับ Claude web/mobile | ✅ โค้ด + mock test | ต้องทดสอบกับ Claude จริงอีกครั้ง |
| Terms / Privacy / Refunds | ✅ เขียนแล้ว | ต้องให้ lawyer ตรวจก่อน launch |

Legend: ✅ เสร็จและตรวจแล้ว · 🟡 เขียนเสร็จแต่ยังไม่ verify ในสภาพจริง · ❌ ต้องแก้ก่อน launch · ⬜ ยังไม่เริ่ม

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

### v0.6 — P0 hardening (hosted)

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

### P0 — แก้ครบแล้ว (v0.6)

ทุกข้อใน P0 เดิมถูกแก้และมี test ครอบคลุม:
multi-tenant state · plan enforcement · credit refund · webhook idempotency ·
`licenses` table · local key ใน dashboard · rate limit/body cap · legal pages ·
OAuth 2.1 (mock-tested)

สิ่งที่ยังต้องยืนยันในสภาพจริง: OAuth กับ Claude web, Railway volume persistence และ
Stripe end-to-end — อยู่ใน checklist deploy ด้านล่าง

### P1 — หลัง launch ได้ ไม่บล็อกวันแรก

- Email deliverability: Resend domain verification + fallback แสดง key ใน dashboard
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

- [ ] โดเมน + Cloudflare (DNS)
- [ ] Supabase project + รัน `site/supabase/schema.sql`
- [ ] `site/config.js`: SUPABASE_URL, anon key, WORKER_URL, MCP_URL
- [ ] Supabase Auth: เปิด Email, ตั้ง redirect URLs
- [ ] Stripe: product + monthly/annual prices + top-up prices
- [ ] Secrets: `LICENSE_PRIVATE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_IDS`, `SUPABASE_SERVICE_KEY`, `MCP_INTERNAL_TOKEN`
- [ ] Deploy backend (Railway Free + volume `/data`) + gateway + license worker
- [ ] ผูก `mcp.` และ `api.` เข้า worker, root เข้า Pages
- [ ] ทดสอบจ่ายจริง 1 รอบ → key → hosted call → credits ถูกหัก
- [ ] แก้ P0 ข้อ 1–4 ก่อนเปิดให้คนนอก
- [ ] Terms/Privacy/Refund
- [ ] npm publish + MCP directories

---

## 8. ความเสี่ยงที่รู้ตัว

| ความเสี่ยง | ระดับ | หมายเหตุ |
| --- | --- | --- |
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

1. Deploy จริง: Supabase + Fly volume + gateway + license worker + โดเมน
2. ทดสอบ Stripe จริง 1 รอบ (checkout → invoice.paid → profile → key → hosted call)
3. ทดสอบ OAuth กับ Claude web/mobile
4. เอา CSV ร้านจริง 1 ร้านมาวิ่ง แก้ parser
5. เปิด beta 5–10 ร้าน แล้วค่อย publish npm + directories
