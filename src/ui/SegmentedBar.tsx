import { Scroll, Text, View } from "nsh";
import { Button } from "nsh/base";
import { Haptics } from "nsh/mobile";

export interface SegmentOption<T extends number | string> {
  value: T;
  label: string;
}

export function SegmentedBar<T extends number | string>(props: {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  testIDPrefix?: string;
}) {
  return (
    <View class="border-b border-border bg-background py-2">
      <Scroll horizontal scrollbar={false} contentClass="flex-row items-center gap-2 px-4">
        <Each of={props.options} key={(opt) => String(opt.value)}>
          {(opt) => {
            const selected = () => props.value === opt().value;
            return (
              <Button
                selected={selected()}
                testID={props.testIDPrefix ? `${props.testIDPrefix}-${opt().value}` : undefined}
                onPress={() => {
                  Haptics.selection();
                  props.onChange(opt().value);
                }}
                class="rounded-full border border-border bg-card px-3.5 py-1.5 transition-colors selected:border-primary selected:bg-primary-muted active:opacity-80"
              >
                <Text
                  class={
                    selected()
                      ? "text-sm font-bold text-primary"
                      : "text-sm font-medium text-muted-foreground"
                  }
                >
                  {opt().label}
                </Text>
              </Button>
            );
          }}
        </Each>
      </Scroll>
    </View>
  );
}
