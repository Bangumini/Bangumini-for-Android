import { signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { Haptics } from "nsh/mobile";
import { formatAiringOffsetDays } from "../../shared/airing-offset";
import { airingOffsets, updateAiringOffsetDays } from "../store/airing-offsets";

const MIN_OFFSET = -365;
const MAX_OFFSET = 365;

export function AiringOffsetControl(props: { subjectId: number }) {
  const saving = signal(false);
  const error = signal<string | null>(null);
  const currentDays = () => airingOffsets()[props.subjectId] ?? 0;

  async function applyDays(nextDays: number) {
    const clamped = Math.max(MIN_OFFSET, Math.min(MAX_OFFSET, nextDays));
    if (clamped === currentDays()) return;
    saving.set(true);
    error.set(null);
    try {
      await updateAiringOffsetDays(props.subjectId, clamped);
      Haptics.selection();
    } catch (err) {
      error.set(err instanceof Error ? err.message : "保存偏置失败");
    } finally {
      saving.set(false);
    }
  }

  return (
    <View class="gap-2 rounded-(--radius) border border-border bg-card p-3.5">
      <View class="flex-row items-center justify-between">
        <Text class="text-sm font-bold text-foreground">手动放送日期偏置</Text>
        <View class="rounded-(--radius-sm) bg-primary-muted px-2 py-0.5">
          <Text testID="airing-offset-value" class="text-xs font-bold text-primary">
            {currentDays() === 0 ? "默认（无偏置）" : formatAiringOffsetDays(currentDays())}
          </Text>
        </View>
      </View>

      <Text class="text-xs text-muted-foreground">
        当实际放送或字幕组更新晚于/早于 Bangumi 原始日期时，可按天修正本地排期。
      </Text>

      <View class="flex-row flex-wrap gap-2 pt-1">
        <Button
          testID="offset-minus-7"
          disabled={saving()}
          onPress={() => void applyDays(currentDays() - 7)}
          class="rounded-(--radius-sm) border border-border bg-secondary px-2.5 py-1.5 active:opacity-75 disabled:opacity-50"
        >
          <Text class="text-xs font-semibold text-foreground">-7天</Text>
        </Button>
        <Button
          testID="offset-minus-1"
          disabled={saving()}
          onPress={() => void applyDays(currentDays() - 1)}
          class="rounded-(--radius-sm) border border-border bg-secondary px-2.5 py-1.5 active:opacity-75 disabled:opacity-50"
        >
          <Text class="text-xs font-semibold text-foreground">-1天</Text>
        </Button>
        <Button
          testID="offset-plus-1"
          disabled={saving()}
          onPress={() => void applyDays(currentDays() + 1)}
          class="rounded-(--radius-sm) border border-border bg-secondary px-2.5 py-1.5 active:opacity-75 disabled:opacity-50"
        >
          <Text class="text-xs font-semibold text-foreground">+1天</Text>
        </Button>
        <Button
          testID="offset-plus-7"
          disabled={saving()}
          onPress={() => void applyDays(currentDays() + 7)}
          class="rounded-(--radius-sm) border border-border bg-secondary px-2.5 py-1.5 active:opacity-75 disabled:opacity-50"
        >
          <Text class="text-xs font-semibold text-foreground">+7天</Text>
        </Button>
        <If when={currentDays() !== 0}>
          <Button
            testID="offset-reset"
            disabled={saving()}
            onPress={() => void applyDays(0)}
            class="rounded-(--radius-sm) border border-border bg-muted px-2.5 py-1.5 active:opacity-75 disabled:opacity-50"
          >
            <Text class="text-xs font-semibold text-warning">恢复默认</Text>
          </Button>
        </If>
      </View>

      <If when={error()}>
        {(msg) => <Text class="text-xs text-destructive">{msg()}</Text>}
      </If>
    </View>
  );
}
