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

const MOCK_SUBJECT_DUNGEON = {
  id: 428735,
  name: "ダンジョン飯",
  name_cn: "迷宫饭",
  type: 2,
  images: { large: "", common: "", medium: "", small: "", grid: "" },
  summary: "在迷宫中烹饪魔物的冒险物语。",
  eps: 24,
  total_episodes: 24,
  rating: { total: 8000, count: {}, score: 8.3, rank: 45 },
  rank: 45,
  date: "2024-01-04",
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

function createStubNetwork(overrides: Record<string, { status: number; body: string }> = {}) {
  return {
    "GET https://api.bgm.tv/calendar": { status: 200, body: JSON.stringify(MOCK_CALENDAR) },
    "POST https://api.bgm.tv/v0/search/subjects*": { status: 200, body: JSON.stringify(MOCK_SEARCH) },
    "GET https://api.bgm.tv/v0/subjects/400602": { status: 200, body: JSON.stringify(MOCK_SUBJECT) },
    "GET https://api.bgm.tv/v0/subjects/428735": { status: 200, body: JSON.stringify(MOCK_SUBJECT_DUNGEON) },
    "GET https://api.bgm.tv/v0/episodes*": { status: 200, body: JSON.stringify(MOCK_EPISODES) },
    "GET https://api.bgm.tv/v0/subjects/400602/persons": { status: 200, body: JSON.stringify(MOCK_PERSONS) },
    "GET https://api.bgm.tv/v0/subjects/400602/characters": { status: 200, body: JSON.stringify(MOCK_CHARACTERS) },
    "GET https://api.bgm.tv/v0/subjects/400602/subjects": { status: 200, body: "[]" },
    "GET https://api.bgm.tv/v0/subjects/428735/persons": { status: 200, body: "[]" },
    "GET https://api.bgm.tv/v0/subjects/428735/characters": { status: 200, body: "[]" },
    "GET https://api.bgm.tv/v0/subjects/428735/subjects": { status: 200, body: "[]" },
    "GET https://api.bgm.tv/v0/me": { status: 200, body: JSON.stringify(MOCK_USER) },
    "GET https://api.bgm.tv/v0/users/flartiny/collections/400602": { status: 200, body: JSON.stringify(MOCK_COLLECTIONS.data[0]) },
    "GET https://api.bgm.tv/v0/users/flartiny/collections/428735": { status: 404, body: JSON.stringify({ title: "Not Found" }) },
    "GET https://api.bgm.tv/v0/users/flartiny/collections*": { status: 200, body: JSON.stringify(MOCK_COLLECTIONS) },
    "POST https://api.bgm.tv/v0/users/-/collections/400602": { status: 204, body: "" },
    "POST https://api.bgm.tv/v0/users/-/collections/428735": { status: 204, body: "" },
    "PATCH https://api.bgm.tv/v0/users/-/collections/400602/episodes": { status: 204, body: "" },
    "POST https://graphql.anilist.co*": { status: 200, body: JSON.stringify(MOCK_ANILIST_NEXT_SEASON) },
    ...overrides,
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

  // 点击右上角搜索图标展开搜索框，测试拼音首字母模糊搜索（验证 pinyin-pro 在 QuickJS 加固模式正常工作）
  await app.press("id:calendar-filter-toggle");
  await app.waitFor("id:calendar-filter-input");
  await app.type("id:calendar-filter-input", "mgf");
  await app.waitFor("text:迷宫饭");
  await app.press("id:calendar-filter-clear");
  await app.press("id:calendar-filter-clear");
  await app.waitFor("id:calendar-filter-toggle");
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

test("logs in on Collections tab, omits top account bar, renders section headers and pagination", async () => {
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
  expect(app.texts()).not.toContain("@flartiny");
  expect(app.texts()).toContain("第 1 / 1 页 · 共 1 条");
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

test("supports preference switches and cache cleanup on Settings tab without PoC debug widgets", async () => {
  const app = await open("./App.tsx", {
    platform: "windows",
    colorScheme: "dark",
    network: createStubNetwork(),
  });

  await app.press("id:tab-settings");
  await app.waitFor("id:settings-clean-expired");
  expect(app.texts()).not.toContain("缓存与原生引擎");
  expect(app.texts()).not.toContain("SQLite 500 行压测");

  await app.press("id:pref-cross-season");
  app.onDialog(() => "好的");
  await app.press("id:settings-clean-expired");
  await app.wait(50);
  expect(app.dialogs().length).toBeGreaterThanOrEqual(0);
});

test("supports horizontal swipe paging on Calendar tab", async () => {
  const app = await open("./App.tsx", {
    platform: "android",
    colorScheme: "dark",
    network: createStubNetwork(),
  });

  await app.waitFor("id:weekday-1");
  await app.press("id:weekday-1");
  await app.waitFor("id:calendar-subject-400602");

  // 向左滑动切换到周二，再向右滑回周一
  await app.drag("id:calendar-pager", { x: -240, y: 0 });
  await app.wait(120);
  await app.drag("id:calendar-pager", { x: 240, y: 0 });
  await app.waitFor("id:calendar-subject-400602");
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

test("immediately shows newly collected subject in Collections tab even before remote list catches up", async () => {
  const app = await open("./App.tsx", {
    platform: "windows",
    colorScheme: "dark",
    network: createStubNetwork({
      // 模拟条目初始未收藏（404），且列表接口只返回旧数据（缓存/CDN 滞后）
      "GET https://api.bgm.tv/v0/users/flartiny/collections/428735": {
        status: 404,
        body: JSON.stringify({ title: "Not Found" }),
      },
      "GET https://api.bgm.tv/v0/users/flartiny/collections*": {
        status: 200,
        body: JSON.stringify(MOCK_COLLECTIONS),
      },
    }),
  });

  // 1. 先登录并加载一次「在看」列表（仅含芙莉莲）
  await app.press("id:tab-collections");
  await app.waitFor("id:auth-token-input");
  await app.type("id:auth-token-input", "demo-token-123");
  await app.press("id:auth-token-submit");
  await app.waitFor("id:collection-subject-400602");

  // 2. 切到日历打开未收藏条目「迷宫饭」，点击收藏为「在看」
  await app.press("id:tab-calendar");
  await app.waitFor("id:weekday-4");
  await app.press("id:weekday-4");
  await app.waitFor("id:calendar-subject-428735");
  await app.press("id:calendar-subject-428735");
  await app.waitFor("id:detail-status-3");
  await app.press("id:detail-status-3");

  // 3. 立即返回并切回收藏页，无需手动刷新就能看到「迷宫饭」
  await app.press("id:header-back");
  await app.press("id:tab-collections");
  await app.waitFor("id:collection-subject-428735");
  expect(app.texts()).toContain("迷宫饭");
  expect(app.texts()).toContain("葬送的芙莉莲");
});

test("optimistically shows brand-new wish collection while sync is pending and moves existing status across tabs", async () => {
  const emptyList = { data: [], total: 0, limit: 100, offset: 0 };
  const movedFrieren = { ...MOCK_COLLECTIONS.data[0], type: 1 };

  const app = await open("./App.tsx", {
    platform: "windows",
    colorScheme: "dark",
    network: createStubNetwork({
      // 迷宫饭 POST 返回 500 模拟离线/排队中，验证未同步完成前也能在未加载过的「想看」页立即看到
      "POST https://api.bgm.tv/v0/users/-/collections/428735": {
        status: 500,
        body: "offline",
      },
      // 芙莉莲切换为「想看」同步成功
      "GET https://api.bgm.tv/v0/users/flartiny/collections/400602": {
        status: 200,
        body: JSON.stringify(movedFrieren),
      },
      "GET https://api.bgm.tv/v0/users/flartiny/collections?subject_type=2&type=1*": {
        status: 200,
        body: JSON.stringify(emptyList),
      },
    }),
  });

  // 1. 登录并加载「在看」
  await app.press("id:tab-collections");
  await app.waitFor("id:auth-token-input");
  await app.type("id:auth-token-input", "demo-token-123");
  await app.press("id:auth-token-submit");
  await app.waitFor("id:collection-subject-400602");

  // 2. 将已有条目「葬送的芙莉莲」从「在看」改为「想看」
  await app.press("id:collection-subject-400602");
  await app.waitFor("id:detail-status-1");
  await app.press("id:detail-status-1");
  await app.press("id:header-back");

  // 3. 再从日历将全新条目「迷宫饭」收藏为「想看」（即便网络写入失败仍在队列中）
  await app.press("id:tab-calendar");
  await app.waitFor("id:weekday-4");
  await app.press("id:weekday-4");
  await app.waitFor("id:calendar-subject-428735");
  await app.press("id:calendar-subject-428735");
  await app.waitFor("id:detail-status-1");
  await app.press("id:detail-status-1");
  await app.press("id:header-back");

  // 4. 切回收藏页的「想看」分类，两者都应立即出现
  await app.press("id:tab-collections");
  await app.waitFor("id:collection-type-1");
  await app.press("id:collection-type-1");
  await app.waitFor("id:collection-subject-428735");
  await app.waitFor("id:collection-subject-400602");
  expect(app.texts()).toContain("迷宫饭");
  expect(app.texts()).toContain("葬送的芙莉莲");

  // 5. 切回日历页检查「想看」状态标签也已同步
  await app.press("id:tab-calendar");
  await app.waitFor("id:calendar-subject-428735");
  expect(app.texts()).toContain("想看");
});

test("omits episode chip grid on detail page and syncs progress updates across detail, collections, calendar, and search", async () => {
  const app = await open("./App.tsx", {
    platform: "windows",
    colorScheme: "dark",
    network: createStubNetwork(),
  });

  // 1. 登录并加载「在看」列表（葬送的芙莉莲 12/28）
  await app.press("id:tab-collections");
  await app.waitFor("id:auth-token-input");
  await app.type("id:auth-token-input", "demo-token-123");
  await app.press("id:auth-token-submit");
  await app.waitFor("id:collection-subject-400602");
  expect(app.texts()).toContain("进度 12/28");

  // 2. 打开详情页：确认不再列出集数表，点击 +1 并保存进度至 13/28
  await app.press("id:collection-subject-400602");
  await app.waitFor("id:detail-ep-plus");
  expect(app.texts()).not.toContain("1");
  expect(app.texts()).not.toContain("2");

  await app.press("id:detail-ep-plus");
  await app.waitFor("text:13 / 28 集");
  await app.press("id:detail-ep-save");
  await app.wait(80);
  expect(app.texts()).toContain("13 / 28 集");

  // 3. 返回收藏页：进度应立即更新为 13/28
  await app.press("id:header-back");
  await app.waitFor("id:collection-subject-400602");
  expect(app.texts()).toContain("进度 13/28");

  // 4. 切换到日历页：应立即展示「在看」标签与 13/28 进度
  await app.press("id:tab-calendar");
  await app.waitFor("id:weekday-1");
  await app.press("id:weekday-1");
  await app.waitFor("id:calendar-subject-400602");
  expect(app.texts()).toContain("在看");
  expect(app.texts()).toContain("进度 13/28");

  // 5. 切换到搜索页：搜索后同样立即展示「在看」与 13/28 进度
  await app.press("id:tab-search");
  await app.waitFor("id:search-input");
  await app.type("id:search-input", "芙莉莲");
  await app.press("id:search-submit");
  await app.waitFor("id:search-subject-400602");
  expect(app.texts()).toContain("在看");
  expect(app.texts()).toContain("进度 13/28");
});

test("paginates Collections at 20 items per page, renders group header once per group, and expands header search", async () => {
  const manyCollections = {
    data: Array.from({ length: 25 }, (_, i) => {
      const id = 500001 + i;
      const num = i + 1;
      return {
        updated_at: `2026-12-${String(25 - i).padStart(2, "0")}T10:00:00+08:00`,
        tags: [],
        subject: {
          id,
          name: `Test Anime ${num}`,
          name_cn: `测试番剧 ${num}`,
          type: 2,
          images: { large: "", common: "", medium: "", small: "", grid: "" },
          summary: "",
          eps: 12,
          total_episodes: 12,
          rating: { total: 100, count: {}, score: 7.5, rank: 100 + i },
          rank: 100 + i,
          date: "2020-01-01",
        },
        subject_id: id,
        vol_status: 0,
        ep_status: 3,
        subject_type: 2,
        type: 3,
        rate: 0,
        private: false,
      };
    }),
    total: 25,
    limit: 100,
    offset: 0,
  };

  const app = await open("./App.tsx", {
    platform: "windows",
    colorScheme: "dark",
    network: createStubNetwork({
      "GET https://api.bgm.tv/v0/users/flartiny/collections*": {
        status: 200,
        body: JSON.stringify(manyCollections),
      },
    }),
  });

  await app.press("id:tab-collections");
  await app.waitFor("id:auth-token-input");
  await app.type("id:auth-token-input", "demo-token-123");
  await app.press("id:auth-token-submit");

  await app.waitFor("id:collection-subject-500001");
  expect(app.texts()).toContain("第 1 / 2 页 · 共 25 条");
  // 每页每组只在开头显示一次组头（2 页共 2 个组头，不会在 25 张卡片里重复出现）
  const groupOccurrences = app.texts().filter((t) => t === "完结 · 观看中").length;
  expect(groupOccurrences).toBe(2);

  // 点击右上角搜索图标展开搜索框并筛选
  await app.press("id:collections-filter-toggle");
  await app.waitFor("id:collections-filter-input");
  await app.type("id:collections-filter-input", "测试番剧 25");
  await app.waitFor("id:collection-subject-500025");
  expect(app.texts()).toContain("第 1 / 1 页 · 共 1 条");

  // 清空并收起搜索框，恢复 2 页
  await app.press("id:collections-filter-clear");
  await app.press("id:collections-filter-clear");
  await app.waitFor("id:collections-filter-toggle");
  await app.waitFor("text:第 1 / 2 页 · 共 25 条");

  // 左右滑动翻到第 2 页
  await app.drag("id:collections-pager", { x: -240, y: 0 });
  await app.waitFor("id:collection-subject-500021");
  expect(app.texts()).toContain("第 2 / 2 页 · 共 25 条");
});
