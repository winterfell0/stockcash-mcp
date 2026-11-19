---
created: 2026-11-17
tags: [stockcash, research, product, pricing, features]
status: growing
source: 3 subagent reports + live docs
---

# stockcash — Feature Audit จากเสียงลูกค้าจริง (2026-11-17)

> รวมผลวิจัย 3 สาย: (A) pain point ของผู้ขาย /**B** คู่แข่ง + ตลาด MCP / (C) retention + pricing + trust
> คำถามที่ตอบ: **13 tools ที่เรามี ลูกค้าอยากได้จริงไหม / ควรเพิ่มอะไร / ควรตัดอะไร**

---

## 0. TL;DR — คำตัดสิน

| # | Tool | หลักฐานความต้องการ | คำตัดสิน |
|---|---|---|---|
| 1 | `cash_summary` | แรงที่สุดในฐานะ **hook** ("how much of my money is tied up in inventory") | **เก็บ — ตั้งเป็นพระเอก** + เติม "แล้วต้องทำอะไร" ปิดท้าย |
| 2 | `dead_stock_report` | **highest intent ทั้งงานวิจัย** ("ไม่รู้ว่าต้องทำอะไรกับมันต่อ") | **เก็บ — ยกระดับ** ให้เป็น "แผนลดราคา + เงินที่ได้คืน" |
| 3 | `reorder_plan` | คำถามที่ถูกถามบ่อยที่สุดในทุกซับ | **เก็บ** (แต่ห้ามเป็นหน้าแรก) |
| 4 | `bundle_ideas` | คู่แข่งคิด $175 (SoStocked) สำหรับของแบบนี้ | **เก็บ** — จุดต่างเดียวที่ลอกยาก |
| 5 | `trend_report` | "just stopped selling" vs "dead a year" = คำถามจริง | **เก็บ** — ตัวเสริมความน่าเชื่อถือ |
| 6 | `validate_exports` | ไฟล์ Amazon เป็น .txt / มือใหม่หลงทาง | **เก็บ — ใช้เป็นประตูฟรี** |
| 7 | `portfolio_digest` | multi-store ที่อื่น $79–175 | **เก็บ — Pro anchor** |
| 8 | `weekly_digest` | ต้องการเป็น **อีเมล** ไม่ใช่ tool | **เก็บ tool แต่ย้าย distribution ไปอีเมล/cron** |
| 9 | `snapshot` | จำเป็นเชิงเทคนิค (diff) | **เก็บ แต่ซ่อนจาก marketing** |
| 10 | `store_profile` | เขียนดิสก์ local — **ไร้ความหมายบน hosted** | **ตัดจาก hosted** (รวมเข้า snapshot) |
| 11 | `demo_report` | ซ้ำกับ docs, กินพื้นที่ tool list | **ตัด** |
| 12 | `license` | dashboard ทำอยู่แล้ว | **ตัด** |
| 13 | `analyze_inventory` | commodity — ของฟรี/ถูกมีเยอะ | **เก็บเป็น "full report" แต่ไม่ใช่จุดขาย** |

**เพิ่ม 6 อย่าง:** dataset upload (สำคัญสุด) · downside scenario · markdown planner ที่มีเงินคืนต่อขั้น · aged-inventory deadline · multi-file merge · COGS ที่จำได้

**ตัดเชิงพาณิชย์:** ระบบเครดิต → flat $19 + fair-use 3,000 orders/เดือน · top-up pack

---

## 1. ฐานหลักฐาน

### A. Pain point (Reddit r/AmazonFBA, r/shopify, r/InventoryManagement, Seller Central Forums, Shopify Community)

เรียงตามความถี่ × ความสำคัญต่อการตัดสินใจ:

1. **จังหวะ reorder ภายใต้ lead time ยาว** — "any plan goes out the window" · Amazon รับสินค้า 2 เดือน · สินค้ามีอายุ
2. **เงินจมในสต็อก แยกไม่เห็นต่อ SKU** — "200k sales, 30k+ sitting in inventory… too much of the stuff that barely moves and run out of the products that actually sell"
3. **ของตาย: รู้ว่าตาย แต่ไม่รู้จะทำอะไร / ลดเท่าไหร่** ← *intent สูงสุดในงานวิจัยทั้งหมด*
   > "Figuring out that they're not selling isn't really the hard part, it's what to actually do with them after that… a couple weeks later I'm doing the whole thing again because I have no idea if what I did actually made much difference."
   > "I'm also never really sure how aggressive to be with discounts. Sometimes 10% seems pointless, other times 30% feels like I'm just giving money away."
4. **ค่า fee ทึบ / กัดกำไร** — แรงมากทางอารมณ์ แต่ **ไม่มีข้อมูลระดับ fee ในไฟล์ CSV** → ทำไม่ได้ตรง ๆ
5. **Q4 / ฤดูกาล** — จริงแต่เป็นฤดูกาล (ส.ค.–ต.ค.) ไม่ใช่รายสัปดาห์

**Read:** ข้อ 1 และ 3 คือ pain รายสัปดาห์ · ข้อ 2 คือ *กรอบ* ที่ทำให้ 1+3 เร่งด่วน

### B. คู่แข่ง + ตลาด MCP

| คู่แข่ง | ราคา | สถานะ |
|---|---|---|
| sellerboard | $19 / 3,000 orders **+ MCP 125 calls/user/day** (OAuth) | คู่แข่งตรงที่อันตรายที่สุด — แต่ขาย "Q&A รายงาน" ไม่ใช่ "คำตัดสิน" |
| **Spark Inventory** | **$0** มี dead-stock + days-of-supply + reorder plan, CSV import, remote MCP, เป็น ChatGPT app แล้ว | อันตรายที่สุดต่อ free tier เรา; ชั้นเสียเงิน $99/$349/$749 |
| SoStocked | from **$175** | เจ้าเดียวที่มี bundling analytics จริง |
| InventoryLab | $69 (+$25 = $94) | listing + accounting |
| Inventory Planner (Sage) | quote-only | ราคา quote ทำให้เสีย credibility: "seems a bit ridiculous" |
| Amazon official Selling Partner MCP | **ฟรี** | data access กำลังกลายเป็น commodity |
| Shopify native | ฟรี | days of inventory, ABC, sell-through |

**ข้อเท็จจริงเชิงกลไกที่สำคัญที่สุด:**
- **ไฟล์แนบในแชทไปไม่ถึง remote MCP** — ไฟล์ไปที่ตัวผู้ช่วย ไม่ใช่ connector → "วางไฟล์ของคุณ" เป็นไปไม่ได้ ถ้าไม่มี (ก) upload tool หรือ (ข) หน้าเว็บอัปโหลด (Spark ใช้วิธี ข, Seller Labs ใช้ `cogs_upload`)
- Claude tool result ~150,000 ตัวอักษร · timeout 240 วิ · Claude Free = custom connector ได้ 1 อัน
- Amazon report: **.txt tab-delimited**, generate 15–45 นาที, หมดอายุ 30 วัน, **จำกัด 4 ครั้ง/วัน**, All Orders = **30 วันต่อไฟล์**
- ไฟล์ไม่มี COGS — "the one thing I'm missing is the COG for each ASIN" → **ต้องถามครั้งเดียวแล้วจำ**

**ช่องว่างตลาด:** วง $19–59 เกือบว่าง (ต่ำกว่า $19 = ฟรี/ของแถม, สูงกว่า $99 = ของจริงจัง) → เราอยู่ถูกที่แล้ว

### C. Retention / pricing / trust

- churn SMB median **6.1%/เดือน** ที่ ARPA < $25 (~53%/ปี) → $19 คือ bucket ที่แย่ที่สุด
- MCP: drop แรงสุดที่ **week 5→6 (23.3% → 13.7%)** · 84% ต่อผ่าน host เดียว
- seller MCP จริง (Scale Insights): ~14 calls / ~4 tools ต่อ session, 80% วันธรรมดา, **จันทร์คึกสุด**, inventory = อันดับ 2 ของข้อมูลที่ใช้
- **MCP push ไม่ได้** (request/response) → สิ่งที่ดึงคนกลับต้องเป็น **อีเมล** จากฝั่ง SaaS
- Amazon aged-inventory: snapshot วันที่ 15 · **ต้องสั่ง removal ก่อน 23:59 PT วันที่ 14** · 271–300 วัน = **$5.45/cu ft** · 456+ = $7.90 หรือ $0.35/unit · 1 ก.พ. 2027 รวมเป็นเรตเดียว
- หลักฐานว่า **เครดิตทำให้คนใช้น้อยลง** (Growth Unhinged: "customers deliberately use less than they want to, because they do not trust what the bill will look like")
- trust: 86% อยากมีคนอยู่ใน loop · 78% ไม่เชื่อ AI เต็มที่ · **"95% แม่น" คือภาษาไทยของวงการ** → ต้อง deterministic + โชว์ที่มาของเลขทุกตัว

### ช่องว่างของหลักฐาน (ซื่อสัตย์)
- Reddit เอียงไปทางคนเทคนิค + vendor ที่มาโปรโมตตัวเอง · **กลุ่มผู้ขายมือใหม่ที่ไม่อ่าน report ยังไม่ได้สัมภาษณ์ตรง** (ต้องคุย 8–10 คนที่ $10k–100k/เดือน)
- Spark Inventory: ตัวเลขจาก search snippet รอบแรก, เปิดหน้าจริงได้แค่ cookie banner → **ยังไม่ยืนยัน**
- WTP ของ "MCP แบบเสียเงิน" · churn ของ paid MCP · engagement lift ของ MCP Apps → **ไม่มีข้อมูลสาธารณะเลย**

---

## 2. สิ่งที่ควร "เพิ่ม"

### P0-1 · Hosted dataset upload + `datasetId` ← *ปลดล็อกทุกอย่าง*
ปัญหา: ไฟล์แนบไม่ถึง MCP → วันนี้ hosted ใช้ได้เฉพาะคนที่วาง CSV ยัด context เอง (เปราะ + ชน 150k chars)
ทางแก้: หน้า `upload.html` (มีอยู่แล้วใน dashboard) → Supabase Storage → คืน `datasetId` → ทุก tool รับ `datasetId` แทน `inventoryCsv/ordersCsv`
เก็บของเก่าไว้เป็น fallback (local CLI ยังใช้ path)
**ทำไมสำคัญ:** ไม่มีข้อนี้ = ขายให้คนไม่เทคนิคไม่ได้เลย

### P0-2 · แผนลดราคาที่มี "เงินได้คืนต่อขั้น"
อัปเกรด `dead_stock_report` / markdown ladder:
- บันได 20% → 25% → 30% → bundle → removal (ตรงกับ consensus ชุมชน: ตัด 10–15% ก่อน, ลึกขึ้นถ้า 2 สัปดาห์ไม่ฟื้น)
- ทุกขั้นโชว์ **เงินสดที่ได้คืน** + **break-even discount** + **วันที่ควรตัดสินใจขั้นถัดไป**
- ปิดท้ายด้วย "ทำสัปดาห์นี้ 3 อย่าง"
**ทำไม:** นี่คือประโยคที่แรงที่สุดในงานวิจัย — คู่แข่งทุกเจ้าขาย visibility เราขาย decision

### P0-3 · Downside scenario (stress test)
`cash_summary` รับ `scenarioPct` (เช่น -30%) → "ถ้ายอดขายช้าลง 30% คุณจะเคลียร์สต็อกได้ถึง มี.ค. และเงินจมเพิ่ม $X"
ต้นทุนคำนวณถูกมาก · ไม่มีใครขาย · และเลี่ยงกับดัก "AI ไม่รู้ว่าเดือน มิ.ย. ฉันมีโปร" เพราะเป็น conditional

### P0-4 · Aged-inventory deadline math
คำนวณจากไฟล์: SKU ไหนจะข้าม 271 วันเมื่อไหร่ · ต้องสั่ง removal ก่อน **23:59 PT 14** · ค่าธรรมเนียมที่จะโดน ($5.45/cu ft)
**ทำไม:** นี่คือ deadline math ที่ Amazon MCP ฟรีไม่ทำให้ และเป็นเหตุผลให้จ่ายทุกเดือน (event-triggered email: "FT-208 ข้าม 271 วันใน 9 วัน")

### P1-5 · Multi-file merge
Amazon All Orders = 30 วันต่อไฟล์ → 12 เดือน = 12 ไฟล์ · รับ `ordersCsv` เป็น array + รายงานไฟล์ที่ซ้ำ/ซ้อนช่วงเวลา
(กัน duplicate นับซ้ำ — จุดที่ LLM พลาดและชุมชนจับได้)

### P1-6 · COGS ที่จำได้ (profile)
ถามครั้งเดียว: "ต้นทุนต่อ SKU เท่าไหร่" → เก็บใน profile → ใช้ทุกครั้งถัดไป
ไม่ทำ fee/margin เต็มรูปแบบ (ชนกับดัก 95%)

---

## 3. สิ่งที่ควร "ตัด"

| ตัด | เหตุผล |
|---|---|
| **ระบบเครดิต** (1000 credits, TOOL_COSTS, top-up) | หลักฐานชัดว่า credit ทำให้คนกลัวบิล → ใช้สินค้าน้อยลง; top-up ยังไม่มี price config ด้วย |
| แทนด้วย: **flat $19 + fair-use 3,000 orders/เดือน** | ตรงกับ sellerboard ($19/3k) ที่ตลาดยอมรับว่า "cheap" · นับ orders ยังกัน abuse ได้ |
| `demo_report` (tool) | 0 credit แต่กินพื้นที่ tool list 13 → 11 · ย้ายเป็นตัวอย่างใน docs |
| `license` (tool) | dashboard ทำแล้ว · ใครอยากรู้ plan ดูเว็บ |
| `store_profile` (hosted) | เขียน `~/.stockcash-mcp/` บน container = หายทุก deploy · ให้ profile อยู่ใน Supabase แทน |
| แผน dashboard 40 tiles | ขัดกับจุดขาย "เลขเดียว + สิ่งที่ต้องทำ" |
| fee/margin ระดับ ASIN | ข้อมูลไม่มีในไฟล์ และชุมชนรู้ทัน (95% quote) → เสี่ยงโดนจับผิด |
| seasonality forecast (v1) | เป็นฤดูกาล และ Q4 ตัดสินใจตั้งแต่ ส.ค. |
| multi-location / PO / ERP | นั่นคือสนามของ Cin7 (€1,000/mo) — ทำแล้วเสีย simplicity |

---

## 4. Positioning ที่หลักฐานชี้

```
เดิม:  "An MCP server that turns CSV exports into cash decisions"
ใหม่:  "หาเงินที่จมอยู่ในสต็อก แล้วบอกว่าต้องทำอะไรกับมัน — ในคำถามเดียว"
```

หลัก 5 ข้อที่ต้องอยู่ในหน้าเว็บ:
1. **CSV-in คือจุดขายด้าน trust ไม่ใช่ข้อจำกัด** — ไม่ต้องให้รหัส, ไม่มี OAuth, ไม่มีสิทธิ์ค้าง, ยกเลิกได้ด้วยการไม่ทำอะไร (ชุมชนกลัว "อีก AI ใน Shopify admin")
2. **พูดตัวเลขที่น่าเกลียดออกมาดัง ๆ** — "$30k จมอยู่ในสต็อก" คือ hook ที่ทำให้จ่ายเดือนแรก
3. **อธิบายว่าตัวเลขมาจากไหน** — per-SKU ledger, ระบุ "ไม่รู้" เมื่อข้อมูลขาด (แก้ objection อันดับ 1 = ความแม่น)
4. **แยกสองคำถามที่คนชอบปนกัน** — "เมื่อไรควรสั่งเพิ่ม" กับ "SKU นี้ควรได้เงินสดเท่าไหร่"
5. **ไม่แข่งกับ sellerboard เรื่อง Q&A** — เขามี API สด + 20k sellers; เราเก่งที่ "ไฟล์ + คำตัดสิน"

---

## 5. ลำดับลงมือ (เรียงตามผลตอบแทน)

| ลำดับ | งาน | ปลดล็อกอะไร |
|---|---|---|
| 1 | Upload page + `datasetId` | ขายให้คนไม่เทคนิคได้ (ตอนนี้ยังไม่ได้) |
| 2 | Flat pricing, ตัดเครดิต, ลบ 2 tools | ลดแรงต้านตอนจ่าย + tool list สะอาด |
| 3 | Markdown planner + เงินคืนต่อขั้น | ทำตามคำสัญญา "decisions not dashboards" |
| 4 | Aged-inventory deadline + อีเมล event-triggered | เหตุผลให้จ่ายเดือนที่ 2 (แก้ week 5→6) |
| 5 | Scenario stress test | คำขอที่ระบุตรง ๆ และยังไม่มีใครทำ |
| 6 | Multi-file merge + COGS profile | ลูกค้าจริงใช้ได้จริง |

> ก่อนลงทุนกับ 3–6: **คุยกับผู้ขายจริง 8–10 คน** ($10k–100k/เดือน) ถามว่า "คุณหาไฟล์ 2 ไฟล์นี้จากตรงไหน" — ถ้าคำตอบคือ "ไม่รู้ว่าอยู่ไหน" ปัญหาอันดับ 1 ไม่ใช่ฟีเจอร์ แต่คือ onboarding

---

## 6. อ้างอิง

- `research/2026-11-17-retention-mcp-seller-evidence.md` — retention / MCP usage / pricing / trust / onboarding (196 บรรทัด)
- Subagent A: customer discovery (Reddit + Seller Central + Shopify Community, พ.ย. 2026)
- Subagent B: competitive + MCP landscape (pricing pages, Glama / PulseMCP / mcp.so)
- Repo: `src/tools.ts`, `src/license.ts` (TOOL_COSTS, PLANS), `site/supabase/schema.sql`
