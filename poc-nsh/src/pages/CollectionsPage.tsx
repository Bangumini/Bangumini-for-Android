import { effect, List, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import { Haptics } from "nsh/mobile";
import { SubjectTypeLabel } from "../../../shared/api/types";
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
  collectionsError,
  collectionsLoading,
  collectionsRefreshing,
  displayCollections,
  ensureCollectionsLoaded,
  loadCollections,
  resetCollectionsState,
  setActiveCollectionType,
} from "../store/collections";
import { EmptyState, ErrorState, LoadingState } from "../ui/ScreenState";
import { SegmentedBar } from "../ui/SegmentedBar";
import { SubjectCard } from "../ui/SubjectCard";

export function CollectionsPage() {
  const tokenDraft = signal("");

  effect(() => {
    if (authLoggedIn()) {
      queueMicrotask(() => {
        void ensureCollectionsLoaded();
      });
    }
  });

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
                    验证 NSH 原生 OAuth 深链回调（bangumini://oauth/callback）与 Rust SQLite 收藏持久化缓存。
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
                    或输入 Personal Access Token（便于桌面端 / 离线测试）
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
              <View class="flex-row items-center justify-between border-b border-border bg-card px-4 py-2.5">
                <View class="min-w-0 flex-1 pr-2">
                  <Text class="line-clamp-1 text-sm font-bold text-card-foreground">
                    {authUser()?.nickname || authUser()?.username || "已登录"}
                  </Text>
                  <Text class="text-xs text-muted-foreground">
                    @{authUser()?.username ?? ""} · Rust SQLite 缓存已启用
                  </Text>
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

              <If
                when={collectionsLoading() && displayCollections().length === 0}
                else={
                  <If
                    when={collectionsError() && displayCollections().length === 0}
                    else={
                      <List
                        testID="collections-list"
                        each={displayCollections()}
                        keyExtractor={(row) => String(row.id)}
                        estimatedItemSize={126}
                        refreshing={collectionsRefreshing()}
                        onRefresh={() => void loadCollections(true)}
                        class="flex-1"
                        contentClass="px-4 pt-2 pb-24 gap-2.5"
                        header={
                          <View class="pb-1">
                            <Text class="text-xs font-semibold text-muted-foreground">
                              共 {displayCollections().length} 部（已复用 sortCollections 智能排期排序）
                            </Text>
                          </View>
                        }
                        empty={<EmptyState title="当前分类暂无收藏" detail="下拉刷新或切换其他收藏状态" />}
                      >
                        {(entry) => (
                          <SubjectCard
                            testID={`collection-subject-${entry().id}`}
                            title={entry().collection.subject.name_cn || entry().collection.subject.name}
                            subtitle={entry().collection.subject.name}
                            coverUrl={getPreferredCoverUrl(entry().collection.subject.images)}
                            badges={
                              entry().displayLabel
                                ? [{ text: entry().displayLabel!, tone: "recent" }]
                                : entry().groupLabel
                                  ? [{ text: entry().groupLabel! }]
                                  : undefined
                            }
                            meta={[
                              `进度 ${entry().collection.ep_status}/${entry().collection.subject.total_episodes || entry().collection.subject.eps || "?"}`,
                              SubjectTypeLabel[entry().collection.subject.type] ?? "条目",
                              entry().collection.rate
                                ? `我的评分 ${entry().collection.rate}`
                                : entry().collection.subject.rating?.score
                                  ? `站内 ${entry().collection.subject.rating!.score.toFixed(1)}`
                                  : "未评分",
                            ]}
                            onPress={() =>
                              openSubject(
                                entry().id,
                                entry().collection.subject.name_cn || entry().collection.subject.name,
                              )
                            }
                          />
                        )}
                      </List>
                    }
                  >
                    <ErrorState
                      message={collectionsError() ?? "加载收藏失败"}
                      onRetry={() => void loadCollections(true)}
                    />
                  </If>
                }
              >
                <LoadingState label="正在读取 Rust SQLite / 拉取收藏…" />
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
