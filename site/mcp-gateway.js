/**
 * stockcash MCP gateway (Cloudflare Workers).
 *
 *   https://mcp.yourdomain.com/mcp   <- the only URL a customer installs
 *
 * Authenticates the API key, resolves the account, enforces rate limits, charges
 * hosted credits in Supabase, and forwards the Streamable HTTP request to the MCP
 * backend with a signed internal token plus per-user plan headers.
 *
 * Environment:
 *   SUPABASE_URL / SUPABASE_SERVICE_KEY
 *   MCP_BACKEND_URL / MCP_INTERNAL_TOKEN
 *   SITE_ORIGIN
 *   LIMITS                      KV namespace for rate limiting
 *   RESEND_API_KEY / ALERT_EMAIL   optional uptime alerts (cron trigger)
 *
 * Cron trigger: every 5 minutes this Worker probes the backend /health and emails
 * ALERT_EMAIL when it has failed twice in a row, then once more when it recovers.
 * A broken backend is the one outage a customer notices before we do.
 */

// Only two things matter now: does this call answer a question (counts as one
// analysis), or is it a free doorway tool. Pro is never metered at all.
const UNMETERED_TOOLS = new Set([
  "validate_exports",
  "license",
  "store_profile",
  "demo_report",
]);

const FREE_ANALYSES = 5;
const FREE_DAILY = FREE_ANALYSES;
// Backstop so a single IP cannot farm the guest allowance by clearing storage.
const GUEST_IP_DAILY = 15;
// Anonymous uploads are the only unauthenticated write path; keep them small
// and capped so a drive-by cannot fill the Supabase free-tier database.
const MAX_UPLOAD = 5_000_000;
const GUEST_UPLOAD_DAILY = 10;
// Pro fair-use brake (in-memory, per isolate): "unlimited" still cannot hammer
// the backend into the Workers daily request budget. 500 analyses/day is far
// beyond any human weekly workflow.
const PRO_FAIR_USE = 500;

/** YYYYMMDD in the customer's timezone (Thailand), not UTC. */
function dayKeyNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return parts.replace(/-/g, "");
}

/**
 * Counts one use against a daily allowance. Keyed by browser or account,
 * never by dataset, so uploading a new file does not reset the count.
 * Fails OPEN on KV errors: the free plan allows ~1,000 KV writes/day, and a
 * quota cliff must degrade to "extra free runs", never to 500s for everyone.
 */
async function consumeDaily(env, counterKey, limit) {
  if (!env.LIMITS) return { ok: true, remaining: limit - 1 };
  let count = 0;
  try {
    const current = await env.LIMITS.get(counterKey);
    count = current ? parseInt(current, 10) : 0;
  } catch {
    return { ok: true, remaining: limit - 1 };
  }
  if (count >= limit) return { ok: false, remaining: 0 };
  try {
    await env.LIMITS.put(counterKey, String(count + 1), { expirationTtl: 48 * 3600 });
  } catch {
    // Write budget exhausted: allow the run, log nothing.
  }
  return { ok: true, remaining: limit - count - 1 };
}

/** Gives a daily use back when the report itself failed. Never throws. */
async function refundDaily(env, counterKey) {
  if (!env.LIMITS || !counterKey) return;
  try {
    const current = await env.LIMITS.get(counterKey);
    const count = current ? parseInt(current, 10) : 0;
    if (count > 0) {
      await env.LIMITS.put(counterKey, String(count - 1), { expirationTtl: 48 * 3600 });
    }
  } catch {
    // fail open
  }
}

/** Pro fair-use brake, in-memory per isolate. Returns the run number. */
function proRuns(userId) {
  const key = `${userId}:${dayKeyNow()}`;
  if (proRunsMap.size > 10_000) proRunsMap.clear();
  const n = (proRunsMap.get(key) || 0) + 1;
  proRunsMap.set(key, n);
  return n;
}
const proRunsMap = new Map();

const PLAN_LIMITS = {
  free: { features: "reports,json", maxSkus: "50", maxStores: "1" },
  pro: {
    features: "reports,reorder,digest,json",
    maxSkus: "unlimited",
    maxStores: "unlimited",
  },
};

const MAX_BODY = 1_000_000;
const RATE_LIMIT = 120;
const AUTH_CODE_TTL = 600;

function b64url(bytes) {
  const view = new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < view.length; i += 1) binary += String.fromCharCode(view[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function s256(value) {
  return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

function randomToken(prefix) {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return prefix + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function supabaseUser(env, token) {
  if (!env.SUPABASE_ANON_KEY) return null;
  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      authorization: `Bearer ${token}`,
    },
  });
  if (!response.ok) return null;
  return response.json().catch(() => null);
}

async function ensureKey(env, userId) {
  const existing = await supabase(
    env,
    `api_keys?user_id=eq.${encodeURIComponent(userId)}&revoked=eq.false&select=key&limit=1`,
  );
  if (existing.ok && Array.isArray(existing.body) && existing.body[0]?.key) return existing.body[0].key;
  const key = `sc_live_${randomToken("").slice(0, 48)}`;
  await supabase(env, "api_keys", {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify([{ user_id: userId, key }]),
  });
  return key;
}


function cors(env) {
  return {
    "access-control-allow-origin": env.SITE_ORIGIN || "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "authorization, content-type, accept, mcp-session-id, x-stockcash-device",
    "access-control-expose-headers": "mcp-session-id",
  };
}

function json(body, status, env) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...cors(env) },
  });
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

async function supabase(env, path, init = {}) {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "content-type": "application/json",
      ...(init.headers || {}),
    },
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { ok: response.ok, status: response.status, body };
}

async function resolveKey(env, key) {
  const result = await supabase(env, "rpc/resolve_api_key", {
    method: "POST",
    body: JSON.stringify({ p_key: key }),
  });
  if (!result.ok || !result.body?.ok) return null;
  return result.body;
}

async function charge(env, key, tool, cost) {
  const result = await supabase(env, "rpc/charge_credits", {
    method: "POST",
    body: JSON.stringify({ p_key: key, p_tool: tool, p_cost: cost }),
  });
  if (!result.ok) return { ok: false, error: "billing_unavailable" };
  return result.body || { ok: false };
}

async function refund(env, key, tool, cost) {
  await supabase(env, "rpc/refund_credits", {
    method: "POST",
    body: JSON.stringify({ p_key: key, p_tool: tool, p_cost: cost }),
  });
}

function toolFromBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  if (body.method !== "tools/call") return null;
  const name = body.params?.name;
  return typeof name === "string" ? name : null;
}

// In-memory fixed window per isolate. Deliberately no KV writes: the Workers
// Free plan only allows 1,000 KV writes per day, and credit metering already
// bounds cost per key. Cloudflare's edge still absorbs floods.
const buckets = new Map();

function rateLimited(key, ip) {
  const minute = Math.floor(Date.now() / 60_000);
  const bucket = `${key}:${ip}:${minute}`;
  if (buckets.size > 10_000) buckets.clear();
  const current = buckets.get(bucket) || 0;
  if (current >= RATE_LIMIT) return true;
  buckets.set(bucket, current + 1);
  return false;
}

function resultIsError(text, contentType) {
  if (!text) return false;
  if (contentType.includes("application/json")) {
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error) return true;
      if (parsed?.result?.isError === true) return true;
      return false;
    } catch {
      return false;
    }
  }
  // SSE frames: look for the JSON-RPC error / isError markers.
  return /"isError"\s*:\s*true/.test(text) || /"error"\s*:\s*\{/.test(text);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(env) });

    if (url.pathname === "/health") {
      return json({ ok: true, service: "stockcash-mcp-gateway" }, 200, env);
    }

    /* ---------------------------------------------------------------------- */
    /* OAuth 2.1 (authorization code + PKCE) for clients like Claude web      */
    /* ---------------------------------------------------------------------- */

    const origin = url.origin;

    if (request.method === "GET" && url.pathname === "/.well-known/oauth-protected-resource") {
      return json(
        {
          resource: `${origin}/mcp`,
          authorization_servers: [origin],
          bearer_methods_supported: ["header"],
          scopes_supported: ["mcp"],
        },
        200,
        env,
      );
    }

    if (request.method === "GET" && url.pathname === "/.well-known/oauth-authorization-server") {
      return json(
        {
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          registration_endpoint: `${origin}/register`,
          response_types_supported: ["code"],
          grant_types_supported: ["authorization_code"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["none"],
          scopes_supported: ["mcp"],
        },
        200,
        env,
      );
    }

    if (request.method === "POST" && url.pathname === "/register") {
      const body = await request.json().catch(() => ({}));
      const redirects = Array.isArray(body.redirect_uris)
        ? body.redirect_uris.filter((uri) => typeof uri === "string")
        : [];
      if (redirects.length === 0) return json({ error: "invalid_redirect_uri" }, 400, env);
      const clientId = randomToken("client_");
      if (env.LIMITS) {
        await env.LIMITS.put(
          `client:${clientId}`,
          JSON.stringify({ redirect_uris: redirects, name: body.client_name || "MCP client" }),
          { expirationTtl: 60 * 60 * 24 * 365 },
        );
      }
      return json(
        {
          client_id: clientId,
          client_id_issued_at: Math.floor(Date.now() / 1000),
          client_name: body.client_name || "MCP client",
          redirect_uris: redirects,
          grant_types: ["authorization_code"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        },
        201,
        env,
      );
    }

    if (request.method === "GET" && url.pathname === "/authorize") {
      const params = url.searchParams;
      if (params.get("response_type") !== "code") return json({ error: "unsupported_response_type" }, 400, env);
      if (!params.get("client_id") || !params.get("redirect_uri")) {
        return json({ error: "invalid_request" }, 400, env);
      }
      if ((params.get("code_challenge_method") || "") !== "S256" || !params.get("code_challenge")) {
        return json({ error: "invalid_request", error_description: "PKCE S256 is required" }, 400, env);
      }
      const stored = env.LIMITS ? await env.LIMITS.get(`client:${params.get("client_id")}`) : null;
      const client = stored ? JSON.parse(stored) : null;
      if (!client || !client.redirect_uris.includes(params.get("redirect_uri"))) {
        return json({ error: "invalid_client" }, 400, env);
      }
      return Response.redirect(`${env.SITE_ORIGIN}/oauth.html?${params.toString()}`, 302);
    }

    if (request.method === "POST" && url.pathname === "/oauth/approve") {
      const body = await request.json().catch(() => ({}));
      const user = await supabaseUser(env, String(body.token || ""));
      if (!user?.id) return json({ error: "not_authenticated" }, 401, env);

      const params = new URLSearchParams(String(body.query || ""));
      const clientId = params.get("client_id") || "";
      const redirectUri = params.get("redirect_uri") || "";
      const challenge = params.get("code_challenge") || "";
      const state = params.get("state") || "";

      const stored = env.LIMITS ? await env.LIMITS.get(`client:${clientId}`) : null;
      const client = stored ? JSON.parse(stored) : null;
      if (!client || !client.redirect_uris.includes(redirectUri) || !challenge) {
        return json({ error: "invalid_client" }, 400, env);
      }

      const apiKey = await ensureKey(env, user.id);
      const code = randomToken("code_");
      if (env.LIMITS) {
        await env.LIMITS.put(
          `code:${code}`,
          JSON.stringify({ userId: user.id, apiKey, clientId, redirectUri, challenge }),
          { expirationTtl: AUTH_CODE_TTL },
        );
      }

      const redirect = new URL(redirectUri);
      redirect.searchParams.set("code", code);
      if (state) redirect.searchParams.set("state", state);
      return json({ redirect: redirect.toString() }, 200, env);
    }

    if (request.method === "POST" && url.pathname === "/token") {
      const form = new URLSearchParams(await request.text());
      if (form.get("grant_type") !== "authorization_code") {
        return json({ error: "unsupported_grant_type" }, 400, env);
      }
      const code = form.get("code") || "";
      const verifier = form.get("code_verifier") || "";
      const stored = env.LIMITS ? await env.LIMITS.get(`code:${code}`) : null;
      const grant = stored ? JSON.parse(stored) : null;
      if (!grant) return json({ error: "invalid_grant" }, 400, env);
      if (form.get("client_id") && form.get("client_id") !== grant.clientId) {
        return json({ error: "invalid_grant" }, 400, env);
      }
      if (form.get("redirect_uri") && form.get("redirect_uri") !== grant.redirectUri) {
        return json({ error: "invalid_grant" }, 400, env);
      }
      if (!verifier || (await s256(verifier)) !== grant.challenge) {
        return json({ error: "invalid_grant", error_description: "PKCE verification failed" }, 400, env);
      }
      if (env.LIMITS) await env.LIMITS.delete(`code:${code}`);

      return json(
        {
          access_token: grant.apiKey,
          token_type: "Bearer",
          expires_in: 31 * 24 * 3600,
          scope: "mcp",
        },
        200,
        env,
      );
    }

    // S3: Web upload API routes (inserted BEFORE the /mcp 404 gate)
    if (request.method === "POST" && url.pathname === "/api/upload") {
      // Small, capped, and rate-limited: this is the one unauthenticated write.
      const declared = Number(request.headers.get("content-length") || "0");
      if (declared > MAX_UPLOAD) {
        return json({ error: "Request body too large (max 5MB total). Export fewer rows or email us the files." }, 413, env);
      }

      const raw = await request.text();
      // content-length can be absent (chunked) or understated; enforce the cap
      // again on the bytes actually read before parsing or storing anything.
      if (new TextEncoder().encode(raw).byteLength > MAX_UPLOAD) {
        return json({ error: "Request body too large (max 5MB total). Export fewer rows or email us the files." }, 413, env);
      }
      let body;
      try {
        body = raw.trim() ? JSON.parse(raw) : null;
      } catch {
        return json({ error: "Invalid JSON" }, 400, env);
      }

      const inventory = body?.inventory;
      const orders = body?.orders;
      const apiKey = body?.apiKey;
      if (!inventory || !orders) {
        return json({ error: "Both inventory and orders CSV text are required" }, 400, env);
      }

      let owner_email = null;
      if (apiKey) {
        const account = await resolveKey(env, apiKey);
        // An invalid key is a mistake, not a silent guest upload.
        if (!account) return json({ error: "API key is invalid or revoked. Clear the key field or copy a fresh one from your dashboard." }, 401, env);
        owner_email = account.email || null;
      }

      // Per-IP daily upload cap (guests and accounts alike): 10 files/day.
      const uploaderIp = request.headers.get("cf-connecting-ip") || "unknown";
      const uploadAllow = await consumeDaily(env, `upip:${uploaderIp}:${dayKeyNow()}`, GUEST_UPLOAD_DAILY);
      if (!uploadAllow.ok) {
        return json({ error: "Upload limit reached (10 CSV pairs per IP per day). Try again after midnight Bangkok time." }, 429, env);
      }

      const token = randomToken("ds_");
      const now = new Date();
      const expires_at = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

      const result = await supabase(env, "datasets", {
        method: "POST",
        headers: { prefer: "return=representation" },
        body: JSON.stringify([{ token, owner_email, inventory, orders, created_at: now.toISOString(), expires_at }]),
      });

      if (!result.ok) {
        return json({ error: "Failed to store dataset" }, 500, env);
      }

      return json({ datasetId: token, expiresAt: expires_at }, 201, env);
    }

    if (request.method === "POST" && url.pathname === "/api/report") {
      const raw = await request.text();
      if (raw.length > MAX_BODY) {
        return json({ error: "Request body too large (max 1MB)" }, 413, env);
      }
      let body;
      try {
        body = raw.trim() ? JSON.parse(raw) : null;
      } catch {
        return json({ error: "Invalid JSON" }, 400, env);
      }

      const datasetId = body?.datasetId;
      const tool = body?.tool || "cash_summary";
      const detail = body?.detail || "brief";
      const format = body?.format || "markdown";
      const scenarioPct = body?.scenarioPct;
      const availableCash = body?.availableCash;
      const store = typeof body?.store === "string" ? body.store.trim() : "";
      const saveSnapshot = body?.saveSnapshot;
      const apiKey = body?.apiKey;

      if (!datasetId) {
        return json({ error: "datasetId is required" }, 400, env);
      }

      let owner_email = null;
      let userId = null;
      let plan = "free";
      let limits = PLAN_LIMITS.free;
      let analysesRemaining = FREE_DAILY;
      let isGuest = true;

      if (apiKey) {
        const account = await resolveKey(env, apiKey);
        if (!account) return json({ error: "Invalid API key" }, 401, env);
        if (account) {
          owner_email = account.email || null;
          userId = account.user_id || null;
          plan = account.plan === "pro" ? "pro" : "free";
          limits = PLAN_LIMITS[plan];
          isGuest = false;
        }
      }

      // Daily allowance, enforced per visitor/account rather than per dataset.
      const meteredTool = Boolean(tool) && !UNMETERED_TOOLS.has(tool);
      const dayKey = dayKeyNow();
      if (plan === "pro" && meteredTool && proRuns(userId) > PRO_FAIR_USE) {
        return json(
          { error: "Fair-use limit reached (500 reports/day). Email hello@stockcash.bond if you need more." },
          429,
          env,
        );
      }
      let dailyCounterKey = null;
      if (isGuest && meteredTool) {
        const deviceId = (request.headers.get("x-stockcash-device") || "").trim().slice(0, 64);
        const ip = request.headers.get("cf-connecting-ip") || "unknown";
        dailyCounterKey = `guest:${deviceId || ip}:${dayKey}`;
        const perVisitor = await consumeDaily(env, dailyCounterKey, FREE_DAILY);
        let perIp = { ok: true, remaining: FREE_DAILY };
        if (deviceId) {
          perIp = await consumeDaily(env, `guestip:${ip}:${dayKey}`, GUEST_IP_DAILY);
        }
        if (!perVisitor.ok || !perIp.ok) {
          return json(
            {
              error:
                "Guest limit reached (5 reports/day). Create a free account to keep your history and the same 5 a day.",
            },
            429,
            env,
          );
        }
        analysesRemaining = perVisitor.remaining;
      } else if (!isGuest && plan === "free" && userId && meteredTool) {
        dailyCounterKey = `acct:${userId}:${dayKey}`;
        const perDay = await consumeDaily(env, dailyCounterKey, FREE_DAILY);
        if (!perDay.ok) {
          return json(
            {
              error:
                "You have used all 5 free reports today. Pro ($19/month) includes 500 per day, or come back after midnight (Bangkok time).",
            },
            402,
            env,
          );
        }
        analysesRemaining = perDay.remaining;
      }

      // Build JSON-RPC request for backend
      const rpcBody = {
        jsonrpc: "2.0",
        id: body.id || crypto.randomUUID(),
        method: "tools/call",
        params: {
          name: tool,
          arguments: {
            datasetId,
            detail,
            format,
            ...(scenarioPct === undefined ? {} : { scenarioPct }),
            ...(availableCash === undefined ? {} : { availableCash }),
            ...(store ? { store } : {}),
            ...(typeof saveSnapshot === "boolean" ? { saveSnapshot } : {}),
          },
        },
      };

      const upstream = await fetch(env.MCP_BACKEND_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          // Browsers send `*/*`, which the MCP backend rejects.
          accept: "application/json, text/event-stream",
          "x-internal-token": env.MCP_INTERNAL_TOKEN,
          // CRITICAL: guest x-stockcash-user MUST be the dataset row's real UUID id
          "x-stockcash-user": userId || datasetId,
          ...(owner_email ? { "x-stockcash-email": owner_email } : {}),
          "x-stockcash-plan": plan,
          "x-stockcash-features": limits.features,
          "x-stockcash-max-skus": limits.maxSkus,
          "x-stockcash-max-stores": limits.maxStores,
          ...(plan === "pro"
            ? {}
            : { "x-stockcash-analyses": String(analysesRemaining) }),
        },
        body: JSON.stringify(rpcBody),
      });

      let reportText = await upstream.text();

      const contentType = upstream.headers.get("content-type") || "";
      if (resultIsError(reportText, contentType)) {
        // A failed report should not use up one of the 5 daily runs.
        await refundDaily(env, dailyCounterKey);
      }

      return json(
        { report: reportText, analysesRemaining, plan },
        200,
        env,
      );
    }

    if (request.method === "POST" && url.pathname === "/api/dataset/delete") {
      const raw = await request.text();
      let body;
      try {
        body = raw.trim() ? JSON.parse(raw) : null;
      } catch {
        return json({ error: "Invalid JSON" }, 400, env);
      }

      const datasetId = body?.datasetId;
      const apiKey = body?.apiKey;

      if (!datasetId) {
        return json({ error: "datasetId is required" }, 400, env);
      }

      // Match the owner in the delete itself. Guest uploads remain removable
      // with their dataset token even if the uploader signs in later.
      let scope = 'owner_email=is.null';
      if (apiKey) {
        const account = await resolveKey(env, apiKey);
        if (!account?.email) return json({ error: 'Sign in again or check your API key.' }, 401, env);
        scope = `or=(owner_email.is.null,owner_email.eq.${encodeURIComponent(JSON.stringify(account.email))})`;
      }
      const result = await supabase(env, `datasets?token=eq.${encodeURIComponent(datasetId)}&${scope}&select=id`, {
        method: 'DELETE', headers: { prefer: 'return=representation' },
      });
      if (!result.ok) {
        return json({ error: "Failed to delete dataset" }, 500, env);
      }
      if (!result.body?.length) return json({ error: 'Dataset unavailable. For account uploads, sign in with the original account.' }, 404, env);

      return json({ ok: true }, 200, env);
    }

    if (url.pathname !== "/mcp") {
      return json({ error: "not_found", hint: "MCP endpoint is POST /mcp" }, 404, env);
    }

    if (request.method !== "POST") {
      return json(rpcError(null, -32000, "Use POST /mcp (stateless)."), 405, env);
    }

    const declared = Number(request.headers.get("content-length") || "0");
    if (declared > MAX_BODY) {
      return json(rpcError(null, -32004, "Request body is too large."), 413, env);
    }

    const auth = request.headers.get("authorization") || "";
    // Some clients cannot send custom headers; ?key= is the bridge for those.
    const key =
      (auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "") ||
      (url.searchParams.get("key") || "").trim();
    if (!key) {
      return new Response(
        JSON.stringify(rpcError(null, -32001, "Missing API key. Add Authorization: Bearer sc_live_... (or append ?key=sc_live_... to the URL).")),
        {
          status: 401,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "www-authenticate": `Bearer resource_metadata="${url.origin}/.well-known/oauth-protected-resource"`,
            ...cors(env),
          },
        },
      );
    }

    const account = await resolveKey(env, key);
    if (!account) {
      return json(
        rpcError(null, -32001, "API key is invalid or revoked. Copy a fresh key from your dashboard."),
        401,
        env,
      );
    }

    const ip = request.headers.get("cf-connecting-ip") || "unknown";
    if (rateLimited(key, ip)) {
      return json(rpcError(null, -32005, "Rate limit reached. Try again in a minute."), 429, env);
    }

    const raw = await request.text();
    if (raw.length > MAX_BODY) {
      return json(rpcError(null, -32004, "Request body is too large."), 413, env);
    }

    let body;
    try {
      body = raw.trim() ? JSON.parse(raw) : null;
    } catch {
      return json(rpcError(null, -32700, "Parse error"), 400, env);
    }

    const tool = toolFromBody(body);
    const plan = account.plan === "pro" ? "pro" : "free";
    const limits = PLAN_LIMITS[plan];
    const metered = plan === "free" && tool && !UNMETERED_TOOLS.has(tool);

    // Pro fair-use brake (in-memory per isolate — good enough to stop abuse).
    if (plan === "pro" && tool && !UNMETERED_TOOLS.has(tool) && proRuns(account.user_id) > PRO_FAIR_USE) {
      return json(
        rpcError(body?.id, -32002, "Fair-use limit reached (500 analyses/day). Email hello@stockcash.bond if you need more."),
        429,
        env,
      );
    }

    // Free plan: 5 reports per day, reset at midnight Bangkok time.
    // Pro is unlimited, so it never sends a countdown.
    let analysesRemaining = null;
    let dailyCounterKey = null;
    if (metered) {
      dailyCounterKey = `acct:${account.user_id}:${dayKeyNow()}`;
      const perDay = await consumeDaily(env, dailyCounterKey, FREE_DAILY);
      if (!perDay.ok) {
        return json(
          rpcError(
            body?.id,
            -32002,
            `You have used all ${FREE_DAILY} free reports for today. Upgrade to Pro ($19/month, 500 daily) in your dashboard, or come back after midnight (Bangkok time). This attempt cost you nothing.`,
          ),
          402,
          env,
        );
      }
      analysesRemaining = perDay.remaining;
      // Log the run for the dashboard without touching the monthly credit column.
      await charge(env, key, tool, 0);
    }

    let upstream;
    try {
      upstream = await fetch(env.MCP_BACKEND_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          // The browser sends `*/*`, which the MCP backend rejects. Always ask
          // for both content types this gateway knows how to handle.
          accept: "application/json, text/event-stream",
          ...(request.headers.get("mcp-session-id")
            ? { "mcp-session-id": request.headers.get("mcp-session-id") }
            : {}),
          "x-internal-token": env.MCP_INTERNAL_TOKEN,
          "x-stockcash-user": account.user_id,
          "x-stockcash-plan": plan,
          "x-stockcash-features": limits.features,
          "x-stockcash-max-skus": limits.maxSkus,
          "x-stockcash-max-stores": limits.maxStores,
          ...(analysesRemaining === null
            ? {}
            : {
                "x-stockcash-analyses": String(analysesRemaining),
                // Kept for backwards compatibility with the previous backend build.
                "x-stockcash-credits": String(analysesRemaining),
              }),
          ...(account.email ? { "x-stockcash-email": account.email } : {}),
        },
        body: raw,
      });
    } catch {
      await refundDaily(env, dailyCounterKey);
      return json(rpcError(body?.id, -32603, "Backend unreachable."), 502, env);
    }

    const text = await upstream.text();
    const contentType = upstream.headers.get("content-type") || "";

    // A failed tool call should not use up one of the 5 daily runs.
    if (resultIsError(text, contentType)) {
      await refundDaily(env, dailyCounterKey);
    }

    const headers = new Headers();
    if (contentType) headers.set("content-type", contentType);
    const session = upstream.headers.get("mcp-session-id");
    if (session) headers.set("mcp-session-id", session);
    for (const [name, value] of Object.entries(cors(env))) headers.set(name, value);

    return new Response(text, { status: upstream.status, headers });
  },

  async scheduled(event, env, ctx) {
    // S3: purge expired datasets
    try {
      const nowIso = new Date().toISOString();
      await fetch(`${env.SUPABASE_URL}/rest/v1/datasets?expires_at=lt.${nowIso}`, {
        method: "DELETE",
        headers: {
          apikey: env.SUPABASE_SERVICE_KEY,
          authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
          "content-type": "application/json",
        },
      });
    } catch {
      // swallow: purge is best-effort
    }

    const url = new URL(env.MCP_BACKEND_URL || "http://127.0.0.1/mcp");
    url.pathname = "/health";
    url.search = "";
    let healthy = false;
    try {
      const response = await fetch(url.toString(), {
        method: "GET",
        signal: AbortSignal.timeout(15000),
      });
      healthy = response.ok;
    } catch {
      healthy = false;
    }

    const previous = await env.LIMITS.get("health:state");
    const state = healthy ? "up" : "down";
    if (previous !== state) {
      await env.LIMITS.put("health:state", state, { expirationTtl: 7 * 24 * 3600 });
      // Only alert on a transition, and never on the very first observation.
      if (previous && !healthy) await alert(env, "DOWN", "The MCP backend stopped answering /health.");
      if (previous && healthy) await alert(env, "RECOVERED", "The MCP backend is answering /health again.");
    }
  },
};

async function alert(env, kind, detail) {
  const to = env.ALERT_EMAIL;
  if (!env.RESEND_API_KEY || !to) return;
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: env.FROM_EMAIL || "stockcash <hello@stockcash.bond>",
      to: [to],
      subject: `stockcash backend ${kind} — ${new Date().toISOString().slice(0, 16)}Z`,
      text: `${detail}\n\nEndpoint: ${env.MCP_BACKEND_URL || "(not set)"}\n\nCustomers cannot run analyses until this recovers.`,
    }),
  });
}
