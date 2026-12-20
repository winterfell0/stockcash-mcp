/**
 * Cloudflare Workers entry for stockcash-mcp (hosted backend).
 *
 * Replaces the Node --http server (src/index.ts) that used to run on Railway.
 * The gateway (stockcash-mcp-gateway) POSTs a single stateless JSON-RPC
 * message and awaits JSON, so we bypass StreamableHTTPServerTransport with a
 * minimal inline transport: connect server -> feed message -> capture reply.
 *
 * Bindings required (plain_text):
 *   MCP_INTERNAL_TOKEN          shared secret with the gateway
 *   SUPABASE_URL                https://gxunyurokttfdfjubmni.supabase.co
 *   SUPABASE_SERVICE_KEY        service key (datasets)
 *   STOCKCASH_LICENSE_PUBLIC_KEY  Ed25519 public key (license verify)
 */
import { createServer } from './server.js';
import { runWithHostedContext } from './hosted-context.js';
import type { HostedContext } from './hosted-context.js';
import type { Feature } from './license.js';
import { SERVER_NAME, SERVER_VERSION } from './config.js';

type JsonRpcMessage = {
  jsonrpc: '2.0';
  id?: string | number | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: unknown;
};

const FEATURES: Feature[] = ['reports', 'trend', 'reorder', 'snapshot', 'digest', 'portfolio', 'json'];

function parseLimit(value: string): number | null {
  if (!value || value === 'null' || value === 'unlimited') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** Builds per-request identity from the gateway's internal headers. */
function hostedFromHeaders(headers: Headers): HostedContext | null {
  if (!process.env.MCP_INTERNAL_TOKEN?.trim()) return null;
  const userId = (headers.get('x-stockcash-user') ?? '').trim();
  if (!userId) return null;
  const plan = (headers.get('x-stockcash-plan') ?? '').trim() === 'pro' ? 'pro' : 'free';
  const rawFeatures = (headers.get('x-stockcash-features') ?? '')
    .split(',')
    .map((feature) => feature.trim())
    .filter((feature): feature is Feature => (FEATURES as string[]).includes(feature));
  const analyses = (headers.get('x-stockcash-analyses') ?? headers.get('x-stockcash-credits') ?? '').trim();

  return {
    userId,
    plan,
    features: rawFeatures.length > 0 ? rawFeatures : plan === 'pro' ? [...FEATURES] : ['reports', 'trend', 'json'],
    maxSkus: parseLimit((headers.get('x-stockcash-max-skus') ?? '').trim()),
    maxStores: parseLimit((headers.get('x-stockcash-max-stores') ?? '').trim()),
    analysesRemaining: analyses === '' || analyses === 'null' ? null : Number(analyses),
    email: (headers.get('x-stockcash-email') ?? '').trim() || null,
  };
}

/**
 * Minimal transport: the server's Protocol sets onmessage/onerror/onclose via
 * connect(); we feed one message and capture the matching response.
 */
class InlineTransport {
  onmessage?: (message: JsonRpcMessage) => void;
  onerror?: (error: Error) => void;
  onclose?: () => void;

  private pending = new Map<string | number, (response: JsonRpcMessage) => void>();

  async start(): Promise<void> {}

  async send(message: JsonRpcMessage): Promise<void> {
    if (message.id !== undefined && message.id !== null && this.pending.has(message.id)) {
      const resolve = this.pending.get(message.id)!;
      this.pending.delete(message.id);
      resolve(message);
    }
    // Notifications from server side are dropped (gateway ignores them).
  }

  async close(): Promise<void> {
    this.onclose?.();
  }

  feed(message: JsonRpcMessage): Promise<JsonRpcMessage | null> {
    return new Promise((resolve) => {
      if (message.id === undefined || message.id === null) {
        // Notification: no response expected.
        try {
          this.onmessage?.(message);
        } catch {
          // ignore
        }
        resolve(null);
        return;
      }
      const id = message.id;
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          resolve({ jsonrpc: '2.0', id, error: { code: -32000, message: 'request timed out' } });
        }
      }, 30_000);
      this.pending.set(id, (response) => {
        clearTimeout(timer);
        resolve(response);
      });
      try {
        this.onmessage?.(message);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ jsonrpc: '2.0', id, error: { code: -32603, message: String(error) } });
      }
    });
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function copyBindingsToProcessEnv(env: Record<string, unknown>): Promise<void> {
  const keys = ['MCP_INTERNAL_TOKEN', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'STOCKCASH_LICENSE_PUBLIC_KEY'];
  for (const key of keys) {
    const value = env[key];
    if (typeof value === 'string' && value.length > 0 && !process.env[key]) {
      process.env[key] = value;
    }
  }
  // Hosted snapshot storage for weekly_digest (see src/history.ts). Non-string
  // bindings cannot live in process.env, so they ride on globalThis instead.
  if (env.SNAPSHOTS && typeof (env.SNAPSHOTS as { get?: unknown }).get === 'function') {
    (globalThis as Record<string, unknown>).__STOCKCASH_SNAPSHOTS_KV = env.SNAPSHOTS;
  }
}

export default {
  async fetch(request: Request, env: Record<string, unknown>): Promise<Response> {
    await copyBindingsToProcessEnv(env);
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/health') {
      return json({
        name: SERVER_NAME,
        version: SERVER_VERSION,
        status: 'ok',
        transport: 'worker-inline',
        endpoint: '/mcp',
      });
    }

    if (request.method !== 'POST' || url.pathname !== '/mcp') {
      return json({ error: 'not found — use POST /mcp or GET /health' }, 404);
    }

    const token = process.env.MCP_INTERNAL_TOKEN?.trim();
    // Fail CLOSED: a missing shared secret must never turn this worker into an
    // open proxy. The gateway is the only legitimate caller.
    if (!token || request.headers.get('x-internal-token') !== token) {
      return json({ error: 'unauthorized' }, 401);
    }

    let body: JsonRpcMessage | JsonRpcMessage[];
    try {
      body = (await request.json()) as JsonRpcMessage | JsonRpcMessage[];
    } catch {
      return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
    }

    const hosted = hostedFromHeaders(request.headers);
    const messages = Array.isArray(body) ? body : [body];

    const server = createServer();
    const transport = new InlineTransport();
    await server.connect(transport);

    const handleAll = async (): Promise<JsonRpcMessage[]> => {
      const responses: JsonRpcMessage[] = [];
      for (const message of messages) {
        const response = await transport.feed(message);
        if (response) responses.push(response);
      }
      return responses;
    };

    try {
      const responses = hosted ? await runWithHostedContext(hosted, handleAll) : await handleAll();
      if (responses.length === 0) return new Response(null, { status: 202 });
      return json(responses.length === 1 ? responses[0] : responses);
    } catch (error) {
      return json({ jsonrpc: '2.0', id: null, error: { code: -32603, message: String(error) } }, 500);
    } finally {
      try {
        await server.close();
      } catch {
        // ignore
      }
    }
  },
};
