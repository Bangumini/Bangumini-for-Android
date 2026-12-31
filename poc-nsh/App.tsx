import { mount, setColorScheme, Text, token, View } from "nsh";
import { Button, NavPage, NavStack } from "nsh/base";
import { Window } from "nsh/desktop";
import {
  Haptics,
  Icon,
  isAvailable as isMobileAvailable,
  TabBar,
} from "nsh/mobile";
import { activeTab, nav, setActiveTab, type TabId } from "./src/nav";
import { CalendarPage } from "./src/pages/CalendarPage";
import { CollectionsPage } from "./src/pages/CollectionsPage";
import { MigrationLabPage } from "./src/pages/MigrationLabPage";
import { SearchPage } from "./src/pages/SearchPage";
import { SubjectDetailPage } from "./src/pages/SubjectDetailPage";
import { initializeAuth } from "./src/store/auth";
import { ensureCacheReady } from "./src/store/cache";
import {
  ICON_CALENDAR,
  ICON_CALENDAR_FILLED,
  ICON_COLLECTIONS,
  ICON_COLLECTIONS_FILLED,
  ICON_LAB,
  ICON_LAB_FILLED,
  ICON_SEARCH,
  ICON_SEARCH_FILLED,
} from "./src/ui/icons";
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
    pageTitle: "我的收藏",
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
    id: "lab",
    title: "验证",
    pageTitle: "NSH PoC 验证",
    icon: ICON_LAB,
    selectedIcon: ICON_LAB_FILLED,
  },
];

function HomeShell() {
  const currentTabIndex = () => {
    const idx = TABS.findIndex((t) => t.id === activeTab());
    return idx >= 0 ? idx : 1;
  };

  const currentTabDef = () => TABS[currentTabIndex()] ?? TABS[1];

  function selectTabByIndex(index: number) {
    const next = TABS[index];
    if (!next) return;
    Haptics.selection();
    setActiveTab(next.id);
  }

  return (
    <NavPage
      title={currentTabDef().pageTitle}
      header={<PageHeader title={currentTabDef().pageTitle} subtitle="Bangumini · NSH + Rust SQLite" />}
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
          <If when={activeTab() === "lab"}>
            <MigrationLabPage />
          </If>
        </View>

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
  void ensureCacheReady();
  void initializeAuth();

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
  <Window id="main" title="Bangumini NSH PoC">
    <App />
  </Window>
));
