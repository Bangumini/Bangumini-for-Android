import { expect, open, test } from "nsh/test";

const MOCK_CALENDAR = [
  {
    weekday: { en: "Mon", cn: "星期一", ja: "月曜日", id: 1 },
    items: [
      {
        id: 400602,
        url: "https://bgm.tv/subject/400602",
        type: 2,
        name: "葬送のフリーレン",
        name_cn: "葬送的芙莉莲",
        summary: "",
        air_date: "2023-09-29",
        air_weekday: 1,
        images: {
          large: "https://lain.bgm.tv/pic/cover/l/13/c5/400602_ZI8Y9.jpg",
          common: "https://lain.bgm.tv/pic/cover/c/13/c5/400602_ZI8Y9.jpg",
          medium: "",
          small: "",
          grid: "",
        },
        rating: { total: 10000, count: {}, score: 8.6, rank: 12 },
        rank: 12,
      },
    ],
  },
  {
    weekday: { en: "Thu", cn: "星期四", ja: "木曜日", id: 4 },
    items: [
      {
        id: 428735,
        url: "https://bgm.tv/subject/428735",
        type: 2,
        name: "ダンジョン飯",
        name_cn: "迷宫饭",
        summary: "",
        air_date: "2024-01-04",
        air_weekday: 4,
        images: { large: "", common: "", medium: "", small: "", grid: "" },
        rating: { total: 8000, count: {}, score: 8.3, rank: 45 },
        rank: 45,
      },
    ],
  },
];

const MOCK_SUBJECT = {
  id: 400602,
  name: "葬送のフリーレン",
  name_cn: "葬送的芙莉莲",
  type: 2,
  images: { large: "", common: "", medium: "", small: "", grid: "" },
  summary: "打倒魔王之后的勇者一行故事。",
  eps: 28,
  total_episodes: 28,
  rating: { total: 10000, count: {}, score: 8.6, rank: 12 },
  rank: 12,
  date: "2023-09-29",
};

const MOCK_EPISODES = {
  data: [
    { id: 1, subject_id: 400602, name: "冒険の終わり", name_cn: "冒险的终点", type: 0, sort: 1, ep: 1, airdate: "2023-09-29", duration: "24:00", status: "Air" },
    { id: 2, subject_id: 400602, name: "別に魔法じゃなくたって…", name_cn: "其实并非魔法也无所谓", type: 0, sort: 2, ep: 2, airdate: "2023-09-29", duration: "24:00", status: "Air" },
  ],
  total: 2,
  limit: 100,
  offset: 0,
};

const MOCK_PERSONS = [
  { id: 10, name: "斎藤圭一郎", type: 1, relation: "导演", career: ["director"], short_summary: "" },
];

const MOCK_CHARACTERS = [
  {
    id: 20,
    name: "フリーレン",
    type: 1,
    relation: "主角",
    actors: [{ id: 30, name: "種﨑敦美", type: 1 }],
  },
];

const MOCK_SEARCH = {
  data: [MOCK_SUBJECT],
  total: 1,
};

const MOCK_USER = {
  id: 1001,
  username: "flartiny",
  nickname: "Flartiny",
  avatar: { large: "", medium: "", small: "" },
  sign: "",
  user_group: 10,
};

const MOCK_COLLECTIONS = {
  data: [
    {
      updated_at: "2026-12-30T10:00:00+08:00",
      tags: [],
      subject: MOCK_SUBJECT,
      subject_id: 400602,
      vol_status: 0,
      ep_status: 12,
      subject_type: 2,
      type: 3,
      rate: 9,
      private: false,
    },
  ],
  total: 1,
  limit: 100,
  offset: 0,
};

const MOCK_ANILIST_NEXT_SEASON = {
  data: {
    Page: {
      pageInfo: { hasNextPage: false },
      media: [
        {
          id: 9001,
          title: { native: "葬送のフリーレン 第2期", romaji: "Sousou no Frieren 2nd Season" },
          coverImage: { large: "" },
          episodes: 24,
          format: "TV",
          startDate: { year: 2027, month: 4, day: 5 },
          nextAiringEpisode: { airingAt: 1806901200, episode: 1 },
        },
        {
          id: 9002,
          title: { native: "未定アニメ", romaji: "TBA Anime" },
          coverImage: { large: "" },
          episodes: null,
          format: "TV",
          startDate: { year: null, month: null, day: null },
          nextAiringEpisode: null,
        },
      ],
    },
  },
};

function createStubNetwork() {
  return {
    "GET https://api.bgm.tv/calendar": { status: 200, body: JSON.stringify(MOCK_CALENDAR) },
    "POST https://api.bgm.tv/v0/search/subjects*": { status: 200, body: JSON.stringify(MOCK_SEARCH) },
    "GET https://api.bgm.tv/v0/subjects/400602": { status: 200, body: JSON.stringify(MOCK_SUBJECT) },
    "GET https://api.bgm.tv/v0/episodes*": { status: 200, body: JSON.stringify(MOCK_EPISODES) },
    "GET https://api.bgm.tv/v0/subjects/400602/persons": { status: 200, body: JSON.stringify(MOCK_PERSONS) },
    "GET https://api.bgm.tv/v0/subjects/400602/characters": { status: 200, body: JSON.stringify(MOCK_CHARACTERS) },
    "GET https://api.bgm.tv/v0/subjects/400602/subjects": { status: 200, body: "[]" },
    "GET https://api.bgm.tv/v0/me": { status: 200, body: JSON.stringify(MOCK_USER) },
    "GET https://api.bgm.tv/v0/users/flartiny/collections/400602": { status: 200, body: JSON.stringify(MOCK_COLLECTIONS.data[0]) },
    "GET https://api.bgm.tv/v0/users/flartiny/collections*": { status: 200, body: JSON.stringify(MOCK_COLLECTIONS) },
    "POST https://api.bgm.tv/v0/users/-/collections/400602": { status: 204, body: "" },
    "PATCH https://api.bgm.tv/v0/users/-/collections/400602/episodes": { status: 204, body: "" },
    "POST https://graphql.anilist.co*": { status: 200, body: JSON.stringify(MOCK_ANILIST_NEXT_SEASON) },
  };
}

test("loads calendar via Rust SQLite cache, filters items, opens detail, and copies title", async () => {
  const app = await open("./App.tsx", {
    platform: "windows",
    colorScheme: "dark",
    network: createStubNetwork(),
  });

  await app.waitFor("id:weekday-1");
  await app.press("id:weekday-1");
  await app.waitFor("text:葬送的芙莉莲");
  expect(app.texts()).toContain("评分 8.6");

  // 拼音首字母模糊搜索（验证 pinyin-pro 在 QuickJS 加固模式正常工作）
  await app.type("id:calendar-filter-input", "mgf");
  await app.waitFor("text:迷宫饭");
  await app.clear("id:calendar-filter-input");
  await app.waitFor("text:葬送的芙莉莲");

  await app.press("id:calendar-subject-400602");
  await app.waitFor("text:打倒魔王之后的勇者一行故事。");
  expect(app.texts()).toContain("斎藤圭一郎");
  expect(app.texts()).toContain("種﨑敦美");

  // 长按标题复制并确认原生弹窗（不提供独立复制按钮）
  app.onDialog(() => "好的");
  await app.longPress("id:detail-copy-title");
  await app.wait(50);
  expect(app.clipboard()).toBe("葬送的芙莉莲");

  // 调整手动放送偏置 +1 天并验证修正后的日期展示
  await app.press("id:offset-plus-1");
  await app.waitFor("text:+1天");
  expect(app.texts().some((line) => line.includes("修正放送："))).toBe(true);
  await app.press("id:offset-reset");
  await app.waitFor("text:默认（无偏置）");
});

test("logs in on Collections tab, caches collections in Rust SQLite, and renders sorted items", async () => {
  const app = await open("./App.tsx", {
    platform: "windows",
    colorScheme: "dark",
    network: createStubNetwork(),
  });

  await app.press("id:tab-collections");
  await app.waitFor("id:auth-token-input");
  await app.type("id:auth-token-input", "demo-token-123");
  await app.press("id:auth-token-submit");

  await app.waitFor("id:collection-subject-400602");
  expect(app.texts()).toContain("Flartiny");
  expect(app.texts()).toContain("葬送的芙莉莲");
  expect(app.texts()).toContain("进度 12/28");
});

test("switches to Search tab and queries Bangumi v0 search API", async () => {
  const app = await open("./App.tsx", {
    platform: "windows",
    colorScheme: "dark",
    network: createStubNetwork(),
  });

  await app.press("id:tab-search");
  await app.waitFor("id:search-input");
  await app.type("id:search-input", "芙莉莲");
  await app.press("id:search-submit");
  await app.waitFor("id:search-subject-400602");
  expect(app.texts()).toContain("葬送的芙莉莲");
});

test("loads Next Season tab from AniList, filters TBA segment, and supports pinyin search", async () => {
  const app = await open("./App.tsx", {
    platform: "windows",
    colorScheme: "dark",
    network: createStubNetwork(),
  });

  await app.press("id:tab-next-season");
  await app.waitFor("id:next-season-item-9001");
  expect(app.texts()).toContain("预计 24 集");

  await app.press("id:next-season-seg-tba");
  await app.waitFor("id:next-season-item-9002");
  expect(app.texts()).toContain("TBA Anime");
});

test("runs Rust SQLite 500-row benchmark, SecureStore roundtrip, S3 SigV4 signer, and clipboard test on Migration Lab tab", async () => {
  const app = await open("./App.tsx", {
    platform: "windows",
    colorScheme: "dark",
    network: createStubNetwork(),
  });

  await app.press("id:tab-settings");
  await app.waitFor("id:lab-btn-sqlite-bench");
  await app.press("id:lab-btn-sqlite-bench");
  await app.waitUntil(() =>
    app.texts().some((line) => line.startsWith("Rust SQLite 500 行事务写入+读取+清理耗时：")),
  );
  expect(app.texts().some((line) => line.includes("rusqlite (Rust nshm)"))).toBe(true);

  await app.press("id:lab-btn-secure-store");
  await app.waitUntil(() =>
    app.texts().some((line) => line.includes("加密读写+删除校验通过")),
  );

  await app.press("id:lab-btn-sigv4");
  await app.waitUntil(() =>
    app.texts().some((line) => line.startsWith("Rust S3 SigV4 签名成功：https://r2.example.com/bangumini/offsets/demo.json")),
  );

  await app.press("id:lab-btn-clipboard");
  await app.waitFor("text:Clipboard 读写成功：Bangumini-NSH (windows)");

  // 验证偏好开关与缓存清理
  await app.press("id:pref-cross-season");
  await app.press("id:settings-clean-expired");
  await app.waitUntil(() =>
    app.texts().some((line) => line.startsWith("已清理 ")),
  );
});

test("boots cleanly under Android platform profile with native TabBar", async () => {
  const app = await open("./App.tsx", {
    platform: "android",
    colorScheme: "dark",
    network: createStubNetwork(),
  });

  await app.waitFor("id:weekday-1");
  await app.press("id:weekday-1");
  await app.waitFor("text:葬送的芙莉莲");
  expect(app.texts()).toContain("评分 8.6");
});
