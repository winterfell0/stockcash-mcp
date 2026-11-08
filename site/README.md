# stockcash site

Static marketing site, docs and an account preview. No build step, no framework,
no tracking.

```
index.html         landing: hero, why, tools, setup, one plan, FAQ
pricing.html       Free vs Pro, credits, top-ups, billing FAQ
docs.html          hosted + local install, license, credits, CSV, math, privacy
signup.html        create account (Supabase email + password, magic link)
oauth.html         OAuth consent screen for hosted clients
terms/privacy/refunds.html  legal pages
login.html         sign in
dashboard.html     plan, credits, API key, hosted endpoint, usage
account.html       static design preview (unlinked)
styles.css         minimal dark theme
assets/logo-mark.svg  logo mark (nav, footer, favicon, page headers)
app.js             nav, billing toggle, copy, preview
auth.js            Supabase client + shared helpers
dashboard.js       session guard, profile, key rotation, checkout
config.js          Supabase URL/anon key, worker URL, MCP URL
license-worker.js  Cloudflare Worker: Stripe webhook -> license key + profile
mcp-gateway.js     Cloudflare Worker: API key auth + hosted credits -> MCP
supabase/schema.sql  profiles, api_keys, usage, RPCs, RLS
wrangler.*.toml    deploy configs for both workers
```

## Preview locally

```bash
npm run site
# http://localhost:4173
```

## Deploy

```bash
wrangler pages deploy site --project-name stockcash
```

Any static host works (GitHub Pages, Netlify, S3). No external fonts, cookies or
analytics. The auth pages load Supabase JS from esm.sh; the rest is local.

## Domain: do I need to buy one?

Yes, one registration (about $10–15/year). Subdomains are free:

```
yourdomain.com          -> Cloudflare Pages (this site)
mcp.yourdomain.com      -> gateway worker (the URL customers install)
api.yourdomain.com      -> Stripe/license worker
```

Without a purchase you can ship on `*.pages.dev` / `*.workers.dev` — same code,
uglier URL. HTTPS is automatic on Cloudflare.

## Accounts (Supabase)

1. Create a Supabase project.
2. SQL editor → run `supabase/schema.sql`.
3. Authentication → Providers → Email: enable. For a frictionless demo, turn
   off “Confirm email”; otherwise keep it on and the signup page tells the user
   to confirm.
4. Project Settings → API: copy the **URL** and **anon key** into
   `site/config.js`. Never put the service key there.
5. Set `WORKER_URL` (api.yourdomain.com) and `MCP_URL`
   (mcp.yourdomain.com/mcp).

Sign up creates a `profiles` row through a trigger. The dashboard calls
`ensure_api_key()`; RLS only lets a user read their own profile, key and usage.

## Hosted MCP (one URL install)

The customer only sees `https://mcp.yourdomain.com/mcp` plus an API key.

1. Deploy the MCP backend on **Railway Free** (chosen host):

   ```bash
   # push the repo to GitHub, then:
   # railway.com -> New Project -> Deploy from GitHub repo
   ```

   - Railway builds `Dockerfile` automatically (multi-stage; no local dist).
   - **Service -> Settings -> Volumes** -> mount at `/data` (Free: 0.5 GB).
   - **Variables**:
     ```
     MCP_INTERNAL_TOKEN=<random 32+ chars>
     STOCKCASH_HOME=/data
     MCP_TRANSPORT=http
     ```
     `PORT` is injected by Railway; the Dockerfile healthcheck follows it.
   - **Settings -> Networking -> Generate Domain** → e.g.
     `stockcash-mcp-production.up.railway.app`.
   - Free plan: `$0` base + `$1` monthly credit, 0.5 GB RAM / 0.5 GB volume,
     1 replica. An idle Node process usually fits inside the credit; if it
     exceeds, Railway bills the difference.

   The backend listens on `POST /mcp` and rejects anything without the internal
   token, so the public can only reach it through the gateway.

   Fly.io is a drop-in alternative (`fly.toml` + `fly volumes create
   stockcash_data --size 1`), about $2.3/month.

2. Deploy the gateway worker:

   ```bash
   cd site
   wrangler deploy --config wrangler.gateway.toml
   wrangler secret put SUPABASE_URL --config wrangler.gateway.toml
   wrangler secret put SUPABASE_SERVICE_KEY --config wrangler.gateway.toml
   wrangler secret put MCP_BACKEND_URL --config wrangler.gateway.toml   # https://<railway-domain>/mcp
   wrangler secret put MCP_INTERNAL_TOKEN --config wrangler.gateway.toml
   wrangler secret put SUPABASE_ANON_KEY --config wrangler.gateway.toml  # OAuth consent
   ```

3. Add the custom domain `mcp.yourdomain.com` to the worker (Cloudflare route
   or Workers → Custom Domains). DNS is automatic when the domain is on
   Cloudflare.

The gateway authenticates `Authorization: Bearer sc_live_...`, resolves the
account, forwards per-user plan headers, charges the tool’s credit cost in
Supabase, and refunds when the tool returns an error or the backend fails.
Methods other than `tools/call` are free. State is stored under
`/data/users/<uuid>` so accounts never share profiles or snapshots; keep one
replica + one volume (Railway Free allows exactly 1). Rate limit: 120 requests/minute per key+IP, 1 MB body.

Claude web/mobile use OAuth 2.1: the gateway exposes discovery metadata,
dynamic client registration, `/authorize` (redirects to `oauth.html`), consent,
and `/token` with PKCE S256. CLI clients keep using the API key header.

## Payments: Stripe

Stripe **can** be used, and this repo is wired for it. What Stripe does and does
not do matters:

| | Stripe | Merchant of record (Paddle / Lemon Squeezy / Polar) |
| --- | --- | --- |
| Card payments, subscriptions, invoices | ✓ | ✓ |
| Sells/collects tax | Stripe Tax calculates and collects | They are the seller of record and remit tax |
| Who remits VAT/sales tax | **You** | Them |
| Fees | ~2.9% + 30¢ | Higher, includes tax handling |
| License keys | Not provided; we sign ours | Sometimes provided, still ours here |

So: use Stripe Checkout + Billing + Stripe Tax, and keep the license signing in
`license-worker.js`. If you would rather never touch tax registration, swap the
webhook parser to a merchant of record — the license format does not change.

### Wire Stripe in 7 steps

1. Create a Stripe product **stockcash Pro** with two recurring prices:
   $19/month and $190/year. (Optional: three one-off prices for credit packs.)
2. Deploy the worker:

   ```bash
   npm i -g wrangler
   wrangler kv namespace create LICENSES
   # add the binding + id to wrangler.toml
   wrangler secret put LICENSE_PRIVATE_KEY     # PKCS#8 PEM from keys/
   wrangler secret put STRIPE_WEBHOOK_SECRET   # whsec_...
   wrangler secret put STRIPE_PRICE_IDS        # monthly price,annual price
   wrangler secret put STRIPE_SECRET_KEY      # sk_live_... (for /checkout)
   wrangler secret put SITE_ORIGIN             # https://your-site
   wrangler secret put SUPABASE_URL
   wrangler secret put SUPABASE_SERVICE_KEY
   wrangler secret put RESEND_API_KEY          # optional email
   # optional credit packs:
   wrangler secret put STRIPE_TOPUP_PRICE_100
   wrangler secret put STRIPE_TOPUP_PRICE_500
   wrangler secret put STRIPE_TOPUP_PRICE_2000
   wrangler deploy
   ```

3. Stripe Dashboard → Developers → Webhooks → add
   `https://<worker>/webhook` with events:
   `checkout.session.completed`, `invoice.paid`,
   `customer.subscription.deleted`, `invoice.payment_failed`.
4. Copy the endpoint signing secret into `STRIPE_WEBHOOK_SECRET`.
5. Set the price ids (`STRIPE_PRICE_IDS`, comma-separated monthly/annual) so a
   random invoice cannot mint a license.
6. Point the “Get Pro” button at either:
   - a Stripe **Payment Link** (no code), or
   - `POST https://<worker>/checkout` with `{"interval":"month"}` — the worker
     creates the Checkout Session for you. Add `{"pack":"500"}` for a top-up.
   In this preview the button links to `account.html#checkout` instead.
7. Credit packs are handled by `/checkout` (`pack`), which stamps
   `metadata.credits`; the worker adds them to the current license period.
   The billing portal is `POST /portal {customer}`.

### What happens after payment

```
Stripe invoice.paid
  -> POST /webhook (Stripe-Signature)
  -> worker verifies HMAC + timestamp
  -> worker signs Ed25519 key {plan, credits, periodEnd}
  -> emails the key (Resend) and stores it in KV
  -> customer runs: license {"action":"activate","key":"sc_..."}
  -> MCP verifies offline and meters credits locally
```

Cancellation issues nothing: the last key expires at its printed period end
(monthly ~31 days, annual 365 days), then the server falls back to Free.

## Supabase (optional)

You do not need Supabase to sell. KV is enough for issuing keys. Use Supabase
when you want a real customer portal or reporting:

```sql
create table licenses (
  sub text primary key,
  email text,
  plan text not null,
  credits int not null,
  period_start timestamptz not null,
  period_end timestamptz not null,
  stripe_customer_id text,
  updated_at timestamptz not null default now()
);
-- RLS on. The worker uses the service role key; the portal reads by session.
```

Set `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` on the worker (optional code path
already exists in `saveToSupabase`). Keep the service key server-side only.
Auth for the portal can be Supabase magic links, or skip accounts entirely and
use the emailed key.

## Issue a key by hand (testing / support)

```bash
npm run license:issue -- --sub sub_test --email buyer@example.com --plan pro --days 31
```

The private key is read from `STOCKCASH_PRIVATE_KEY` or
`keys/license-private.pem`. **Never commit or ship the private key.**

## What is intentionally mocked

- Checkout, the billing portal and invoices are previews. They do not charge.
- The account page uses sample data; there is no login by design.
- `GET /license` should sit behind a real session before public exposure.
- Prices and limits must match `src/license.ts` (`PLANS`) — that file is the
  source of truth enforced by the server.
