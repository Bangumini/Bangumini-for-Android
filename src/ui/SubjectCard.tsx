import { Image, Text, View } from "nsh";

export interface SubjectCardBadge {
  text: string;
  tone?: "default" | "recent";
}

export function SubjectCard(props: {
  title: string;
  subtitle?: string | null;
  coverUrl?: string | null;
  meta?: readonly string[];
  badges?: readonly SubjectCardBadge[];
  progress?: string | null;
  accentColor?: string | null;
  onPress?: () => void;
  onLongPress?: () => void;
  testID?: string;
}) {
  return (
    <View
      role="button"
      onPress={props.onPress}
      onLongPress={props.onLongPress}
      testID={props.testID}
      style={
        props.accentColor
          ? { borderLeftWidth: 4, borderLeftColor: props.accentColor }
          : undefined
      }
      class="flex-row gap-3 rounded-(--radius) border border-border bg-card p-3 transition-opacity active:opacity-75"
    >
      <View class="h-[92px] w-[68px] overflow-hidden rounded-(--radius-sm) bg-secondary">
        <If
          when={props.coverUrl}
          else={
            <View class="flex-1 items-center justify-center">
              <Text class="text-xs text-subtle">无封面</Text>
            </View>
          }
        >
          {(url) => (
            <Image
              src={url()}
              class="h-[92px] w-[68px] rounded-(--radius-sm)"
              style={{ objectFit: "cover" }}
            />
          )}
        </If>
      </View>

      <View class="min-w-0 flex-1 gap-1.5">
        <View class="flex-row items-start justify-between gap-2">
          <Text class="flex-1 line-clamp-2 text-base font-bold leading-5 text-card-foreground">
            {props.title}
          </Text>
          <If when={(props.badges?.length ?? 0) > 0}>
            <View class="items-end gap-1">
              <Each of={props.badges ?? []} key={(b) => `${b.tone ?? "default"}-${b.text}`}>
                {(badge) => (
                  <View
                    class={
                      badge().tone === "recent"
                        ? "rounded-(--radius-sm) bg-success-muted px-2 py-0.5"
                        : "rounded-(--radius-sm) bg-primary-muted px-2 py-0.5"
                    }
                  >
                    <Text
                      class={
                        badge().tone === "recent"
                          ? "line-clamp-1 text-xs font-bold text-success"
                          : "line-clamp-1 text-xs font-bold text-primary"
                      }
                    >
                      {badge().text}
                    </Text>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </View>

        <If when={props.subtitle && props.subtitle !== props.title}>
          <Text class="line-clamp-1 text-xs text-muted-foreground">
            {props.subtitle ?? ""}
          </Text>
        </If>

        <If when={props.progress}>
          {(progress) => (
            <Text class="line-clamp-1 text-xs font-semibold text-warning">
              {progress()}
            </Text>
          )}
        </If>

        <If when={(props.meta?.length ?? 0) > 0}>
          <View class="mt-auto flex-row flex-wrap gap-1.5 pt-1">
            <Each of={(props.meta ?? []).slice(0, 3)} key={(m) => m}>
              {(chip) => (
                <View class="rounded-(--radius-sm) bg-muted px-2 py-0.5">
                  <Text class="line-clamp-1 text-xs text-muted-foreground">
                    {chip()}
                  </Text>
                </View>
              )}
            </Each>
          </View>
        </If>
      </View>
    </View>
  );
}
