import { batch, computed, signal } from "nsh";
import { getNextSeason, getNextSeasonInfo, type NextSeasonItem } from "../../shared/api/anilist";
import { searchAnimeSubject } from "../../shared/api/client";
import { buildSubjectKeywords } from "../../shared/pinyin-keywords";
import { WEEKDAY_CN } from "../../shared/sort-collections";
import { readCache, writeCache } from "./cache";

const CACHE_TTL_MS = 1000 * 60 * 60 * 24;
const MATCH_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 30;
/** 降低 Bangumi 搜索匹配并发并加入节流间隔，避免短时间内触发 429 限流。 */
const MATCH_CONCURRENCY = 2;
const MATCH_REQUEST_DELAY_MS = 250;
const NEXT_SEASON_STALE_TIME_MS = 5 * 60 * 1000;

type BangumiMatch = { bangumiId: number | null; nameCn: string | null };

export interface SeasonEntry extends NextSeasonItem {
  weekday: number | null;
  nameCn: string | null;
  bangumiId: number | null;
}

export const NEXT_SEASON_SEGMENTS = [
  { value: "all", label: "全部" },
  ...[1, 2, 3, 4, 5, 6, 7].map((day) => ({
    value: String(day),
    label: WEEKDAY_CN[day].replace("星期", "周"),
  })),
  { value: "tba", label: "TBA" },
] as const;

function baseCacheKey() {
  const info = getNextSeasonInfo();
  return `next-season-base-${info.seasonYear}-${info.season}`;
}

function matchCacheKey(anilistId: number) {
  return `next-season-match-${anilistId}`;
}

function computeWeekday(item: NextSeasonItem): number | null {
  if (item.airingAt) {
    const day = new Date(item.airingAt * 1000).getDay();
    return day === 0 ? 7 : day;
  }
  const { year, month, day } = item.startDate;
  if (!year || !month || !day) return null;
  const jsDay = new Date(year, month - 1, day).getDay();
  return jsDay === 0 ? 7 : jsDay;
}

export function formatNextSeasonStartDate(item: NextSeasonItem): string {
  const { year, month, day } = item.startDate;
  if (!year || !month) return "日期未定";
  return `${year}-${String(month).padStart(2, "0")}-${String(day ?? 1).padStart(2, "0")}`;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function run() {
    while (true) {
      const idx = cursor;
      if (idx >= items.length) return;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}

async function resolveBangumiMatches(
  items: NextSeasonItem[],
  fetchMissing: boolean,
): Promise<{ entries: SeasonEntry[]; hasPending: boolean }> {
  const cachedMatches = await Promise.all(
    items.map((item) => readCache<BangumiMatch>(matchCacheKey(item.id), MATCH_CACHE_TTL_MS)),
  );

  const matches: Array<BangumiMatch | null> = cachedMatches.slice();
  const pending: Array<{ index: number; item: NextSeasonItem }> = [];
  for (let i = 0; i < items.length; i += 1) {
    if (!matches[i]) {
      pending.push({ index: i, item: items[i] });
    }
  }

  if (fetchMissing && pending.length > 0) {
    const resolved = await mapWithConcurrency(pending, MATCH_CONCURRENCY, async ({ item }, slotIdx) => {
      if (slotIdx >= MATCH_CONCURRENCY) {
        await new Promise((r) => setTimeout(r, MATCH_REQUEST_DELAY_MS));
      }
      try {
        const hit = await searchAnimeSubject(item.title.native);
        const match: BangumiMatch = {
          bangumiId: hit?.id ?? null,
          nameCn: hit?.name_cn ?? null,
        };
        await writeCache(matchCacheKey(item.id), match);
        return match;
      } catch {
        return null;
      }
    });
    for (let i = 0; i < pending.length; i += 1) {
      if (resolved[i]) matches[pending[i].index] = resolved[i];
    }
  }

  const entries: SeasonEntry[] = items.map((item, idx) => ({
    ...item,
    weekday: computeWeekday(item),
    nameCn: matches[idx]?.nameCn ?? null,
    bangumiId: matches[idx]?.bangumiId ?? null,
  }));

  return { entries, hasPending: !fetchMissing && pending.length > 0 };
}

const entriesSignal = signal<SeasonEntry[]>([]);
const segmentSignal = signal<string>("all");
const searchSignal = signal<string>("");
const loadingSignal = signal<boolean>(false);
const refreshingSignal = signal<boolean>(false);
const errorSignal = signal<string | null>(null);
const loadedOnceSignal = signal<boolean>(false);

let inflight: Promise<void> | null = null;
let lastLoadedAtMs = 0;

export const nextSeasonSegment = () => segmentSignal();
export const nextSeasonSearch = () => searchSignal();
export const nextSeasonLoading = () => loadingSignal();
export const nextSeasonRefreshing = () => refreshingSignal();
export const nextSeasonError = () => errorSignal();
export const nextSeasonLabel = () => getNextSeasonInfo().label;

export function setNextSeasonSegment(value: string) {
  segmentSignal.set(value);
}

export function setNextSeasonSearch(value: string) {
  searchSignal.set(value);
}

export function hasNextSeasonEntries(): boolean {
  return entriesSignal().length > 0;
}

export function entriesForNextSeasonSegment(seg: string): SeasonEntry[] {
  const all = entriesSignal();
  const query = searchSignal().trim().toLowerCase();

  let filtered: SeasonEntry[];
  if (seg === "all") {
    filtered = all;
  } else if (seg === "tba") {
    filtered = all.filter((item) => !item.weekday);
  } else {
    const day = Number(seg);
    filtered = all.filter((item) => item.weekday === day);
  }

  if (!query) return filtered;
  return filtered.filter((item) => {
    const haystack = [
      item.title.native,
      item.title.romaji,
      item.nameCn ?? "",
      ...buildSubjectKeywords(item.nameCn ?? undefined, item.title.native),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  });
}

export const visibleNextSeasonEntries = computed<SeasonEntry[]>(() =>
  entriesForNextSeasonSegment(segmentSignal()),
);

export async function ensureNextSeasonLoaded(): Promise<void> {
  if (
    loadedOnceSignal() &&
    entriesSignal().length > 0 &&
    Date.now() - lastLoadedAtMs < NEXT_SEASON_STALE_TIME_MS
  ) {
    return;
  }
  await loadNextSeason(false);
}

export async function loadNextSeason(force: boolean): Promise<void> {
  if (inflight) return inflight;

  inflight = (async () => {
    const hasExisting = entriesSignal().length > 0;
    batch(() => {
      if (force && hasExisting) {
        refreshingSignal.set(true);
      } else if (!hasExisting) {
        loadingSignal.set(true);
      }
      errorSignal.set(null);
    });

    const key = baseCacheKey();
    try {
      let baseItems: NextSeasonItem[] | null = null;
      if (!force) {
        baseItems = (await readCache<NextSeasonItem[]>(key, CACHE_TTL_MS))
          ?? (await readCache<NextSeasonItem[]>(key));
      }

      if (!baseItems) {
        baseItems = await getNextSeason();
        await writeCache(key, baseItems);
      }

      const { entries, hasPending } = await resolveBangumiMatches(baseItems, false);
      lastLoadedAtMs = Date.now();
      batch(() => {
        entriesSignal.set(entries);
        loadingSignal.set(false);
        loadedOnceSignal.set(true);
      });

      if (hasPending || force) {
        const itemsForMatch = baseItems;
        void resolveBangumiMatches(itemsForMatch, true)
          .then(({ entries: enriched }) => {
            entriesSignal.set(enriched);
          })
          .catch(() => {});
      }
    } catch (err) {
      errorSignal.set(err instanceof Error ? err.message : "无法加载下季度新番");
    } finally {
      batch(() => {
        loadingSignal.set(false);
        refreshingSignal.set(false);
        loadedOnceSignal.set(true);
      });
    }
  })().finally(() => {
    inflight = null;
  });

  return inflight;
}
