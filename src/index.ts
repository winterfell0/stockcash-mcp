#!/usr/bin/env node
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

import { SERVER_NAME, SERVER_VERSION } from './config.js';
import { runWithHostedContext } from './hosted-context.js';
import type { HostedContext } from './hosted-context.js';
import type { Feature } from './license.js';
import { analyze } from './core.js';
import { buildDemoDataset } from './demo.js';
import { formatFullReport, formatJson } from './format.js';
import { createServer } from './server.js';

const args = process.argv.slice(2);
const hasFlag = (flag: string) => args.includes(flag);

function flagValue(flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  return args[index + 1];
}

/* -------------------------------------------------------------------------- */
/* Demo mode: print a full report and exit (handy for screenshots)            */
/* -------------------------------------------------------------------------- */

if (hasFlag('--demo') && !hasFlag('--http')) {
  const demo = buildDemoDataset();
  const analysis = analyze({
    inventory: demo.inventory,
    orders: demo.orders,
    referenceDate: demo.referenceDate,
  });
  const output = hasFlag('--json') ? formatJson(analysis) : formatFullReport(analysis);
  process.stdout.write(`${output}\n`);
  process.exit(0);
}

/* -------------------------------------------------------------------------- */
/* HTTP mode: stateless Streamable HTTP at POST /mcp                          */
/* -------------------------------------------------------------------------- */

const FEATURES: Feature[] = ['reports', 'trend', 'snapshot', 'digest', 'portfolio', 'json'];

function header(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function parseLimit(value: string): number | null {
  if (!value || value === 'null' || value === 'unlimited') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** Builds per-request identity from the gateway's internal headers. */
function hostedFromHeaders(headers: NodeJS.Dict<string | string[]>): HostedContext | null {
  if (!process.env.MCP_INTERNAL_TOKEN?.trim()) return null;
  const userId = header(headers['x-stockcash-user']).trim();
  if (!userId) return null;
  const plan = header(headers['x-stockcash-plan']).trim() === 'pro' ? 'pro' : 'free';
  const rawFeatures = header(headers['x-stockcash-features'])
    .split(',')
    .map((feature) => feature.trim())
    .filter((feature): feature is Feature => (FEATURES as string[]).includes(feature));
  const analyses = header(headers['x-stockcash-analyses'] ?? headers['x-stockcash-credits']).trim();

  return {
    userId,
    plan,
    features: rawFeatures.length > 0 ? rawFeatures : plan === 'pro' ? [...FEATURES] : ['reports', 'trend', 'json'],
    maxSkus: parseLimit(header(headers['x-stockcash-max-skus'])),
    maxStores: parseLimit(header(headers['x-stockcash-max-stores'])),
    analysesRemaining: analyses === '' || analyses === 'null' ? null : Number(analyses),
    email: header(headers['x-stockcash-email']).trim() || null,
  };
}

async function startHttp(port: number): Promise<void> {
  const internalToken = process.env.MCP_INTERNAL_TOKEN?.trim();
  const httpServer = createHttpServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type, mcp-session-id, accept, authorization',
      'access-control-expose-headers': 'mcp-session-id',
    };

    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors).end();
      return;
    }

    if (url.pathname === '/health') {
      res
        .writeHead(200, { ...cors, 'content-type': 'application/json' })
        .end(
          JSON.stringify({
            name: SERVER_NAME,
            version: SERVER_VERSION,
            status: 'ok',
            transport: 'streamable-http',
            endpoint: '/mcp',
          }),
        );
      return;
    }

    if (url.pathname !== '/mcp') {
      res.writeHead(404, { ...cors, 'content-type': 'application/json' }).end(
        JSON.stringify({ error: 'not_found', hint: 'MCP endpoint is POST /mcp, health is GET /health' }),
      );
      return;
    }

    // Hosted mode: only the gateway should reach this process.
    if (internalToken) {
      const provided = req.headers['x-internal-token'];
      if (typeof provided !== 'string' || provided !== internalToken) {
        res.writeHead(401, { ...cors, 'content-type': 'application/json' }).end(
          JSON.stringify({ error: 'unauthorized', hint: 'Use the public gateway endpoint.' }),
        );
        return;
      }
    }

    if (req.method !== 'POST') {
      res.writeHead(405, { ...cors, 'content-type': 'application/json', allow: 'POST' }).end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32000, message: 'Method not allowed in stateless mode. Use POST.' },
        }),
      );
      return;
    }

    let body: unknown;
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const raw = Buffer.concat(chunks).toString('utf8');
      body = raw.trim() ? JSON.parse(raw) : undefined;
    } catch {
      res.writeHead(400, { ...cors, 'content-type': 'application/json' }).end(
        JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }),
      );
      return;
    }

    for (const [key, value] of Object.entries(cors)) res.setHeader(key, value);

    const server = createServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      const hosted = hostedFromHeaders(req.headers);
      if (hosted) {
        await runWithHostedContext(hosted, () =>
          transport.handleRequest(req as IncomingMessage, res as ServerResponse, body),
        );
      } else {
        await transport.handleRequest(req as IncomingMessage, res as ServerResponse, body);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[${SERVER_NAME}] request failed: ${message}`);
      if (!res.headersSent) {
        res.writeHead(500, { ...cors, 'content-type': 'application/json' }).end(
          JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32603, message } }),
        );
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, () => resolve());
  });

  console.error(
    `[${SERVER_NAME}] v${SERVER_VERSION} listening on http://127.0.0.1:${port}/mcp (health: /health)`,
  );
}

/* -------------------------------------------------------------------------- */
/* Entry                                                                      */
/* -------------------------------------------------------------------------- */

if (hasFlag('--http') || process.env.MCP_TRANSPORT === 'http') {
  const port = Number(flagValue('--port') ?? process.env.PORT ?? 8787);
  await startHttp(Number.isFinite(port) ? port : 8787);
} else {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[${SERVER_NAME}] v${SERVER_VERSION} running on stdio`);
}
