import { Clipboard, Image, openUrl, Scroll, Text, token, View } from "nsh";
import { AlertDialog, Button, NavPage } from "nsh/base";
import { Haptics } from "nsh/mobile";
import { SubjectTypeLabel } from "../../../shared/api/types";
import { canSaveToGallery, saveImageUrlToGallery } from "../api/save-image";
import { getPreferredCoverUrl } from "../store/cache";
import { createSubjectDetailController } from "../store/subject";
import { PageHeader } from "../ui/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../ui/ScreenState";

export function SubjectDetailPage(props: { id: number; title?: string }) {
  const controller = createSubjectDetailController(props.id);
  void controller.load(false);

  const pageTitle = () => {
    const sub = controller.data()?.subject;
    return sub?.name_cn || sub?.name || props.title || `条目 #${props.id}`;
  };

  async function copyTitle(text: string) {
    Haptics.impact("light");
    await Clipboard.writeText(text);
    await AlertDialog.show({
      title: "已复制到剪贴板",
      description: text,
      actions: [{ id: "ok", label: "好的", role: "default" }],
    });
  }

  async function openInBangumi() {
    Haptics.selection();
    await openUrl(`https://bgm.tv/subject/${props.id}`);
  }

  async function saveCover(url: string) {
    const confirm = await AlertDialog.show({
      title: "保存封面",
      description: "将高清封面保存到系统相册（Pictures/Bangumini）？",
      actions: [
        { id: "cancel", label: "取消", role: "cancel" },
        { id: "save", label: "保存", role: "default" },
      ],
    });
    if (confirm.action !== "save") return;
    try {
      const uri = await saveImageUrlToGallery(url, "Bangumini");
      Haptics.notification("success");
      await AlertDialog.show({
        title: "已保存到相册",
        description: uri,
        actions: [{ id: "ok", label: "好的", role: "default" }],
      });
    } catch (err) {
      Haptics.notification("error");
      await AlertDialog.show({
        title: "保存失败",
        description: err instanceof Error ? err.message : String(err),
        actions: [{ id: "ok", label: "好的", role: "default" }],
      });
    }
  }

  return (
    <NavPage
      title={pageTitle()}
      header={<PageHeader title={pageTitle()} subtitle={`#${props.id}`} />}
      headerStyle={{
        backgroundColor: token("background"),
        color: token("foreground"),
        tintColor: token("primary"),
      }}
    >
      <View class="flex-1 bg-background">
        <If
          when={controller.loading() && !controller.data()}
          else={
            <If
              when={controller.error() && !controller.data()}
              else={
                <If
                  when={controller.data()}
                  else={<EmptyState title="未找到条目" detail="该条目可能已被删除或网络不可用" />}
                >
                  {(bundle) => {
                    const subject = () => bundle().subject;
                    const episodes = () => bundle().episodes.filter((ep) => ep.type === 0);
                    const staff = () => bundle().persons.slice(0, 8);
                    const cast = () => bundle().characters.slice(0, 8);
                    const score = () => subject().rating?.score ?? subject().score;
                    const rank = () => subject().rank || subject().rating?.rank;
                    const summary = () => (subject().summary || "").trim();

                    return (
                      <Scroll
                        testID="subject-detail-scroll"
                        refreshing={controller.refreshing()}
                        onRefresh={() => void controller.load(true)}
                        class="flex-1"
                        contentClass="gap-5 p-4 pb-[calc(env(safe-area-inset-bottom)+28px)]"
                      >
                        <View class="flex-row gap-3.5 rounded-(--radius-lg) border border-border bg-card p-3.5">
                          <View class="h-[146px] w-[104px] overflow-hidden rounded-(--radius-sm) bg-secondary">
                            <If
                              when={getPreferredCoverUrl(subject().images)}
                              else={
                                <View class="flex-1 items-center justify-center">
                                  <Text class="text-xs text-subtle">无封面</Text>
                                </View>
                              }
                            >
                              {(url) => (
                                <Image
                                  src={url()}
                                  class="h-[146px] w-[104px] rounded-(--radius-sm)"
                                  style={{ objectFit: "cover" }}
                                />
                              )}
                            </If>
                          </View>

                          <View class="min-w-0 flex-1 gap-1.5">
                            <View
                              role="button"
                              testID="detail-copy-title"
                              onPress={() => void copyTitle(subject().name_cn || subject().name)}
                              onLongPress={() => void copyTitle(subject().name_cn || subject().name)}
                              class="active:opacity-75"
                            >
                              <Text class="text-lg font-extrabold leading-6 text-card-foreground">
                                {subject().name_cn || subject().name}
                              </Text>
                            </View>

                            <If when={subject().name_cn && subject().name !== subject().name_cn}>
                              <Text class="line-clamp-2 text-xs text-muted-foreground">
                                {subject().name}
                              </Text>
                            </If>

                            <View class="mt-1 flex-row flex-wrap gap-1.5">
                              <View class="rounded-(--radius-sm) bg-primary-muted px-2 py-0.5">
                                <Text class="text-xs font-bold text-primary">
                                  {score() ? `评分 ${score()!.toFixed(1)}` : "暂无评分"}
                                </Text>
                              </View>
                              <If when={rank()}>
                                <View class="rounded-(--radius-sm) bg-muted px-2 py-0.5">
                                  <Text class="text-xs font-semibold text-warning">
                                    排名 #{rank()}
                                  </Text>
                                </View>
                              </If>
                              <View class="rounded-(--radius-sm) bg-muted px-2 py-0.5">
                                <Text class="text-xs text-muted-foreground">
                                  {SubjectTypeLabel[subject().type] ?? "条目"}
                                </Text>
                              </View>
                            </View>

                            <Text class="mt-auto text-xs text-muted-foreground">
                              放送日期：{subject().date || "未知"} · 共{" "}
                              {episodes().length || subject().total_episodes || subject().eps || "?"} 话
                            </Text>
                          </View>
                        </View>

                        <View class="flex-row gap-2.5">
                          <Button
                            testID="detail-copy-action"
                            onPress={() => void copyTitle(subject().name_cn || subject().name)}
                            class="flex-1 items-center rounded-(--radius) border border-border bg-secondary py-2.5 active:opacity-75"
                          >
                            <Text class="text-sm font-semibold text-foreground">复制标题</Text>
                          </Button>
                          <If when={canSaveToGallery() ? getPreferredCoverUrl(subject().images) : null}>
                            {(url) => (
                              <Button
                                testID="detail-save-cover"
                                onPress={() => void saveCover(url())}
                                class="flex-1 items-center rounded-(--radius) border border-border bg-secondary py-2.5 active:opacity-75"
                              >
                                <Text class="text-sm font-semibold text-foreground">保存封面</Text>
                              </Button>
                            )}
                          </If>
                          <Button
                            testID="detail-open-bgm"
                            onPress={() => void openInBangumi()}
                            class="flex-1 items-center rounded-(--radius) bg-primary py-2.5 active:bg-primary/85"
                          >
                            <Text class="text-sm font-bold text-primary-foreground">
                              在 Bangumi 打开
                            </Text>
                          </Button>
                        </View>

                        <If when={summary().length > 0}>
                          <View class="gap-2">
                            <Text class="text-sm font-bold text-foreground">简介</Text>
                            <View class="rounded-(--radius) border border-border bg-card p-3.5">
                              <Text class="text-sm leading-6 text-muted-foreground">{summary()}</Text>
                            </View>
                          </View>
                        </If>

                        <If when={episodes().length > 0}>
                          <View class="gap-2">
                            <Text class="text-sm font-bold text-foreground">
                              正篇剧集（{episodes().length}）
                            </Text>
                            <View class="flex-row flex-wrap gap-2">
                              <Each of={episodes().slice(0, 24)} key={(ep) => ep.id}>
                                {(ep) => (
                                  <View class="min-w-[44px] items-center rounded-(--radius-sm) border border-border bg-card px-2.5 py-1.5">
                                    <Text class="text-xs font-bold text-foreground">
                                      {ep().sort}
                                    </Text>
                                  </View>
                                )}
                              </Each>
                            </View>
                          </View>
                        </If>

                        <If when={cast().length > 0}>
                          <View class="gap-2">
                            <Text class="text-sm font-bold text-foreground">角色与声优</Text>
                            <View class="gap-2">
                              <Each of={cast()} key={(c) => c.id}>
                                {(ch) => (
                                  <View class="flex-row items-center justify-between rounded-(--radius) border border-border bg-card px-3 py-2.5">
                                    <View class="min-w-0 flex-1 pr-2">
                                      <Text class="line-clamp-1 text-sm font-semibold text-foreground">
                                        {ch().name}
                                      </Text>
                                      <Text class="line-clamp-1 text-xs text-muted-foreground">
                                        {ch().relation}
                                      </Text>
                                    </View>
                                    <Text class="line-clamp-1 text-xs font-medium text-primary">
                                      {ch().actors?.[0]?.name ?? "—"}
                                    </Text>
                                  </View>
                                )}
                              </Each>
                            </View>
                          </View>
                        </If>

                        <If when={staff().length > 0}>
                          <View class="gap-2">
                            <Text class="text-sm font-bold text-foreground">制作人员</Text>
                            <View class="gap-2">
                              <Each of={staff()} key={(p) => `${p.id}-${p.relation}`}>
                                {(person) => (
                                  <View class="flex-row items-center justify-between rounded-(--radius) border border-border bg-card px-3 py-2">
                                    <Text class="line-clamp-1 text-xs text-muted-foreground">
                                      {person().relation}
                                    </Text>
                                    <Text class="line-clamp-1 text-sm font-medium text-foreground">
                                      {person().name}
                                    </Text>
                                  </View>
                                )}
                              </Each>
                            </View>
                          </View>
                        </If>
                      </Scroll>
                    );
                  }}
                </If>
              }
            >
              <ErrorState
                message={controller.error() ?? "加载条目详情失败"}
                onRetry={() => void controller.load(true)}
              />
            </If>
          }
        >
          <LoadingState label="加载条目详情…" />
        </If>
      </View>
    </NavPage>
  );
}
