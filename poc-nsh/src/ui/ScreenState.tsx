import { Text, View } from "nsh";
import { Button } from "nsh/base";

export function LoadingState(props: { label?: string }) {
  return (
    <View class="flex-1 items-center justify-center gap-2 p-6">
      <Text class="text-base font-semibold text-primary">加载中…</Text>
      <Text class="text-sm text-muted-foreground">{props.label ?? "正在请求 Bangumi 数据"}</Text>
    </View>
  );
}

export function EmptyState(props: { title: string; detail?: string }) {
  return (
    <View class="flex-1 items-center justify-center gap-1.5 p-8">
      <Text class="text-base font-bold text-foreground">{props.title}</Text>
      <If when={props.detail}>
        {(d) => <Text class="text-center text-sm text-muted-foreground">{d()}</Text>}
      </If>
    </View>
  );
}

export function ErrorState(props: { message: string; onRetry?: () => void }) {
  return (
    <View class="flex-1 items-center justify-center gap-3 p-8">
      <Text class="text-base font-bold text-destructive">加载失败</Text>
      <Text class="text-center text-sm text-muted-foreground">{props.message}</Text>
      <If when={props.onRetry}>
        <Button
          onPress={props.onRetry}
          class="rounded-(--radius) bg-primary px-4 py-2 active:bg-primary/85"
          testID="retry-button"
        >
          <Text class="text-sm font-bold text-primary-foreground">重试</Text>
        </Button>
      </If>
    </View>
  );
}
