import { List, Text, View } from "nsh";
import { Input } from "nsh/base";
import { formatAiringOffsetDays } from "../../shared/airing-offset";
import { WEEKDAY_CN } from "../../shared/sort-collections";
import { openSubject } from "../nav";
import { airingOffsets } from "../store/airing-offsets";
import { getPreferredCoverUrl } from "../store/cache";
import {
  calendarError,
  calendarFilter,
  calendarLoading,
  calendarRefreshing,
  ensureCalendarLoaded,
  getWeekdayOptions,
  loadCalendar,
  selectedWeekday,
  setCalendarFilter,
  setSelectedWeekday,
  visibleCalendarItems,
} from "../store/calendar";
import { EmptyState, ErrorState, LoadingState } from "../ui/ScreenState";
import { SegmentedBar } from "../ui/SegmentedBar";
import { SubjectCard } from "../ui/SubjectCard";

export function CalendarPage() {
  const weekdayOptions = getWeekdayOptions();
  void ensureCalendarLoaded();

  const headerCountText = () => {
    const query = calendarFilter().trim();
    const count = visibleCalendarItems().length;
    if (query) return `匹配 “${query}” · 共 ${count} 部`;
    return `${WEEKDAY_CN[selectedWeekday()] ?? ""} · 共 ${count} 部`;
  };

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
        when={calendarLoading() && visibleCalendarItems().length === 0}
        else={
          <If
            when={calendarError() && visibleCalendarItems().length === 0}
            else={
              <List
                testID="calendar-list"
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
                      {headerCountText()}
                    </Text>
                  </View>
                }
                empty={
                  <EmptyState
                    title={calendarFilter().trim() ? "没有匹配条目" : "当天没有放送条目"}
                    detail={calendarFilter().trim() ? "试试其他关键词、拼音或清空筛选" : "切换星期或下拉刷新试试"}
                  />
                }
              >
                {(item) => {
                  const offsetDays = () => airingOffsets()[item().id] ?? 0;
                  return (
                    <SubjectCard
                      testID={`calendar-subject-${item().id}`}
                      title={item().name_cn || item().name}
                      subtitle={item().name}
                      coverUrl={getPreferredCoverUrl(item().images)}
                      badges={
                        offsetDays() !== 0
                          ? [{ text: `手动${formatAiringOffsetDays(offsetDays())}` }]
                          : undefined
                      }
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
                }}
              </List>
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
