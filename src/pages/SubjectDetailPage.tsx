import { cleanup, Clipboard, Image, openUrl, Scroll, signal, Text, token, View } from "nsh";
import { AlertDialog, Button, NavPage } from "nsh/base";
import { Haptics } from "nsh/mobile";
import { applySubjectAiringOffset } from "../../shared/airing-offset";
import {
  CollectionTypeLabel,
  SubjectTypeLabel,
  type CollectionType,
  type Episode,
  type Subject,
  type SubjectRelation,
} from "../../shared/api/types";
import {
  getCrossSeasonEpisodeOffset,
  isCrossSeasonCountEnabled,
} from "../api/cross-season-count";
import { canSaveToGallery, saveImageUrlToGallery } from "../api/save-image";
import { getSubjectTitleForCopy } from "../api/subject-title-copy";
import { openSubject, setActiveTab, nav } from "../nav";
import { airingOffsets } from "../store/airing-offsets";
import { authLoggedIn, authUser } from "../store/auth";
import { getPreferredCoverUrl } from "../store/cache";
import {
  collectionTasks,
  enqueueCompleteProgress,
  enqueueSetCollectionType,
  getOptimisticPatchForSubject,
} from "../store/collection-tasks";
import { createSubjectDetailController } from "../store/subject";
import { AiringOffsetControl } from "../ui/AiringOffsetControl";
import { ImageViewerModal } from "../ui/ImageViewerModal";
import { PageHeader } from "../ui/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../ui/ScreenState";

const COLLECTION_OPTIONS: readonly CollectionType[] = [1, 2, 3, 4, 5];
const SUMMARY_ORIGINAL_MARKER = "[简介原文]";
const SONG_RELATIONS = ["片头曲", "片尾曲", "原声集", "角色歌"] as const;

type SummaryBlock = { id: string; type: "paragraph" | "heading"; text: string };

function getSummaryBlocks(summary: string): SummaryBlock[] {
  const blocks: SummaryBlock[] = [];
  let seq = 0;
  for (const rawParagraph of summary.split(/\n\s*\n/)) {
    const paragraph = rawParagraph.trim();
    if (!paragraph) continue;
    const parts = paragraph.split(SUMMARY_ORIGINAL_MARKER);
    parts.forEach((part, index) => {
      const text = part.trim();
      if (text) blocks.push({ id: `p-${seq++}`, type: "paragraph", text });
      if (index < parts.length - 1) {
        blocks.push({ id: `h-${seq++}`, type: "heading", text: "简介原文" });
      }
    });
  }
  return blocks;
}

function getAirWeekdayLabel(weekday?: number, date?: string): string | null {
  const labels = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  if (weekday && labels[weekday]) return labels[weekday];
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
  return labels[parsed.getUTCDay() || 7];
}

function getTotalEpisodes(subject: Subject, episodes: readonly Episode[]): number {
  const mainCount = episodes.filter((ep) => ep.type === 0).length;
  if (mainCount > 0) return mainCount;
  return subject.total_episodes || subject.eps || 0;
}

export function SubjectDetailPage(props: { id: number; title?: string }) {
  const controller = createSubjectDetailController(props.id);
  cleanup(() => controller.dispose());
  void controller.load(false);

  const targetEpDraft = signal<number | null>(null);
  const saving = signal<boolean>(false);
  const viewerVisible = signal<boolean>(false);
  const crossSeasonEnabled = signal<boolean>(false);

  void isCrossSeasonCountEnabled().then((enabled) => crossSeasonEnabled.set(enabled));

  const pageTitle = () => {
    const sub = controller.data()?.subject;
    return sub?.name_cn || sub?.name || props.title || `条目 #${props.id}`;
  };

  const optimisticPatch = () => getOptimisticPatchForSubject(props.id, collectionTasks());

  const effectiveCollectionType = (): CollectionType | undefined => {
    const patch = optimisticPatch();
    if (patch?.type !== undefined) return patch.type;
    return controller.collection()?.type;
  };

  const effectiveEpStatus = (): number => {
    const patch = optimisticPatch();
    if (patch?.ep_status !== undefined) return patch.ep_status;
    return controller.collection()?.ep_status ?? 0;
  };

  const displayedTargetEp = (): number => {
    const draft = targetEpDraft();
    return draft !== null ? draft : effectiveEpStatus();
  };

  const isProgressDirty = (): boolean => {
    const draft = targetEpDraft();
    return draft !== null && draft !== effectiveEpStatus();
  };

  async function copyRawText(text: string) {
    if (!text) return;
    Haptics.impact("light");
    await Clipboard.writeText(text);
    await AlertDialog.show({
      title: "已复制到剪贴板",
      description: text,
      actions: [{ id: "ok", label: "好的", role: "default" }],
    });
  }

  async function copyTitle(rawTitle: string) {
    const formatted = await getSubjectTitleForCopy(rawTitle);
    await copyRawText(formatted);
  }

  async function openInBangumi() {
    Haptics.selection();
    await openUrl(`https://bgm.tv/subject/${props.id}`);
  }

  async function saveCover(url: string) {
    const confirm = await AlertDialog.show({
      title: "保存封面",
      description: "是否将封面保存到 Bangumini 相册？",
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

  function promptLoginRequired() {
    void AlertDialog.show({
      title: "需要先登录 Bangumi",
      description: "登录后即可修改收藏状态并同步观看进度。",
      actions: [
        { id: "cancel", label: "取消", role: "cancel" },
        { id: "login", label: "前往登录", role: "default" },
      ],
    }).then((res) => {
      if (res.action === "login") {
        setActiveTab("collections");
        nav.popToRoot();
      }
    });
  }

  async function handleSelectCollectionType(nextType: CollectionType) {
    const username = authUser()?.username;
    if (!authLoggedIn() || !username) {
      promptLoginRequired();
      return;
    }
    if (effectiveCollectionType() === nextType) return;

    saving.set(true);
    try {
      Haptics.selection();
      await enqueueSetCollectionType({
        username,
        subjectId: props.id,
        subjectTitle: pageTitle(),
        previousType: controller.collection()?.type,
        nextType,
        subject: controller.data()?.subject,
      });
    } finally {
      saving.set(false);
    }
  }

  async function handleSubmitProgress(totalEp: number, epOffset: number) {
    const username = authUser()?.username;
    if (!authLoggedIn() || !username) {
      promptLoginRequired();
      return;
    }
    const target = targetEpDraft();
    if (target === null || target === effectiveEpStatus()) return;

    const currentType = effectiveCollectionType();
    if (currentType !== 3) {
      const currentLabel = currentType ? CollectionTypeLabel[currentType] : null;
      const confirmSwitch = await AlertDialog.show({
        title: currentLabel ? "切换到「在看」？" : "收藏并切换到「在看」？",
        description: currentLabel
          ? `当前状态为「${currentLabel}」，需要切换到「在看」才能更新进度`
          : "更新观看进度需要先以「在看」状态收藏此条目",
        actions: [
          { id: "cancel", label: "取消", role: "cancel" },
          { id: "ok", label: currentLabel ? "切换" : "收藏", role: "default" },
        ],
      });
      if (confirmSwitch.action !== "ok") return;
    }

    let markWatched = false;
    if (totalEp > 0 && target >= totalEp) {
      const confirmWatched = await AlertDialog.show({
        title: "保存后标记为看过？",
        description: `观看进度将保存为 ${target + epOffset} / ${totalEp + epOffset} 集，是否同时标记为「看过」？`,
        actions: [
          { id: "only", label: "仅保存进度", role: "cancel" },
          { id: "mark", label: "保存并标记", role: "default" },
        ],
      });
      markWatched = confirmWatched.action === "mark";
    }

    saving.set(true);
    try {
      Haptics.notification("success");
      await enqueueCompleteProgress({
        username,
        subjectId: props.id,
        subjectTitle: pageTitle(),
        previousType: controller.collection()?.type,
        targetEp: target,
        totalEp,
        ensureWatching: currentType !== 3,
        markWatched,
        subject: controller.data()?.subject,
      });
      targetEpDraft.set(null);
    } finally {
      saving.set(false);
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
                    const mainEpisodes = () =>
                      bundle()
                        .episodes.filter((ep) => ep.type === 0)
                        .sort((a, b) => a.sort - b.sort);
                    const totalEp = () => getTotalEpisodes(subject(), bundle().episodes);
                    const epOffset = () =>
                      crossSeasonEnabled() ? getCrossSeasonEpisodeOffset(mainEpisodes()) : 0;
                    const staff = () => bundle().persons.slice(0, 10);
                    const cast = () => bundle().characters.slice(0, 10);
                    const songRelations = (): SubjectRelation[] =>
                      bundle().relations.filter((r) =>
                        (SONG_RELATIONS as readonly string[]).includes(r.relation),
                      );
                    const score = () => subject().rating?.score ?? subject().score;
                    const rank = () => subject().rank || subject().rating?.rank;
                    const summaryBlocks = () => getSummaryBlocks(subject().summary || "");
                    const coverUrl = () => getPreferredCoverUrl(subject().images);
                    const offsetDays = () => airingOffsets()[props.id] ?? 0;
                    const correctedSubject = () =>
                      offsetDays() !== 0
                        ? applySubjectAiringOffset(subject(), offsetDays())
                        : subject();
                    const origWeekday = () =>
                      getAirWeekdayLabel(subject().air_weekday, subject().date);
                    const correctedWeekday = () =>
                      getAirWeekdayLabel(correctedSubject().air_weekday, correctedSubject().date);

                    return (
                      <View class="flex-1">
                        <Scroll
                          testID="subject-detail-scroll"
                          refreshing={controller.refreshing()}
                          onRefresh={() => void controller.load(true)}
                          class="flex-1"
                          contentClass="gap-4 p-4 pb-[calc(env(safe-area-inset-bottom)+28px)]"
                        >
                          <View class="flex-row gap-3.5 rounded-(--radius-lg) border border-border bg-card p-3.5">
                            <View
                              role="button"
                              testID="detail-cover-button"
                              onPress={() => {
                                if (coverUrl()) viewerVisible.set(true);
                              }}
                              onLongPress={() => {
                                const url = coverUrl();
                                if (url && canSaveToGallery()) {
                                  Haptics.impact("light");
                                  void saveCover(url);
                                }
                              }}
                              class="h-[146px] w-[104px] overflow-hidden rounded-(--radius-sm) bg-secondary active:opacity-80"
                            >
                              <If
                                when={coverUrl()}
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
                                testID="detail-copy-title"
                                onLongPress={() => void copyTitle(subject().name_cn || subject().name)}
                                class="active:opacity-75"
                              >
                                <Text class="text-lg font-extrabold leading-6 text-card-foreground">
                                  {subject().name_cn || subject().name}
                                </Text>
                              </View>

                              <If when={subject().name_cn && subject().name !== subject().name_cn}>
                                <View
                                  testID="detail-copy-subtitle"
                                  onLongPress={() => void copyRawText(subject().name)}
                                  class="active:opacity-75"
                                >
                                  <Text class="line-clamp-2 text-xs text-muted-foreground">
                                    {subject().name}
                                  </Text>
                                </View>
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
                                {subject().date || "日期未知"}
                                {origWeekday() ? ` (${origWeekday()})` : ""} · 共 {totalEp() || "?"} 话
                              </Text>

                              <If when={subject().type === 2 && offsetDays() !== 0}>
                                <Text class="text-xs font-semibold text-primary">
                                  修正放送：{correctedSubject().date || "未知"}
                                  {correctedWeekday() ? ` (${correctedWeekday()})` : ""}
                                </Text>
                              </If>
                            </View>
                          </View>

                          <View class="gap-2.5 rounded-(--radius) border border-border bg-card p-3.5">
                            <Text class="text-sm font-bold text-foreground">收藏状态</Text>
                            <View class="flex-row flex-wrap gap-2">
                              <Each of={COLLECTION_OPTIONS} key={(t) => t}>
                                {(type) => {
                                  const active = () => effectiveCollectionType() === type();
                                  return (
                                    <Button
                                      testID={`detail-status-${type()}`}
                                      selected={active()}
                                      disabled={saving()}
                                      onPress={() => void handleSelectCollectionType(type())}
                                      class="rounded-(--radius-sm) border border-border bg-secondary px-3 py-1.5 selected:border-primary selected:bg-primary-muted active:opacity-75 disabled:opacity-50"
                                    >
                                      <Text
                                        class={
                                          active()
                                            ? "text-xs font-bold text-primary"
                                            : "text-xs font-medium text-muted-foreground"
                                        }
                                      >
                                        {CollectionTypeLabel[type()]}
                                      </Text>
                                    </Button>
                                  );
                                }}
                              </Each>
                            </View>
                          </View>

                          <If when={totalEp() > 0}>
                            <View class="gap-2.5 rounded-(--radius) border border-border bg-card p-3.5">
                              <View class="flex-row items-center justify-between">
                                <Text class="text-sm font-bold text-foreground">观看进度</Text>
                                <Text testID="detail-progress-label" class="text-xs font-bold text-warning">
                                  {displayedTargetEp() + epOffset()} / {totalEp() + epOffset()} 集
                                </Text>
                              </View>

                              <View class="flex-row items-center gap-2">
                                <Button
                                  testID="detail-ep-minus"
                                  disabled={displayedTargetEp() <= 0 || saving()}
                                  onPress={() => {
                                    Haptics.selection();
                                    targetEpDraft.set(Math.max(0, displayedTargetEp() - 1));
                                  }}
                                  class="rounded-(--radius-sm) border border-border bg-secondary px-3.5 py-2 active:opacity-75 disabled:opacity-40"
                                >
                                  <Text class="text-sm font-bold text-foreground">-1</Text>
                                </Button>

                                <Button
                                  testID="detail-ep-plus"
                                  disabled={displayedTargetEp() >= totalEp() || saving()}
                                  onPress={() => {
                                    Haptics.selection();
                                    targetEpDraft.set(Math.min(totalEp(), displayedTargetEp() + 1));
                                  }}
                                  class="rounded-(--radius-sm) border border-border bg-secondary px-3.5 py-2 active:opacity-75 disabled:opacity-40"
                                >
                                  <Text class="text-sm font-bold text-foreground">+1</Text>
                                </Button>

                                <Button
                                  testID="detail-ep-save"
                                  disabled={!isProgressDirty() || saving()}
                                  onPress={() => void handleSubmitProgress(totalEp(), epOffset())}
                                  class="flex-1 items-center rounded-(--radius-sm) bg-primary py-2 active:bg-primary/85 disabled:opacity-40"
                                >
                                  <Text class="text-sm font-bold text-primary-foreground">
                                    {saving() ? "提交中…" : "保存进度"}
                                  </Text>
                                </Button>
                              </View>

                              <If when={mainEpisodes().length > 0}>
                                <View class="flex-row flex-wrap gap-1.5 pt-1">
                                  <Each of={mainEpisodes().slice(0, 36)} key={(ep) => ep.id}>
                                    {(ep, idx) => {
                                      const epNumber = () => idx() + 1;
                                      const watched = () => epNumber() <= displayedTargetEp();
                                      return (
                                        <Button
                                          testID={`detail-ep-chip-${ep().sort}`}
                                          selected={watched()}
                                          onPress={() => {
                                            Haptics.selection();
                                            targetEpDraft.set(
                                              epNumber() === displayedTargetEp()
                                                ? Math.max(0, epNumber() - 1)
                                                : epNumber(),
                                            );
                                          }}
                                          class="min-w-[40px] items-center rounded-(--radius-sm) border border-border bg-secondary px-2 py-1.5 selected:border-primary selected:bg-primary-muted active:opacity-75"
                                        >
                                          <Text
                                            class={
                                              watched()
                                                ? "text-xs font-bold text-primary"
                                                : "text-xs font-medium text-muted-foreground"
                                            }
                                          >
                                            {ep().sort + epOffset()}
                                          </Text>
                                        </Button>
                                      );
                                    }}
                                  </Each>
                                </View>
                              </If>
                            </View>
                          </If>

                          <If when={subject().type === 2}>
                            <AiringOffsetControl subjectId={props.id} />
                          </If>

                          <If when={summaryBlocks().length > 0}>
                            <View class="gap-2">
                              <Text class="text-sm font-bold text-foreground">简介</Text>
                              <View class="gap-2 rounded-(--radius) border border-border bg-card p-3.5">
                                <Each of={summaryBlocks()} key={(b) => b.id}>
                                  {(block) => (
                                    <View
                                      onLongPress={() => {
                                        if (block().type === "paragraph") {
                                          void copyRawText(block().text);
                                        }
                                      }}
                                    >
                                      <Text
                                        class={
                                          block().type === "heading"
                                            ? "pt-1 text-xs font-bold text-primary"
                                            : "text-sm leading-6 text-muted-foreground"
                                        }
                                      >
                                        {block().text}
                                      </Text>
                                    </View>
                                  )}
                                </Each>
                              </View>
                            </View>
                          </If>

                          <If when={songRelations().length > 0}>
                            <View class="gap-2">
                              <Text class="text-sm font-bold text-foreground">关联音乐（OP / ED / OST）</Text>
                              <View class="gap-2">
                                <Each of={songRelations()} key={(r) => `${r.id}-${r.relation}`}>
                                  {(rel) => (
                                    <Button
                                      onPress={() => openSubject(rel().id, rel().name_cn || rel().name)}
                                      class="flex-row items-center justify-between rounded-(--radius) border border-border bg-card px-3 py-2.5 active:opacity-75"
                                    >
                                      <View class="min-w-0 flex-1 pr-2">
                                        <Text class="line-clamp-1 text-sm font-semibold text-foreground">
                                          {rel().name_cn || rel().name}
                                        </Text>
                                      </View>
                                      <View class="rounded-(--radius-sm) bg-muted px-2 py-0.5">
                                        <Text class="text-xs font-semibold text-primary">
                                          {rel().relation}
                                        </Text>
                                      </View>
                                    </Button>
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
                                    <View
                                      onLongPress={() => void copyRawText(ch().name)}
                                      class="flex-row items-center justify-between rounded-(--radius) border border-border bg-card px-3 py-2.5 active:opacity-80"
                                    >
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
                                    <View
                                      onLongPress={() => void copyRawText(person().name)}
                                      class="flex-row items-center justify-between rounded-(--radius) border border-border bg-card px-3 py-2 active:opacity-80"
                                    >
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

                          <Button
                            testID="detail-open-bgm"
                            onPress={() => void openInBangumi()}
                            class="items-center rounded-(--radius) border border-primary bg-card py-2.5 active:opacity-75"
                          >
                            <Text class="text-sm font-bold text-primary">在浏览器中打开</Text>
                          </Button>
                        </Scroll>

                        <ImageViewerModal
                          visible={viewerVisible()}
                          url={coverUrl()}
                          onClose={() => viewerVisible.set(false)}
                          onSave={canSaveToGallery() ? (url) => void saveCover(url) : undefined}
                        />
                      </View>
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
