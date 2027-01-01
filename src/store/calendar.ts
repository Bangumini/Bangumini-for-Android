import { batch, computed, signal } from "nsh";
import { getCalendar } from "../../shared/api/client";
import type { CalendarItem, SubjectSmall } from "../../shared/api/types";
import { applyCalendarAiringOffsets } from "../../shared/airing-offset";
import { buildSubjectKeywords } from "../../shared/pinyin-keywords";
import { getTodayBangumiWeekday, WEEKDAY_CN } from "../../shared/sort-collections";
import { airingOffsets } from "./airing-offsets";
import { readCache, writeCache } from "./cache";

const CALENDAR_CACHE_KEY = "calendar";
const CALENDAR_CACHE_TTL_MS = 1000 * 60 * 60 * 24;
/** 每日放送 `/calendar` 后台自动刷新冷却间隔（15 分钟；手动下拉刷新不受此限制）。 */
const CALENDAR_AUTO_REFRESH_MIN_INTERVAL_MS = 1000 * 60 * 15;

export interface CalendarWeekdayOption {
  value: number;
  label: string;
}

export function getWeekdayOptions(nowMs = Date.now()): CalendarWeekdayOption[] {
  const today = getTodayBangumiWeekday(nowMs);
  return [1, 2, 3, 4, 5, 6, 7].map((value) => ({
    value,
    label: value === today ? "今天" : WEEKDAY_CN[value].replace("星期", "周"),
  }));
}

const rawItemsSignal = signal<CalendarItem[]>([]);
const selectedWeekdaySignal = signal<number>(getTodayBangumiWeekday(Date.now()));
const filterSignal = signal<string>("");
const loadingSignal = signal<boolean>(false);
const refreshingSignal = signal<boolean>(false);
const errorSignal = signal<string | null>(null);
const loadedOnceSignal = signal<boolean>(false);

let inflight: Promise<void> | null = null;
let lastFetchedAtMs = 0;

export const calendarDays = computed<CalendarItem[]>(() => {
  const raw = rawItemsSignal();
  if (raw.length === 0) return raw;
  return applyCalendarAiringOffsets(raw, airingOffsets());
});

export const selectedWeekday = () => selectedWeekdaySignal();
export const calendarFilter = () => filterSignal();
export const calendarLoading = () => loadingSignal();
export const calendarRefreshing = () => refreshingSignal();
export const calendarError = () => errorSignal();

export function setSelectedWeekday(weekday: number) {
  selectedWeekdaySignal.set(weekday);
}

export function setCalendarFilter(query: string) {
  filterSignal.set(query);
}

function matchesCalendarSearch(item: SubjectSmall, query: string): boolean {
  const haystack = [
    item.name ?? "",
    item.name_cn ?? "",
    ...buildSubjectKeywords(item.name_cn, item.name),
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

export function itemsForCalendarWeekday(weekday: number): SubjectSmall[] {
  const day = calendarDays().find((entry) => entry.weekday.id === weekday);
  return day?.items ?? [];
}

export const visibleCalendarItems = computed<SubjectSmall[]>(() => {
  const days = calendarDays();
  const query = filterSignal().trim().toLowerCase();

  if (query) {
    const matched: SubjectSmall[] = [];
    for (const day of days) {
      for (const item of day.items) {
        if (matchesCalendarSearch(item, query)) {
          matched.push(item);
        }
      }
    }
    return matched;
  }

  const day = days.find((entry) => entry.weekday.id === selectedWeekdaySignal());
  return day?.items ?? [];
});

export async function ensureCalendarLoaded(): Promise<void> {
  if (
    loadedOnceSignal() &&
    rawItemsSignal().length > 0 &&
    Date.now() - lastFetchedAtMs < CALENDAR_AUTO_REFRESH_MIN_INTERVAL_MS
  ) {
    return;
  }
  await loadCalendar(false);
}

export async function loadCalendar(force: boolean): Promise<void> {
  if (inflight) return inflight;

  inflight = (async () => {
    const hasExisting = rawItemsSignal().length > 0;
    const withinCooldown =
      !force &&
      hasExisting &&
      Date.now() - lastFetchedAtMs < CALENDAR_AUTO_REFRESH_MIN_INTERVAL_MS;
    if (withinCooldown) return;

    batch(() => {
      if (force && hasExisting) {
        refreshingSignal.set(true);
      } else if (!hasExisting) {
        loadingSignal.set(true);
      }
      errorSignal.set(null);
    });

    try {
      if (!force && !hasExisting) {
        const freshCached = await readCache<CalendarItem[]>(
          CALENDAR_CACHE_KEY,
          CALENDAR_AUTO_REFRESH_MIN_INTERVAL_MS,
        );
        if (freshCached && freshCached.length > 0) {
          lastFetchedAtMs = Date.now();
          batch(() => {
            rawItemsSignal.set(freshCached);
            loadingSignal.set(false);
            loadedOnceSignal.set(true);
          });
          return;
        }

        const cached = await readCache<CalendarItem[]>(CALENDAR_CACHE_KEY, CALENDAR_CACHE_TTL_MS);
        if (cached && cached.length > 0) {
          batch(() => {
            rawItemsSignal.set(cached);
            loadingSignal.set(false);
            loadedOnceSignal.set(true);
          });
          void fetchAndPersistCalendar(false);
          return;
        }
      }

      await fetchAndPersistCalendar(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : "无法加载每日放送";
      errorSignal.set(message);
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

async function fetchAndPersistCalendar(rethrow: boolean): Promise<void> {
  try {
    const fresh = await getCalendar();
    lastFetchedAtMs = Date.now();
    rawItemsSignal.set(fresh);
    await writeCache(CALENDAR_CACHE_KEY, fresh);
  } catch (err) {
    if (rethrow) throw err;
  }
}
