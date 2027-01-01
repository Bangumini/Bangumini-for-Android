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

export const COLLECTION_TYPE_ORDER: readonly CollectionType[] = COLLECTION_STATUS_OPTIONS.map(
  (o) => o.value,
);

export interface DisplayCollectionItem {
  id: number;
  collection: UserCollection;
  groupLabel: string | null;
  displayLabel: string | null;
  accentColor: string | null;
  offsetBadge: string | null;
}

const activeTypeSignal = signal<CollectionType>(3);
const itemsByTypeSignal = signal<Partial<Record<CollectionType, UserCollection[]>>>({});
const loadedTypesSignal = signal<Partial<Record<CollectionType, boolean>>>({});
const filterSignal = signal<string>("");
const loadingTypeSignal = signal<CollectionType | null>(null);
const refreshingSignal = signal<boolean>(false);
const errorByTypeSignal = signal<Partial<Record<CollectionType, string | null>>>({});

/** 收藏列表后台自动刷新冷却间隔（2 分钟；手动下拉刷新不受此限制）。 */
const COLLECTIONS_AUTO_REFRESH_MIN_INTERVAL_MS = 120_000;

const inflightByType = new Map<CollectionType, Promise<void>>();
const lastFetchedAtByType = new Map<CollectionType, number>();
let syncedSubscriptionRegistered = false;

export const activeCollectionType = () => activeTypeSignal();
export const collectionsFilter = () => filterSignal();
export const collectionsRefreshing = () => refreshingSignal();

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
  activeTypeSignal.set(type);
  void loadCollections(false, type);
}

export function setCollectionsFilter(query: string) {
  filterSignal.set(query);
}

function ensureSyncedSubscription() {
  if (syncedSubscriptionRegistered) return;
  syncedSubscriptionRegistered = true;
  subscribeCollectionSynced((synced) => {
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

export function displayCollectionsForType(type: CollectionType): DisplayCollectionItem[] {
  const rawList = itemsByTypeSignal()[type] ?? [];
  const offsets = airingOffsets();
  const pendingTasks = collectionTasks();
  const query = filterSignal().trim().toLowerCase();

  if (rawList.length === 0) return [];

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
}

export const displayCollections = computed<DisplayCollectionItem[]>(() =>
  displayCollectionsForType(activeTypeSignal()),
);

export async function ensureCollectionsLoaded(): Promise<void> {
  ensureSyncedSubscription();
  if (!authLoggedIn()) return;
  const type = activeTypeSignal();
  if (loadedTypesSignal()[type] && (itemsByTypeSignal()[type]?.length ?? 0) > 0) return;
  await loadCollections(false, type);
}

export async function loadCollections(
  force: boolean,
  targetType: CollectionType = activeTypeSignal(),
): Promise<void> {
  ensureSyncedSubscription();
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
            void fetchAndPersistCollections(user.username, targetType, false);
          }
          return;
        }
      }

      await fetchAndPersistCollections(user.username, targetType, true);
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
  rethrow: boolean,
): Promise<void> {
  try {
    const resp = await getAllUserCollections({ username, type: targetType });
    const data = resp.data ?? [];
    lastFetchedAtByType.set(targetType, Date.now());
    await replaceCachedCollections(targetType, data);
    batch(() => {
      itemsByTypeSignal.update((prev) => ({ ...prev, [targetType]: data }));
      loadedTypesSignal.update((prev) => ({ ...prev, [targetType]: true }));
    });
  } catch (err) {
    if (rethrow) throw err;
  }
}

export function resetCollectionsState() {
  lastFetchedAtByType.clear();
  batch(() => {
    itemsByTypeSignal.set({});
    loadedTypesSignal.set({});
    errorByTypeSignal.set({});
    loadingTypeSignal.set(null);
    filterSignal.set("");
  });
}
