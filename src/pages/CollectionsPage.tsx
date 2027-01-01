import { Clipboard, effect, List, signal, Text, View } from "nsh";
import { AlertDialog, Button, Input } from "nsh/base";
import { Haptics } from "nsh/mobile";
import { SubjectTypeLabel, type CollectionType } from "../../shared/api/types";
import { getSubjectTitleForCopy } from "../api/subject-title-copy";
import { openSubject } from "../nav";
import {
  authBusy,
  authChecking,
  authError,
  authLoggedIn,
  authUser,
  loginWithAccessToken,
  logout,
  startOAuthLogin,
} from "../store/auth";
import { getPreferredCoverUrl } from "../store/cache";
import {
  activeCollectionType,
  COLLECTION_STATUS_OPTIONS,
  COLLECTION_TYPE_ORDER,
  collectionsFilter,
  collectionsRefreshing,
  collectionTypeError,
  displayCollectionsForType,
  ensureCollectionsLoaded,
  isCollectionTypeLoaded,
  isCollectionTypeLoading,
  loadCollections,
  resetCollectionsState,
  setActiveCollectionType,
  setCollectionsFilter,
} from "../store/collections";
import { EmptyState, ErrorState, LoadingState } from "../ui/ScreenState";
import { SegmentedBar } from "../ui/SegmentedBar";
import { SubjectCard, type SubjectCardBadge } from "../ui/SubjectCard";
import { SwipePager } from "../ui/SwipePager";

export function CollectionsPage() {
  const tokenDraft = signal("");

  effect(() => {
    if (authLoggedIn()) {
      queueMicrotask(() => {
        void ensureCollectionsLoaded();
      });
    }
  });

  const activeTypeIndex = () => {
    const idx = COLLECTION_TYPE_ORDER.indexOf(activeCollectionType());
    return idx >= 0 ? idx : 0;
  };

  async function submitToken() {
    const ok = await loginWithAccessToken(tokenDraft());
    if (ok) {
      Haptics.notification("success");
      tokenDraft.set("");
      await loadCollections(false);
    }
  }

  async function handleLogout() {
    Haptics.selection();
    resetCollectionsState();
    await logout();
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
                    登录后同步你的全部收藏与追番进度（凭据由 Android Keystore 加密保护）。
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
              <View class="flex-row items-center justify-between border-b border-border bg-card px-4 py-2">
                <View class="min-w-0 flex-1 pr-2">
                  <Text class="line-clamp-1 text-sm font-bold text-card-foreground">
                    {authUser()?.nickname || authUser()?.username || "已登录"}
                  </Text>
                  <Text class="text-xs text-muted-foreground">@{authUser()?.username ?? ""}</Text>
                </View>
                <Button
                  testID="auth-logout-btn"
                  onPress={() => void handleLogout()}
                  class="rounded-(--radius-sm) border border-border bg-secondary px-2.5 py-1 active:opacity-75"
                >
                  <Text class="text-xs font-semibold text-muted-foreground">退出</Text>
                </Button>
              </View>

              <SegmentedBar
                options={COLLECTION_STATUS_OPTIONS}
                value={activeCollectionType()}
                onChange={setActiveCollectionType}
                testIDPrefix="collection-type"
              />

              <View class="px-4 pt-2.5 pb-2">
                <Input
                  testID="collections-filter-input"
                  value={collectionsFilter()}
                  onChange={({ value }) => setCollectionsFilter(value)}
                  placeholder="筛选当前分类（中文名 / 原名 / 拼音）"
                  class="rounded-(--radius) border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-subtle"
                />
              </View>

              <SwipePager
                testID="collections-pager"
                accessibilityLabel="收藏状态翻页"
                pages={COLLECTION_TYPE_ORDER}
                index={activeTypeIndex()}
                onChange={(idx) => {
                  const nextType = COLLECTION_TYPE_ORDER[idx];
                  if (nextType) setActiveCollectionType(nextType);
                }}
              >
                {(typeKey) => {
                  const tabType = (): CollectionType => typeKey();
                  const items = () => displayCollectionsForType(tabType());
                  const loading = () =>
                    (isCollectionTypeLoading(tabType()) || !isCollectionTypeLoaded(tabType())) &&
                    items().length === 0;
                  const err = () => collectionTypeError(tabType());

                  return (
                    <If
                      when={loading()}
                      else={
                        <If
                          when={Boolean(err()) && items().length === 0}
                          else={
                            <List
                              testID={`collections-list-${tabType()}`}
                              each={items()}
                              keyExtractor={(row) => String(row.id)}
                              estimatedItemSize={132}
                              refreshing={collectionsRefreshing()}
                              onRefresh={() => void loadCollections(true, tabType())}
                              class="flex-1"
                              contentClass="px-4 pt-1 pb-24 gap-2.5"
                              header={
                                <View class="pb-1">
                                  <Text class="text-xs font-semibold text-muted-foreground">
                                    共 {items().length} 部
                                  </Text>
                                </View>
                              }
                              empty={
                                <EmptyState
                                  title={collectionsFilter().trim() ? "没有匹配收藏" : "当前分类暂无收藏"}
                                  detail={
                                    collectionsFilter().trim()
                                      ? "试试其他关键词或清空筛选"
                                      : "下拉刷新或左右滑动切换收藏状态"
                                  }
                                />
                              }
                            >
                              {(entry) => {
                                const badges = (): SubjectCardBadge[] => {
                                  const out: SubjectCardBadge[] = [];
                                  if (entry().displayLabel) {
                                    out.push({ text: entry().displayLabel!, tone: "recent" });
                                  } else if (entry().groupLabel) {
                                    out.push({ text: entry().groupLabel! });
                                  }
                                  if (entry().offsetBadge) {
                                    out.push({ text: entry().offsetBadge! });
                                  }
                                  return out;
                                };

                                return (
                                  <SubjectCard
                                    testID={`collection-subject-${entry().id}`}
                                    title={entry().collection.subject.name_cn || entry().collection.subject.name}
                                    subtitle={entry().collection.subject.name}
                                    coverUrl={getPreferredCoverUrl(entry().collection.subject.images)}
                                    accentColor={entry().accentColor}
                                    badges={badges()}
                                    progress={`进度 ${entry().collection.ep_status}/${entry().collection.subject.total_episodes || entry().collection.subject.eps || "?"}`}
                                    meta={[
                                      SubjectTypeLabel[entry().collection.subject.type] ?? "条目",
                                      entry().collection.rate
                                        ? `我的评分 ${entry().collection.rate}`
                                        : entry().collection.subject.rating?.score
                                          ? `站内 ${entry().collection.subject.rating!.score.toFixed(1)}`
                                          : "未评分",
                                      entry().groupLabel ?? "已收藏",
                                    ]}
                                    onPress={() =>
                                      openSubject(
                                        entry().id,
                                        entry().collection.subject.name_cn || entry().collection.subject.name,
                                      )
                                    }
                                    onLongPress={() =>
                                      void copySubjectTitle(
                                        entry().collection.subject.name_cn || entry().collection.subject.name,
                                      )
                                    }
                                  />
                                );
                              }}
                            </List>
                          }
                        >
                          <ErrorState
                            message={err() ?? "加载收藏失败"}
                            onRetry={() => void loadCollections(true, tabType())}
                          />
                        </If>
                      }
                    >
                      <LoadingState label="加载收藏中…" />
                    </If>
                  );
                }}
              </SwipePager>
            </View>
          </If>
        }
      >
        <LoadingState label="恢复登录状态…" />
      </If>
    </View>
  );
}
