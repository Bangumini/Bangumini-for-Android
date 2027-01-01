import { List, Text, View } from "nsh";
import { Input } from "nsh/base";
import { formatAiringOffsetDays } from "../../shared/airing-offset";
import { CollectionTypeLabel, type SubjectSmall } from "../../shared/api/types";
import { WEEKDAY_CN } from "../../shared/sort-collections";
import { openSubject } from "../nav";
import { airingOffsets } from "../store/airing-offsets";
import { getPreferredCoverUrl } from "../store/cache";
import { getCollectionForSubject } from "../store/collections";
import {
  calendarDays,
  calendarError,
  calendarFilter,
  calendarLoading,
  calendarRefreshing,
  ensureCalendarLoaded,
  getWeekdayOptions,
  itemsForCalendarWeekday,
  loadCalendar,
  selectedWeekday,
  setCalendarFilter,
  setSelectedWeekday,
  visibleCalendarItems,
} from "../store/calendar";
import { EmptyState, ErrorState, LoadingState } from "../ui/ScreenState";
import { SegmentedBar } from "../ui/SegmentedBar";
import { SubjectCard, type SubjectCardBadge } from "../ui/SubjectCard";
import { SwipePager } from "../ui/SwipePager";

const WEEKDAY_PAGES = [1, 2, 3, 4, 5, 6, 7] as const;

export function CalendarPage() {
  const weekdayOptions = getWeekdayOptions();
  void ensureCalendarLoaded();

  const isFiltering = () => calendarFilter().trim().length > 0;

  function renderCard(item: () => SubjectSmall) {
    const offsetDays = () => airingOffsets()[item().id] ?? 0;
    const collection = () => getCollectionForSubject(item().id);
    const badges = (): SubjectCardBadge[] | undefined => {
      const out: SubjectCardBadge[] = [];
      const col = collection();
      if (col) {
        out.push({
          text: CollectionTypeLabel[col.type],
          tone: col.type === 3 ? "recent" : "default",
        });
      }
      if (offsetDays() !== 0) {
        out.push({ text: `手动${formatAiringOffsetDays(offsetDays())}` });
      }
      return out.length > 0 ? out : undefined;
    };
    const progress = (): string | null => {
      const col = collection();
      if (!col || (col.type !== 3 && col.ep_status <= 0)) return null;
      const total = col.subject.total_episodes || col.subject.eps || "?";
      return `进度 ${col.ep_status}/${total}`;
    };

    return (
      <SubjectCard
        testID={`calendar-subject-${item().id}`}
        title={item().name_cn || item().name}
        subtitle={item().name}
        coverUrl={getPreferredCoverUrl(item().images)}
        badges={badges()}
        progress={progress()}
        meta={[
          item().air_date || "日期未知",
          item().rating?.score
            ? `评分 ${item().rating!.score.toFixed(1)}`
            : "暂无评分",
          item().rank ? `#${item().rank}` : "无排名",
        ]}
        onPress={() => openSubject(item().id, item().name_cn || item().name)}
      />
    );
  }

  return (
    <View class="flex-1 bg-background">
      <SegmentedBar
        options={weekdayOptions}
        value={selectedWeekday()}
        onChange={setSelectedWeekday}
        testIDPrefix="weekday"
      />

      <View class="px-4 pt-3 pb-2">
        <Input
          testID="calendar-filter-input"
          value={calendarFilter()}
          onChange={({ value }) => setCalendarFilter(value)}
          placeholder="搜索本周放送（中文名 / 原名 / 拼音）"
          class="rounded-(--radius) border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-subtle"
        />
      </View>

      <If
        when={calendarLoading() && calendarDays().length === 0}
        else={
          <If
            when={calendarError() && calendarDays().length === 0}
            else={
              <If
                when={isFiltering()}
                else={
                  <SwipePager
                    testID="calendar-pager"
                    accessibilityLabel="每日放送星期翻页"
                    pages={WEEKDAY_PAGES}
                    index={selectedWeekday() - 1}
                    onChange={(idx) => setSelectedWeekday(WEEKDAY_PAGES[idx] ?? 1)}
                  >
                    {(weekday) => {
                      const items = () => itemsForCalendarWeekday(weekday());
                      return (
                        <List
                          testID={`calendar-list-${weekday()}`}
                          each={items()}
                          keyExtractor={(item) => String(item.id)}
                          estimatedItemSize={126}
                          refreshing={calendarRefreshing()}
                          onRefresh={() => void loadCalendar(true)}
                          class="flex-1"
                          contentClass="px-4 pt-1 pb-24 gap-2.5"
                          header={
                            <View class="pb-1">
                              <Text class="text-xs font-semibold text-muted-foreground">
                                {WEEKDAY_CN[weekday()] ?? ""} · 共 {items().length} 部
                              </Text>
                            </View>
                          }
                          empty={
                            <EmptyState
                              title="当天没有放送条目"
                              detail="左右滑动切换星期或下拉刷新试试"
                            />
                          }
                        >
                          {(item) => renderCard(item)}
                        </List>
                      );
                    }}
                  </SwipePager>
                }
              >
                <List
                  testID="calendar-search-list"
                  each={visibleCalendarItems()}
                  keyExtractor={(item) => String(item.id)}
                  estimatedItemSize={126}
                  refreshing={calendarRefreshing()}
                  onRefresh={() => void loadCalendar(true)}
                  class="flex-1"
                  contentClass="px-4 pt-1 pb-24 gap-2.5"
                  header={
                    <View class="pb-1">
                      <Text class="text-xs font-semibold text-muted-foreground">
                        匹配 “{calendarFilter().trim()}” · 共 {visibleCalendarItems().length} 部
                      </Text>
                    </View>
                  }
                  empty={
                    <EmptyState
                      title="没有匹配条目"
                      detail="试试其他关键词、拼音或清空筛选"
                    />
                  }
                >
                  {(item) => renderCard(item)}
                </List>
              </If>
            }
          >
            <ErrorState
              message={calendarError() ?? "无法加载日历"}
              onRetry={() => void loadCalendar(true)}
            />
          </If>
        }
      >
        <LoadingState label="加载每日放送…" />
      </If>
    </View>
  );
}
