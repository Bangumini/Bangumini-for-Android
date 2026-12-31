import process from "process";
import { CacheDb } from "bangumini-cache";
import type { BangumiImage, CollectionType, UserCollection } from "../../../shared/api/types";

export interface SqliteCacheStats {
  backend: string;
  sqlite_version: string;
  path: string;
  kv_count: number;
  collection_count: number;
  db_bytes: number;
}

let initPromise: Promise<string> | null = null;

/**
 * 初始化 Rust SQLite（rusqlite bundled）：
 * - Android / 桌面端落盘到 `${process.dataDir}/bangumini.db`
 * - 无头测试环境（dataDir 为 null）自动使用 `:memory:` 内存库
 */
export function ensureCacheReady(): Promise<string> {
  if (!initPromise) {
    const dbPath = process.dataDir ? `${process.dataDir}/bangumini.db` : ":memory:";
    initPromise = CacheDb.init(dbPath);
  }
  return initPromise;
}

export async function readCache<T>(key: string, maxAgeMs = 0): Promise<T | null> {
  try {
    await ensureCacheReady();
    const raw = await CacheDb.getValue(key, maxAgeMs);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function writeCache<T>(key: string, payload: T): Promise<void> {
  try {
    await ensureCacheReady();
    await CacheDb.setValue(key, JSON.stringify(payload));
  } catch {
    // 写入失败不影响主流程
  }
}

export async function deleteCache(key: string): Promise<void> {
  try {
    await ensureCacheReady();
    await CacheDb.deleteValue(key);
  } catch {
    // ignore
  }
}

export async function readCachedCollections(
  collectionType: CollectionType | 0 = 0,
): Promise<UserCollection[]> {
  try {
    await ensureCacheReady();
    const raw = await CacheDb.getCollections(collectionType);
    return JSON.parse(raw) as UserCollection[];
  } catch {
    return [];
  }
}

export async function replaceCachedCollections(
  collectionType: CollectionType | 0,
  items: UserCollection[],
): Promise<number> {
  await ensureCacheReady();
  return CacheDb.replaceCollections(collectionType, JSON.stringify(items));
}

export async function getCacheStats(): Promise<SqliteCacheStats> {
  await ensureCacheReady();
  const raw = await CacheDb.stats();
  return JSON.parse(raw) as SqliteCacheStats;
}

export async function runSqliteBenchmark(rows = 500): Promise<number> {
  await ensureCacheReady();
  return CacheDb.benchmark(rows);
}

export async function clearAllCache(): Promise<number> {
  await ensureCacheReady();
  return CacheDb.clearAll();
}

export function getPreferredCoverUrl(images?: Partial<BangumiImage> | null): string | null {
  if (!images) return null;
  const candidate = images.common || images.large || images.medium || images.small || images.grid;
  if (!candidate) return null;
  return candidate.replace(/^http:\/\//i, "https://");
}
