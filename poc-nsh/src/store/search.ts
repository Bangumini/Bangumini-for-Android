import { batch, signal } from "nsh";
import { searchSubjects } from "../../../shared/api/client";
import type { SearchResponse, Subject } from "../../../shared/api/types";
import { readCache, writeCache } from "./cache";

const SEARCH_CACHE_TTL_MS = 1000 * 60 * 10;

export const SEARCH_TYPE_OPTIONS = [
  { value: 0, label: "全部" },
  { value: 2, label: "动画" },
  { value: 1, label: "书籍" },
  { value: 4, label: "游戏" },
  { value: 3, label: "音乐" },
  { value: 6, label: "三次元" },
] as const;

const keywordSignal = signal<string>("");
const typeSignal = signal<number>(2);
const resultsSignal = signal<Subject[]>([]);
const totalSignal = signal<number>(0);
const loadingSignal = signal<boolean>(false);
const errorSignal = signal<string | null>(null);
const submittedKeywordSignal = signal<string>("");

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let requestSerial = 0;

export const searchKeyword = () => keywordSignal();
export const searchType = () => typeSignal();
export const searchResults = () => resultsSignal();
export const searchTotal = () => totalSignal();
export const searchLoading = () => loadingSignal();
export const searchError = () => errorSignal();
export const searchSubmittedKeyword = () => submittedKeywordSignal();

export function setSearchKeyword(value: string) {
  keywordSignal.set(value);
  scheduleSearch(300);
}

export function setSearchType(type: number) {
  typeSignal.set(type);
  if (keywordSignal().trim().length > 0) {
    void runSearchNow();
  }
}

export function scheduleSearch(delayMs = 300) {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }

  const trimmed = keywordSignal().trim();
  if (!trimmed) {
    requestSerial += 1;
    batch(() => {
      submittedKeywordSignal.set("");
      resultsSignal.set([]);
      totalSignal.set(0);
      loadingSignal.set(false);
      errorSignal.set(null);
    });
    return;
  }

  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void runSearchNow();
  }, delayMs);
}

export async function runSearchNow(): Promise<void> {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }

  const keyword = keywordSignal().trim();
  const subjectType = typeSignal();
  if (!keyword) return;

  const serial = ++requestSerial;
  batch(() => {
    submittedKeywordSignal.set(keyword);
    loadingSignal.set(true);
    errorSignal.set(null);
  });

  const cacheKey = `search:${subjectType}:${keyword}`;
  try {
    const cached = await readCache<SearchResponse>(cacheKey, SEARCH_CACHE_TTL_MS);
    if (cached && serial === requestSerial) {
      batch(() => {
        resultsSignal.set(cached.data ?? []);
        totalSignal.set(cached.total ?? 0);
        loadingSignal.set(false);
      });
      return;
    }

    const resp = await searchSubjects({
      keyword,
      sort: "rank",
      type: subjectType ? [subjectType] : undefined,
      limit: 30,
    });

    if (serial !== requestSerial) return;
    batch(() => {
      resultsSignal.set(resp.data ?? []);
      totalSignal.set(resp.total ?? 0);
      loadingSignal.set(false);
    });
    await writeCache(cacheKey, resp);
  } catch (err) {
    if (serial !== requestSerial) return;
    const message = err instanceof Error ? err.message : "搜索失败";
    batch(() => {
      errorSignal.set(message);
      loadingSignal.set(false);
    });
  }
}
