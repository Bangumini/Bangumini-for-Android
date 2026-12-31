import { batch, computed, signal } from "nsh";
import { getAllUserCollections } from "../../../shared/api/client";
import type { CollectionType, UserCollection } from "../../../shared/api/types";
import {
  getDisplayLabel,
  GROUP_LABEL,
  sortCollections,
  type SortedCollection,
} from "../../../shared/sort-collections";
import { authLoggedIn, authUser } from "./auth";
import { readCachedCollections, replaceCachedCollections } from "./cache";
import { calendarDays } from "./calendar";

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
}

const activeTypeSignal = signal<CollectionType>(3);
const itemsSignal = signal<UserCollection[]>([]);
const loadingSignal = signal<boolean>(false);
const refreshingSignal = signal<boolean>(false);
const errorSignal = signal<string | null>(null);
const loadedTypeSignal = signal<CollectionType | null>(null);

let inflight: Promise<void> | null = null;

export const activeCollectionType = () => activeTypeSignal();
export const collectionsLoading = () => loadingSignal();
export const collectionsRefreshing = () => refreshingSignal();
export const collectionsError = () => errorSignal();

export function setActiveCollectionType(type: CollectionType) {
  if (activeTypeSignal() === type) return;
  activeTypeSignal.set(type);
  void loadCollections(false);
}

export const displayCollections = computed<DisplayCollectionItem[]>(() => {
  const list = itemsSignal();
  const type = activeTypeSignal();
  if (list.length === 0) return [];

  if (type === 3) {
    const nowMs = Date.now();
    const sorted: SortedCollection[] = sortCollections(list, calendarDays(), {
      airedEpMap: new Map(),
      nowMs,
    });
    return sorted.map((entry) => ({
      id: entry.collection.subject_id,
      collection: entry.collection,
      groupLabel: GROUP_LABEL[entry.group] ?? null,
      displayLabel: getDisplayLabel(entry.collection, entry, { nowMs }),
    }));
  }

  return list.map((collection) => ({
    id: collection.subject_id,
    collection,
    groupLabel: null,
    displayLabel: null,
  }));
});

export async function ensureCollectionsLoaded(): Promise<void> {
  if (!authLoggedIn()) return;
  if (loadedTypeSignal() === activeTypeSignal() && itemsSignal().length > 0) return;
  await loadCollections(false);
}

export async function loadCollections(force: boolean): Promise<void> {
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
          // 缓存命中后静默拉取最新收藏并回写 Rust SQLite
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
  });
}
