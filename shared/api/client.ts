import type {
  CalendarItem,
  Episode,
  PagedResponse,
  RelatedCharacter,
  RelatedPerson,
  SearchResponse,
  Subject,
  SubjectRelation,
  User,
  UserCollection,
} from "./types";

const BASE_URL = "https://api.bgm.tv";
export const BANGUMI_MAX_CONCURRENT_REQUESTS = 4;
export const BANGUMI_RATE_LIMIT_MAX_DELAY_MS = 30_000;

export type TokenRequestOptions = {
  forceRefresh?: boolean;
  rejectedToken?: string;
  rejectedSessionId?: number;
};

export type ProvidedAuthToken = {
  token: string;
  sessionId: number;
};

type TokenProvider = (
  options?: TokenRequestOptions,
) => Promise<string | ProvidedAuthToken>;
export type RejectedAuthSession = {
  token?: string;
  sessionId?: number;
};
type UnauthorizedHandler = (
  rejectedSession: RejectedAuthSession,
) => Promise<void> | void;

type AuthHeaders = {
  headers: Record<string, string>;
  sessionId?: number;
};

let tokenProvider: TokenProvider | null = null;
let unauthorizedHandler: UnauthorizedHandler | null = null;
let fetchFn: typeof fetch = fetch;

/**
 * 全应用共享的 Bangumi 请求并发闸门与 429 冷却协调器（同步自 Bangumini v2.0.1）：
 * 限制全局并发不超过 4，收到 429 时推进共享冷却截止时间，避免其他并发请求继续撞限流。
 */
class BangumiRequestLimiter {
  private maxConcurrent: number;
  private active = 0;
  private cooldownUntilMs = 0;
  private waiters: Array<() => void> = [];

  constructor(maxConcurrent = BANGUMI_MAX_CONCURRENT_REQUESTS) {
    this.maxConcurrent = Math.max(1, maxConcurrent);
  }

  recordRateLimitCooldown(delayMs: number) {
    if (!Number.isFinite(delayMs) || delayMs <= 0) return;
    const target = Date.now() + Math.min(delayMs, BANGUMI_RATE_LIMIT_MAX_DELAY_MS);
    if (target > this.cooldownUntilMs) {
      this.cooldownUntilMs = target;
    }
  }

  reset(maxConcurrent = BANGUMI_MAX_CONCURRENT_REQUESTS) {
    this.maxConcurrent = Math.max(1, maxConcurrent);
    this.cooldownUntilMs = 0;
  }

  async acquire(): Promise<() => void> {
    while (true) {
      const remaining = this.cooldownUntilMs - Date.now();
      if (remaining > 0) {
        await new Promise((r) => setTimeout(r, remaining));
        continue;
      }

      if (this.active < this.maxConcurrent) {
        this.active += 1;
        // 再次检查冷却期，避免排队期间已有其他请求触发 429
        if (this.cooldownUntilMs > Date.now()) {
          this.release();
          continue;
        }
        let released = false;
        return () => {
          if (released) return;
          released = true;
          this.release();
        };
      }

      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
      });
    }
  }

  private release() {
    this.active = Math.max(0, this.active - 1);
    const next = this.waiters.shift();
    if (next) next();
  }
}

const requestLimiter = new BangumiRequestLimiter();

export function resetRequestLimiter(maxConcurrent = BANGUMI_MAX_CONCURRENT_REQUESTS) {
  requestLimiter.reset(maxConcurrent);
}

export function setFetchFunction(fn: typeof fetch) {
  fetchFn = fn;
}

export function setTokenProvider(fn: TokenProvider) {
  tokenProvider = fn;
}

export function setUnauthorizedHandler(fn: UnauthorizedHandler) {
  unauthorizedHandler = fn;
}

function getBearerToken(headers: Record<string, string>) {
  const authorization = headers.Authorization;
  return authorization?.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length)
    : undefined;
}

async function getAuthHeaders(
  options: TokenRequestOptions = {},
): Promise<AuthHeaders> {
  const provided = tokenProvider ? await tokenProvider(options) : "";
  const token = typeof provided === "string" ? provided : provided.token;
  const headers: Record<string, string> = {
    "User-Agent": "Bangumini-for-Android/1.0",
    Accept: "application/json",
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return {
    headers,
    sessionId: typeof provided === "string" ? undefined : provided.sessionId,
  };
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  retries = 3,
): Promise<Response> {
  for (let i = 0; i < retries; i++) {
    const release = await requestLimiter.acquire();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetchFn(url, { ...init, signal: controller.signal });
      clearTimeout(timeout);
      release();
      return res;
    } catch (e) {
      clearTimeout(timeout);
      release();
      if (i === retries - 1) throw e;
      await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, i)));
    }
  }
  throw new Error("unreachable");
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  maxRetries = 3,
): Promise<T> {
  const url = `${BASE_URL}${path}`;
  let auth = await getAuthHeaders();
  let headers = { ...auth.headers, ...(options.headers || {}) };
  let retriedAfterUnauthorized = false;
  let shouldInvalidateAfterUnauthorizedRetry = false;

  let lastError: Error | null = null;
  for (let attempt = 0; attempt < maxRetries;) {
    const res = await fetchWithRetry(url, { ...options, headers });

    if (res.ok) {
      const text = await res.text();
      if (!text) return undefined as T;
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new Error(`Bangumi API returned invalid JSON for ${path}`);
      }
    }

    const body = await res.text();
    lastError = new Error(`Bangumi API error ${res.status}: ${body}`);

    if (
      res.status === 401 &&
      !retriedAfterUnauthorized &&
      Boolean(auth.headers.Authorization)
    ) {
      retriedAfterUnauthorized = true;
      const rejectedToken = getBearerToken(auth.headers);
      const latestAuth = await getAuthHeaders();

      if (latestAuth.headers.Authorization !== auth.headers.Authorization) {
        auth = latestAuth;
      } else {
        const rejectedSessionId = auth.sessionId;
        const refreshedAuth = await getAuthHeaders({
          forceRefresh: true,
          rejectedToken,
          ...(rejectedSessionId === undefined ? {} : { rejectedSessionId }),
        });
        shouldInvalidateAfterUnauthorizedRetry =
          rejectedSessionId === undefined ||
          refreshedAuth.sessionId === undefined ||
          refreshedAuth.sessionId === rejectedSessionId;
        auth = refreshedAuth;
      }
      headers = { ...auth.headers, ...(options.headers || {}) };
      continue;
    }

    if (res.status === 401 && retriedAfterUnauthorized) {
      if (shouldInvalidateAfterUnauthorizedRetry) {
        await unauthorizedHandler?.({
          token: getBearerToken(auth.headers),
          sessionId: auth.sessionId,
        });
        throw new Error("登录状态已过期，请重新登录");
      }
      throw lastError;
    }

    if ((res.status >= 500 && res.status < 600) || res.status === 429) {
      const delay = parseRetryDelay(res, body, attempt);
      if (res.status === 429) {
        requestLimiter.recordRateLimitCooldown(delay);
      }
      if (attempt < maxRetries - 1) {
        await new Promise((r) => setTimeout(r, delay));
        attempt += 1;
        continue;
      }
    }
    throw lastError;
  }

  if (lastError) throw lastError;
  throw new Error(`Bangumi API request failed: ${path}`);
}

function parseRetryDelay(res: Response, body: string, attempt: number): number {
  const headerRetry = res.headers.get("Retry-After");
  if (headerRetry) {
    const seconds = Number(headerRetry.trim());
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, BANGUMI_RATE_LIMIT_MAX_DELAY_MS);
    }
  }

  try {
    const cf = JSON.parse(body);
    if (cf?.retry_after && typeof cf.retry_after === "number" && cf.retry_after > 0) {
      return Math.min(cf.retry_after * 1000, BANGUMI_RATE_LIMIT_MAX_DELAY_MS);
    }
  } catch {
    /* ignore */
  }

  return Math.min(1000 * Math.pow(2, attempt), BANGUMI_RATE_LIMIT_MAX_DELAY_MS);
}

/** Search Bangumi for an anime subject by name, returns first match */
export async function searchAnimeSubject(
  keyword: string,
): Promise<{ id: number; name_cn: string } | null> {
  try {
    const resp = await searchSubjects({ keyword, type: [2], limit: 3 });
    const match = resp.data?.[0];
    return match
      ? { id: match.id, name_cn: match.name_cn || match.name }
      : null;
  } catch {
    return null;
  }
}

/** GET /calendar — 每日放送 */
export async function getCalendar(): Promise<CalendarItem[]> {
  return request<CalendarItem[]>("/calendar");
}

/** POST /v0/search/subjects — 条目搜索 */
export async function searchSubjects(params: {
  keyword: string;
  sort?: "match" | "rank" | "date";
  type?: number[];
  air_date?: string[];
  limit?: number;
  offset?: number;
}): Promise<SearchResponse> {
  const searchParams = new URLSearchParams();
  searchParams.set("limit", String(params.limit ?? 30));
  searchParams.set("offset", String(params.offset ?? 0));

  const body: Record<string, unknown> = {
    keyword: params.keyword,
    sort: params.sort || "rank",
  };

  const filter: Record<string, unknown> = {};
  if (params.type && params.type.length > 0) {
    filter.type = params.type;
  }
  if (params.air_date && params.air_date.length > 0) {
    filter.air_date = params.air_date;
  }
  if (Object.keys(filter).length > 0) {
    body.filter = filter;
  }

  return request<SearchResponse>(
    `/v0/search/subjects?${searchParams.toString()}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

/** GET /v0/subjects/{id} — 获取条目详情 */
export async function getSubject(id: number): Promise<Subject> {
  return request<Subject>(`/v0/subjects/${id}`);
}

/** GET /v0/me — 获取当前用户信息 */
export async function getMyself(): Promise<User> {
  return request<User>("/v0/me");
}

/** GET /v0/users/{username}/collections — 获取用户收藏 */
export async function getUserCollections(params: {
  username: string;
  subjectType?: number;
  type?: number;
  limit?: number;
  offset?: number;
}): Promise<PagedResponse<UserCollection>> {
  const uname = params.username;

  const searchParams = new URLSearchParams();
  if (params.subjectType)
    searchParams.set("subject_type", String(params.subjectType));
  if (params.type) searchParams.set("type", String(params.type));
  if (params.limit) searchParams.set("limit", String(params.limit));
  if (params.offset) searchParams.set("offset", String(params.offset));

  const qs = searchParams.toString();
  return request<PagedResponse<UserCollection>>(
    `/v0/users/${uname}/collections${qs ? `?${qs}` : ""}`,
  );
}

/** POST /v0/users/-/collections/{subject_id} — 新增或修改收藏 */
export async function postUserCollection(
  subjectId: number,
  data: {
    type?: number;
    rate?: number;
    comment?: string;
    tags?: string[];
    private?: boolean;
  },
): Promise<void> {
  await request(`/v0/users/-/collections/${subjectId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

/** GET /v0/users/{username}/collections/{subject_id} — 获取单个条目收藏状态 */
export async function getUserCollection(
  username: string,
  subjectId: number,
): Promise<UserCollection> {
  return request<UserCollection>(
    `/v0/users/${username}/collections/${subjectId}`,
  );
}

/** GET /v0/subjects/{id}/persons — 获取条目关联人物 */
export async function getSubjectPersons(
  subjectId: number,
): Promise<RelatedPerson[]> {
  return request<RelatedPerson[]>(`/v0/subjects/${subjectId}/persons`);
}

/** GET /v0/subjects/{id}/characters — 获取条目关联角色 */
export async function getSubjectCharacters(
  subjectId: number,
): Promise<RelatedCharacter[]> {
  return request<RelatedCharacter[]>(`/v0/subjects/${subjectId}/characters`);
}

/** GET /v0/subjects/{id}/subjects — 获取条目关联条目 (OP/ED/OST等) */
export async function getSubjectRelations(
  subjectId: number,
): Promise<SubjectRelation[]> {
  return request<SubjectRelation[]>(`/v0/subjects/${subjectId}/subjects`);
}

/** GET /v0/episodes — 获取单页条目剧集列表 */
export async function getEpisodes(
  subjectId: number,
  offset = 0,
): Promise<PagedResponse<Episode>> {
  return request<PagedResponse<Episode>>(
    `/v0/episodes?subject_id=${subjectId}&limit=100&offset=${offset}`,
  );
}

/** 获取条目的完整剧集列表（Bangumi 单页最多 100 条）。 */
export async function getAllEpisodes(
  subjectId: number,
): Promise<PagedResponse<Episode>> {
  const episodes: Episode[] = [];
  let total = 0;
  let offset = 0;

  do {
    const page = await getEpisodes(subjectId, offset);
    total = page.total;
    episodes.push(...page.data);
    if (page.data.length === 0) break;
    offset += page.data.length;
  } while (episodes.length < total);

  return { data: episodes, total, limit: 100, offset: 0 };
}

/** GET /v0/users/{username}/collections — 全量获取用户收藏（处理分页） */
export async function getAllUserCollections(params: {
  username: string;
  type?: number;
}): Promise<PagedResponse<UserCollection>> {
  const result: PagedResponse<UserCollection> = {
    data: [],
    total: 0,
    limit: 100,
    offset: 0,
  };

  while (true) {
    const page = await getUserCollections({
      username: params.username,
      type: params.type,
      limit: 100,
      offset: result.data.length,
    });
    result.data.push(...page.data);
    result.total = page.total;
    if (result.data.length >= page.total) break;
  }

  return result;
}

/** PATCH /v0/users/-/collections/{subject_id}/episodes — 批量更新剧集收藏状态 */
export async function patchSubjectEpisodes(
  subjectId: number,
  data: { episode_id: number[]; type: number },
): Promise<void> {
  await request(`/v0/users/-/collections/${subjectId}/episodes`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}
