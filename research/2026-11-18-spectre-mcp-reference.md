---
created: 2026-11-18
tags: [stockcash, research, reference, mcp, pricing, positioning, comparison]
status: growing
source: direct page reads of https://www.spectremcp.site (home, pricing, docs x5, about, use-cases) on 2026-11-18
---

# Spectre MCP — reference analysis (คู่เทียบที่ใกล้เราที่สุด)

Spectre = hosted MCP server ขาย "LinkedIn context for AI agents" — ขายคนเดียว (solo), แผนเดียว, MCP แนวตั้งเดียว
ใกล้เคียง stockcash ที่สุดในเชิงโมเดลธุรกิจ: **ไม่มี dashboard-first UI · สินค้าคือ tool output ในแชท · จ่ายรายเดือน · ติดตั้งด้วย URL**

> ⚠️ ข้อจำกัดของเอกสารนี้: เราไม่รู้รายได้ traffic หรือ conversion ของ Spectre เลย
> ใช้เป็น **แบบอย่างการออกแบบ** เท่านั้น ห้ามใช้เป็นหลักฐานความสำเร็จ

---

## 1. Anatomy ของเว็บ (สิ่งที่เขาทำ)

### Homepage ลำดับ 6 บล็อก

| # | บล็อก | รายละเอียด |
|---|---|---|
| 1 | Hero | ป้าย `LIVE→` · ประโยคเดียว + "on request" · กล่อง URL + ปุ่ม copy (⌘) · แถว "Works with" 8 โลโก้ (Claude, ChatGPT, Cursor, Windsurf, Gemini, Copilot, n8n, Make) |
| 2 | Demo = งานที่เสร็จแล้ว | prompt → `4 TOOLS USED` + สถานะย่อยแต่ละ tool → ย่อหน้าสรุปที่มีตัวเลขจริง → ตาราง 3 แถว + `+44 more` → **`Download Excel (.xlsx) — 47 rows, 12 columns`** → ช่อง "Ask Spectre about..." |
| 3 | 6 บล็อกประโยชน์ | Research with context · One connection many agents · From a name to the full picture · Built for real workflows · Clear controlled access · Answers that lead somewhere |
| 4 | "Connect in 30 seconds." | 4 ขั้น numbered (Settings → Connectors → paste URL → authorize) + `Other methods: Desktop / Code / Cursor` |
| 5 | วิดีโอ | "See the setup in action" |
| 6 | "11 tools. One server. No cookies, no login, no ban risk." | prompt ตัวอย่าง → walkthrough `01 Job lookup → 02 Company lookup → 03 Person search → 04 Profile pull` → capability แบ่ง 3 หมวด โชว์ชื่อ tool ทั้งหมด |

### Docs — sidebar 5 หมวด หน้าเล็กตอบ 1 คำถาม
`Getting started (Intro, Quickstart)` · `Authentication (Auth, Client setup)` · `Tools (People, Companies, Jobs)` · `Account (Credits & billing)` · `Resources (FAQ, Support)`

### Pricing — แผนเดียว + 3 ประโยคที่ขายได้
- *"Founding price — $21/month. **Locked in for life as an early subscriber**"*
- *"**Built and run by a solo developer, not a team. I read every message.**"*
- 500 credits/เดือน · top-up 500/$15 ไม่หมดอายุ · trial 50 credits **ไม่ต้องใส่บัตร**

### Auth
- OAuth (Claude web/mobile) ผ่าน **Stytch Connected Apps** — ไม่ได้เขียนเอง
- API key `sk_live_` + 32 ตัว · เก็บแค่ SHA-256 · โชว์ครั้งเดียว · 1 active key
- `Authorization: Bearer` เป็นหลัก + `?key=` เป็น "bridge" สำหรับ client ที่ไม่รับ header
- ประกาศชัดว่าทั้ง 2 ทางได้ tools ชุดเดียวกัน ไม่มี scoping ต่างกัน

### กฎคิดเงินที่ออกแบบดี
> *"คิดเฉพาะ call ที่สำเร็จ · error/ว่างไม่คิด · search เก็บตาม record แต่มีเพดานต่อ call · call ที่พังฟรี"*

### Use cases page
3 การ์ด หัวข้อเป็นชื่อ tool → `get_person_profile` = "Research a prospect before outreach"
(สอน SEO + สอน model ไปในตัว)

---

## 2. สิ่งที่ควรก๊อป (เรียงตามผลตอบแทน)

| # | สิ่งที่ก๊อป | หมายเหตุสำหรับเรา |
|---|---|---|
| 1 | **"Founding price — locked in for life"** | แก้ปัญหา "$19 ไม่จำกัดทำให้ขึ้นราคายาก" ได้ตรง ๆ — ล็อกรุ่นแรก ขึ้นเฉพาะลูกค้าใหม่ |
| 2 | **"Built and run by a solo developer. I read every message."** | trust signal ต้นทุนศูนย์ ทรงพลังกับ SMB |
| 3 | **Demo จบด้วย artifact ดาวน์โหลดได้** | ของเรา: "Download the markdown ladder (CSV) — 6 SKUs · 4 steps · $7,200 recovered" |
| 4 | **"Connect in 30 seconds" + 4 ขั้น + Other methods** | ลดความกลัวการติดตั้ง |
| 5 | **Walkthrough 4 ขั้นพร้อม prompt ตัวอย่าง** | สอนทั้งคนและ model ว่าลำดับการใช้เป็นอย่างไร |
| 6 | **โชว์ tool ทั้งหมดแบบแบ่งหมวดบนเว็บ** | ซ่อนจาก model แต่ไม่ต้องซ่อนจากคนซื้อ |
| 7 | **Docs แยกหน้าเป็น sidebar** ตอบ 1 คำถาม/หน้า + FAQ + Support | ลด support load ซึ่งสำคัญมากเพราะเราจะหยุดแตะระบบ |
| 8 | **`?key=` bridge ใน gateway** | client ที่ไม่รับ custom header ใช้ได้ (เราไม่มีวันนี้) |
| 9 | **หน้า Use cases** 5 การ์ด หัวข้อเป็นชื่อ tool | SEO + สอน tool selection |
| 10 | **ถ้อยคำความยุติธรรม: "ไฟล์ที่พังไม่นับเป็น 1 ครั้ง"** | ลดความรู้สึกถูกเอาเปรียบ |
| 11 | **หลักคิด: เปลี่ยนข้อจำกัดเป็นจุดขาย** | เขา: "No cookies, no login, no ban risk" · เรา: **"No Seller Central password. No OAuth. No standing access."** |

---

## 3. สิ่งที่ไม่ควรทำตาม

| สิ่งที่ Spectre ทำ | ทำไมเราไม่ควรทำ |
|---|---|
| Credits + per-call + per-record metering | ต้นทุนต่อ call ของเขาสูงจริง (infra ดึง LinkedIn) — ของเราเป็น deterministic compute ต้นทุนเกือบศูนย์ → metering มีไว้กันต้นทุน ไม่ใช่กันกำไร |
| ไม่มี free tier (trial 50 credits only) | เราต้องการลิ่มให้คนลองกับข้อมูลตัวเอง — marginal cost ≈ 0 |
| 11 tools แคบ ๆ ที่ต้องเรียก 4 ครั้งต่อ 1 คำถาม | latency + context หลายรอบ · ของเราควรเป็น **composite** (1 call = 1 คำตัดสิน) |
| ขาย "ท่อข้อมูล" | เขาคืนโปรไฟล์ ดิบ ๆ — ของเราขาย "ลด 20% หรือ 30% ถึงจะไม่ขาดทุน" |
| พึ่ง scraping แพลตฟอร์มคนอื่น | LinkedIn เปลี่ยน = สินค้าตายคืนเดียว · ของเราพึ่งไฟล์ของลูกค้าเอง = ความเสี่ยง third-party เป็นศูนย์ |
| "locked for life" แบบไม่จำกัดจำนวน | เพดานรายได้ต่อคนถาวร · ทางแก้: ล็อกเฉพาะรุ่นแรก และ/หรือ "locked while subscribed" |
| วิดีโอ + โลโก้ "Works with" ที่ยังไม่ทดสอบจริง | ห้ามใส่โลโก้ host ที่ยังไม่ได้ทดสอบด้วยตัวเอง |

---

## 4. ข้อเสียของ Spectre + วิธีแก้ที่เราจะใช้

| # | ข้อเสีย | ผลต่อธุรกิจเขา | วิธีแก้ของเรา |
|---|---|---|---|
| 1 | **ไม่มี free tier** | ทุกคนต้องจ่ายก่อนลอง → ต้องพึ่ง paid acquisition หนัก | Free 5 analyses เต็ม/เดือน ตลอดชีพ |
| 2 | **Metering ทำให้ผู้ใช้ชั่งใจก่อนทุก call** | ใช้งานน้อยลง → คุณค่าน้อยลง → churn | $19 ไม่จำกัด · คงถ้อยคำยุติธรรมไว้ |
| 3 | **1 คำถาม = 4 tool calls** | ช้า แพง context เสี่ยงเลือกผิดกลางทาง | tool แบบ composite: `cash_summary` ตอบจบใน 1 call |
| 4 | **ขาย data ไม่ขาย decision** | ลูกค้ายังต้องคิดเอง → รู้สึกเป็น "ของเล่น" | Recovery Receipt: เงินจม → ทำอะไร → ได้คืนเท่าไร |
| 5 | **พึ่ง LinkedIn scraping** | ความเสี่ยง ToS/ban/upstream แตก · ข่าวร้ายครั้งเดียวจบ | ขาย "ไม่แตะบัญชีคุณ" เป็นจุดขายหลัก |
| 6 | **ไม่มี moat** — ใครมี infra เดียวกันก็ก๊อปได้ | ต้องแข่งราคา | history + COGS ที่ลูกค้าสร้างใหม่ไม่ได้ (Amazon report หมดอายุ ~30 วัน) |
| 7 | **OAuth ผ่าน Stytch** = dependency + ต้นทุนต่อ MAU | margin ถูกกัดเมื่อสเกล | ใช้ API key (Request headers) เป็นหลัก — ไม่มี third-party auth ในเส้นทางจ่ายเงิน |
| 8 | **เอกสารขัดกันเอง: docs บอก "9 tools" แต่ homepage บอก "11 tools"** | สับสน ไม่น่าเชื่อถือ | ใช้ตัวเลขเดียวจาก single source of truth (นับจาก `tools.ts`) |
| 9 | **ไม่มี anchor ราคา** — แผนเดียว $21 ไม่มีอะไรเทียบ | คนอ่านไม่รู้ว่าคุ้มไหม | anchor กับคอมมิชชัน 20–25% (GETIDA) + ค่า VA |
| 10 | **ไม่มี guarantee อะไรเลย** | ความเสี่ยงทั้งหมดอยู่ที่ผู้ซื้อ | รับประกันคุณภาพแบบนุ่ม (ตัวเลขตรวจย้อนได้ถึงแถวต้นทาง) |
| 11 | **Demo เป็นภาพนิ่ง ไม่ใช่การเรียกจริง** | "demo ≠ ของจริง" → ผิดหวังตอนใช้ | demo ที่รันด้วย formatter ตัวเดียวกับ production + ปุ่มลองร้านตัวอย่างจริง |

---

## 5. บทเรียนเชิงกลยุทธ์ 3 ข้อ

1. **metering ไม่ตาย — metering ที่ "อ่านไม่ออก" ต่างหากที่ตาย**
   Spectre ใช้เครดิตและนำเสนอได้ดูดี เพราะบอกอัตราต่อ call, เพดานต่อ call, และ "พังฟรี"
   → เราเลือกไม่จำกัดได้ แต่ต้องคงความโปร่งใสแบบเดียวกัน

2. **Spectre พิสูจน์ว่าตลาด "MCP แนวตั้ง ขายคนเดียว แผนเดียว" มีจริง**
   ราคา $21 ใกล้ $19 ของเรา และ structure เว็บซ้ำได้แทบทั้งหมด → ความเสี่ยงของเราไม่ใช่ "ไม่มีตลาด" แต่คือ "เข้าถึงตลาดไม่ได้"

3. **จุดที่เราเหนือกว่าเขาชัดที่สุดคือ "ไม่พึ่งข้อมูลคนอื่น"**
   เขาขายข้อมูลที่แพลตฟอร์มคนอื่นเป็นเจ้าของ (เสี่ยง) — เราขายคำตัดสินจากไฟล์ที่ลูกค้าเป็นเจ้าของเอง (ปลอดภัย)
   → ต้องขึ้นเป็น headline ไม่ใช่ footnote
