import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { nav } from "../nav";

export function PageHeader(props: { title: string; subtitle?: string }) {
  return (
    <View class="flex-row items-center justify-between border-b border-border bg-background px-4 py-3">
      <View class="flex-row items-center gap-3">
        <If when={nav.routes().length > 1}>
          <Button
            onPress={() => nav.pop()}
            class="rounded-(--radius-sm) bg-secondary px-2.5 py-1 active:opacity-70"
            testID="header-back"
          >
            <Text class="text-sm font-semibold text-primary">返回</Text>
          </Button>
        </If>
        <Text class="text-lg font-bold text-foreground">{props.title}</Text>
      </View>
      <If when={props.subtitle}>
        {(sub) => <Text class="text-xs text-muted-foreground">{sub()}</Text>}
      </If>
    </View>
  );
}
