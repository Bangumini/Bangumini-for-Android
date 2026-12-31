import process from "process";
import { CacheDb } from "bangumini-native";
import type { BangumiImage, CollectionType, UserCollection } from "../../shared/api/types";

export interface SqliteCacheStats {
  backend: string;
  sqlite_version: string;
  path: string;
  kv_count: number;
  collection_count: number;
  task_count: number;
  db_bytes: number;
}

export type PersistentTaskStatus = "pending" | "running" | "failed" | "done";

export interface PersistentTaskRow<T = unknown> {
  id: string;
  kind: string;
  payload: T;
  status: PersistentTaskStatus;
  attemptCount: number;
  lastError: string | null;
  runAfter: number;
  createdAt: number;
  updatedAt: number;
}

let initPromise: Promise<string> | null = null;

export const DEFAULT_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 100;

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
    // ignore cache write failure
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

export async function cleanupExpiredCache(maxAgeMs = DEFAULT_CACHE_TTL_MS): Promise<number> {
  await ensureCacheReady();
  return CacheDb.cleanupExpired(maxAgeMs);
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

export async function readCachedCollection(subjectId: number): Promise<UserCollection | null> {
  try {
    await ensureCacheReady();
    const raw = await CacheDb.getCollection(subjectId);
    return raw ? (JSON.parse(raw) as UserCollection) : null;
  } catch {
    return null;
  }
}

export async function upsertCachedCollection(item: UserCollection): Promise<void> {
  await ensureCacheReady();
  await CacheDb.upsertCollection(JSON.stringify(item));
}

export async function replaceCachedCollections(
  collectionType: CollectionType | 0,
  items: UserCollection[],
): Promise<number> {
  await ensureCacheReady();
  return CacheDb.replaceCollections(collectionType, JSON.stringify(items));
}

export async function upsertPersistentTask(params: {
  id: string;
  kind: string;
  payload: unknown;
  status: PersistentTaskStatus;
  attemptCount: number;
  lastError: string | null;
  runAfter: number;
}): Promise<void> {
  await ensureCacheReady();
  await CacheDb.upsertTask(
    params.id,
    params.kind,
    JSON.stringify(params.payload),
    params.status,
    params.attemptCount,
    params.lastError,
    params.runAfter,
  );
}

export async function listPersistentTasks<T = unknown>(): Promise<PersistentTaskRow<T>[]> {
  try {
    await ensureCacheReady();
    const raw = await CacheDb.listTasks();
    return JSON.parse(raw) as PersistentTaskRow<T>[];
  } catch {
    return [];
  }
}

export async function recoverRunningTasks(): Promise<number> {
  await ensureCacheReady();
  return CacheDb.recoverRunningTasks();
}

export async function deletePersistentTask(id: string): Promise<void> {
  await ensureCacheReady();
  await CacheDb.deleteTask(id);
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
