---
created: 2026-11-17
tags: [stockcash, research, growth, activation, pricing, retention, distribution]
status: growing
source: 4 subagent reports + website/Anthropic docs + repo code tests
---

# stockcash — ทำไมคนจะ "อยากใช้" และทำไมจะ "รู้สึกว่าคุ้ม"

รวมงานวิจัย 2 รอบ:
- รอบ 1: `2026-11-17-feature-audit-synthesis.md` (ฟีเจอร์: เก็บ/เพิ่ม/ตัด)
- รอบ 2 (ใหม่): activation · perceived value · discovery · retention

---

## 0. คำตอบสั้น

| คำถาม | คำตอบจากหลักฐาน |
|---|---|
| **ทำไมคนจะอยากใช้** | ไม่ใช่เพราะมี 13 tools — แต่เพราะ **ถึงเลขตัวแรกได้ภายใน 5 นาที** ตอนนี้เรายังทำไม่ได้ (ไฟล์ Amazon เป็น tab-delimited → ระบบบอกให้ "แปลงไฟล์เอง") |
| **ทำไมจะรู้สึกว่าคุ้ม** | ไม่ใช่เพราะราคาถูก — แต่เพราะ **เห็นเงินที่ได้คืน พร้อมเลขคณิตที่ตรวจสอบได้** อุตสาหกรรมข้างเคียงขายแบบหัก 20–25% (GETIDA) → $19 คือ 1/100 ของค่านั้น |
| **ทำไมจะไม่ยกเลิก** | เพราะ server จำสิ่งที่เขาสร้างใหม่ไม่ได้ (history + COGS) และมี **เดดไลน์ภายนอก** ที่ดึงเขากลับมา (Amazon aged-inventory วันที่ 15) |

---

## 1. หลักฐานฝั่ง "อยากใช้" (Activation)

### 1.1 หลักฐานจากการทดสอบโค้ดจริง (แข็งที่สุด)

```
$ node -e "parseCsv('sku\tproduct-name\tavailable\tprice\nFT-208\tDumbbell\t40\t89.00\n')"
headers: ["sku\tproduct-name\tavailable\tprice"]
rows:    [["FT-208\tDumbbell\t40\t89.00"]]
issues:  []
```

- `src/csv.ts` `parseCsv()` แยกด้วย `,` เท่านั้น (switch case `','`)
- ไฟล์จริงจาก Seller Central = **tab-delimited `.txt`** → ทั้งแถวกลายเป็น 1 คอลัมน์
- `delimiterHint()` (บรรทัด 381–398) จึงตอบกลับว่า *"Re-export as comma-separated CSV, or replace tabs with ,"* = **โยนงานกลับให้ลูกค้า** ที่ขั้นตอนแรกสุด
- `.xlsx` ไม่รองรับเลย

**นัย:** ลูกค้าจริงส่วนใหญ่ **ตกที่ด่านแรก** ก่อนเห็นตัวเลขใด ๆ

### 1.2 ตัวเลขอุตสาหกรรม

| ตัวชี้วัด | ค่า |
|---|---|
| Median activation (SaaS) | 25% (Lenny/Timen, n>500) – 37.5% (Userpilot, n=547) |
| ผลิตภัณฑ์ที่ต้อง import data ก่อน | **15–30% activation, 7–21 วันถึงคุณค่า** (ProductQuant 2026) |
| Drop ภายใน 14 วัน | 91% (Amplitude) |
| Early activation ↔ retention 3 เดือน | สหสัมพันธ์ 0.69 |
| ถ้าเลือก tool ผิด/ได้รายงานยาว | ผู้ใช้ไม่อ่าน → ไม่เกิด action |

### 1.3 ปัญหาเชิงกลไกที่เพิ่งยืนยัน (2026)

- **MCP ไม่มี file-transfer primitive** (issue #155 เปิดตั้งแต่ Feb 2025; SEP-1306 ยังไม่ทำ)
- Claude remote connector **ส่งไฟล์เข้า tool ไม่ได้** → ต้องมี **upload page** (เบราว์เซอร์) หรือ token link
- ChatGPT tools รับไฟล์ได้ผ่าน `_meta["openai/fileParams"]` (ยังต้องทดสอบกับ remote connector เปล่า ๆ)
- Claude custom connector **ไม่ต้อง OAuth** — รองรับ Request headers (API key) → ติดตั้ง 2 ช่อง: URL + key (ยืนยันจากเอกสาร Anthropic เอง, อัปเดตสัปดาห์นี้)
- Claude Free = **1 custom connector**

### 1.4 ลำดับ funnel ที่ถูก vs ที่เรามี

```
เราตอนนี้:  signup → API key → หาไฟล์ 2 ไฟล์ → วาง CSV → เลือก tool เอง → รายงานยาว
ควรเป็น:    เห็นตัวอย่างร้านจริง → วางไฟล์ (ลาก) → เห็นเลข 1 บรรทัด + 1 การกระทำ → สมัคร (ถ้าอยากเก็บ)
```

---

## 2. หลักฐานฝั่ง "รู้สึกว่าคุ้ม" (Perceived value)

| หลักฐาน | ตัวเลข |
|---|---|
| อุตสาหกรรมกู้เงินคืนคิดคอมมิชชัน | GETIDA 20–25% ของยอดที่กู้ได้ |
| รีวิว sellerboard เชิงลบ | 7/20 เป็นเรื่อง "ตัวเลขผิด" (และเขาไม่ประกาศ error rate) |
| นักพัฒนาที่เชื่อ AI "เมื่อตรวจสอบได้" | 48% (Stack Overflow 2026, n=14,304) |
| เชื่อ AI สำหรับการตัดสินใจสำคัญ | 6.6% |
| Sonar 2026 | 96% ไม่เชื่อเต็มที่, ตรวจสอบจริงแค่ 48% |
| Credit-metering backlash (Copilot, 1 มิ.ย. 2026) | 16k upvotes — *"Pay the same, get anxiety for free"*; 8% quota หมดใน 2 ชั่วโมง |
| sellerboard $19 ให้ MCP calls | **125/วัน ≈ 3,800/เดือน** → ของเรา 1,000 credits = ดูขี้เหนียวกว่า 3–4 เท่า |

### หลักการที่ได้
1. **"Recovery Receipt"** รายเดือน: หาได้เท่าไร → ทำอะไรไป → ได้คืนจริงเท่าไร → ยังเหลือบนโต๊ะเท่าไร (มีเลขคณิตทุกบรรทัด)
2. **Anchor ที่คอมมิชชัน ไม่ใช่ที่คู่แข่ง software**: *"บริการเก็บ 20% = $2,000 จาก $10,000 · stockcash = $228 · คุณเก็บเพิ่ม $1,772"*
3. **Provenance**: ทุกยอดมีที่มา + สมมติฐาน + "แถวที่ตัดออก: 14 (ไม่มีต้นทุน)"
4. **เลิกใช้เครดิต** → flat + fair-use ตามจำนวน orders (sellerboard 3k/6k/15k/50k; Spark 2,500 + $49 blocks)
5. **Free tier ต้องทำงานครบ 1 ครั้ง** — 20 credits ทำ session แรกไม่จบ (และ ReimburseOps ให้รัน audit เต็มฟรีแล้วโชว์ 3 records)

---

## 3. หลักฐานฝั่ง "ไม่ยกเลิก" (Retention / moat)

- RevenueCat (3,519 AI apps): แอปที่ retention ดีมี 2 อย่าง — **งานที่สะสมได้** (history/library) และ **trigger จากภายนอก** (reminder) · AI apps churn เร็วกว่า non-AI 30%
- Analytics/BI (เปลี่ยนง่าย) churn 2–5%/เดือน vs data+compliance 0.5–2%/เดือน
- **Amazon inventory report หมดอายุ ~30 วัน** → ลูกค้าสร้าง history 1 ปีเองไม่ได้ = moat ตามธรรมชาติ
- เดดไลน์ภายนอก: aged-inventory ประเมินวันที่ 15 · ต้องสั่ง removal ก่อน 23:59 PT วันที่ 14 · ขั้น 270→271 วัน = $1.50 → $5.45/cu ft (3.6 เท่าในเดือนเดียว)
- Email: automation 30.6% open / 7.4% CTR vs broadcast 20.7% / 2.3% (Brevo, 175k senders) — triggered ชนะขาด
- Field experiment (M&SOM 2022): อีเมล 2 ฉบับเดือนแรก → retention +7.4% ที่ 5 เดือน
- Scale Insights (MCP seller): ~14 calls / ~4 tools / session · จันทร์คึกสุด · **big-picture brief ไม่ใช่สิ่งที่ดึงกลับมา** แต่เป็น "คำถามแคบ ๆ ซ้ำ ๆ"
- **ช่องว่างที่ใหญ่สุดของเรา: gateway ไม่เก็บอะไรเลย** (Supabase มีแค่ profiles, api_keys, licenses, usage_events) และ **ไม่มี cron**

---

## 4. หลักฐานฝั่ง "คนจะเจอเราไหม" (Distribution)

- **Directory ไม่ใช่ช่องทาง**: ทั้งชั้น Amazon/FBA บน PulseMCP แทบไม่มีคนเข้า (ตัวที่ดีที่สุด ~245 visits/สัปดาห์ — เป็นค่าประมาณ); Playwright 5.5M
- ตัวเลข install จริงเดียวที่เจอ = 11 (Linkly) และจ่าย $39 ให้ mcp.so แล้วไม่ติด search/sitemap
- **Smithery ปิด proxy + managed identity 31 ต.ค. 2026** → "one-click hosted install" ตายแล้วทั้ง category
- Claude Connectors Directory = เพดานสูงสุด แต่ติดที่ OAuth (สำหรับ listing เท่านั้น) และ privacy policy ต้องมีจริง ไม่งั้นถูกปฏิเสธ
- **YouTube สาย FBA** = ช่องที่คุ้มที่สุดสำหรับ solo: "7 Best Amazon Seller Software" 42k views บนช่อง 11.5k subs · มีช่องที่ narrative ตรงเป๊ะ ("I Replaced EVERY Amazon Software Tool with Claude AI")
- **Facebook group**: โปรโมทถูกแบน (ต้องคุยแอดมิน), กลุ่มใหญ่บางกลุ่มต้องมี Helium 10 ก่อนโพสต์
- ช่องที่ช้าแต่ LTV ดีสุด: **agency / course creator / white-label**
- ช่องที่ทบต้น: **free SEO calculator** (aged-inventory surcharge / ต้นทุน dead stock)

---

## 5. 4 เส้นทาง (เลือกได้ ไม่ต้องทำทั้งหมด)

### ทาง A — "5 นาทีแรก" (Activation-first)
ทำ: รองรับ tab-delimited + `.xlsx` · ยุบ 13 tools → 4 · หน้าแรกเป็นร้านตัวอย่าง (ไม่ต้องสมัคร) · output สัญญา "1 หน้า 1 การตัดสินใจ" · upload page + magic link
แรง: ~2 สัปดาห์
ได้: อัตรา "ลองแล้วถึงเลขแรก" จาก ~15% → 40%+
เสีย: ไม่แก้อาการ "ไม่มีคนรู้จักเรา"
หลักฐาน: §1 ทั้งหมด

### ทาง B — "Recovery Receipt" (Value-first)
ทำ: เปลี่ยน positioning เป็นเงินที่ได้คืน · ใบเสร็จรายเดือน · anchor กับคอมมิชชัน 20% · guarantee ("ไม่เจอ $500 คืนเงิน") · เลิกเครดิต → flat $19 + 3,000 orders
แรง: ~1 สัปดาห์ + งาน copy
ได้: ดันเพดานราคา → $39–49 ต่อยอดได้ · ทำให้ $19 รู้สึกเป็น "ค่าธรรมเนียม" ไม่ใช่ "ค่าสมาชิก"
เสีย: ต้องกล้าสัญญา และตัวเลขต้องซื่อสัตย์ 100%
หลักฐาน: §2

### ทาง C — "Compounding" (Retention-first)
ทำ: เก็บ dataset/COGS/history · "what changed since last time" · cron วันที่ 14 แจ้ง dead-stock/tier crossing · tier $49 Portfolio (multi-store + history + export)
แรง: 3–4 สัปดาห์ + ภาระ PII
ได้: ทำให้ยกเลิกไม่ลง · ARPU ขึ้น
เสีย: ช้าสุด และเรายังไม่มีลูกค้าพอให้คุ้มกับงานนี้
หลักฐาน: §3

### ทาง D — "Distribution-first"
ทำ: YouTube affiliate (จ่ายต่อ install) · คุยแอดมิน FB group · free calculator SEO · agency white-label
แรง: ต่อเนื่อง
ได้: แก้คอขวดจริง (ไม่มี誰รู้จัก)
เสีย: ถ้า funnel ยังรั่ว การยิง traffic = เผาเงิน/เวลา
หลักฐาน: §4

---

## 6. คำแนะนำ (ลำดับที่ผมเลือก)

```
สัปดาห์นี้   B (ถูกและเร็ว: copy + ตัวเลข + เลิกเครดิต)
2 สัปดาห์ถัดไป A (แก้ด่านที่ทำให้คนถอย)
หลังจากนั้น   D (ยิงช่องทาง — ตอนนี้ funnel พร้อมรับ)
หลังลูกค้า 10 ราย  C (moat + tier $49)
```

เหตุผล: B แก้ "ความรู้สึกคุ้ม" ด้วยงานเขียน/ตัวเลข ไม่ต้องรอโค้ด · A คือตัวคูณของทุกอย่าง (ถ้า 85% ตกด่านแรก การตลาดทั้งหมดเสียเปล่า) · D ต้องมีที่ให้คนลง · C แพงและไม่มีประโยชน์ถ้ายังไม่มีคนจ่าย

---

## 7. งานด่วน 5 อย่าง (ทำได้ใน 2–3 วัน)

1. รองรับ tab-delimited + auto-detect delimiter (แก้ `parseCsv` ให้รับ `\t` และ `;`) — 2 ชม.
2. เปลี่ยน error เป็น auto-fix ไม่ใช่ "ไปแปลงเอง"
3. ยุบ tools ที่ model เห็น → 4 ตัว (cash_summary / dead_stock_report / reorder_plan / portfolio_digest) ที่เหลือซ่อนหลัง `detail`
4. เปลี่ยน output default = 1 หน้า (12 บรรทัด): เงินจม → 5 SKU → 1 การกระทำ + เงินที่ได้คืน → 1 คำถาม
5. หน้า demo ร้านตัวอย่าง ที่รันเลขจริงได้โดยไม่ต้องสมัคร

---

## 8. สิ่งที่ยังไม่ยืนยัน (ห้ามอ้างเป็นข้อเท็จจริง)

- ทุกตัวเลข traffic ของ directory (เป็นค่าประมาณ) และไม่มีใครเคยเผย conversion install→จ่าย ของ directory ใด ๆ
- ตัวเลข install 11 ของ Linkly = anectode เจ้าเดียว
- ARPA/tier mix ของคู่แข่งทุกเจ้า = ไม่มีข้อมูลสาธารณะ (ตัวเลขที่อ้างกันเป็นของแต่ง)
- "30-day window" ของ Amazon All Orders = ยังไม่ยืนยัน (help page ติด login)
- หลักฐาน guarantee lift (+4.39% ถึง +30.33%) มาจาก DTC ecommerce ไม่ใช่ SaaS
- "sellers lose 1–3% of revenue to FBA errors" = ไม่มีที่มา (8 เจ้าอ้างซ้ำ) → **ห้ามใช้**
- ยังไม่มีข้อมูลสาธารณะว่า "paid MCP" churn เป็นเท่าไร หรือ "works inside Claude" ขายแพงกว่าได้จริงไหม
