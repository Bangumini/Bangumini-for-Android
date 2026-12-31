import { Storage } from "nsh";

const CACHE_PREFIX = "bangumini-http-";

export async function readCache<T>(key: string): Promise<T | null> {
  try {
    const raw = await Storage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const cached = JSON.parse(raw) as { data: T; cachedAt: number };
    return cached.data ?? null;
  } catch {
    return null;
  }
}

export async function writeCache<T>(key: string, data: T): Promise<void> {
  await Storage.setItem(
    `${CACHE_PREFIX}${key}`,
    JSON.stringify({ data, cachedAt: Date.now() }),
  );
}

export async function clearCache(key: string): Promise<void> {
  await Storage.removeItem(`${CACHE_PREFIX}${key}`);
}
