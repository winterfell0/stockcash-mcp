# INDEX — stockcash-mcp

**สถานะล่าสุด:** 2026-11-20 · **version:** 0.7.0 (S1 เสร็จ · กำลังเข้าสู่ S2)
**สรุปสั้น:** S1 **เสร็จสิ้นและ LIVE แล้ว** — Parser รับ tab/semicolon/pipe · Pricing เป็น Free 5 analyses/mo + Pro $19 ไม่จำกัด (ไม่มี credit เหลือบนเว็บ) · Gateway รองรับ `?key=` bridge + refund failed calls + uptime cron · Resend domain verified · Workers/Pages/Railway ตัว production ทุกตัว · ผลิตภัณฑ์พร้อมขายเบื้องต้น · **กำลังจะเริ่ม S2 (Recovery Receipt + provenance + 4 visible tools)**

---

## 1. สถานะสปรินต์ (4 สปรินต์ = "แก้จบ แล้วขายอย่างเดียว")

| สปรินต์ | ธีม | สถานะ | เกณฑ์ผ่าน |
|---|---|---|---|
| **S1** (สัปดาห์ 1) | **ขายได้ทางเทคนิค** | ✅ **เสร็จ 2026-11-19** | Amazon `.txt` ผ่าน · ไม่มีคำว่า credit · ฟรีครั้งที่ 6 ถูกปฏิเสธชัด (HTTP 402) · จ่ายแล้วมีเมลใน 10 วิ · ระบบล่มมีคนรู้ |
| **S2** (สัปดาห์ 2) | **เห็นคุณค่าใน 1 หน้า** | 🟡 **กำลังจะเริ่ม** | Output ≤12 บรรทัด + `detail:"full"` · 4 tools visible · Recovery Receipt · Provenance ทุกตัวเลข · ladder + downside + aged-inventory math · `npm test` เขียว |
| **S3** (สัปดาห์ 3) | **คนไม่เทคนิคใช้ได้** | ⬜ รอ S2 | Upload page + `datasetId` · ร้านตัวอย่างไม่สมัคร · COGS memory (Shopify auto-read `Cost per item`) · Privacy Policy ใหม่ |
| **S4** (สัปดาห์ 4) | **ที่ให้การตลาดยิง** | ⬜ รอ S3 | Landing ตาม Spectre anatomy (hero + demo artifact + Connect 30s + walkthrough + founding price) · Docs sidebar + FAQ + Use cases + Calculator SEO + Golden fixtures |

---

## 2. สิ่งที่ LIVE และทำงานจริง (S1 complete)

### Core fixes
- **Parser**: `parseCsv()` auto-detect `\t` `;` `|` `,` + Excel `sep=X` · `delimiterHint()` เปลี่ยนเป็น auto-fix แทนบอกให้แปลงเอง
- **Pricing**: Free 5 analyses/month · Pro $19 unlimited · `portfolio_digest` ฟรีใน Pro · ลบ `TOOL_COSTS`/ledger ทั้งหมด
- **Gateway** (`site/mcp-gateway.js`): Pro ไม่ charge · `?key=` bridge · failed call ไม่นับครั้ง · rate limit 120/min · cron `*/5 * * * *` uptime alert → `petchag7@gmail.com`
- **Email**: Resend domain `stockcash.bond` **verified** (4 DNS records) · test email delivered
- **Security**: Exposed API key หมุนใหม่ (SHA-256, show once) · GitHub + Cloudflare token หมุนใหม่แล้ว (เก่าต้อง revoke)

### Deployed & verified
| Component | URL | Status |
|---|---|---|
| MCP Gateway | `https://mcp.stockcash.bond/mcp` | ✅ 401 new message, 13 tools listed |
| License Worker | `https://api.stockcash.bond` | ✅ health 200, Stripe webhook OK |
| Pages Site | `https://stockcash.bond` | ✅ new copy live (no "credit") |
| Railway Backend | `https://stockcash-mcp-production.up.railway.app` | ✅ builds from GitHub `main` |

### Production QA (all green)
- `tools/list` → 13 tools
- Pro + tab-delimited inventory → full report, no `x-stockcash-analyses` header
- `?key=` bridge → works
- Free 6th call → HTTP 402 with upgrade message
- Failed call → refund verified (credits_used unchanged)

---

## 3. สิ่งที่จงใจไม่ทำ (locked out of this round)

| ไม่ทำ | เหตุผล |
|---|---|
| Cron / retention email อัตโนมัติ | แทนด้วย Resend broadcast รายเดือนที่เจ้าของส่งเอง (marketing, ไม่ใช่ระบบ) |
| OAuth + Connectors Directory | API key (Request headers) ติดตั้งได้ทุกแผนอยู่แล้ว |
| Tier $49 / multi-store | Founding price ล็อกรุ่นแรกเปิดทางไว้แล้ว |
| MCP Apps / ChatGPT app | ต้องผ่าน review — ทำเมื่อมีรายได้ |
| Multi-location / PO / ERP / ASIN fee / seasonality | สนามของคู่แข่งระดับ €1,000/เดือน |

---

## 4. ความเสี่ยงที่ยอมรับ (post-freeze)

1. **ไม่มี churn defense อัตโนมัติ** — ไม่มี history/delta/cron → broadcast รายเดือนเอง
2. **Upload page = โค้ดใหม่ = มี bug** → ต้องมี error message อ่านรู้เรื่อง + "ส่งไฟล์มาให้เรา"
3. **ห้าม overpromise** — copy ต้องไม่สัญญาสิ่งที่ตัวเลขทำไม่ได้
4. **ไม่มี CSV ร้านจริงทดสอบ** → `validate_exports` ต้องบอกชัดเมื่อเจอคอลัมน์แปลก
5. **Stripe Tax ปิด** (ไทยลงทะเบียนไม่ได้) → ระบุใน Terms ว่า price ยังไม่รวมภาษี

---

## 5. ถัดไป — S2 (เริ่มตอนนี้)

**เป้าหมาย:** 1 call = 1 หน้า = 1 การตัดสินใจ + เงินที่ได้คืน · ทุกตัวเลขตรวจย้อนได้

| ไฟล์ | งาน |
|---|---|
| `src/format.ts` | Recovery Receipt block (เงินจม → ทำอะไร → ได้คืน → เหลือบนโต๊ะ) · Provenance (สมมติฐาน + บรรทัดคำนวณ + แถวที่ตัดออก) · Output contract ≤12 บรรทัด + `detail:"full"` |
| `src/core.ts` | เงินคืนต่อขั้น ladder (20/25/30% → bundle → removal) · Downside scenario (`scenarioPct`) · Aged-inventory deadline math (วันที่ 14 cut-off, $5.45/cu ft) |
| `src/tools.ts` | 4 tools visible (`cash_summary`, `dead_stock_report`, `reorder_plan`, `portfolio_digest`) · Description ใหม่: มีชื่อไฟล์ + ตัวเลขเงิน + ใช้เมื่อไหร่ |
| `tests/` | Update tests ให้ผ่าน output ใหม่ |

**เกณฑ์ S2 done:** `npm test` เขียว · 5 manual cases ผ่าน (Amazon TSV, Shopify CSV, broken file, big store, small store)

---

## 6. Research references (เฉพาะที่สำคัญ)

- `research/2026-11-18-spectre-mcp-reference.md` — คู่เทียบที่ใกล้สุด: 11 สิ่งก๊อป (founding price, solo founder line, demo artifact, connect 30s, walkthrough, docs sidebar, `?key=` bridge, use cases, fairness wording, constraint-as-virtue) + 11 ข้อเสียของเขา/วิธีแก้ของเรา
- `research/2026-11-17-growth-strategy-synthesis.md` — 4 เส้นทาง (B recovery receipt → A activation → D distribution → C compounding) + 5 urgent tasks

---

## 7. Repo map (production files only)

```
src/
  csv.ts           parser (auto delimiter) + aliases + dates/numbers + returns + dedup
  core.ts          สูตรทั้งหมด + status/trend + plan/budget + ladder + downside + aged-inventory
  license.ts       plans (Free 5 / Pro unlimited), analysisCost, consumeAnalyses, Ed25519
  format.ts        รายงาน markdown + Recovery Receipt + provenance + 12-line contract
  tools.ts         13 MCP tools (4 visible) + metering wrapper (analysis-based)
  index.ts         stdio / HTTP entry + internal token
site/
  index.html       hero + demo (artifact) + connect 30s + walkthrough + pricing
  pricing.html     Free 5 / Pro unlimited + founding price + FAQ
  docs.html        sidebar + FAQ + analyses & limits table
  upload.html      (S3) drag-drop + instant validation
  dashboard.js     upload + "1 next task" + dataset list
  mcp-gateway.js   API key / ?key / charge / refund / uptime cron
  license-worker.js  Stripe → license key + email (key + receipt + 3 steps)
  config.js        SUPABASE_URL, ANON_KEY, WORKER_URL, MCP_URL (real values)
tests/             85 tests (csv, core, format, license, hosted) — all green
keys/railway.env   secrets (chmod 600, gitignored)
```

---

## 8. Commands

```bash
npm run typecheck        # tsc --noEmit
npm test                 # 85 tests (node --import tsx --test tests/*.test.ts)
npm run build            # tsc
node --check site/*.js   # syntax check worker/site JS
```

---

## 9. Deploy mechanics (for future deploys)

- **Workers/Pages**: `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` → `npx wrangler pages deploy` / `workers_legacy_scripts_content_update`
- **Railway**: builds from GitHub `winterfell0/stockcash-mcp` branch `main` (push = auto deploy)
- **Supabase RPCs**: applied via `tools.supabase.execute_sql` (charge_credits, resolve_api_key)
- **Resend**: domain verified, API key on Worker, test email delivered