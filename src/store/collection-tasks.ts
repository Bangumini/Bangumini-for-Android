import { effect, lifecycle, signal } from "nsh";
import {
  getAllEpisodes,
  getUserCollection,
  patchSubjectEpisodes,
  postUserCollection,
} from "../../shared/api/client";
import type { CollectionType, Subject, UserCollection } from "../../shared/api/types";
import { applyCollectionPatch, type CollectionPatch } from "../../shared/collection-cache";
import {
  deletePersistentTask,
  listPersistentTasks,
  readCachedCollection,
  recoverRunningTasks,
  upsertCachedCollection,
  upsertPersistentTask,
  type PersistentTaskRow,
} from "./cache";

const RETRY_BASE_DELAY_MS = 30_000;
const RETRY_MAX_DELAY_MS = 30 * 60_000;

export type CollectionTaskKind = "set-collection-type" | "complete-progress";

export interface SetCollectionTypePayload {
  username: string;
  subjectId: number;
  subjectTitle: string;
  previousType?: CollectionType;
  nextType: CollectionType;
  subject?: Subject;
}

export interface CompleteProgressPayload {
  username: string;
  subjectId: number;
  subjectTitle: string;
  previousType?: CollectionType;
  targetEp: number;
  totalEp: number;
  ensureWatching: boolean;
  markWatched: boolean;
  subject?: Subject;
}

export function synthesizeFallbackCollection(
  subject: Subject,
  type: CollectionType = 1,
  epStatus = 0,
): UserCollection {
  return {
    updated_at: new Date().toISOString(),
    tags: [],
    subject,
    subject_id: subject.id,
    vol_status: 0,
    ep_status: epStatus,
    subject_type: subject.type,
    type,
    rate: 0,
    private: false,
  };
}

export type CollectionTaskPayload = SetCollectionTypePayload | CompleteProgressPayload;

export type CollectionTask =
  | (PersistentTaskRow<SetCollectionTypePayload> & { kind: "set-collection-type" })
  | (PersistentTaskRow<CompleteProgressPayload> & { kind: "complete-progress" });

type CollectionUpdatedListener = (collection: UserCollection, username: string) => void;

const tasksSignal = signal<CollectionTask[]>([]);
const collectionUpdatedListeners = new Set<CollectionUpdatedListener>();

let workerStarted = false;
let workerRunning = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

export const collectionTasks = () => tasksSignal();

export function subscribeCollectionSynced(listener: CollectionUpdatedListener): () => void {
  collectionUpdatedListeners.add(listener);
  return () => {
    collectionUpdatedListeners.delete(listener);
  };
}

export function notifyCollectionSynced(collection: UserCollection, username: string) {
  for (const listener of collectionUpdatedListeners) {
    listener(collection, username);
  }
}

export function getOptimisticPatchForSubject(
  subjectId: number,
  tasks: readonly CollectionTask[] = tasksSignal(),
): CollectionPatch | null {
  const matching = tasks
    .filter((task) => task.payload.subjectId === subjectId && task.status !== "done")
    .sort((a, b) => a.updatedAt - b.updatedAt || a.createdAt - b.createdAt);
  if (matching.length === 0) return null;

  let patch: CollectionPatch = {};
  for (const task of matching) {
    if (task.kind === "set-collection-type") {
      patch = { ...patch, type: task.payload.nextType };
    } else if (task.kind === "complete-progress") {
      const nextPatch: CollectionPatch = {
        ...patch,
        ep_status: task.payload.targetEp,
      };
      if (task.payload.markWatched) {
        nextPatch.type = 2;
      } else if (task.payload.ensureWatching) {
        nextPatch.type = 3;
      }
      patch = nextPatch;
    }
  }
  return patch;
}

export async function refreshTaskQueueSnapshot(): Promise<CollectionTask[]> {
  const rows = await listPersistentTasks<CollectionTaskPayload>();
  const valid = rows.filter(
    (row): row is CollectionTask =>
      (row.kind === "set-collection-type" || row.kind === "complete-progress") &&
      typeof row.payload?.subjectId === "number",
  );
  tasksSignal.set(valid);
  return valid;
}

export function startCollectionTaskWorker() {
  if (workerStarted) return;
  workerStarted = true;

  void recoverRunningTasks()
    .then(() => refreshTaskQueueSnapshot())
    .then(() => void drainQueue())
    .catch(() => {});

  effect(() => {
    if (lifecycle() === "active") {
      queueMicrotask(() => {
        void drainQueue();
      });
    }
  });
}

export async function enqueueSetCollectionType(
  payload: SetCollectionTypePayload,
): Promise<CollectionTask> {
  const baseId = `set-collection-type:${payload.username}:${payload.subjectId}`;
  const existing = tasksSignal().find((t) => t.id === baseId);
  const id = existing?.status === "running" ? `${baseId}:${Date.now()}` : baseId;
  const now = Date.now();

  await upsertPersistentTask({
    id,
    kind: "set-collection-type",
    payload,
    status: "pending",
    attemptCount: 0,
    lastError: null,
    runAfter: now,
  });

  const list = await refreshTaskQueueSnapshot();
  void drainQueue();
  return list.find((t) => t.id === id) ?? list[list.length - 1];
}

export async function enqueueCompleteProgress(
  payload: CompleteProgressPayload,
): Promise<CollectionTask> {
  const baseId = `complete-progress:${payload.username}:${payload.subjectId}`;
  const existing = tasksSignal().find((t) => t.id === baseId);
  const id = existing?.status === "running" ? `${baseId}:${Date.now()}` : baseId;
  const now = Date.now();

  await upsertPersistentTask({
    id,
    kind: "complete-progress",
    payload,
    status: "pending",
    attemptCount: 0,
    lastError: null,
    runAfter: now,
  });

  const list = await refreshTaskQueueSnapshot();
  void drainQueue();
  return list.find((t) => t.id === id) ?? list[list.length - 1];
}

export async function retryCollectionTask(id: string): Promise<void> {
  const task = tasksSignal().find((t) => t.id === id);
  if (!task) return;
  await upsertPersistentTask({
    id: task.id,
    kind: task.kind,
    payload: task.payload,
    status: "pending",
    attemptCount: task.attemptCount,
    lastError: null,
    runAfter: Date.now(),
  });
  await refreshTaskQueueSnapshot();
  void drainQueue();
}

export async function dismissCollectionTask(id: string): Promise<void> {
  await deletePersistentTask(id);
  await refreshTaskQueueSnapshot();
}

function scheduleNextRetry(tasks: readonly CollectionTask[]) {
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  const now = Date.now();
  const nextRunAfter = tasks
    .filter((t) => t.status === "pending" || t.status === "failed")
    .reduce<number | null>((min, t) => (min === null || t.runAfter < min ? t.runAfter : min), null);

  if (nextRunAfter === null) return;
  const delay = Math.max(500, nextRunAfter - now);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void drainQueue();
  }, delay);
}

async function executeTask(task: CollectionTask): Promise<void> {
  const { username, subjectId } = task.payload;

  if (task.kind === "set-collection-type") {
    await postUserCollection(subjectId, { type: task.payload.nextType });
  } else {
    const { targetEp, ensureWatching, markWatched } = task.payload;
    if (ensureWatching) {
      await postUserCollection(subjectId, { type: 3 });
    }
    const episodesResp = await getAllEpisodes(subjectId);
    const mainEpisodes = (episodesResp.data ?? [])
      .filter((ep) => ep.type === 0)
      .sort((a, b) => a.sort - b.sort);

    if (mainEpisodes.length > 0) {
      const watchedIds = mainEpisodes.slice(0, targetEp).map((ep) => ep.id);
      const unwatchedIds = mainEpisodes.slice(targetEp).map((ep) => ep.id);
      if (watchedIds.length > 0) {
        await patchSubjectEpisodes(subjectId, { episode_id: watchedIds, type: 2 });
      }
      if (unwatchedIds.length > 0) {
        await patchSubjectEpisodes(subjectId, { episode_id: unwatchedIds, type: 0 });
      }
    }

    if (markWatched) {
      await postUserCollection(subjectId, { type: 2 });
    }
  }

  const confirmedPatch = getOptimisticPatchForSubject(subjectId, [task]);

  try {
    const synced = await getUserCollection(username, subjectId);
    let enriched: UserCollection =
      task.payload.subject && (!synced.subject.total_episodes || !synced.subject.eps)
        ? {
            ...synced,
            subject: {
              ...synced.subject,
              total_episodes: synced.subject.total_episodes || task.payload.subject.total_episodes,
              eps: synced.subject.eps || task.payload.subject.eps,
            },
          }
        : synced;
    // 远端写接口已返回 204，保护刚写入的状态与集数不被短暂滞后的读接口拉回旧值
    if (confirmedPatch) {
      enriched = applyCollectionPatch(enriched, confirmedPatch);
    }
    await upsertCachedCollection(enriched);
    notifyCollectionSynced(enriched, username);
  } catch {
    // 远端写成功但拉回最新快照失败时，从本地缓存或条目预览合成快照，确保收藏页立即生效
    const existing = await readCachedCollection(subjectId);
    const base =
      existing ??
      (task.payload.subject
        ? synthesizeFallbackCollection(
            task.payload.subject,
            confirmedPatch?.type ?? 1,
            confirmedPatch?.ep_status ?? 0,
          )
        : null);
    if (base) {
      const fallback = confirmedPatch ? applyCollectionPatch(base, confirmedPatch) : base;
      const stamped: UserCollection = {
        ...fallback,
        updated_at: new Date().toISOString(),
      };
      await upsertCachedCollection(stamped);
      notifyCollectionSynced(stamped, username);
    }
  }
}

async function drainQueue(): Promise<void> {
  if (workerRunning) return;
  workerRunning = true;

  try {
    while (true) {
      const tasks = await refreshTaskQueueSnapshot();
      const now = Date.now();
      const next = tasks.find(
        (t) => (t.status === "pending" || t.status === "failed") && t.runAfter <= now,
      );
      if (!next) {
        scheduleNextRetry(tasks);
        break;
      }

      await upsertPersistentTask({
        id: next.id,
        kind: next.kind,
        payload: next.payload,
        status: "running",
        attemptCount: next.attemptCount,
        lastError: null,
        runAfter: now,
      });
      await refreshTaskQueueSnapshot();

      try {
        await executeTask(next);
        await deletePersistentTask(next.id);
      } catch (err) {
        const attempts = next.attemptCount + 1;
        const backoff = Math.min(
          RETRY_MAX_DELAY_MS,
          RETRY_BASE_DELAY_MS * Math.pow(2, Math.min(attempts - 1, 6)),
        );
        const message = err instanceof Error ? err.message : String(err);
        await upsertPersistentTask({
          id: next.id,
          kind: next.kind,
          payload: next.payload,
          status: "failed",
          attemptCount: attempts,
          lastError: message,
          runAfter: Date.now() + backoff,
        });
      }
    }
  } finally {
    workerRunning = false;
    const remaining = await refreshTaskQueueSnapshot();
    scheduleNextRetry(remaining);
  }
}
