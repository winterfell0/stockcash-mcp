# INDEX — stockcash-mcp

**สถานะล่าสุด:** 2026-11-20 · **version:** 0.6.0 (S1/S2/S3 **เสร็จ · Live production** · S4 **in progress**)
**สรุปสั้น:** **S1-S3 เสร็จสิ้นและ LIVE แล้ว** — S1: Parser auto-delimiter + Free/Pro pricing + Gateway + uptime · S2: Recovery Receipt + Provenance + 4 visible tools + downside/aged-inventory · S3: **Web upload page (upload.html) + COGS memory (Shopify `Cost per item`, Amazon `variant_sku`) + datasetId flow + guest 5/day limit + Privacy update** · ทุกตัว production บน Railway/Workers/Pages · **S4: Landing/Marketing assets (Spectre anatomy) — in progress**

---

## 1. สถานะสปรินต์ (4 สปรินต์ = "แก้จบ แล้วขายอย่างเดียว")

| สปรินต์ | ธีม | สถานะ | เกณฑ์ผ่าน |
|---|---|---|---|
| **S1** (สัปดาห์ 1) | **ขายได้ทางเทคนิค** | ✅ **เสร็จ 2026-11-19** | Amazon `.txt` ผ่าน · ไม่มีคำว่า credit · ฟรีครั้งที่ 6 ถูกปฏิเสธชัด (HTTP 402) · จ่ายแล้วมีเมลใน 10 วิ · ระบบล่มมีคนรู้ |
| **S2** (สัปดาห์ 2) | **เห็นคุณค่าใน 1 หน้า** | ✅ **เสร็จ 2026-11-19** (commit `55adeaa`) | Output ≤12 บรรทัด + `detail:"full"` · 4 tools visible · Recovery Receipt · Provenance ทุกตัวเลข · ladder + downside + aged-inventory math · `npm test` 85/85 เขียว |
| **S3** (สัปดาห์ 3) | **คนไม่เทคนิคใช้ได้** | ✅ **เสร็จ 2026-11-20** | **Upload page live** (`https://stockcash.bond/upload.html`) · Drop 2 CSVs → cash numbers < 5 นาที · `datasetId` flow · Guest 5/day · COGS fallback (Shopify `cost_per_item`, `item_cost` + Amazon `variant_sku`) · `npm test` 98/98 เขียว |
| **S4** (สัปดาห์ 4) | **ที่ให้การตลาดยิง** | 🟡 **In progress** | Landing ตาม Spectre anatomy (hero + demo artifact + Connect 30s + walkthrough + founding price) · Docs sidebar + FAQ + Use cases + Calculator SEO + Golden fixtures |

---

## 2. สิ่งที่ LIVE และทำงานจริง (S1-S3 complete)

### Core fixes
- **Parser**: `parseCsv()` auto-detect `\t` `;` `|` `,` + Excel `sep=X` · `delimiterHint()` เปลี่ยนเป็น auto-fix แทนบอกให้แปลงเอง
- **Pricing**: Free 5 hosted reports/day (top 50 SKUs, 1 store) · Pro $19/mo หรือ $190/yr (500 reports/day, unlimited SKUs/stores) · `portfolio_digest` ฟรีใน Pro · ลบ `TOOL_COSTS`/ledger ทั้งหมด
- **Gateway** (`site/mcp-gateway.js`): Pro ไม่ charge · `?key=` bridge · failed call ไม่นับครั้ง · rate limit 120/min · cron `*/5 * * * *` uptime alert → owner alert email (`ALERT_EMAIL`, not published)
- **Email**: Resend domain `stockcash.bond` **verified** (4 DNS records) · test email delivered
- **Security**: Exposed API key หมุนใหม่ (SHA-256, show once) · GitHub + Cloudflare token หมุนใหม่แล้ว (เก่าต้อง revoke)
- **S3**: Upload page (`upload.html`) + `/api/upload` + `/api/report` + `/api/dataset/delete` · Guest 5/day via KV · dataset auto-expire 30 days · COGS fallback (Shopify `cost_per_item`/`item_cost` + Amazon `variant_sku`)

### Deployed & verified
| Component | URL | Status |
|---|---|---|
| MCP Gateway | `https://mcp.stockcash.bond/mcp` | ✅ 401 new message, 13 tools listed |
| License Worker | `https://api.stockcash.bond` | ✅ health 200, Stripe webhook OK |
| Pages Site | `https://stockcash.bond` | ✅ new copy live (no "credit") |
| Railway Backend | `https://stockcash-mcp-production.up.railway.app` | ✅ builds from GitHub `main` |
| **Upload Page (S3)** | `https://stockcash.bond/upload.html` | ✅ drag-drop → cash numbers < 5 min |
| **API /api/upload** | `https://mcp.stockcash.bond/api/upload` | ✅ accepts CSV, returns datasetId |
| **API /api/report** | `https://mcp.stockcash.bond/api/report` | ✅ returns cash_summary/dead_stock/reorder |
| **API /api/dataset/delete** | `https://mcp.stockcash.bond/api/dataset/delete` | ✅ guest + authenticated |

### Production QA (all green)
- `tools/list` → 13 tools
- Pro + tab-delimited inventory → full report, no `x-stockcash-analyses` header
- `?key=` bridge → works
- Free 6th call → HTTP 402 with upgrade message
- Failed call → refund verified (credits_used unchanged)
- **S3: Upload page** → drop Amazon TSV + Shopify CSV → cash numbers < 5 min
- **S3: Guest flow** → 5 analyses/day limit via KV, dataset auto-expire 30 days
- **S3: COGS fallback** → Shopify `cost_per_item`/`item_cost` + Amazon `variant_sku` auto-detected
- **Tests**: `npm test` 98/98 pass · `npm run typecheck` clean · `npm run build` clean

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

## 5. ถัดไป — S4 (Landing/Marketing — In Progress)

**เป้าหมาย:** Spectre anatomy landing + Use cases + Calculator SEO + Golden fixtures

| ไฟล์ | งาน | สถานะ |
|---|---|---|
| `site/index.html` | Spectre anatomy: 6 blocks (Hero + URL box, Demo artifact, 6 benefits, Connect 30s, Video, Walkthrough 4 steps + all tools grouped) | ✅ Done |
| `site/use-cases.html` | 5 cards (dead_stock_report, reorder_plan, analyze_inventory, bundle_ideas, weekly/portfolio_digest) — topic = tool name for SEO | ✅ Done |
| `site/calculator.html` | Single-SKU calculator: cash tied, break-even, reorder qty, markdown ladder — client-side, no server | ✅ Done |
| `examples/golden-inventory.csv` + `golden-orders.csv` | Golden fixtures: 18 SKUs with dead/slow/overstock/healthy mix — for demo + tests | ✅ Done |
| `site/upload.js` | Load golden fixtures as sample data (fallback to demo_report) | ✅ Done |
| `site/demo.js` | Artifact download button (markdown ladder CSV) | ⬜ Pending |
| **Deploy** | `npx wrangler pages deploy site --project-name stockcash` | ⬜ Needs CLOUDFLARE_API_TOKEN |

**เกณฑ์ S4 done:** All pages live on `stockcash.bond` · Demo artifact downloads CSV · Calculator works offline · Golden fixtures load on upload page

---

## 6. Research references (เฉพาะที่สำคัญ)

- `research/2026-11-18-spectre-mcp-reference.md` — คู่เทียบที่ใกล้สุด: 11 สิ่งก๊อป (founding price, solo founder line, demo artifact, connect 30s, walkthrough, docs sidebar, `?key=` bridge, use cases, fairness wording, constraint-as-virtue) + 11 ข้อเสียของเขา/วิธีแก้ของเรา
- `research/2026-11-17-growth-strategy-synthesis.md` — 4 เส้นทาง (B recovery receipt → A activation → D distribution → C compounding) + 5 urgent tasks

---

## 7. Repo map (production files only)

```
src/
  csv.ts           parser (auto delimiter) + aliases (Shopify variant_sku, cost_per_item) + dates/numbers + returns + dedup
  core.ts          สูตรทั้งหมด + status/trend + plan/budget + ladder + downside + aged-inventory + unitCostFallback
  license.ts       plans (Free 5 / Pro unlimited), analysisCost, consumeAnalyses, Ed25519
  format.ts        รายงาน markdown + Recovery Receipt + provenance + 12-line contract
  tools.ts         13 MCP tools (4 visible) + metering wrapper (analysis-based) + datasetId branch
  datasets.ts      (NEW S3) load/delete/purge datasets via Supabase REST
  index.ts         stdio / HTTP entry + internal token
site/
  index.html       Hero + URL box + Demo artifact + 6 benefits + Connect 30s + Video + Walkthrough 4 steps + all tools grouped
  pricing.html     Free 5 / Pro unlimited + founding price + FAQ
  docs.html        sidebar + FAQ + analyses & limits table
  upload.html      (S3) drag-drop 2 CSVs → cash numbers < 5 min + rerun buttons + demo data
  upload.js        (NEW S3) client logic: upload, report, delete, session, localStorage + golden fixtures
  dashboard.js     upload + "1 next task" + dataset list + ensure_api_key pattern
  mcp-gateway.js   API key / ?key / charge / refund / uptime cron + /api/* routes + purge expired
  license-worker.js  Stripe → license key + email (key + receipt + 3 steps)
  config.js        SUPABASE_URL, ANON_KEY, WORKER_URL, MCP_URL (real values)
  use-cases.html   (S4) 5 cards, topic = tool name for SEO + teaches tool selection
  calculator.html  (S4) Single-SKU calculator: cash tied, break-even, reorder, markdown ladder
examples/
  golden-inventory.csv   (S4) 18 SKUs: dead, slow, overstock, healthy, out of stock
  golden-orders.csv      (S4) 90 days of orders matching golden inventory
tests/             98 tests (csv, core, format, license, hosted, datasets) — all green
```

---

## 8. Commands

```bash
npm run typecheck        # tsc --noEmit
npm test                 # 98 tests (node --import tsx --test tests/*.test.ts)
npm run build            # tsc
node --check site/*.js   # syntax check worker/site JS
```

---

## 9. Deploy mechanics (for future deploys)

- **Workers/Pages**: `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` → `npx wrangler pages deploy` / `workers_legacy_scripts_content_update`
- **Railway**: builds from GitHub `winterfell0/stockcash-mcp` branch `main` (push = auto deploy)
- **Supabase RPCs**: applied via `tools.supabase.execute_sql` (charge_credits, resolve_api_key)
- **Resend**: domain verified, API key on Worker, test email delivered