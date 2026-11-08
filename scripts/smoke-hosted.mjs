#!/usr/bin/env node
/**
 * Hosted-mode smoke test: per-user state + plan headers over HTTP.
 *
 *   npm run build && npm run smoke:hosted
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 8931;
const TOKEN = "smoke-internal-token";
const HOME = mkdtempSync(join(tmpdir(), "stockcash-hosted-"));
const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";

const child = spawn(process.execPath, ["dist/index.js", "--http", "--port", String(PORT)], {
  env: { ...process.env, MCP_INTERNAL_TOKEN: TOKEN, STOCKCASH_HOME: HOME },
  stdio: ["ignore", "ignore", "inherit"],
});

async function waitForHealth() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (response.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("server did not start");
}

function headers(user, plan, features, maxSkus, maxStores) {
  return {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "x-internal-token": TOKEN,
    "x-stockcash-user": user,
    "x-stockcash-plan": plan,
    "x-stockcash-features": features,
    "x-stockcash-max-skus": maxSkus,
    "x-stockcash-max-stores": maxStores,
    "x-stockcash-credits": "100",
  };
}

let id = 0;
async function call(user, plan, features, maxSkus, maxStores, body) {
  const response = await fetch(`http://127.0.0.1:${PORT}/mcp`, {
    method: "POST",
    headers: headers(user, plan, features, maxSkus, maxStores),
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, text };
}

function csv(rows) {
  const header = "sku,title,on_hand,unit_cost,price\n";
  return header + rows.map((i) => `SKU-${i},Item ${i},10,5,20`).join("\n") + "\n";
}

try {
  await waitForHealth();

  const init = await call(USER_A, "free", "reports,trend,json", "50", "1", {
    jsonrpc: "2.0",
    id: id++,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "0" } },
  });
  assert.equal(init.status, 200, init.text);

  const list = await call(USER_A, "free", "reports,trend,json", "50", "1", {
    jsonrpc: "2.0",
    id: id++,
    method: "tools/list",
  });
  assert.ok(list.text.includes("analyze_inventory"), "tools list");

  const blocked = await call(USER_A, "free", "reports,trend,json", "50", "1", {
    jsonrpc: "2.0",
    id: id++,
    method: "tools/call",
    params: { name: "portfolio_digest", arguments: {} },
  });
  assert.ok(blocked.text.includes("does not include"), `free plan should block portfolio: ${blocked.text}`);

  const allowed = await call(USER_A, "pro", "reports,trend,snapshot,digest,portfolio,json", "unlimited", "unlimited", {
    jsonrpc: "2.0",
    id: id++,
    method: "tools/call",
    params: { name: "portfolio_digest", arguments: {} },
  });
  assert.ok(allowed.text.includes("# Portfolio digest"), `pro should allow portfolio: ${allowed.text}`);

  const tooMany = await call(USER_A, "free", "reports,trend,json", "50", "1", {
    jsonrpc: "2.0",
    id: id++,
    method: "tools/call",
    params: {
      name: "analyze_inventory",
      arguments: {
        inventoryCsv: csv(Array.from({ length: 51 }, (_, i) => i)),
        ordersCsv: "order_date,sku,quantity\n2026-11-01,SKU-1,1\n",
      },
    },
  });
  assert.ok(tooMany.text.includes("up to 50 SKUs"), `free SKU cap should apply: ${tooMany.text}`);

  const save = await call(USER_A, "pro", "reports,trend,snapshot,digest,portfolio,json", "unlimited", "unlimited", {
    jsonrpc: "2.0",
    id: id++,
    method: "tools/call",
    params: { name: "store_profile", arguments: { action: "save", name: "user-a-store" } },
  });
  assert.ok(save.text.includes("user-a-store"), `save failed: ${save.text}`);

  const listB = await call(USER_B, "pro", "reports,trend,snapshot,digest,portfolio,json", "unlimited", "unlimited", {
    jsonrpc: "2.0",
    id: id++,
    method: "tools/call",
    params: { name: "store_profile", arguments: { action: "list" } },
  });
  assert.ok(!listB.text.includes("user-a-store"), `user B must not see A stores: ${listB.text}`);

  const listA = await call(USER_A, "pro", "reports,trend,snapshot,digest,portfolio,json", "unlimited", "unlimited", {
    jsonrpc: "2.0",
    id: id++,
    method: "tools/call",
    params: { name: "store_profile", arguments: { action: "list" } },
  });
  assert.ok(listA.text.includes("user-a-store"), `user A should see its store: ${listA.text}`);

  console.log("HOSTED SMOKE PASSED");
} finally {
  child.kill("SIGTERM");
  rmSync(HOME, { recursive: true, force: true });
}
