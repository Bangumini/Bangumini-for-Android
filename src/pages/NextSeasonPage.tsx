import { List, openUrl, Text, View } from "nsh";
import { Input } from "nsh/base";
import { CollectionTypeLabel } from "../../shared/api/types";
import { WEEKDAY_CN } from "../../shared/sort-collections";
import { openSubject } from "../nav";
import { getCollectionForSubject } from "../store/collections";
import {
  ensureNextSeasonLoaded,
  entriesForNextSeasonSegment,
  formatNextSeasonStartDate,
  hasNextSeasonEntries,
  loadNextSeason,
  NEXT_SEASON_SEGMENTS,
  nextSeasonError,
  nextSeasonLabel,
  nextSeasonLoading,
  nextSeasonRefreshing,
  nextSeasonSearch,
  nextSeasonSegment,
  setNextSeasonSearch,
  setNextSeasonSegment,
  type SeasonEntry,
} from "../store/next-season";
import { formatAiringTime } from "../utils/date";
import { EmptyState, ErrorState, LoadingState } from "../ui/ScreenState";
import { SegmentedBar } from "../ui/SegmentedBar";
import { SubjectCard, type SubjectCardBadge } from "../ui/SubjectCard";
import { SwipePager } from "../ui/SwipePager";

const SEGMENT_KEYS = NEXT_SEASON_SEGMENTS.map((s) => s.value);

export function NextSeasonPage() {
  void ensureNextSeasonLoaded();

  const currentSegmentIndex = () => {
    const idx = SEGMENT_KEYS.indexOf(nextSeasonSegment());
    return idx >= 0 ? idx : 0;
  };

  const labelForSegment = (seg: string) =>
    NEXT_SEASON_SEGMENTS.find((s) => s.value === seg)?.label ?? "全部";

  function openEntry(entry: SeasonEntry) {
    if (entry.bangumiId) {
      openSubject(entry.bangumiId, entry.nameCn ?? entry.title.native);
    } else {
      void openUrl(`https://anilist.co/anime/${entry.id}`);
    }
  }

  return (
    <View class="flex-1 bg-background">
      <View class="px-4 pt-3 pb-1">
        <Text class="text-lg font-extrabold text-foreground">{nextSeasonLabel()}</Text>
      </View>

      <SegmentedBar
        options={NEXT_SEASON_SEGMENTS}
        value={nextSeasonSegment()}
        onChange={setNextSeasonSegment}
        testIDPrefix="next-season-seg"
      />

      <View class="px-4 pt-2.5 pb-2">
        <Input
          testID="next-season-search-input"
          value={nextSeasonSearch()}
          onChange={({ value }) => setNextSeasonSearch(value)}
          placeholder={`搜索${labelForSegment(nextSeasonSegment())}（中文 / 日文 / 拼音）`}
          class="rounded-(--radius) border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-subtle"
        />
      </View>

      <If
        when={nextSeasonLoading() && !hasNextSeasonEntries()}
        else={
          <If
            when={nextSeasonError() && !hasNextSeasonEntries()}
            else={
              <SwipePager
                testID="next-season-pager"
                accessibilityLabel="下季度新番分组翻页"
                pages={SEGMENT_KEYS}
                index={currentSegmentIndex()}
                onChange={(idx) => {
                  const key = SEGMENT_KEYS[idx];
                  if (key) setNextSeasonSegment(key);
                }}
              >
                {(segKey) => {
                  const entries = () => entriesForNextSeasonSegment(segKey());
                  return (
                    <List
                      testID={`next-season-list-${segKey()}`}
                      each={entries()}
                      keyExtractor={(item) => String(item.id)}
                      estimatedItemSize={132}
                      refreshing={nextSeasonRefreshing()}
                      onRefresh={() => void loadNextSeason(true)}
                      class="flex-1"
                      contentClass="px-4 pt-1 pb-24 gap-2.5"
                      header={
                        <View class="pb-1">
                          <Text class="text-xs font-semibold text-muted-foreground">
                            {labelForSegment(segKey())} · 共 {entries().length} 部
                          </Text>
                        </View>
                      }
                      empty={<EmptyState title="没有匹配条目" detail="调整搜索词或左右滑动切换分组" />}
                    >
                      {(item) => {
                        const col = () =>
                          item().bangumiId ? getCollectionForSubject(item().bangumiId!) : null;
                        const badges = (): SubjectCardBadge[] => {
                          const out: SubjectCardBadge[] = [];
                          const c = col();
                          if (c) {
                            out.push({
                              text: CollectionTypeLabel[c.type],
                              tone: c.type === 3 ? "recent" : "default",
                            });
                          }
                          out.push({
                            text: item().weekday
                              ? WEEKDAY_CN[item().weekday!].replace("星期", "周")
                              : "TBA",
                          });
                          return out;
                        };
                        return (
                          <SubjectCard
                            testID={`next-season-item-${item().id}`}
                            title={item().nameCn ?? item().title.native}
                            subtitle={item().title.romaji}
                            coverUrl={item().cover?.replace(/^http:/i, "https:")}
                            badges={badges()}
                            progress={item().episodes ? `预计 ${item().episodes} 集` : null}
                            meta={[
                              item().format || "TV",
                              formatNextSeasonStartDate(item()),
                              item().airingAt ? formatAiringTime(item().airingAt) : "播出时间未定",
                            ]}
                            onPress={() => openEntry(item())}
                          />
                        );
                      }}
                    </List>
                  );
                }}
              </SwipePager>
            }
          >
            <ErrorState
              message={nextSeasonError() ?? "无法加载下季度新番"}
              onRetry={() => void loadNextSeason(true)}
            />
          </If>
        }
      >
        <LoadingState label="加载下季度新番…" />
      </If>
    </View>
  );
}
