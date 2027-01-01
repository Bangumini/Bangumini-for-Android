import { batch, computed, effect, signal } from "nsh";
import { getAllUserCollections } from "../../shared/api/client";
import type { CollectionType, PagedResponse, UserCollection } from "../../shared/api/types";
import {
  applyCollectionAiringOffsets,
  formatAiringOffsetDays,
} from "../../shared/airing-offset";
import {
  applyCollectionPatch,
  mergeCollectionPatchIntoList,
  mergeConcurrentCollectionChanges,
  updateCollectionListForType,
} from "../../shared/collection-cache";
import { buildSubjectKeywords } from "../../shared/pinyin-keywords";
import {
  getDisplayLabel,
  GROUP_COLOR,
  GROUP_LABEL,
  sortCollections,
  type SortedCollection,
  type SortedGroup,
} from "../../shared/sort-collections";
import { airingOffsets } from "./airing-offsets";
import { authLoggedIn, authUser } from "./auth";
import { readCachedCollections, replaceCachedCollections } from "./cache";
import { calendarDays } from "./calendar";
import {
  collectionTasks,
  getOptimisticPatchForSubject,
  subscribeCollectionSynced,
  synthesizeFallbackCollection,
} from "./collection-tasks";

export const COLLECTION_STATUS_OPTIONS: readonly { value: CollectionType; label: string }[] = [
  { value: 3, label: "在看" },
  { value: 1, label: "想看" },
  { value: 2, label: "看过" },
  { value: 4, label: "搁置" },
  { value: 5, label: "抛弃" },
];

export const COLLECTION_TYPE_ORDER: readonly CollectionType[] = COLLECTION_STATUS_OPTIONS.map(
  (o) => o.value,
);

export const COLLECTIONS_PAGE_SIZE = 20;

export interface DisplayCollectionItem {
  id: number;
  collection: UserCollection;
  group: SortedGroup | null;
  groupLabel: string | null;
  displayLabel: string | null;
  accentColor: string | null;
  offsetBadge: string | null;
}

interface SyncedCollectionEntry {
  username: string;
  collection: UserCollection;
  syncedAt: number;
}

const activeTypeSignal = signal<CollectionType>(3);
const activePageSignal = signal<number>(1);
const itemsByTypeSignal = signal<Partial<Record<CollectionType, UserCollection[]>>>({});
const loadedTypesSignal = signal<Partial<Record<CollectionType, boolean>>>({});
const cachedCollectionByIdSignal = signal<Record<number, UserCollection>>({});
const syncedBySubjectIdSignal = signal<Record<number, SyncedCollectionEntry>>({});
const filterSignal = signal<string>("");
const loadingTypeSignal = signal<CollectionType | null>(null);
const refreshingSignal = signal<boolean>(false);
const errorByTypeSignal = signal<Partial<Record<CollectionType, string | null>>>({});

/** 收藏列表后台自动刷新冷却间隔（2 分钟；手动下拉刷新不受此限制）。 */
const COLLECTIONS_AUTO_REFRESH_MIN_INTERVAL_MS = 120_000;
/** 刚同步完成的收藏在非强制自动刷新时的保护窗口，避免略滞后的远端列表覆盖新收藏。 */
const RECENT_SYNC_GRACE_MS = 30_000;

const inflightByType = new Map<CollectionType, Promise<void>>();
const bgFetchInflightByType = new Map<CollectionType, Promise<void>>();
const lastFetchedAtByType = new Map<CollectionType, number>();
let syncedSubscriptionRegistered = false;
let lastObservedAuthUsername: string | null = null;

export const activeCollectionType = () => activeTypeSignal();
export const activeCollectionsPage = () => activePageSignal();
export const collectionsFilter = () => filterSignal();
export const collectionsRefreshing = () => refreshingSignal();

export function setCollectionsPage(page: number) {
  const next = Math.max(1, Math.floor(page));
  if (activePageSignal() === next) return;
  activePageSignal.set(next);
}

export function isCollectionTypeLoading(type: CollectionType): boolean {
  return loadingTypeSignal() === type;
}

export function collectionTypeError(type: CollectionType): string | null {
  return errorByTypeSignal()[type] ?? null;
}

export function isCollectionTypeLoaded(type: CollectionType): boolean {
  return Boolean(loadedTypesSignal()[type]);
}

export function setActiveCollectionType(type: CollectionType) {
  if (activeTypeSignal() === type) return;
  batch(() => {
    activeTypeSignal.set(type);
    activePageSignal.set(1);
  });
  void loadCollections(false, type);
}

export function setCollectionsFilter(query: string) {
  batch(() => {
    filterSignal.set(query);
    activePageSignal.set(1);
  });
}

export async function hydrateAllCachedCollections(): Promise<void> {
  if (!authLoggedIn()) return;
  const cached = await readCachedCollections(0);
  if (!authLoggedIn()) return;
  const map: Record<number, UserCollection> = {};
  for (const item of cached) {
    map[item.subject_id] = item;
  }
  cachedCollectionByIdSignal.set(map);
}

export function initCollectionsSyncSubscription() {
  if (syncedSubscriptionRegistered) return;
  syncedSubscriptionRegistered = true;

  effect(() => {
    const username = authLoggedIn() ? (authUser()?.username ?? null) : null;
    if (username === lastObservedAuthUsername) return;
    lastObservedAuthUsername = username;
    queueMicrotask(() => {
      if (username) {
        void hydrateAllCachedCollections();
      } else {
        resetCollectionsState();
      }
    });
  });

  subscribeCollectionSynced((synced, username) => {
    const owner = username || authUser()?.username || "";
    const syncedAt = Date.now();
    batch(() => {
      cachedCollectionByIdSignal.update((prev) => ({
        ...prev,
        [synced.subject_id]: synced,
      }));
      if (owner) {
        syncedBySubjectIdSignal.update((prev) => ({
          ...prev,
          [synced.subject_id]: {
            username: owner,
            collection: synced,
            syncedAt,
          },
        }));
      }
      itemsByTypeSignal.update((current) => {
        const next: Partial<Record<CollectionType, UserCollection[]>> = { ...current };
        for (const type of COLLECTION_TYPE_ORDER) {
          const list = current[type];
          if (!list) continue;
          const updated = updateCollectionListForType(
            { data: list, total: list.length, limit: 100, offset: 0 },
            synced,
            type,
          );
          if (updated) next[type] = updated.data;
        }
        return next;
      });
    });
  });
}

/** 当前账号所有条目的实时收藏索引（合并本地缓存、已加载分类、会话同步快照与待办队列乐观状态）。 */
const collectionIndex = computed<Map<number, UserCollection>>(() => {
  const index = new Map<number, UserCollection>();
  if (!authLoggedIn()) return index;

  const currentUsername = authUser()?.username ?? null;
  const cachedMap = cachedCollectionByIdSignal();
  for (const item of Object.values(cachedMap)) {
    index.set(item.subject_id, item);
  }

  const allByType = itemsByTypeSignal();
  for (const type of COLLECTION_TYPE_ORDER) {
    const list = allByType[type];
    if (!list) continue;
    for (const item of list) {
      index.set(item.subject_id, item);
    }
  }

  const syncedMap = syncedBySubjectIdSignal();
  for (const entry of Object.values(syncedMap)) {
    if (currentUsername && entry.username !== currentUsername) continue;
    index.set(entry.collection.subject_id, entry.collection);
  }

  const activeUserTasks = collectionTasks().filter(
    (task) =>
      task.status !== "done" &&
      (!currentUsername || task.payload.username === currentUsername),
  );
  if (activeUserTasks.length > 0) {
    const pendingIds = new Set<number>();
    for (const task of activeUserTasks) {
      pendingIds.add(task.payload.subjectId);
      if (!index.has(task.payload.subjectId) && task.payload.subject) {
        const initialType: CollectionType =
          task.kind === "set-collection-type"
            ? task.payload.nextType
            : task.payload.markWatched
              ? 2
              : 3;
        index.set(
          task.payload.subjectId,
          synthesizeFallbackCollection(task.payload.subject, initialType, 0),
        );
      }
    }
    for (const sid of pendingIds) {
      const base = index.get(sid);
      const patch = getOptimisticPatchForSubject(sid, activeUserTasks);
      if (base && patch) {
        index.set(sid, applyCollectionPatch(base, patch));
      }
    }
  }

  return index;
});

export function getCollectionForSubject(subjectId: number): UserCollection | null {
  return collectionIndex().get(subjectId) ?? null;
}

export function getCollectionTypeForSubject(subjectId: number): CollectionType | null {
  return collectionIndex().get(subjectId)?.type ?? null;
}

/** 若刚在本地同步过该条目且远端读接口返回不一致的旧状态，则返回 true 以避免回退。 */
export function isRemoteCollectionStaleForSubject(
  subjectId: number,
  username: string,
  remote: UserCollection,
): boolean {
  const entry = syncedBySubjectIdSignal()[subjectId];
  if (!entry || entry.username !== username) return false;
  if (Date.now() - entry.syncedAt >= RECENT_SYNC_GRACE_MS) return false;
  return (
    remote.type !== entry.collection.type ||
    remote.ep_status !== entry.collection.ep_status
  );
}

function matchesCollectionFilter(c: UserCollection, query: string): boolean {
  const haystack = [
    c.subject.name ?? "",
    c.subject.name_cn ?? "",
    ...buildSubjectKeywords(c.subject.name_cn, c.subject.name),
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

function resolveCollectionsForType(type: CollectionType): UserCollection[] {
  const allByType = itemsByTypeSignal();
  const rawList = allByType[type] ?? [];
  const syncedMap = syncedBySubjectIdSignal();
  const currentUsername = authUser()?.username ?? null;
  const pendingTasks = collectionTasks();

  let page: PagedResponse<UserCollection> = {
    data: rawList,
    total: rawList.length,
    limit: 100,
    offset: 0,
  };

  // 1. 合并本会话内已完成同步的收藏快照（覆盖未打开过的目标分类与从详情页新增的收藏）
  for (const entry of Object.values(syncedMap)) {
    if (currentUsername && entry.username !== currentUsername) continue;
    page = updateCollectionListForType(page, entry.collection, type) ?? page;
  }

  // 2. 合并仍在排队/同步中的乐观变更（支持全新收藏与跨状态切换）
  const activeUserTasks = pendingTasks.filter(
    (task) =>
      task.status !== "done" &&
      (!currentUsername || task.payload.username === currentUsername),
  );

  if (activeUserTasks.length > 0) {
    const pendingSubjectIds = new Set<number>();
    for (const task of activeUserTasks) {
      pendingSubjectIds.add(task.payload.subjectId);
    }

    const fallbackBySubjectId = new Map<number, UserCollection>();
    for (const otherType of COLLECTION_TYPE_ORDER) {
      const list = allByType[otherType];
      if (!list) continue;
      for (const item of list) {
        if (pendingSubjectIds.has(item.subject_id) && !fallbackBySubjectId.has(item.subject_id)) {
          fallbackBySubjectId.set(item.subject_id, item);
        }
      }
    }
    for (const sid of pendingSubjectIds) {
      const syncedEntry = syncedMap[sid];
      if (
        !fallbackBySubjectId.has(sid) &&
        syncedEntry &&
        (!currentUsername || syncedEntry.username === currentUsername)
      ) {
        fallbackBySubjectId.set(sid, syncedEntry.collection);
      }
    }
    for (const task of activeUserTasks) {
      const sid = task.payload.subjectId;
      if (!fallbackBySubjectId.has(sid) && task.payload.subject) {
        const initialType: CollectionType =
          task.kind === "set-collection-type"
            ? task.payload.nextType
            : task.payload.markWatched
              ? 2
              : 3;
        fallbackBySubjectId.set(
          sid,
          synthesizeFallbackCollection(task.payload.subject, initialType, 0),
        );
      }
    }

    for (const sid of pendingSubjectIds) {
      const patch = getOptimisticPatchForSubject(sid, activeUserTasks);
      if (!patch) continue;
      page = mergeCollectionPatchIntoList({
        data: page,
        subjectId: sid,
        patch,
        collectionType: type,
        fallbackCollection: fallbackBySubjectId.get(sid),
      });
    }
  }

  return page.data;
}

export function unfilteredCollectionsCountForType(type: CollectionType): number {
  return resolveCollectionsForType(type).length;
}

export function displayCollectionsForType(type: CollectionType): DisplayCollectionItem[] {
  const offsets = airingOffsets();
  const query = filterSignal().trim().toLowerCase();
  const baseList = resolveCollectionsForType(type);

  const patched = query
    ? baseList.filter((item) => matchesCollectionFilter(item, query))
    : baseList;

  if (patched.length === 0) return [];

  const withOffsets = applyCollectionAiringOffsets(patched, offsets);

  if (type === 3) {
    const nowMs = Date.now();
    const sorted: SortedCollection[] = sortCollections(withOffsets, calendarDays(), {
      airedEpMap: new Map(),
      nowMs,
    });
    return sorted.map((entry) => {
      const offsetDays = offsets[entry.collection.subject_id] ?? 0;
      return {
        id: entry.collection.subject_id,
        collection: entry.collection,
        group: entry.group,
        groupLabel: GROUP_LABEL[entry.group] ?? null,
        displayLabel: getDisplayLabel(entry.collection, entry, { nowMs }),
        accentColor: GROUP_COLOR[entry.group] ?? null,
        offsetBadge: offsetDays !== 0 ? `手动${formatAiringOffsetDays(offsetDays)}` : null,
      };
    });
  }

  return withOffsets.map((collection) => {
    const offsetDays = offsets[collection.subject_id] ?? 0;
    return {
      id: collection.subject_id,
      collection,
      group: null,
      groupLabel: null,
      displayLabel: null,
      accentColor: null,
      offsetBadge: offsetDays !== 0 ? `手动${formatAiringOffsetDays(offsetDays)}` : null,
    };
  });
}

export const displayCollections = computed<DisplayCollectionItem[]>(() =>
  displayCollectionsForType(activeTypeSignal()),
);

export async function ensureCollectionsLoaded(): Promise<void> {
  initCollectionsSyncSubscription();
  if (!authLoggedIn()) return;
  const type = activeTypeSignal();
  if (loadedTypesSignal()[type] && (itemsByTypeSignal()[type]?.length ?? 0) > 0) return;
  await loadCollections(false, type);
}

export async function loadCollections(
  force: boolean,
  targetType: CollectionType = activeTypeSignal(),
): Promise<void> {
  initCollectionsSyncSubscription();
  const user = authUser();
  if (!user) return;
  const existing = inflightByType.get(targetType);
  if (existing) return existing;

  const task = (async () => {
    const hasCurrent = (itemsByTypeSignal()[targetType]?.length ?? 0) > 0;
    const lastFetched = lastFetchedAtByType.get(targetType) ?? 0;
    if (
      !force &&
      hasCurrent &&
      Date.now() - lastFetched < COLLECTIONS_AUTO_REFRESH_MIN_INTERVAL_MS
    ) {
      return;
    }

    batch(() => {
      if (force && hasCurrent) {
        refreshingSignal.set(true);
      } else if (!hasCurrent) {
        loadingTypeSignal.set(targetType);
      }
      errorByTypeSignal.update((prev) => ({ ...prev, [targetType]: null }));
    });

    try {
      if (!force) {
        const cached = await readCachedCollections(targetType);
        if (cached.length > 0) {
          batch(() => {
            itemsByTypeSignal.update((prev) => ({ ...prev, [targetType]: cached }));
            loadedTypesSignal.update((prev) => ({ ...prev, [targetType]: true }));
            if (loadingTypeSignal() === targetType) loadingTypeSignal.set(null);
          });
          if (Date.now() - lastFetched >= COLLECTIONS_AUTO_REFRESH_MIN_INTERVAL_MS) {
            void fetchAndPersistCollections(user.username, targetType, {
              rethrow: false,
              force: false,
            });
          }
          return;
        }
      }

      await fetchAndPersistCollections(user.username, targetType, {
        rethrow: true,
        force,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "无法加载收藏列表";
      errorByTypeSignal.update((prev) => ({ ...prev, [targetType]: message }));
    } finally {
      batch(() => {
        if (loadingTypeSignal() === targetType) loadingTypeSignal.set(null);
        refreshingSignal.set(false);
      });
    }
  })().finally(() => {
    inflightByType.delete(targetType);
  });

  inflightByType.set(targetType, task);
  return task;
}

async function fetchAndPersistCollections(
  username: string,
  targetType: CollectionType,
  options: { rethrow: boolean; force: boolean },
): Promise<void> {
  if (!options.force) {
    const existingBg = bgFetchInflightByType.get(targetType);
    if (existingBg) return existingBg;
  }

  const run = (async () => {
    const requestStartedAt = Date.now();
    const baselineList = itemsByTypeSignal()[targetType];
    try {
      const resp = await getAllUserCollections({ username, type: targetType });
      const remoteData = resp.data ?? [];
      let mergedPage: PagedResponse<UserCollection> = {
        data: remoteData,
        total: remoteData.length,
        limit: 100,
        offset: 0,
      };

      // 合并网络请求期间在内存中发生的并发收藏变更
      const liveList = itemsByTypeSignal()[targetType];
      if (baselineList && liveList) {
        mergedPage = mergeConcurrentCollectionChanges({
          data: mergedPage,
          originalData: {
            data: baselineList,
            total: baselineList.length,
            limit: 100,
            offset: 0,
          },
          liveData: {
            data: liveList,
            total: liveList.length,
            limit: 100,
            offset: 0,
          },
          collectionType: targetType,
        });
      }

      // 保护请求期间或刚刚完成同步的新收藏/状态切换，避免被略滞后的远端列表覆盖
      const syncedSnapshot = syncedBySubjectIdSignal();
      const remoteById = new Map(remoteData.map((item) => [item.subject_id, item]));
      const pruneIds: number[] = [];

      for (const [sidKey, entry] of Object.entries(syncedSnapshot)) {
        if (entry.username !== username) continue;
        const sid = Number(sidKey);
        const syncedDuringRequest = entry.syncedAt >= requestStartedAt;
        const withinRecentGrace =
          !options.force && requestStartedAt - entry.syncedAt < RECENT_SYNC_GRACE_MS;

        if (syncedDuringRequest || withinRecentGrace) {
          mergedPage =
            updateCollectionListForType(mergedPage, entry.collection, targetType) ?? mergedPage;
        } else {
          const remoteItem = remoteById.get(sid);
          if (
            options.force &&
            (entry.collection.type === targetType || remoteItem !== undefined)
          ) {
            pruneIds.push(sid);
          } else if (
            remoteItem &&
            remoteItem.type === entry.collection.type &&
            remoteItem.ep_status === entry.collection.ep_status
          ) {
            pruneIds.push(sid);
          }
        }
      }

      const finalData = mergedPage.data;
      lastFetchedAtByType.set(targetType, Date.now());
      await replaceCachedCollections(targetType, finalData);
      batch(() => {
        if (pruneIds.length > 0) {
          syncedBySubjectIdSignal.update((prev) => {
            const next = { ...prev };
            for (const id of pruneIds) delete next[id];
            return next;
          });
        }
        cachedCollectionByIdSignal.update((prev) => {
          const next = { ...prev };
          const keepIds = new Set(finalData.map((item) => item.subject_id));
          for (const [sidKey, existing] of Object.entries(next)) {
            const sid = Number(sidKey);
            if (existing.type === targetType && !keepIds.has(sid)) {
              delete next[sid];
            }
          }
          for (const item of finalData) {
            next[item.subject_id] = item;
          }
          return next;
        });
        itemsByTypeSignal.update((prev) => ({ ...prev, [targetType]: finalData }));
        loadedTypesSignal.update((prev) => ({ ...prev, [targetType]: true }));
      });
    } catch (err) {
      if (options.rethrow) throw err;
    }
  })().finally(() => {
    bgFetchInflightByType.delete(targetType);
  });

  if (!options.force) {
    bgFetchInflightByType.set(targetType, run);
  }
  return run;
}

export function resetCollectionsState() {
  lastFetchedAtByType.clear();
  batch(() => {
    activePageSignal.set(1);
    itemsByTypeSignal.set({});
    loadedTypesSignal.set({});
    cachedCollectionByIdSignal.set({});
    syncedBySubjectIdSignal.set({});
    errorByTypeSignal.set({});
    loadingTypeSignal.set(null);
    filterSignal.set("");
  });
}
