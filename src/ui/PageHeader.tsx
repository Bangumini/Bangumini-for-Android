import { Text, View, type JSX } from "nsh";
import { Button } from "nsh/base";
import { nav } from "../nav";

export function PageHeader(props: {
  title: string;
  subtitle?: string;
  right?: JSX.Element;
}) {
  return (
    <View class="flex-row items-center justify-between gap-2 border-b border-border bg-background px-4 py-2.5">
      <View class="min-w-0 flex-1 flex-row items-center gap-3">
        <If when={nav.routes().length > 1}>
          <Button
            onPress={() => nav.pop()}
            class="rounded-(--radius-sm) bg-secondary px-2.5 py-1 active:opacity-70"
            testID="header-back"
          >
            <Text class="text-sm font-semibold text-primary">返回</Text>
          </Button>
        </If>
        <Text class="line-clamp-1 text-lg font-bold text-foreground">{props.title}</Text>
      </View>
      <If
        when={props.right}
        else={
          <If when={props.subtitle}>
            {(sub) => <Text class="text-xs text-muted-foreground">{sub()}</Text>}
          </If>
        }
      >
        {(right) => right()}
      </If>
    </View>
  );
}
