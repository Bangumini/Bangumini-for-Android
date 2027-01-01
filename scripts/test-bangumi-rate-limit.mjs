import assert from "node:assert/strict";
import {
  BANGUMI_MAX_CONCURRENT_REQUESTS,
  getCalendar,
  resetRequestLimiter,
  setFetchFunction,
} from "../shared/api/client.ts";
import {
  getNextSeason,
  setFetchFunction as setAniListFetchFunction,
} from "../shared/api/anilist.ts";

// 1. 并发闸门：同时发起 10 个 Bangumi 请求时，峰值并发不超过 BANGUMI_MAX_CONCURRENT_REQUESTS (4)
{
  resetRequestLimiter();
  let active = 0;
  let peak = 0;

  setFetchFunction(async () => {
    active += 1;
    if (active > peak) peak = active;
    await new Promise((r) => setTimeout(r, 25));
    active -= 1;
    return new Response("[]", { status: 200 });
  });

  await Promise.all(Array.from({ length: 10 }, () => getCalendar()));
  assert.ok(
    peak <= BANGUMI_MAX_CONCURRENT_REQUESTS,
    `expected peak concurrency <= ${BANGUMI_MAX_CONCURRENT_REQUESTS}, got ${peak}`,
  );
  assert.equal(peak, BANGUMI_MAX_CONCURRENT_REQUESTS);
}

// 2. HTTP 429 共享冷却与重试：尊重 Retry-After，且重试后成功
{
  resetRequestLimiter();
  let attempts = 0;
  const timestamps = [];

  setFetchFunction(async () => {
    attempts += 1;
    timestamps.push(Date.now());
    if (attempts === 1) {
      return new Response("rate limited", {
        status: 429,
        headers: { "Retry-After": "0.05" },
      });
    }
    return new Response("[]", { status: 200 });
  });

  const data = await getCalendar();
  assert.deepEqual(data, []);
  assert.equal(attempts, 2);
  assert.ok(timestamps[1] - timestamps[0] >= 40, "should wait at least Retry-After cooldown");
}

// 3. AniList 下季度查询应过滤 R18 (isAdult: false)
{
  let capturedBody = "";
  setAniListFetchFunction(async (_url, init) => {
    capturedBody = String(init?.body ?? "");
    return new Response(
      JSON.stringify({
        data: { Page: { pageInfo: { hasNextPage: false }, media: [] } },
      }),
      { status: 200 },
    );
  });

  await getNextSeason();
  assert.ok(capturedBody.includes("isAdult: false"), "AniList query must include isAdult: false");
}

console.log("bangumi rate limit & anilist filter: 全部通过 ✓");
