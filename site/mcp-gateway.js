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
 */

const TOOL_COSTS = {
  demo_report: 0,
  validate_exports: 0,
  store_profile: 0,
  license: 0,
  cash_summary: 1,
  trend_report: 1,
  snapshot: 1,
  analyze_inventory: 2,
  dead_stock_report: 2,
  reorder_plan: 2,
  bundle_ideas: 2,
  weekly_digest: 3,
  portfolio_digest: 5,
};

const PLAN_LIMITS = {
  free: { features: "reports,trend,json", maxSkus: "50", maxStores: "1" },
  pro: {
    features: "reports,trend,snapshot,digest,portfolio,json",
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
    "access-control-allow-headers": "authorization, content-type, accept, mcp-session-id",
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
    const key = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
    if (!key) {
      return new Response(
        JSON.stringify(rpcError(null, -32001, "Missing API key. Add Authorization: Bearer sc_live_...")),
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
    const cost = tool ? TOOL_COSTS[tool] ?? 0 : 0;
    let creditsRemaining = Number(account.credits_remaining ?? 0);

    if (tool && cost > 0) {
      const charged = await charge(env, key, tool, cost);
      if (!charged.ok) {
        const reason = charged.error || "blocked";
        const message =
          reason === "insufficient_credits"
            ? `Not enough credits for ${tool} (${cost} needed). Top up in your dashboard.`
            : reason === "invalid_api_key"
              ? "API key is invalid or revoked."
              : "Billing check failed. Try again in a moment.";
        return json(rpcError(body?.id, -32002, message), 402, env);
      }
      creditsRemaining = Number(charged.credits_remaining ?? creditsRemaining);
    }

    const plan = account.plan === "pro" ? "pro" : "free";
    const limits = PLAN_LIMITS[plan];

    let upstream;
    try {
      upstream = await fetch(env.MCP_BACKEND_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: request.headers.get("accept") || "application/json, text/event-stream",
          ...(request.headers.get("mcp-session-id")
            ? { "mcp-session-id": request.headers.get("mcp-session-id") }
            : {}),
          "x-internal-token": env.MCP_INTERNAL_TOKEN,
          "x-stockcash-user": account.user_id,
          "x-stockcash-plan": plan,
          "x-stockcash-features": limits.features,
          "x-stockcash-max-skus": limits.maxSkus,
          "x-stockcash-max-stores": limits.maxStores,
          "x-stockcash-credits": String(creditsRemaining),
          ...(account.email ? { "x-stockcash-email": account.email } : {}),
        },
        body: raw,
      });
    } catch {
      if (tool && cost > 0) await refund(env, key, tool, cost);
      return json(rpcError(body?.id, -32603, "Backend unreachable."), 502, env);
    }

    const text = await upstream.text();
    const contentType = upstream.headers.get("content-type") || "";

    // Refund when the tool itself failed, so a failed call never costs credits.
    if (tool && cost > 0 && resultIsError(text, contentType)) {
      await refund(env, key, tool, cost);
    }

    const headers = new Headers();
    if (contentType) headers.set("content-type", contentType);
    const session = upstream.headers.get("mcp-session-id");
    if (session) headers.set("mcp-session-id", session);
    for (const [name, value] of Object.entries(cors(env))) headers.set(name, value);

    return new Response(text, { status: upstream.status, headers });
  },
};
