import { Clipboard, effect, List, signal, Text, View } from "nsh";
import { AlertDialog, Button, Input } from "nsh/base";
import { Haptics } from "nsh/mobile";
import { CollectionTypeLabel, SubjectTypeLabel } from "../../shared/api/types";
import { GROUP_COLOR, GROUP_LABEL, type SortedGroup } from "../../shared/sort-collections";
import { getSubjectTitleForCopy } from "../api/subject-title-copy";
import { openSubject } from "../nav";
import {
  authBusy,
  authChecking,
  authError,
  authLoggedIn,
  loginWithAccessToken,
  startOAuthLogin,
} from "../store/auth";
import { getPreferredCoverUrl } from "../store/cache";
import {
  activeCollectionsPage,
  activeCollectionType,
  COLLECTION_STATUS_OPTIONS,
  COLLECTIONS_PAGE_SIZE,
  collectionsFilter,
  collectionsRefreshing,
  collectionTypeError,
  displayCollections,
  ensureCollectionsLoaded,
  isCollectionTypeLoaded,
  isCollectionTypeLoading,
  loadCollections,
  setActiveCollectionType,
  setCollectionsPage,
  unfilteredCollectionsCountForType,
  type DisplayCollectionItem,
} from "../store/collections";
import { EmptyState, ErrorState, LoadingState } from "../ui/ScreenState";
import { SegmentedBar } from "../ui/SegmentedBar";
import { SubjectCard, type SubjectCardBadge } from "../ui/SubjectCard";
import { SwipePager } from "../ui/SwipePager";

type CollectionListRow =
  | {
      kind: "group";
      key: string;
      group: SortedGroup;
      title: string;
      color: string;
      count: number;
    }
  | {
      kind: "item";
      key: string;
      entry: DisplayCollectionItem;
    };

function buildPageRows(
  pageItems: readonly DisplayCollectionItem[],
  groupCounts: ReadonlyMap<SortedGroup, number>,
  isWatching: boolean,
  pageNumber: number,
): CollectionListRow[] {
  if (!isWatching) {
    return pageItems.map((entry) => ({
      kind: "item",
      key: `item-${entry.id}`,
      entry,
    }));
  }

  const rows: CollectionListRow[] = [];
  let lastGroup: SortedGroup | null = null;

  for (const entry of pageItems) {
    if (entry.group && entry.group !== lastGroup) {
      lastGroup = entry.group;
      rows.push({
        kind: "group",
        key: `group-${pageNumber}-${entry.group}`,
        group: entry.group,
        title: GROUP_LABEL[entry.group],
        color: GROUP_COLOR[entry.group],
        count: groupCounts.get(entry.group) ?? 0,
      });
    }
    rows.push({
      kind: "item",
      key: `item-${entry.id}`,
      entry,
    });
  }

  return rows;
}

export function CollectionsPage() {
  const tokenDraft = signal("");

  effect(() => {
    if (authLoggedIn()) {
      queueMicrotask(() => {
        void ensureCollectionsLoaded();
      });
    }
  });

  const allItems = () => displayCollections();
  const totalUnfiltered = () => unfilteredCollectionsCountForType(activeCollectionType());
  const totalPages = () => Math.max(1, Math.ceil(allItems().length / COLLECTIONS_PAGE_SIZE));
  const currentPage = () => Math.min(activeCollectionsPage(), totalPages());
  const pageNumbers = () =>
    Array.from({ length: totalPages() }, (_, idx) => idx + 1);

  const groupCounts = () => {
    const counts = new Map<SortedGroup, number>();
    if (activeCollectionType() !== 3) return counts;
    for (const item of allItems()) {
      if (item.group) {
        counts.set(item.group, (counts.get(item.group) ?? 0) + 1);
      }
    }
    return counts;
  };

  const isLoadingCurrent = () =>
    (isCollectionTypeLoading(activeCollectionType()) ||
      !isCollectionTypeLoaded(activeCollectionType())) &&
    allItems().length === 0;
  const currentError = () => collectionTypeError(activeCollectionType());

  async function submitToken() {
    const ok = await loginWithAccessToken(tokenDraft());
    if (ok) {
      Haptics.notification("success");
      tokenDraft.set("");
      await loadCollections(false);
    }
  }

  async function copySubjectTitle(title: string) {
    Haptics.impact("light");
    const text = await getSubjectTitleForCopy(title);
    await Clipboard.writeText(text);
    await AlertDialog.show({
      title: "已复制条目名",
      description: text,
      actions: [{ id: "ok", label: "好的", role: "default" }],
    });
  }

  return (
    <View class="flex-1 bg-background">
      <If
        when={authChecking()}
        else={
          <If
            when={authLoggedIn()}
            else={
              <View class="flex-1 justify-center gap-4 p-6">
                <View class="gap-2 rounded-(--radius-lg) border border-border bg-card p-5">
                  <Text class="text-lg font-extrabold text-card-foreground">登录 Bangumi</Text>
                  <Text class="text-xs leading-5 text-muted-foreground">
                    登录后同步你的全部收藏与追番进度。
                  </Text>

                  <Button
                    testID="auth-oauth-btn"
                    disabled={authBusy()}
                    onPress={() => void startOAuthLogin()}
                    class="mt-2 items-center rounded-(--radius) bg-primary py-2.5 active:bg-primary/85 disabled:opacity-50"
                  >
                    <Text class="text-sm font-bold text-primary-foreground">
                      使用 Bangumi OAuth 登录
                    </Text>
                  </Button>

                  <View class="my-2 border-t border-border" />

                  <Text class="text-xs font-semibold text-muted-foreground">
                    或输入 Personal Access Token
                  </Text>
                  <Input
                    testID="auth-token-input"
                    value={tokenDraft()}
                    onChange={({ value }) => tokenDraft.set(value)}
                    onSubmit={() => void submitToken()}
                    placeholder="粘贴 Bangumi Access Token"
                    class="rounded-(--radius) border border-input bg-secondary px-3 py-2 text-sm text-foreground placeholder:text-subtle"
                  />
                  <Button
                    testID="auth-token-submit"
                    disabled={authBusy()}
                    onPress={() => void submitToken()}
                    class="items-center rounded-(--radius) border border-border bg-secondary py-2 active:opacity-75 disabled:opacity-50"
                  >
                    <Text class="text-sm font-semibold text-foreground">
                      {authBusy() ? "验证中…" : "用 Token 登录"}
                    </Text>
                  </Button>

                  <If when={authError()}>
                    {(err) => (
                      <Text class="text-xs text-destructive">{err()}</Text>
                    )}
                  </If>
                </View>
              </View>
            }
          >
            <View class="flex-1">
              <SegmentedBar
                options={COLLECTION_STATUS_OPTIONS}
                value={activeCollectionType()}
                onChange={setActiveCollectionType}
                testIDPrefix="collection-type"
              />

              <If
                when={isLoadingCurrent()}
                else={
                  <If
                    when={Boolean(currentError()) && allItems().length === 0}
                    else={
                      <SwipePager
                        testID="collections-pager"
                        accessibilityLabel="收藏分页翻页"
                        pages={pageNumbers()}
                        index={currentPage() - 1}
                        onChange={(idx) => setCollectionsPage(idx + 1)}
                      >
                        {(pageNumAccessor) => {
                          const pageNumber = () => pageNumAccessor();
                          const rows = (): CollectionListRow[] => {
                            const start = (pageNumber() - 1) * COLLECTIONS_PAGE_SIZE;
                            const slice = allItems().slice(start, start + COLLECTIONS_PAGE_SIZE);
                            return buildPageRows(
                              slice,
                              groupCounts(),
                              activeCollectionType() === 3,
                              pageNumber(),
                            );
                          };

                          return (
                            <List
                              testID={`collections-list-page-${pageNumber()}`}
                              each={rows()}
                              keyExtractor={(row) => row.key}
                              estimatedItemSize={124}
                              refreshing={collectionsRefreshing()}
                              onRefresh={() => void loadCollections(true, activeCollectionType())}
                              class="flex-1"
                              contentClass="px-4 pt-2 pb-24 gap-2.5"
                              header={
                                <View class="flex-row items-center justify-between pb-1">
                                  <Text class="text-xs font-semibold text-muted-foreground">
                                    {CollectionTypeLabel[activeCollectionType()]} · {allItems().length}
                                    {allItems().length !== totalUnfiltered()
                                      ? ` / ${totalUnfiltered()}`
                                      : ""}
                                  </Text>
                                  <If when={allItems().length > 0}>
                                    <Text
                                      testID={`collections-page-info-${pageNumber()}`}
                                      class="text-xs font-semibold text-muted-foreground"
                                    >
                                      第 {pageNumber()} / {totalPages()} 页 · 共 {allItems().length} 条
                                    </Text>
                                  </If>
                                </View>
                              }
                              empty={
                                <EmptyState
                                  title={
                                    collectionsFilter().trim() ? "没有匹配收藏" : "当前分类暂无收藏"
                                  }
                                  detail={
                                    collectionsFilter().trim()
                                      ? "试试其他关键词或清空搜索"
                                      : "下拉刷新或切换收藏状态"
                                  }
                                />
                              }
                            >
                              {(row) => {
                                const groupRow = () => {
                                  const r = row();
                                  return r.kind === "group" ? r : null;
                                };
                                const itemRow = () => {
                                  const r = row();
                                  return r.kind === "item" ? r.entry : null;
                                };

                                return (
                                  <If
                                    when={groupRow()}
                                    else={
                                      <If when={itemRow()}>
                                        {(itemEntry) => {
                                          const badges = (): SubjectCardBadge[] | undefined => {
                                            const entry = itemEntry();
                                            const out: SubjectCardBadge[] = [];
                                            if (entry.displayLabel) {
                                              out.push({ text: entry.displayLabel, tone: "recent" });
                                            }
                                            if (entry.offsetBadge) {
                                              out.push({ text: entry.offsetBadge });
                                            }
                                            return out.length > 0 ? out : undefined;
                                          };

                                          return (
                                            <SubjectCard
                                              testID={`collection-subject-${itemEntry().id}`}
                                              title={
                                                itemEntry().collection.subject.name_cn ||
                                                itemEntry().collection.subject.name
                                              }
                                              subtitle={itemEntry().collection.subject.name}
                                              coverUrl={getPreferredCoverUrl(
                                                itemEntry().collection.subject.images,
                                              )}
                                              accentColor={itemEntry().accentColor}
                                              badges={badges()}
                                              progress={`进度 ${itemEntry().collection.ep_status}/${itemEntry().collection.subject.total_episodes || itemEntry().collection.subject.eps || "?"}`}
                                              meta={[
                                                SubjectTypeLabel[
                                                  itemEntry().collection.subject.type
                                                ] ?? "条目",
                                                itemEntry().collection.subject.date || "日期未知",
                                                itemEntry().collection.rate
                                                  ? `我的评分 ${itemEntry().collection.rate}`
                                                  : itemEntry().collection.subject.rating?.score
                                                    ? `评分 ${itemEntry().collection.subject.rating!.score.toFixed(1)}`
                                                    : itemEntry().collection.subject.score
                                                      ? `评分 ${itemEntry().collection.subject.score!.toFixed(1)}`
                                                      : "暂无评分",
                                              ]}
                                              onPress={() =>
                                                openSubject(
                                                  itemEntry().id,
                                                  itemEntry().collection.subject.name_cn ||
                                                    itemEntry().collection.subject.name,
                                                )
                                              }
                                              onLongPress={() =>
                                                void copySubjectTitle(
                                                  itemEntry().collection.subject.name_cn ||
                                                    itemEntry().collection.subject.name,
                                                )
                                              }
                                            />
                                          );
                                        }}
                                      </If>
                                    }
                                  >
                                    {(g) => (
                                      <View
                                        testID={`collection-group-header-${g().group}`}
                                        class="flex-row items-center gap-2 px-0.5 pt-2 pb-0.5"
                                      >
                                        <View
                                          class="h-4 w-1 rounded-full"
                                          style={{ backgroundColor: g().color }}
                                        />
                                        <Text class="text-sm font-extrabold text-foreground">
                                          {g().title}
                                        </Text>
                                        <Text class="text-xs font-semibold text-muted-foreground">
                                          · {g().count}
                                        </Text>
                                      </View>
                                    )}
                                  </If>
                                );
                              }}
                            </List>
                          );
                        }}
                      </SwipePager>
                    }
                  >
                    <ErrorState
                      message={currentError() ?? "加载收藏失败"}
                      onRetry={() => void loadCollections(true, activeCollectionType())}
                    />
                  </If>
                }
              >
                <LoadingState label="加载收藏中…" />
              </If>
            </View>
          </If>
        }
      >
        <LoadingState label="恢复登录状态…" />
      </If>
    </View>
  );
}
