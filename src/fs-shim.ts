/**
 * In-memory shim for node:fs/promises on Cloudflare Workers.
 * Cloudflare Workers have no filesystem; hosted-mode store profiles and
 * snapshots live here for the lifetime of the isolate (ephemeral).
 * Restoring the service first; persistence can move to Supabase later.
 */
const MEM = new Map<string, string>();

function parentOf(p: string): string {
  const parts = p.replace(/\/+$/, '').split('/');
  parts.pop();
  return parts.join('/');
}

export async function mkdir(path: string, _options?: unknown): Promise<string | undefined> {
  // Directories are implied; every ancestor implicitly exists.
  void _options;
  return undefined;
}

export async function writeFile(path: string, data: string | Uint8Array): Promise<void> {
  MEM.set(path, typeof data === 'string' ? data : new TextDecoder().decode(data));
}

export async function readFile(path: string, options?: { encoding?: string } | string): Promise<string> {
  const content = MEM.get(path);
  if (content === undefined) {
    const err = new Error(`ENOENT: no such file or directory, open '${path}'`) as Error & { code?: string };
    err.code = 'ENOENT';
    throw err;
  }
  // Hosted callers only ever read text; Buffer semantics not needed.
  void options;
  return content;
}

export async function readdir(path: string, _options?: unknown): Promise<string[]> {
  void _options;
  const prefix = path.endsWith('/') ? path : path + '/';
  const names = new Set<string>();
  for (const key of MEM.keys()) {
    if (key.startsWith(prefix)) {
      const rest = key.slice(prefix.length);
      const name = rest.split('/')[0];
      if (name) names.add(name);
    }
  }
  return [...names].sort();
}

export async function rm(path: string, options?: { recursive?: boolean }): Promise<void> {
  void options;
  const prefix = path.endsWith('/') ? path : path + '/';
  for (const key of [...MEM.keys()]) {
    if (key === path || key.startsWith(prefix)) MEM.delete(key);
  }
}
