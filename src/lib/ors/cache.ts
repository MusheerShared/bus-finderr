/** Small in-memory LRU cache with coalescing. Interface is ready for Redis/Postgres. */

export interface OrsCache {
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T, ttlMs: number): void;
  clear(): void;
}

interface Entry {
  value: unknown;
  expires: number;
}

const DEFAULT_MAX = 500;

export function createLruCache(max = DEFAULT_MAX): OrsCache {
  const map = new Map<string, Entry>();
  return {
    get<T>(key: string): T | undefined {
      const entry = map.get(key);
      if (!entry) return undefined;
      if (entry.expires < Date.now()) {
        map.delete(key);
        return undefined;
      }
      // Refresh insertion order for LRU eviction.
      map.delete(key);
      map.set(key, entry);
      return entry.value as T;
    },
    set<T>(key: string, value: T, ttlMs: number): void {
      map.delete(key);
      map.set(key, { value, expires: Date.now() + ttlMs });
      while (map.size > max) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
      }
    },
    clear(): void {
      map.clear();
    },
  };
}

const inflightByCache = new WeakMap<OrsCache, Map<string, Promise<unknown>>>();

/** Identical concurrent loads share one upstream call. */
export async function cached<T>(
  cache: OrsCache,
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
): Promise<{ value: T; hit: boolean }> {
  const hit = cache.get<T>(key);
  if (hit !== undefined) return { value: hit, hit: true };

  let inflight = inflightByCache.get(cache);
  if (!inflight) {
    inflight = new Map();
    inflightByCache.set(cache, inflight);
  }
  const combinedKey = `${key}|${ttlMs}`;
  const existing = inflight.get(combinedKey) as Promise<T> | undefined;
  if (existing) return { value: await existing, hit: true };

  const promise = loader().then((value) => {
    cache.set(key, value, ttlMs);
    inflight?.delete(combinedKey);
    return value;
  });
  inflight.set(combinedKey, promise);
  promise.catch(() => inflight?.delete(combinedKey));
  return { value: await promise, hit: false };
}

export const CACHE_TTL = {
  route: 24 * 60 * 60 * 1000,
  geocode: 7 * 24 * 60 * 60 * 1000,
  isochrone: 7 * 24 * 60 * 60 * 1000,
  matrix: 60 * 60 * 1000,
} as const;
