import { AsyncLocalStorage } from 'node:async_hooks';

import type { Feature } from './license.js';

/**
 * Per-request identity in hosted mode.
 *
 * The public gateway authenticates the API key and forwards these values with
 * the internal token. The backend trusts them only because `MCP_INTERNAL_TOKEN`
 * matched; local stdio runs without any context.
 */
export type HostedContext = {
  userId: string;
  plan: 'free' | 'pro';
  features: Feature[];
  maxSkus: number | null;
  maxStores: number | null;
  analysesRemaining: number | null;
  email: string | null;
};

const storage = new AsyncLocalStorage<HostedContext>();

export function runWithHostedContext<T>(context: HostedContext, fn: () => T): T {
  return storage.run(context, fn);
}

export function hostedContext(): HostedContext | null {
  return storage.getStore() ?? null;
}

export function isHosted(): boolean {
  return storage.getStore() !== undefined;
}
