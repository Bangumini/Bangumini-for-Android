import { List, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import { CollectionTypeLabel, SubjectTypeLabel } from "../../shared/api/types";
import { openSubject } from "../nav";
import { getPreferredCoverUrl } from "../store/cache";
import { getCollectionForSubject } from "../store/collections";
import {
  runSearchNow,
  SEARCH_TYPE_OPTIONS,
  searchError,
  searchKeyword,
  searchLoading,
  searchResults,
  searchSubmittedKeyword,
  searchTotal,
  searchType,
  setSearchKeyword,
  setSearchType,
} from "../store/search";
import { EmptyState, ErrorState, LoadingState } from "../ui/ScreenState";
import { SegmentedBar } from "../ui/SegmentedBar";
import { SubjectCard } from "../ui/SubjectCard";

export function SearchPage() {
  return (
    <View class="flex-1 bg-background">
      <View class="flex-row items-center gap-2 px-4 pt-3 pb-2">
        <Input
          testID="search-input"
          value={searchKeyword()}
          onChange={({ value }) => setSearchKeyword(value)}
          onSubmit={() => void runSearchNow()}
          placeholder="搜索 Bangumi 条目（中文 / 日文）"
          class="flex-1 rounded-(--radius) border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-subtle"
        />
        <Button
          testID="search-submit"
          onPress={() => void runSearchNow()}
          class="rounded-(--radius) bg-primary px-3.5 py-2 active:bg-primary/85"
        >
          <Text class="text-sm font-bold text-primary-foreground">搜索</Text>
        </Button>
      </View>

      <SegmentedBar
        options={SEARCH_TYPE_OPTIONS}
        value={searchType()}
        onChange={setSearchType}
        testIDPrefix="search-type"
      />

      <If
        when={!searchSubmittedKeyword()}
        else={
          <If
            when={searchLoading() && searchResults().length === 0}
            else={
              <If
                when={searchError() && searchResults().length === 0}
                else={
                  <List
                    testID="search-list"
                    each={searchResults()}
                    keyExtractor={(item) => String(item.id)}
                    estimatedItemSize={126}
                    class="flex-1"
                    contentClass="px-4 pt-2 pb-24 gap-2.5"
                    header={
                      <View class="pb-1">
                        <Text class="text-xs font-semibold text-muted-foreground">
                          共 {searchTotal()} 条结果（显示前 {searchResults().length} 条）
                        </Text>
                      </View>
                    }
                    empty={<EmptyState title="没有搜索结果" detail="换个关键词或分类试试" />}
                  >
                    {(item) => {
                      const col = () => getCollectionForSubject(item().id);
                      const badges = () => {
                        const c = col();
                        if (!c) return undefined;
                        return [
                          {
                            text: CollectionTypeLabel[c.type],
                            tone: c.type === 3 ? ("recent" as const) : ("default" as const),
                          },
                        ];
                      };
                      const progress = () => {
                        const c = col();
                        if (!c || (c.type !== 3 && c.ep_status <= 0)) return null;
                        const total =
                          c.subject.total_episodes ||
                          c.subject.eps ||
                          item().total_episodes ||
                          item().eps ||
                          "?";
                        return `进度 ${c.ep_status}/${total}`;
                      };

                      return (
                        <SubjectCard
                          testID={`search-subject-${item().id}`}
                          title={item().name_cn || item().name}
                          subtitle={item().name}
                          coverUrl={getPreferredCoverUrl(item().images)}
                          badges={badges()}
                          progress={progress()}
                          meta={[
                            SubjectTypeLabel[item().type] ?? "条目",
                            item().date || "日期未知",
                            item().rating?.score
                              ? `评分 ${item().rating!.score.toFixed(1)}`
                              : item().score
                                ? `评分 ${item().score!.toFixed(1)}`
                                : "暂无评分",
                          ]}
                          onPress={() => openSubject(item().id, item().name_cn || item().name)}
                        />
                      );
                    }}
                  </List>
                }
              >
                <ErrorState
                  message={searchError() ?? "搜索失败"}
                  onRetry={() => void runSearchNow()}
                />
              </If>
            }
          >
            <LoadingState label="正在搜索 Bangumi…" />
          </If>
        }
      >
        <EmptyState title="输入关键词开始搜索" detail="支持中文名、原名和拼音" />
      </If>
    </View>
  );
}
