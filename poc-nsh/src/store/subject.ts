import { batch, signal } from "nsh";
import {
  getEpisodes,
  getSubject,
  getSubjectCharacters,
  getSubjectPersons,
} from "../../../shared/api/client";
import type {
  Episode,
  RelatedCharacter,
  RelatedPerson,
  Subject,
} from "../../../shared/api/types";
import { readCache, writeCache } from "./cache";

const DETAIL_CACHE_TTL_MS = 1000 * 60 * 30;

export interface SubjectDetailBundle {
  subject: Subject;
  episodes: Episode[];
  persons: RelatedPerson[];
  characters: RelatedCharacter[];
}

export function createSubjectDetailController(id: number) {
  const data = signal<SubjectDetailBundle | null>(null);
  const loading = signal<boolean>(true);
  const refreshing = signal<boolean>(false);
  const error = signal<string | null>(null);

  const cacheKey = `subject:${id}`;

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

    try {
      if (!force && !hasData) {
        const cached = await readCache<SubjectDetailBundle>(cacheKey, DETAIL_CACHE_TTL_MS);
        if (cached) {
          batch(() => {
            data.set(cached);
            loading.set(false);
          });
          return;
        }
      }

      const [subject, episodesRes, personsRes, charactersRes] = await Promise.all([
        getSubject(id),
        getEpisodes(id, 0).catch(() => ({ data: [] as Episode[], total: 0, limit: 100, offset: 0 })),
        getSubjectPersons(id).catch(() => [] as RelatedPerson[]),
        getSubjectCharacters(id).catch(() => [] as RelatedCharacter[]),
      ]);

      const bundle: SubjectDetailBundle = {
        subject,
        episodes: episodesRes.data ?? [],
        persons: personsRes ?? [],
        characters: charactersRes ?? [],
      };

      batch(() => {
        data.set(bundle);
        loading.set(false);
        refreshing.set(false);
      });
      await writeCache(cacheKey, bundle);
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
    loading,
    refreshing,
    error,
    load,
  };
}
