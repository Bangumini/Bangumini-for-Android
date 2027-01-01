import { batch, signal } from "nsh";
import {
  getAllEpisodes,
  getSubject,
  getSubjectCharacters,
  getSubjectPersons,
  getSubjectRelations,
  getUserCollection,
} from "../../shared/api/client";
import type {
  Episode,
  RelatedCharacter,
  RelatedPerson,
  Subject,
  SubjectRelation,
  UserCollection,
} from "../../shared/api/types";
import { authLoggedIn, authUser } from "./auth";
import { readCache, readCachedCollection, upsertCachedCollection, writeCache } from "./cache";
import {
  getOptimisticPatchForSubject,
  notifyCollectionSynced,
  subscribeCollectionSynced,
} from "./collection-tasks";
import {
  getCollectionForSubject,
  isRemoteCollectionStaleForSubject,
} from "./collections";

const DETAIL_CACHE_TTL_MS = 1000 * 60 * 60 * 24;

export interface SubjectDetailBundle {
  subject: Subject;
  episodes: Episode[];
  persons: RelatedPerson[];
  characters: RelatedCharacter[];
  relations: SubjectRelation[];
}

export function createSubjectDetailController(id: number) {
  const data = signal<SubjectDetailBundle | null>(null);
  const collection = signal<UserCollection | null>(getCollectionForSubject(id));
  const loading = signal<boolean>(true);
  const refreshing = signal<boolean>(false);
  const error = signal<string | null>(null);

  const cacheKey = `subject-v2:${id}`;

  const unsubscribe = subscribeCollectionSynced((synced) => {
    if (synced.subject_id === id) {
      collection.set(synced);
    }
  });

  async function loadCollection(username: string) {
    try {
      const remote = await getUserCollection(username, id);
      if (
        getOptimisticPatchForSubject(id) ||
        isRemoteCollectionStaleForSubject(id, username, remote)
      ) {
        return;
      }
      collection.set(remote);
      await upsertCachedCollection(remote);
      notifyCollectionSynced(remote, username);
    } catch {
      // 404 表示未收藏，不视为错误
    }
  }

  async function load(force = false) {
    const hasData = data() !== null;
    batch(() => {
      if (force && hasData) {
        refreshing.set(true);
      } else if (!hasData) {
        loading.set(true);
      }
      error.set(null);
    });

    const username = authLoggedIn() ? authUser()?.username ?? null : null;

    try {
      if (!force && !hasData) {
        const [cachedBundle, cachedCol] = await Promise.all([
          readCache<SubjectDetailBundle>(cacheKey, DETAIL_CACHE_TTL_MS),
          username ? readCachedCollection(id) : Promise.resolve(null),
        ]);
        if (cachedCol && !collection()) collection.set(cachedCol);
        if (cachedBundle) {
          batch(() => {
            data.set(cachedBundle);
            loading.set(false);
          });
          if (username) void loadCollection(username);
          return;
        }
      }

      const [subject, episodesRes, personsRes, charactersRes, relationsRes] = await Promise.all([
        getSubject(id),
        getAllEpisodes(id).catch(() => ({ data: [] as Episode[], total: 0, limit: 100, offset: 0 })),
        getSubjectPersons(id).catch(() => [] as RelatedPerson[]),
        getSubjectCharacters(id).catch(() => [] as RelatedCharacter[]),
        getSubjectRelations(id).catch(() => [] as SubjectRelation[]),
      ]);

      const bundle: SubjectDetailBundle = {
        subject,
        episodes: episodesRes.data ?? [],
        persons: personsRes ?? [],
        characters: charactersRes ?? [],
        relations: relationsRes ?? [],
      };

      batch(() => {
        data.set(bundle);
        loading.set(false);
        refreshing.set(false);
      });
      await writeCache(cacheKey, bundle);

      if (username) {
        await loadCollection(username);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "无法加载条目详情";
      batch(() => {
        error.set(message);
        loading.set(false);
        refreshing.set(false);
      });
    }
  }

  return {
    data,
    collection,
    loading,
    refreshing,
    error,
    load,
    dispose: unsubscribe,
  };
}
