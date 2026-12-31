import { batch, computed, signal } from "nsh";
import { getAllUserCollections } from "../../shared/api/client";
import type { CollectionType, UserCollection } from "../../shared/api/types";
import {
  applyCollectionAiringOffsets,
  formatAiringOffsetDays,
} from "../../shared/airing-offset";
import { applyCollectionPatch, updateCollectionListForType } from "../../shared/collection-cache";
import { buildSubjectKeywords } from "../../shared/pinyin-keywords";
import {
  getDisplayLabel,
  GROUP_COLOR,
  GROUP_LABEL,
  sortCollections,
  type SortedCollection,
} from "../../shared/sort-collections";
import { airingOffsets } from "./airing-offsets";
import { authLoggedIn, authUser } from "./auth";
import { readCachedCollections, replaceCachedCollections } from "./cache";
import { calendarDays } from "./calendar";
import {
  collectionTasks,
  getOptimisticPatchForSubject,
  subscribeCollectionSynced,
} from "./collection-tasks";

export const COLLECTION_STATUS_OPTIONS: readonly { value: CollectionType; label: string }[] = [
  { value: 3, label: "在看" },
  { value: 1, label: "想看" },
  { value: 2, label: "看过" },
  { value: 4, label: "搁置" },
  { value: 5, label: "抛弃" },
];

export interface DisplayCollectionItem {
  id: number;
  collection: UserCollection;
  groupLabel: string | null;
  displayLabel: string | null;
  accentColor: string | null;
  offsetBadge: string | null;
}

const activeTypeSignal = signal<CollectionType>(3);
const itemsSignal = signal<UserCollection[]>([]);
const filterSignal = signal<string>("");
const loadingSignal = signal<boolean>(false);
const refreshingSignal = signal<boolean>(false);
const errorSignal = signal<string | null>(null);
const loadedTypeSignal = signal<CollectionType | null>(null);

let inflight: Promise<void> | null = null;
let syncedSubscriptionRegistered = false;

export const activeCollectionType = () => activeTypeSignal();
export const collectionsFilter = () => filterSignal();
export const collectionsLoading = () => loadingSignal();
export const collectionsRefreshing = () => refreshingSignal();
export const collectionsError = () => errorSignal();

export function setActiveCollectionType(type: CollectionType) {
  if (activeTypeSignal() === type) return;
  activeTypeSignal.set(type);
  void loadCollections(false);
}

export function setCollectionsFilter(query: string) {
  filterSignal.set(query);
}

function ensureSyncedSubscription() {
  if (syncedSubscriptionRegistered) return;
  syncedSubscriptionRegistered = true;
  subscribeCollectionSynced((synced) => {
    const type = activeTypeSignal();
    itemsSignal.update((current) => {
      const updated = updateCollectionListForType(
        { data: current, total: current.length, limit: 100, offset: 0 },
        synced,
        type,
      );
      return updated?.data ?? current;
    });
  });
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

export const displayCollections = computed<DisplayCollectionItem[]>(() => {
  const rawList = itemsSignal();
  const type = activeTypeSignal();
  const offsets = airingOffsets();
  const pendingTasks = collectionTasks();
  const query = filterSignal().trim().toLowerCase();

  if (rawList.length === 0) return [];

  // 叠加本地乐观更新补丁（后台任务未完成前即刻生效）
  const patched: UserCollection[] = [];
  for (const item of rawList) {
    const patch = getOptimisticPatchForSubject(item.subject_id, pendingTasks);
    const merged = patch ? applyCollectionPatch(item, patch) : item;
    if (merged.type !== type) continue;
    if (query && !matchesCollectionFilter(merged, query)) continue;
    patched.push(merged);
  }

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
      groupLabel: null,
      displayLabel: null,
      accentColor: null,
      offsetBadge: offsetDays !== 0 ? `手动${formatAiringOffsetDays(offsetDays)}` : null,
    };
  });
});

export async function ensureCollectionsLoaded(): Promise<void> {
  ensureSyncedSubscription();
  if (!authLoggedIn()) return;
  if (loadedTypeSignal() === activeTypeSignal() && itemsSignal().length > 0) return;
  await loadCollections(false);
}

export async function loadCollections(force: boolean): Promise<void> {
  ensureSyncedSubscription();
  const user = authUser();
  if (!user) return;
  if (inflight) return inflight;

  const targetType = activeTypeSignal();
  inflight = (async () => {
    const hasCurrent = loadedTypeSignal() === targetType && itemsSignal().length > 0;
    batch(() => {
      if (force && hasCurrent) {
        refreshingSignal.set(true);
      } else if (!hasCurrent) {
        loadingSignal.set(true);
      }
      errorSignal.set(null);
    });

    try {
      if (!force) {
        const cached = await readCachedCollections(targetType);
        if (cached.length > 0 && activeTypeSignal() === targetType) {
          batch(() => {
            itemsSignal.set(cached);
            loadedTypeSignal.set(targetType);
            loadingSignal.set(false);
          });
          void fetchAndPersistCollections(user.username, targetType, false);
          return;
        }
      }

      await fetchAndPersistCollections(user.username, targetType, true);
    } catch (err) {
      errorSignal.set(err instanceof Error ? err.message : "无法加载收藏列表");
    } finally {
      batch(() => {
        loadingSignal.set(false);
        refreshingSignal.set(false);
      });
    }
  })().finally(() => {
    inflight = null;
  });

  return inflight;
}

async function fetchAndPersistCollections(
  username: string,
  targetType: CollectionType,
  rethrow: boolean,
): Promise<void> {
  try {
    const resp = await getAllUserCollections({ username, type: targetType });
    const data = resp.data ?? [];
    await replaceCachedCollections(targetType, data);
    if (activeTypeSignal() === targetType) {
      batch(() => {
        itemsSignal.set(data);
        loadedTypeSignal.set(targetType);
      });
    }
  } catch (err) {
    if (rethrow) throw err;
  }
}

export function resetCollectionsState() {
  batch(() => {
    itemsSignal.set([]);
    loadedTypeSignal.set(null);
    errorSignal.set(null);
    filterSignal.set("");
  });
}
