# DEPLOY — stockcash-mcp (Railway Free)

คู่มือติดตั้งจริงตั้งแต่ศูนย์ ทำตามลำดับ ใช้เวลาประมาณ 60–90 นาที
ยังไม่ต้องมีโดเมนก็ทดสอบได้ก่อน (ใช้ URL ฟรีของ Railway / Cloudflare)

```
GitHub ──► Railway (MCP backend + /data volume)
Cloudflare Pages (เว็บ)   Cloudflare Workers (gateway + billing)
Supabase (auth + DB)      Stripe (payments)
```

---

## 0. เตรียมของ

- [ ] Node 20+ และ git ในเครื่อง
- [ ] บัญชี GitHub
- [ ] บัญชี Railway (สมัครด้วย GitHub)
- [ ] บัญชี Supabase
- [ ] บัญชี Stripe (เริ่ม test mode)
- [ ] บัญชี Cloudflare
- [ ] (ภายหลัง) โดเมน 1 อัน

ตรวจว่าโปรเจก build ผ่าน:

```bash
cd stockcash-mcp
npm ci
npm run typecheck && npm test
```

---

## 1. Push โปรเจกขึ้น GitHub

```bash
cd stockcash-mcp
git init
git add .
git commit -m "stockcash-mcp"
git branch -M main
# สร้าง repo เปล่าชื่อ stockcash-mcp บน GitHub ก่อน แล้ว:
git remote add origin https://github.com/<USER>/stockcash-mcp.git
git push -u origin main
```

หมายเหตุ: `dist/`, `node_modules/`, `keys/` ถูก ignore อยู่แล้ว — ถูกต้อง
Railway จะ build เองใน Docker

---

## 2. Railway — MCP backend

1. Railway → **New Project → Deploy from GitHub repo** → เลือก repo
2. ถ้า repo เป็น monorepo: Service → Settings → **Root Directory** = `stockcash-mcp`
3. รอ build ครั้งแรก (ใช้ `Dockerfile`)
4. Service → **Settings → Volumes → Add Volume**
   - Mount path: **`/data`**
5. Service → **Variables** เพิ่ม:
   ```
   MCP_INTERNAL_TOKEN=<สุ่ม 32 ตัว เช่น openssl rand -hex 32>
   STOCKCASH_HOME=/data
   MCP_TRANSPORT=http
   ```
   ไม่ต้องใส่ `PORT` (Railway ใส่ให้)
6. **Settings → Networking → Generate Domain**
7. เปิด `https://<domain>/health` ต้องเห็น `"status":"ok"`

เก็บบันทึก:
- `RAILWAY_URL = https://<domain>/mcp`
- `MCP_INTERNAL_TOKEN = ...`

ข้อจำกัด Free: RAM 0.5 GB, volume 0.5 GB, 1 replica, เครดิต $1/เดือน
อย่าตั้ง replica มากกว่า 1 (volume ใช้หลาย replica ไม่ได้)

---

## 3. Supabase — บัญชี + เครดิต

1. สร้าง project ใหม่ (region ใกล้ผู้ใช้ เช่น Singapore)
2. เปิด **SQL Editor** → วางทั้งไฟล์ `site/supabase/schema.sql` → Run
3. **Authentication → Providers → Email** เปิดไว้
   - ช่วงทดสอบแนะนำปิด “Confirm email” เพื่อสมัครแล้วเข้าได้ทันที
   - ถ้าเปิด confirm: ผู้ใช้ต้องกดลิงก์ในอีเมลก่อน
4. **Project Settings → API** เก็บ:
   - `Project URL` → `SUPABASE_URL`
   - `anon public` → `SUPABASE_ANON_KEY` (ใส่ในเว็บได้)
   - `service_role` → `SUPABASE_SERVICE_KEY` (**ห้ามใส่เว็บ** ใช้กับ worker เท่านั้น)

---

## 4. Stripe — ราคาและสินค้า

1. ใช้ **Test mode** ก่อน
2. Products → Add product: `stockcash Pro`
   - Price 1: **$19 / month** (recurring)
   - Price 2: **$190 / year** (recurring)
3. คัดลอก price id ทั้งสอง (`price_...`)
4. (ทางเลือก) Credit packs: 3 one-time prices $5/$19/$59
5. Developers → API keys → เก็บ `Secret key` (`sk_test_...`)

`STRIPE_PRICE_IDS` = `price_monthly,price_annual` (เรียง monthly ก่อน)

---

## 5. Cloudflare — KV + Workers

ติดตั้ง wrangler:

```bash
npm i -g wrangler
wrangler login
```

### 5.1 Billing / license worker

```bash
cd site

# สร้าง KV สำหรับ license/OAuth
wrangler kv namespace create LICENSES
# คัดลอก id ไปใส่ site/wrangler.license.toml ช่อง id

wrangler deploy --config wrangler.license.toml

wrangler secret put LICENSE_PRIVATE_KEY --config wrangler.license.toml
#   วางเนื้อหาไฟล์ keys/license-private.pem ทั้งก้อน
wrangler secret put STRIPE_SECRET_KEY --config wrangler.license.toml
wrangler secret put STRIPE_WEBHOOK_SECRET --config wrangler.license.toml
#   ยังไม่มีก็ข้ามไปก่อน แล้วกลับมาตอนข้อ 7
wrangler secret put STRIPE_PRICE_IDS --config wrangler.license.toml
wrangler secret put SUPABASE_URL --config wrangler.license.toml
wrangler secret put SUPABASE_SERVICE_KEY --config wrangler.license.toml
wrangler secret put RESEND_API_KEY --config wrangler.license.toml
#   optional: อีเมลส่ง key
# SITE_ORIGIN ไม่ต้องใช้ secret: แก้ใน site/wrangler.license.toml
#   [vars] SITE_ORIGIN = "https://stockcash.pages.dev"
#   แล้ว deploy ซ้ำ
```

เก็บ `API_WORKER_URL` = URL ที่ wrangler แสดง เช่น
`https://stockcash-license.<your-subdomain>.workers.dev`

### 5.2 Gateway

```bash
wrangler kv namespace create LIMITS
# ใส่ id ใน site/wrangler.gateway.toml

wrangler deploy --config wrangler.gateway.toml

wrangler secret put SUPABASE_URL --config wrangler.gateway.toml
wrangler secret put SUPABASE_SERVICE_KEY --config wrangler.gateway.toml
wrangler secret put SUPABASE_ANON_KEY --config wrangler.gateway.toml
wrangler secret put MCP_BACKEND_URL --config wrangler.gateway.toml
#   = https://<railway-domain>/mcp
wrangler secret put MCP_INTERNAL_TOKEN --config wrangler.gateway.toml
#   ตัวเดียวกับ Railway
```

แก้ `SITE_ORIGIN` ใน `site/wrangler.gateway.toml` ให้เป็น URL เว็บ
แล้ว deploy ซ้ำ

เก็บ `MCP_GATEWAY_URL` = `https://<worker>.workers.dev/mcp`

---

## 6. เว็บ (Cloudflare Pages)

1. แก้ `site/config.js`:
   ```js
   window.STOCKCASH_CONFIG = {
     SUPABASE_URL: "https://xxxx.supabase.co",
     SUPABASE_ANON_KEY: "eyJ...",
     WORKER_URL: "https://stockcash-license.<...>.workers.dev",
     MCP_URL: "https://stockcash-mcp-gateway.<...>.workers.dev/mcp",
   };
   ```
2. Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**
3. เลือก repo
   - Build command: **ว่าง**
   - Build output directory: **`site`**
4. Deploy → จะได้ `https://<project>.pages.dev`

---

## 7. Stripe webhook

1. Stripe → Developers → **Webhooks → Add endpoint**
   `https://<license-worker-url>/webhook`
2. Events:
   - `checkout.session.completed`
   - `invoice.paid`
   - `customer.subscription.deleted`
   - `invoice.payment_failed`
3. คัดลอก **Signing secret** (`whsec_...`) ไปใส่:
   ```bash
   wrangler secret put STRIPE_WEBHOOK_SECRET --config wrangler.license.toml
   ```
4. ทดสอบด้วยบัตร `4242 4242 4242 4242`, วันในอนาคต, CVC อะไรก็ได้

---

## 8. ทดสอบทั้งระบบ

1. เปิดเว็บ → Sign up → Dashboard
2. ต้องเห็น **API key** + **MCP URL**
3. ติดตั้งใน Claude Code:
   ```bash
   claude mcp add --transport http stockcash <MCP_GATEWAY_URL> \
     --header "Authorization: Bearer <API_KEY>"
   ```
4. เรียก `demo_report` → ต้องได้รายงาน
5. กด Upgrade → จ่ายบัตรทดสอบ → กลับ dashboard ต้องเป็น Pro + credits 1,000
6. เรียก `portfolio_digest` → ต้องผ่าน (Free จะโดนบล็อก)
7. ตรวจ `license {}` → ต้องเห็น hosted plan

---

## 9. (ภายหลัง) ผูกโดเมน

1. ซื้อโดเมนที่ Cloudflare Registrar
2. Pages → Custom domain → `yourdomain.com`
3. Worker gateway → Settings → Domains & Routes → `mcp.yourdomain.com`
4. Worker license → `api.yourdomain.com`
5. แก้ค่าเหล่านี้เป็นโดเมนจริงแล้ว deploy ซ้ำ:
   - `site/config.js` (`WORKER_URL`, `MCP_URL`)
   - `wrangler.gateway.toml` `SITE_ORIGIN`
   - `wrangler.license.toml` `SITE_ORIGIN`
   - Stripe webhook → `https://api.yourdomain.com/webhook`
6. อัปเดต `STOCKCASH_LICENSE`/`SITE_ORIGIN` secrets ถ้าเปลี่ยน

---

## ปัญหาที่เจอบ่อย

| อาการ | สาเหตุ/แก้ |
| --- | --- |
| Railway `/health` ไม่ขึ้น | ยัง build ไม่เสร็จ หรือ service ไม่ได้ listen `$PORT` (ดีไฟล์ Dockerfile ใช้ `$PORT` แล้ว) |
| 401 จาก gateway | API key ผิด/ถูก rotate หรือลืม `Authorization: Bearer` |
| 402 not enough credits | Free 20 เครดิตหมด หรือ Pro ยังไม่ sync — ดู dashboard |
| 403/บล็อก portfolio | Free plan ไม่มี feature นี้ |
| webhook ไม่ทำงาน | Secret ผิด, URL ผิด, หรือยังไม่ redeploy; ดู Stripe → Webhooks → attempts |
| ปุ่ม Upgrade เงียบ | ยังไม่ตั้ง `WORKER_URL` ใน `site/config.js` หรือ `STRIPE_SECRET_KEY` ใน worker |
| snapshot หายหลัง deploy | ไม่ได้ mount volume ที่ `/data` หรือ `STOCKCASH_HOME` ไม่ใช่ `/data` |
| OAuth Claude web ไม่ผ่าน | ตรวจ `SUPABASE_ANON_KEY` ใน gateway + redirect URL ของ client |

---

## ความปลอดภัย

- `service_role`, `STRIPE_SECRET_KEY`, `LICENSE_PRIVATE_KEY` เก็บใน Worker secret เท่านั้น
- อย่า commit `keys/`
- Backup: คัดลอก `keys/license-private.pem` เก็บที่ปลอดภัย, เปิด Supabase backup
- เริ่มด้วย Stripe **test mode** เสมอ
