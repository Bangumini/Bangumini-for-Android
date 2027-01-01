import { effect, lifecycle, mount, setColorScheme, signal, Text, token, View } from "nsh";
import { Button, NavPage, NavStack } from "nsh/base";
import { Window } from "nsh/desktop";
import {
  Haptics,
  Icon,
  isAvailable as isMobileAvailable,
  TabBar,
} from "nsh/mobile";
import { airingOffsetSync } from "./src/api/airing-offset-sync";
import { activeTab, nav, setActiveTab, type TabId } from "./src/nav";
import { CalendarPage } from "./src/pages/CalendarPage";
import { CollectionsPage } from "./src/pages/CollectionsPage";
import { NextSeasonPage } from "./src/pages/NextSeasonPage";
import { SearchPage } from "./src/pages/SearchPage";
import { SettingsPage } from "./src/pages/SettingsPage";
import { SubjectDetailPage } from "./src/pages/SubjectDetailPage";
import { bootstrapAiringOffsets } from "./src/store/airing-offsets";
import { authLoggedIn, initializeAuth } from "./src/store/auth";
import { ensureCacheReady } from "./src/store/cache";
import { calendarFilter, setCalendarFilter } from "./src/store/calendar";
import {
  collectionsFilter,
  initCollectionsSyncSubscription,
  setCollectionsFilter,
} from "./src/store/collections";
import { nextSeasonSearch, setNextSeasonSearch } from "./src/store/next-season";
import {
  ICON_CALENDAR,
  ICON_CALENDAR_FILLED,
  ICON_COLLECTIONS,
  ICON_COLLECTIONS_FILLED,
  ICON_SEARCH,
  ICON_SEARCH_FILLED,
  ICON_SETTINGS,
  ICON_SETTINGS_FILLED,
  ICON_SPARKLES,
  ICON_SPARKLES_FILLED,
} from "./src/ui/icons";
import { CollectionTaskDock } from "./src/ui/CollectionTaskDock";
import { HeaderSearch } from "./src/ui/HeaderSearch";
import { PageHeader } from "./src/ui/PageHeader";

interface TabDef {
  id: TabId;
  title: string;
  pageTitle: string;
  icon: string;
  selectedIcon: string;
}

const TABS: readonly TabDef[] = [
  {
    id: "collections",
    title: "收藏",
    pageTitle: "收藏",
    icon: ICON_COLLECTIONS,
    selectedIcon: ICON_COLLECTIONS_FILLED,
  },
  {
    id: "calendar",
    title: "日历",
    pageTitle: "每日放送",
    icon: ICON_CALENDAR,
    selectedIcon: ICON_CALENDAR_FILLED,
  },
  {
    id: "search",
    title: "搜索",
    pageTitle: "条目搜索",
    icon: ICON_SEARCH,
    selectedIcon: ICON_SEARCH_FILLED,
  },
  {
    id: "next-season",
    title: "下季度",
    pageTitle: "新番预告",
    icon: ICON_SPARKLES,
    selectedIcon: ICON_SPARKLES_FILLED,
  },
  {
    id: "settings",
    title: "设置",
    pageTitle: "设置",
    icon: ICON_SETTINGS,
    selectedIcon: ICON_SETTINGS_FILLED,
  },
];

function HomeShell() {
  const collectionsSearchOpen = signal(false);
  const calendarSearchOpen = signal(false);
  const nextSeasonSearchOpen = signal(false);

  const currentTabIndex = () => {
    const idx = TABS.findIndex((t) => t.id === activeTab());
    return idx >= 0 ? idx : 1;
  };

  const currentTabDef = () => TABS[currentTabIndex()] ?? TABS[1];

  function selectTabByIndex(index: number) {
    const next = TABS[index];
    if (!next) return;
    Haptics.selection();
    if (!collectionsFilter()) collectionsSearchOpen.set(false);
    if (!calendarFilter()) calendarSearchOpen.set(false);
    if (!nextSeasonSearch()) nextSeasonSearchOpen.set(false);
    setActiveTab(next.id);
  }

  function renderHeaderSearch() {
    return (
      <View class="flex-row items-center">
        <If when={activeTab() === "collections" && authLoggedIn()}>
          <HeaderSearch
            testIDPrefix="collections-filter"
            value={collectionsFilter()}
            onChange={setCollectionsFilter}
            expanded={collectionsSearchOpen()}
            onExpandedChange={(open) => collectionsSearchOpen.set(open)}
            placeholder="筛选当前分类"
          />
        </If>
        <If when={activeTab() === "calendar"}>
          <HeaderSearch
            testIDPrefix="calendar-filter"
            value={calendarFilter()}
            onChange={setCalendarFilter}
            expanded={calendarSearchOpen()}
            onExpandedChange={(open) => calendarSearchOpen.set(open)}
            placeholder="搜索本周放送"
          />
        </If>
        <If when={activeTab() === "next-season"}>
          <HeaderSearch
            testIDPrefix="next-season-search"
            value={nextSeasonSearch()}
            onChange={setNextSeasonSearch}
            expanded={nextSeasonSearchOpen()}
            onExpandedChange={(open) => nextSeasonSearchOpen.set(open)}
            placeholder="搜索下季度新番"
          />
        </If>
      </View>
    );
  }

  const hasHeaderSearch = () =>
    (activeTab() === "collections" && authLoggedIn()) ||
    activeTab() === "calendar" ||
    activeTab() === "next-season";

  return (
    <NavPage
      title={currentTabDef().pageTitle}
      headerRight={renderHeaderSearch()}
      header={
        <PageHeader
          title={currentTabDef().pageTitle}
          subtitle={hasHeaderSearch() ? undefined : "Bangumini"}
          right={hasHeaderSearch() ? renderHeaderSearch() : undefined}
        />
      }
      headerStyle={{
        backgroundColor: token("background"),
        color: token("foreground"),
        tintColor: token("primary"),
      }}
    >
      <View class="flex-1 bg-background">
        <View class="flex-1">
          <If when={activeTab() === "collections"}>
            <CollectionsPage />
          </If>
          <If when={activeTab() === "calendar"}>
            <CalendarPage />
          </If>
          <If when={activeTab() === "search"}>
            <SearchPage />
          </If>
          <If when={activeTab() === "next-season"}>
            <NextSeasonPage />
          </If>
          <If when={activeTab() === "settings"}>
            <SettingsPage />
          </If>
        </View>

        <CollectionTaskDock />

        <If
          when={isMobileAvailable}
          else={
            <View class="flex-row border-t border-border bg-card px-2 py-2 pb-[calc(env(safe-area-inset-bottom)+8px)]">
              <Each of={TABS} key={(tab) => tab.id}>
                {(tab, index) => {
                  const selected = () => activeTab() === tab().id;
                  return (
                    <Button
                      selected={selected()}
                      testID={`tab-${tab().id}`}
                      onPress={() => selectTabByIndex(index())}
                      class="flex-1 items-center rounded-(--radius-sm) py-1.5 selected:bg-primary-muted active:opacity-75"
                    >
                      <Text
                        class={
                          selected()
                            ? "text-sm font-bold text-primary"
                            : "text-sm font-medium text-muted-foreground"
                        }
                      >
                        {tab().title}
                      </Text>
                    </Button>
                  );
                }}
              </Each>
            </View>
          }
        >
          <TabBar
            testID="mobile-tab-bar"
            items={TABS.map((tab) => ({
              title: tab.title,
              icon: <Icon svg={tab.icon} />,
              selectedIcon: <Icon svg={tab.selectedIcon} />,
            }))}
            selectedIndex={currentTabIndex()}
            onChange={({ index }) => selectTabByIndex(index)}
            class="border-t border-border bg-card"
          />
        </If>
      </View>
    </NavPage>
  );
}

function App() {
  setColorScheme("dark");
  initCollectionsSyncSubscription();
  void ensureCacheReady();
  void bootstrapAiringOffsets();
  void initializeAuth();

  effect(() => {
    airingOffsetSync.setAppActive(lifecycle() === "active");
  });

  return (
    <View class="flex-1 bg-background">
      <NavStack state={nav} class="flex-1" testID="root-nav-stack">
        {(route) => {
          switch (route.name) {
            case "home":
              return <HomeShell />;
            case "subject":
              return <SubjectDetailPage id={route.id} title={route.title} />;
          }
        }}
      </NavStack>
    </View>
  );
}

mount(() => (
  <Window id="main" title="Bangumini">
    <App />
  </Window>
));
