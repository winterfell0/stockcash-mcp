import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { hostedContext } from './hosted-context.js';
import type { Settings } from './types.js';

/**
 * Store profiles live on the seller's machine — never on a server.
 * Override the location with STOCKCASH_HOME (used by tests).
 *
 * Hosted mode keeps every account in its own directory under
 * `<STOCKCASH_HOME>/users/<uuid>`, so two customers can never read each
 * other's profiles or snapshots. The gateway supplies the id with an internal
 * token; it is validated here as a UUID before it touches a path.
 */
export function stockcashHome(): string {
  const override = process.env.STOCKCASH_HOME?.trim();
  const base = override && override.length > 0 ? override : join(homedir(), '.stockcash-mcp');
  const hosted = hostedContext();
  if (!hosted) return base;
  const id = hosted.userId;
  if (!/^[0-9a-fA-F-]{36}$/.test(id)) {
    throw new Error('Hosted user id is malformed; refusing to pick a storage path.');
  }
  return join(base, 'users', id);
}

export function storesDir(): string {
  return join(stockcashHome(), 'stores');
}

export function profilePath(slug: string): string {
  return join(storesDir(), `${slug}.json`);
}

export function snapshotsDir(slug: string): string {
  return join(storesDir(), slug, 'snapshots');
}

/** "Cedar & Clay" is not a safe file name. Slugs are lowercase [a-z0-9-]. */
export function normaliseStoreName(name: string): { slug: string; display: string } {
  const display = name.trim();
  if (display.length === 0) throw new Error('Store name cannot be empty.');
  if (display.length > 60) throw new Error('Store name is too long (max 60 characters).');
  const slug = display
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length === 0) {
    throw new Error(
      `Store name "${display}" has no letters or numbers — use something like "cedar-clay".`,
    );
  }
  return { slug, display };
}

export type StoreProfile = {
  version: 1;
  name: string;
  slug: string;
  currency: string;
  inventoryPath: string | null;
  ordersPath: string | null;
  settings: Partial<Settings>;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

export type SaveStoreInput = {
  name: string;
  currency?: string;
  inventoryPath?: string | null;
  ordersPath?: string | null;
  settings?: Partial<Settings>;
  notes?: string;
};

export async function saveStore(input: SaveStoreInput): Promise<StoreProfile> {
  const { slug, display } = normaliseStoreName(input.name);
  const existing = await loadStore(slug, { silent: true });
  const now = new Date().toISOString();

  const profile: StoreProfile = {
    version: 1,
    name: display,
    slug,
    currency: (input.currency ?? existing?.currency ?? 'USD').toUpperCase(),
    inventoryPath:
      input.inventoryPath !== undefined ? input.inventoryPath : (existing?.inventoryPath ?? null),
    ordersPath: input.ordersPath !== undefined ? input.ordersPath : (existing?.ordersPath ?? null),
    settings: { ...(existing?.settings ?? {}), ...(input.settings ?? {}) },
    notes: input.notes ?? existing?.notes ?? '',
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  await mkdir(storesDir(), { recursive: true });
  await writeFile(profilePath(slug), `${JSON.stringify(profile, null, 2)}\n`, 'utf8');
  return profile;
}

export async function loadStore(
  name: string,
  options: { silent?: boolean } = {},
): Promise<StoreProfile | null> {
  const { slug } = normaliseStoreName(name);
  try {
    const raw = await readFile(profilePath(slug), 'utf8');
    return JSON.parse(raw) as StoreProfile;
  } catch (error) {
    if (options.silent) return null;
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      throw new Error(
        `No store profile named "${name}". Create one with store_profile {action:"save", name:"${slug}"}.`,
      );
    }
    throw error;
  }
}

export async function listStores(): Promise<StoreProfile[]> {
  let entries: string[];
  try {
    entries = await readdir(storesDir());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }

  const profiles: StoreProfile[] = [];
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue;
    try {
      const raw = await readFile(join(storesDir(), entry), 'utf8');
      profiles.push(JSON.parse(raw) as StoreProfile);
    } catch {
      // A corrupt profile should not break the listing.
    }
  }
  return profiles.sort((a, b) => a.name.localeCompare(b.name));
}

export async function deleteStore(
  name: string,
  options: { purgeHistory?: boolean } = {},
): Promise<{ removed: boolean; slug: string }> {
  const { slug } = normaliseStoreName(name);
  let removed = false;
  try {
    await rm(profilePath(slug));
    removed = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  if (options.purgeHistory) {
    await rm(snapshotsDir(slug), { recursive: true, force: true });
  }
  return { removed, slug };
}
