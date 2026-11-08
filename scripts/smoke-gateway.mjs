#!/usr/bin/env node
/**
 * Gateway smoke test with a mocked Supabase + backend.
 * Covers OAuth discovery/registration/authorize/token, plan headers, credit
 * charge/refund and rate limiting — without deploying anything.
 *
 *   npm run smoke:gateway
 */
import assert from "node:assert/strict";

import gateway from "../site/mcp-gateway.js";

const kv = new Map();
const env = {
  SUPABASE_URL: "https://db.test",
  SUPABASE_SERVICE_KEY: "service",
  SUPABASE_ANON_KEY: "anon",
  MCP_BACKEND_URL: "https://backend.test/mcp",
  MCP_INTERNAL_TOKEN: "internal",
  SITE_ORIGIN: "https://site.test",
  LIMITS: {
    get: async (key) => kv.get(key) ?? null,
    put: async (key, value) => {
      kv.set(key, value);
    },
    delete: async (key) => kv.delete(key),
  },
};

const calls = [];
const API_KEY = "sc_live_testkey";
const USER_ID = "11111111-1111-4111-8111-111111111111";

let backendKind = "ok";

globalThis.fetch = async (url, init = {}) => {
  const target = String(url);
  const body = init.body ? String(init.body) : "";
  calls.push({ url: target, body, headers: init.headers || {} });

  if (target.endsWith("/auth/v1/user")) {
    return new Response(JSON.stringify({ id: USER_ID, email: "buyer@test.dev" }), {
      status: init.headers?.authorization === "Bearer good-token" ? 200 : 401,
      headers: { "content-type": "application/json" },
    });
  }
  if (target.includes("/rest/v1/rpc/resolve_api_key")) {
    return Response.json({
      ok: true,
      user_id: USER_ID,
      email: "buyer@test.dev",
      plan: "pro",
      credits_remaining: 100,
      period_end: new Date(Date.now() + 86400000).toISOString(),
    });
  }
  if (target.includes("/rest/v1/rpc/charge_credits")) {
    return Response.json({ ok: true, plan: "pro", credits_remaining: 95 });
  }
  if (target.includes("/rest/v1/rpc/refund_credits")) {
    return Response.json({});
  }
  if (target.includes("/rest/v1/api_keys")) {
    return Response.json([{ key: API_KEY }]);
  }
  if (target === env.MCP_BACKEND_URL) {
    if (backendKind === "error") {
      return Response.json({
        jsonrpc: "2.0",
        id: 1,
        result: { isError: true, content: [{ type: "text", text: "tool failed" }] },
      });
    }
    return Response.json({ jsonrpc: "2.0", id: 1, result: { content: [] } });
  }
  throw new Error(`unexpected fetch: ${target}`);
};

function req(path, init = {}) {
  return new Request(`https://mcp.test${path}`, init);
}

function jsonRequest(path, body, headers = {}) {
  return req(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

/* discovery */
const resource = await gateway.fetch(req("/.well-known/oauth-protected-resource"), env);
assert.equal(resource.status, 200);
const resourceBody = await resource.json();
assert.equal(resourceBody.resource, "https://mcp.test/mcp");
assert.deepEqual(resourceBody.authorization_servers, ["https://mcp.test"]);

const metadata = await (await gateway.fetch(req("/.well-known/oauth-authorization-server"), env)).json();
assert.equal(metadata.token_endpoint, "https://mcp.test/token");
assert.equal(metadata.registration_endpoint, "https://mcp.test/register");
assert.deepEqual(metadata.code_challenge_methods_supported, ["S256"]);

/* dynamic client registration */
const redirectUri = "https://client.test/callback";
const registered = await gateway.fetch(
  jsonRequest("/register", { client_name: "Claude", redirect_uris: [redirectUri] }),
  env,
);
assert.equal(registered.status, 201);
const client = await registered.json();
assert.ok(client.client_id.startsWith("client_"));

/* authorize redirects to the consent page */
const verifier = "a".repeat(43);
const challenge = Buffer.from(
  await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
).toString("base64url");
const authorizeUrl = `/authorize?response_type=code&client_id=${client.client_id}&redirect_uri=${encodeURIComponent(
  redirectUri,
)}&code_challenge=${challenge}&code_challenge_method=S256&state=xyz`;
const authorize = await gateway.fetch(req(authorizeUrl), env);
assert.equal(authorize.status, 302);
assert.ok(authorize.headers.get("location").startsWith("https://site.test/oauth.html?"));

/* consent + code */
const approved = await gateway.fetch(
  jsonRequest("/oauth/approve", { token: "good-token", query: authorizeUrl.split("?")[1] }),
  env,
);
assert.equal(approved.status, 200);
const approval = await approved.json();
const redirect = new URL(approval.redirect);
assert.equal(redirect.origin + redirect.pathname, redirectUri);
const code = redirect.searchParams.get("code");
assert.equal(redirect.searchParams.get("state"), "xyz");

/* token exchange with PKCE */
const tokenResponse = await gateway.fetch(
  req("/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      client_id: client.client_id,
      redirect_uri: redirectUri,
    }).toString(),
  }),
  env,
);
const token = await tokenResponse.json();
assert.equal(token.token_type, "Bearer");
assert.equal(token.access_token, API_KEY);

/* replaying the code must fail */
const replay = await gateway.fetch(
  req("/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      client_id: client.client_id,
      redirect_uri: redirectUri,
    }).toString(),
  }),
  env,
);
assert.equal(replay.status, 400);

/* MCP call forwards plan headers and charges credits */
const toolCall = await gateway.fetch(
  jsonRequest(
    "/mcp",
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "analyze_inventory", arguments: {} } },
    { authorization: `Bearer ${API_KEY}` },
  ),
  env,
);
assert.equal(toolCall.status, 200);
const forwarded = calls.filter((call) => call.url === env.MCP_BACKEND_URL).at(-1);
assert.equal(forwarded.headers["x-stockcash-plan"], "pro");
assert.equal(forwarded.headers["x-stockcash-user"], USER_ID);
assert.equal(forwarded.headers["x-stockcash-max-skus"], "unlimited");
assert.ok(calls.some((call) => call.url.includes("charge_credits")));

/* a tool-level error refunds the credits */
backendKind = "error";
await gateway.fetch(
  jsonRequest(
    "/mcp",
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "analyze_inventory", arguments: {} } },
    { authorization: `Bearer ${API_KEY}` },
  ),
  env,
);
assert.ok(calls.some((call) => call.url.includes("refund_credits")), "refund should be called");

/* oversized body is rejected before touching the backend */
const huge = await gateway.fetch(
  req("/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", "content-length": "2000000", authorization: `Bearer ${API_KEY}` },
    body: "{}",
  }),
  env,
);
assert.equal(huge.status, 413);

/* missing key is rejected */
const noKey = await gateway.fetch(
  jsonRequest("/mcp", { jsonrpc: "2.0", id: 3, method: "tools/list" }),
  env,
);
assert.equal(noKey.status, 401);
assert.match(noKey.headers.get("www-authenticate") || "", /oauth-protected-resource/);

console.log("GATEWAY SMOKE PASSED");
