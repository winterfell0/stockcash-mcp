/**
 * stockcash license worker (Cloudflare Workers) — Stripe edition.
 *
 * Stripe Checkout / Billing  ->  signed webhook  ->  verify  ->  sign a license
 *                            ->  email it + store it for the portal.
 *
 * The MCP server never calls this worker. It only verifies the Ed25519
 * signature offline with the public key baked into the build.
 *
 * Deploy:
 *   npm i -g wrangler
 *   wrangler kv namespace create LICENSES
 *   # put the id in wrangler.toml:
 *   # [[kv_namespaces]]
 *   # binding = "LICENSES"
 *   # id = "<id>"
 *   wrangler secret put LICENSE_PRIVATE_KEY      # PKCS#8 PEM from keys/
 *   wrangler secret put STRIPE_WEBHOOK_SECRET    # whsec_... (dashboard endpoint)
 *   wrangler secret put STRIPE_PRICE_IDS         # comma-separated monthly,annual price ids
 *   wrangler secret put RESEND_API_KEY           # optional email
 *   wrangler secret put FROM_EMAIL               # "stockcash <keys@yourdomain>"
 *   # optional: SUPABASE_URL + SUPABASE_SERVICE_KEY for a portal database
 *   wrangler deploy
 *
 * Stripe dashboard -> Developers -> Webhooks -> add endpoint:
 *   https://<worker>/webhook
 *   events: checkout.session.completed, invoice.paid,
 *           customer.subscription.deleted, invoice.payment_failed
 *
 * Notes:
 * - Stripe is a payment processor, not a merchant of record. Enable Stripe Tax
 *   (or register for tax yourself). If you want tax handled end to end, use a
 *   merchant of record instead (Paddle / Lemon Squeezy / Polar) and swap only
 *   the webhook parser below.
 * - The license key is ours, not Stripe's. Stripe never sees it.
 */

const DAY = 86_400_000;
/** Safety cap: a key never runs longer than the plan interval (annual is 365d). */
const MAX_DAYS = 400;
const PLAN = { id: "pro", credits: 0 };
const FREE_ANALYSES = 5;
const TOPUPS = {
  "100": 100,
  "500": 500,
  "2000": 2000,
};

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

function b64url(bytes) {
  const view = new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < view.length; i += 1) binary += String.fromCharCode(view[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToBytes(pem) {
  const body = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function signLicense(payload, env) {
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToBytes(env.LICENSE_PRIVATE_KEY),
    { name: "Ed25519" },
    false,
    ["sign"],
  );
  const body = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign(
    { name: "Ed25519" },
    key,
    new TextEncoder().encode(body),
  );
  return `sc_${body}.${b64url(signature)}`;
}

function hexToBytes(hex) {
  const clean = hex.trim();
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** Stripe sends `t=<unix>,v1=<hex>[,v1=...]`. */
async function verifyStripeSignature(rawBody, header, secret, toleranceSeconds = 300) {
  if (!header || !secret) return false;
  const parts = header.split(",").map((part) => part.trim());
  const timestamp = parts.find((part) => part.startsWith("t="))?.slice(2);
  const signatures = parts.filter((part) => part.startsWith("v1=")).map((part) => part.slice(3));
  if (!timestamp || signatures.length === 0) return false;

  const age = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (!Number.isFinite(age) || age > toleranceSeconds) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${rawBody}`)),
  );

  return signatures.some((signature) => {
    try {
      return constantTimeEqual(expected, hexToBytes(signature));
    } catch {
      return false;
    }
  });
}

function capPeriodEnd(epochSeconds, now) {
  const renewal = Number(epochSeconds) * 1000;
  const cap = now + MAX_DAYS * DAY;
  return new Date(Number.isFinite(renewal) && renewal > 0 ? Math.min(renewal, cap) : cap).toISOString();
}

function invoiceSubscription(invoice) {
  return (
    invoice.subscription ||
    invoice.parent?.subscription_details?.subscription ||
    invoice.lines?.data?.[0]?.parent?.subscription_item_details?.subscription ||
    invoice.lines?.data?.[0]?.subscription ||
    null
  );
}

function invoiceEmail(invoice) {
  return (invoice.customer_email || invoice.customer_details?.email || "").toLowerCase();
}

function invoicePriceIds(invoice) {
  // Stripe 2026 flexible-billing API moved the price id:
  //   old: line.price.id (expanded object)
  //   old: line.price = "price_..." (string id, unexpanded)
  //   new: line.pricing.price_details.price (subscription lines)
  //   new: line.pricing.price (some shapes)
  return (invoice.lines?.data || [])
    .map((line) => {
      if (typeof line.price === "string") return line.price;
      if (line.price?.id) return line.price.id;
      if (line.pricing?.price_details?.price) return line.pricing.price_details.price;
      if (typeof line.pricing?.price === "string") return line.pricing.price;
      return null;
    })
    .filter(Boolean);
}

function planPriceIds(env) {
  return String(env.STRIPE_PRICE_IDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

async function emailKey(env, to, key, plan) {
  if (!env.RESEND_API_KEY || !to) {
    console.error(
      `[license-worker] emailKey SKIPPED: RESEND_API_KEY=${env.RESEND_API_KEY ? "set" : "MISSING"} to=${to ? "set" : "MISSING"} — customer will NOT receive their Pro key by email!`,
    );
    return false;
  }
  const site = String(env.SITE_ORIGIN || "https://stockcash.bond").replace(/\/$/, "");
  const text = [
    "Thanks for subscribing to stockcash Pro.",
    "",
    "Your Pro is unlimited: run as many analyses as you like, for as many stores as you like.",
    "",
    "1. Open your dashboard and copy your API key:",
    `   ${site}/dashboard.html`,
    "",
    "2. In Claude (or ChatGPT, Cursor, Codex), add a custom connector with this URL:",
    "   https://mcp.stockcash.bond/mcp",
    "   and paste the API key as a request header:",
    "   Authorization: Bearer <your api key>",
    "",
    "3. Ask your first question:",
    '   "How much cash is stuck in my stock?"',
    "",
    "Running locally instead? Put this license key in STOCKCASH_LICENSE:",
    key,
    "",
    "Receipts and invoices are in the Stripe customer portal, linked from your dashboard.",
    "Reply to this email if anything looks wrong - a real person reads it.",
    "",
    "- stockcash",
  ].join("\n");
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: env.FROM_EMAIL || "stockcash <hello@stockcash.bond>",
      to: [to],
      subject: "Your stockcash Pro key (3 steps to your first analysis)",
      text,
    }),
  });
  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    console.error(
      `[license-worker] emailKey FAILED: Resend ${resp.status} ${detail} (to=${to})`,
    );
    return false;
  }
  console.log(`[license-worker] emailKey sent to ${to}`);
  return true;
}

/** Optional: mirror licenses into Supabase for a customer portal. */
async function saveToSupabase(env, row) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) {
    console.error(
      `[license-worker] saveToSupabase SKIPPED: SUPABASE_URL=${env.SUPABASE_URL ? "set" : "MISSING"} SUPABASE_SERVICE_KEY=${env.SUPABASE_SERVICE_KEY ? "set" : "MISSING"} — license row sub=${row.sub} NOT mirrored to Supabase!`,
    );
    return false;
  }
  const resp = await fetch(`${env.SUPABASE_URL}/rest/v1/licenses?on_conflict=sub`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "content-type": "application/json",
      prefer: "resolution=merge-duplicates",
    },
    body: JSON.stringify([row]),
  });
  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    console.error(
      `[license-worker] saveToSupabase FAILED: ${resp.status} ${detail} (sub=${row.sub})`,
    );
    return false;
  }
  return true;
}

async function supabaseRpc(env, fn, body) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) {
    console.error(
      `[license-worker] supabaseRpc(${fn}) SKIPPED: SUPABASE_URL/SUPABASE_SERVICE_KEY missing`,
    );
    return null;
  }
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return response.ok ? response.json().catch(() => null) : null;
}

/** Creates or updates the hosted account row after a payment. */
async function upsertProfile(env, { userId, email, plan, periodEnd, customerId }) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY || !userId) {
    console.error(
      `[license-worker] upsertProfile SKIPPED: SUPABASE_URL=${env.SUPABASE_URL ? "set" : "MISSING"} SUPABASE_SERVICE_KEY=${env.SUPABASE_SERVICE_KEY ? "set" : "MISSING"} userId=${userId || "MISSING"}`,
    );
    return false;
  }
  const creditsTotal = plan === "pro" ? 0 : FREE_ANALYSES;
  const resp = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?on_conflict=id`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "content-type": "application/json",
      prefer: "resolution=merge-duplicates",
    },
    body: JSON.stringify([
      {
        id: userId,
        ...(email ? { email } : {}),
        plan,
        credits_total: creditsTotal,
        credits_used: 0,
        period_start: new Date().toISOString(),
        period_end: periodEnd,
        stripe_customer_id: customerId || null,
        updated_at: new Date().toISOString(),
      },
    ]),
  });
  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    console.error(
      `[license-worker] upsertProfile FAILED: ${resp.status} ${detail} (user=${userId})`,
    );
    throw new Error('Billing profile sync failed; retry webhook');
  }
  return true;
}



/* -------------------------------------------------------------------------- */
/* Stripe API helpers (Checkout + Billing Portal)                             */
/* -------------------------------------------------------------------------- */

async function stripePost(env, path, params) {
  if (!env.STRIPE_SECRET_KEY) throw new Error("STRIPE_SECRET_KEY is not set");
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(params).toString(),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body?.error?.message || "stripe request failed");
  return body;
}

function allowedOrigin(request, env) {
  const site = String(env.SITE_ORIGIN || "").replace(/\/+$/, "");
  const origin = (request.headers.get("origin") || "").replace(/\/+$/, "");
  if (!site) return "*";
  if (!origin) return site;
  if (origin === site) return origin;
  // Allow the www <-> apex pair of the configured site, plus any extra origins
  // listed in EXTRA_ORIGINS (comma-separated, e.g. a pages.dev preview host).
  const extras = String(env.EXTRA_ORIGINS || "")
    .split(",")
    .map((value) => value.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  if (extras.includes(origin)) return origin;
  try {
    const strip = (host) => host.replace(/^www\./, "");
    if (strip(new URL(origin).host) === strip(new URL(site).host)) return origin;
  } catch {}
  return site;
}

function cors(request, env) {
  return {
    "access-control-allow-origin": allowedOrigin(request, env),
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    vary: "origin",
  };
}

function priceFor(env, interval) {
  const list = String(env.STRIPE_PRICE_IDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  return interval === "year" ? list[1] : list[0];
}


async function issue(env, { sub, email, credits, periodEnd, customerId }) {
  const now = Date.now();
  const payload = {
    v: 1,
    sub,
    ...(email ? { email } : {}),
    plan: PLAN.id,
    credits,
    periodStart: new Date(now).toISOString(),
    periodEnd,
    issuedAt: new Date(now).toISOString(),
  };
  const key = await signLicense(payload, env);

  await Promise.all([
    env.LICENSES.put(`lic:${sub}`, JSON.stringify(payload)),
    email ? env.LICENSES.put(`email:${email}`, JSON.stringify({ key, payload })) : Promise.resolve(),
    customerId
      ? env.LICENSES.put(`cust:${customerId}`, JSON.stringify({ sub, email }))
      : Promise.resolve(),
    emailKey(env, email, key, PLAN.id),
    saveToSupabase(env, {
      sub,
      email: email || null,
      plan: PLAN.id,
      credits,
      period_start: payload.periodStart,
      period_end: payload.periodEnd,
      stripe_customer_id: customerId || null,
      key,
      updated_at: new Date(now).toISOString(),
    }),
  ]);

  return { key, payload };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true });
    }

    // Portal lookup. Require internal token to prevent public harvesting.
    if (request.method === "GET" && url.pathname === "/license") {
      const token = request.headers.get("x-internal-token") || "";
      if (token !== String(env.MCP_INTERNAL_TOKEN || "")) {
        return json({ error: "unauthorized" }, 401, cors(request, env));
      }
      const email = (url.searchParams.get("email") || "").toLowerCase();
      if (!email) return json({ error: "email required" }, 400);
      const stored = await env.LICENSES.get(`email:${email}`);
      if (!stored) return json({ error: "not found" }, 404);
      return json(JSON.parse(stored));
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors(request, env) });
    }

    // Create a Stripe Checkout session. Safe to expose: it only starts a payment.
    if (request.method === "POST" && url.pathname === "/checkout") {
      try {
        const body = await request.json().catch(() => ({}));
        const interval = body.interval === "year" ? "year" : "month";
        const pack = body.pack ? String(body.pack) : "";
        const userId = typeof body.user_id === "string" ? body.user_id : "";
        const origin = env.SITE_ORIGIN || url.origin;
        const params = {
          success_url: `${origin}/dashboard.html?paid=1`,
          cancel_url: `${origin}/pricing.html`,
          ...(env.STRIPE_TAX_ENABLED === "1" ? { "automatic_tax[enabled]": "true" } : {}),
          allow_promotion_codes: "true",
        };

        if (pack) {
          const credits = TOPUPS[pack];
          if (!credits) return json({ error: "unknown pack" }, 400);
          const price = env[`STRIPE_TOPUP_PRICE_${pack}`];
          if (!price) return json({ error: "top-up price not configured" }, 500);
          Object.assign(params, {
            mode: "payment",
            "line_items[0][price]": price,
            "line_items[0][quantity]": "1",
            "metadata[credits]": pack,
            ...(userId ? { "metadata[user_id]": userId, client_reference_id: userId } : {}),
          });
          if (body.email) params.customer_email = String(body.email);
        } else {
          const price = priceFor(env, interval);
          if (!price) return json({ error: "price not configured" }, 500);
          Object.assign(params, {
            mode: "subscription",
            "line_items[0][price]": price,
            "line_items[0][quantity]": "1",
            "subscription_data[metadata][plan]": PLAN.id,
            ...(userId
              ? {
                  client_reference_id: userId,
                  "metadata[user_id]": userId,
                  "subscription_data[metadata][user_id]": userId,
                }
              : {}),
          });
          if (body.email) params.customer_email = String(body.email);
        }

        const session = await stripePost(env, "checkout/sessions", params);
        return new Response(JSON.stringify({ url: session.url }), {
          headers: { "content-type": "application/json; charset=utf-8", ...cors(request, env) },
        });
      } catch (error) {
        return json({ error: error.message }, 500, cors(request, env));
      }
    }

    // Stripe Billing Portal (invoices, card, cancellation).
    if (request.method === "POST" && url.pathname === "/portal") {
      try {
        const body = await request.json().catch(() => ({}));
        if (!body.customer) return json({ error: "customer required" }, 400);
        const session = await stripePost(env, "billing_portal/sessions", {
          customer: String(body.customer),
          return_url: `${env.SITE_ORIGIN || url.origin}/dashboard.html`,
        });
        return new Response(JSON.stringify({ url: session.url }), {
          headers: { "content-type": "application/json; charset=utf-8", ...cors(request, env) },
        });
      } catch (error) {
        return json({ error: error.message }, 500, cors(request, env));
      }
    }

    if (request.method !== "POST" || url.pathname !== "/webhook") {
      return json({ error: "not found" }, 404);
    }

    const rawBody = await request.text();
    const signature = request.headers.get("stripe-signature") || "";
    if (!(await verifyStripeSignature(rawBody, signature, env.STRIPE_WEBHOOK_SECRET))) {
      return json({ error: "invalid signature" }, 401);
    }

    let event;
    try {
      event = JSON.parse(rawBody);
    } catch {
      return json({ error: "invalid json" }, 400);
    }

    const type = event.type || "";
    const object = event.data?.object || {};

    // Stripe retries webhooks. Only a fully processed event is marked done, so a
    // retry after a failure re-runs the issuance instead of being discarded.
    const eventId = typeof event.id === "string" ? event.id : "";
    if (eventId) {
      const seen = await env.LICENSES.get(`evt:${eventId}`);
      if (seen === "done") return json({ ok: true, action: "duplicate_event" });
    }
    const markDone = async () => {
      if (eventId) {
        await env.LICENSES.put(`evt:${eventId}`, "done", { expirationTtl: 7 * 24 * 3600 });
      }
    };

    // Subscription ended: issue nothing. The current key expires on its own.
    if (type === "customer.subscription.deleted") {
      const userId = object.metadata?.user_id || await env.LICENSES.get(`sub_user:${object.id || ""}`);
      if (userId) {
        await upsertProfile(env, {
          userId,
          email: "",
          plan: "free",
          periodEnd: new Date(Date.now() + 31 * DAY).toISOString(),
          customerId: object.customer || null,
        });
      }
      await markDone();
      return json({ ok: true, action: "no_key_issued" });
    }

    // Remember which account a subscription belongs to, for renewals, and issue
    // the key right away so the buyer is never left waiting on invoice.paid.
    if (type === "checkout.session.completed" && object.mode === "subscription") {
      const userId = object.client_reference_id || object.metadata?.user_id || "";
      const sub = object.subscription || "";
      const email = (object.customer_details?.email || object.customer_email || "").toLowerCase();
      if (userId && sub) {
        await env.LICENSES.put(`sub_user:${sub}`, userId);
        // A completed Checkout can still be waiting for asynchronous payment.
        // Preserve the mapping for invoice.paid, without activating early.
        if (!['paid', 'no_payment_required'].includes(object.payment_status)) {
          await markDone();
          return json({ ok: true, action: 'awaiting_payment' });
        }
        const existingRaw = await env.LICENSES.get(`lic:${sub}`);
        const existingPeriod = existingRaw ? JSON.parse(existingRaw).periodEnd : null;
        await upsertProfile(env, {
          userId,
          email,
          plan: "pro",
          periodEnd: existingPeriod || new Date(Date.now() + 31 * DAY).toISOString(),
          customerId: object.customer || null,
        });
        if (!existingRaw && email) {
          await issue(env, {
            sub,
            email,
            credits: PLAN.credits,
            periodEnd: new Date(Date.now() + 31 * DAY).toISOString(),
            customerId: object.customer || null,
          });
        }
      }
      await markDone();
      return json({ ok: true, action: "subscription_linked" });
    }

    if (type === "invoice.paid") {
      const sub = invoiceSubscription(object);
      if (!sub) return json({ ok: true, action: "ignored_invoice" });
      const invoiceUser = object.parent?.subscription_details?.metadata?.user_id || object.subscription_details?.metadata?.user_id;

      const priceIds = invoicePriceIds(object);
      const allowed = planPriceIds(env);
      const isPlan =
        allowed.length === 0 || priceIds.some((id) => allowed.includes(id));
      if (!isPlan) return json({ ok: true, action: "ignored_price", priceIds });

      const email = invoiceEmail(object) || object.customer_email || "";
      const periodEnd = capPeriodEnd(
        object.lines?.data?.[0]?.period?.end || object.period_end,
        Date.now(),
      );
      const existingRaw = await env.LICENSES.get(`lic:${sub}`);
      const existing = existingRaw ? JSON.parse(existingRaw) : null;

      // Idempotency: the first payment fires BOTH checkout.session.completed and
      // invoice.paid within seconds. If a key for this subscription already covers
      // this invoice period, do NOT sign a second key — the customer would get two
      // emails with two different keys. A genuine renewal has an old periodEnd in
      // the past, far below the new one, so it still re-issues here.
      if (existing && Date.parse(existing.periodEnd) >= Date.parse(periodEnd) - 60_000) {
        console.log(
          `[license-worker] invoice.paid: key for ${sub} already covers periodEnd ${existing.periodEnd} — skip re-issue (no duplicate email)`,
        );
        const userId = invoiceUser || await env.LICENSES.get(`sub_user:${sub}`);
        await upsertProfile(env, {
          userId,
          email,
          plan: "pro",
          periodEnd,
          customerId: object.customer || null,
        });
        await markDone();
        let key = null;
        try {
          const rec = existing.email
            ? JSON.parse((await env.LICENSES.get(`email:${existing.email}`)) || "null")
            : null;
          key = rec?.key || null;
        } catch {}
        return json({
          ok: true,
          action: "key_already_issued",
          key,
          plan: "pro",
          periodEnd: existing.periodEnd,
        });
      }

      // Renewal keeps any unused top-up credits from the same period.
      const credits =
        PLAN.credits +
        (existing && Date.parse(existing.periodEnd) > Date.now()
          ? Math.max(0, existing.credits - PLAN.credits)
          : 0);

      const { key, payload } = await issue(env, {
        sub,
        email,
        credits,
        periodEnd,
        customerId: object.customer || null,
      });

      const userId = invoiceUser || await env.LICENSES.get(`sub_user:${sub}`);
      await upsertProfile(env, {
        userId,
        email,
        plan: "pro",
        periodEnd,
        customerId: object.customer || null,
      });

      await markDone();
      return json({ ok: true, key, plan: payload.plan, periodEnd: payload.periodEnd });
    }

    // One-off credit packs sold through Checkout (mode=payment).
    if (type === "checkout.session.completed" && object.mode === "payment") {
      const pack = String(object.metadata?.credits || "");
      const credits = TOPUPS[pack];
      if (!credits) return json({ ok: true, action: "ignored_checkout" });

      const email = (object.customer_details?.email || object.customer_email || "").toLowerCase();
      const customerId = object.customer || null;
      const sub = object.metadata?.sub || (customerId ? `sub_${customerId}` : `sub_${email}`);
      const existingRaw = await env.LICENSES.get(`lic:${sub}`);
      const existing = existingRaw ? JSON.parse(existingRaw) : null;
      if (!existing) return json({ error: "top-up before subscription" }, 409);

      // Reuse the same period so the local credit ledger does not reset.
      const payload = {
        ...existing,
        credits: existing.credits + credits,
        issuedAt: new Date().toISOString(),
      };
      const key = await signLicense(payload, env);
      const topupUserId = object.metadata?.user_id || (customerId ? await env.LICENSES.get(`cust_user:${customerId}`) : null);
      if (topupUserId) await supabaseRpc(env, "add_credits", { p_user: topupUserId, p_amount: credits });
      await Promise.all([
        env.LICENSES.put(`lic:${sub}`, JSON.stringify(payload)),
        email ? env.LICENSES.put(`email:${email}`, JSON.stringify({ key, payload })) : Promise.resolve(),
        emailKey(env, email, key, payload.plan),
        saveToSupabase(env, {
          sub,
          email: email || null,
          plan: payload.plan,
          credits: payload.credits,
          period_start: payload.periodStart,
          period_end: payload.periodEnd,
          stripe_customer_id: customerId,
          key,
          updated_at: new Date().toISOString(),
        }),
      ]);
      await markDone();
      return json({ ok: true, key, action: "topup", credits: payload.credits });
    }

    return json({ ok: true, action: "ignored_event", type });
  },
};
