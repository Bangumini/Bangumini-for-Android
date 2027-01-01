import { Canvas, colorScheme, token, View, type InputRef } from "nsh";
import { Button, Input } from "nsh/base";
import { Haptics } from "nsh/mobile";

function SearchGlyph(props: { size?: number; color?: string }) {
  const size = props.size ?? 20;
  return (
    <Canvas
      style={{ width: size, height: size }}
      draw={(ctx) => {
        void colorScheme();
        const s = size / 24;
        ctx.strokeStyle = props.color ?? token("foreground");
        ctx.lineWidth = 2.2 * s;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.arc(10.5 * s, 10.5 * s, 6.5 * s, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(15.5 * s, 15.5 * s);
        ctx.lineTo(20.5 * s, 20.5 * s);
        ctx.stroke();
      }}
    />
  );
}

function CloseGlyph(props: { size?: number; color?: string }) {
  const size = props.size ?? 16;
  return (
    <Canvas
      style={{ width: size, height: size }}
      draw={(ctx) => {
        void colorScheme();
        const s = size / 24;
        ctx.strokeStyle = props.color ?? token("subtle");
        ctx.lineWidth = 2.4 * s;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(6 * s, 6 * s);
        ctx.lineTo(18 * s, 18 * s);
        ctx.moveTo(18 * s, 6 * s);
        ctx.lineTo(6 * s, 18 * s);
        ctx.stroke();
      }}
    />
  );
}

export interface HeaderSearchProps {
  value: string;
  onChange: (value: string) => void;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  placeholder?: string;
  testIDPrefix: string;
}

/**
 * 顶栏右侧可展开搜索控件：默认收起为搜索图标，点击后展开输入框并自动聚焦。
 */
export function HeaderSearch(props: HeaderSearchProps) {
  let inputRef: InputRef | null = null;
  const isOpen = () => props.expanded || props.value.length > 0;

  function openSearch() {
    Haptics.selection();
    props.onExpandedChange(true);
    queueMicrotask(() => {
      inputRef?.focus();
    });
  }

  function handleClearOrClose() {
    Haptics.selection();
    if (props.value.length > 0) {
      props.onChange("");
      queueMicrotask(() => {
        inputRef?.focus();
      });
    } else {
      inputRef?.blur();
      props.onExpandedChange(false);
    }
  }

  return (
    <View class="flex-row items-center justify-end">
      <If
        when={isOpen()}
        else={
          <Button
            testID={`${props.testIDPrefix}-toggle`}
            accessibilityLabel={`打开${props.placeholder ?? "搜索"}`}
            hitSlop={8}
            onPress={openSearch}
            class="h-9 w-9 items-center justify-center rounded-full active:bg-secondary"
          >
            <SearchGlyph size={20} />
          </Button>
        }
      >
        <View class="h-9 w-[224px] flex-row items-center gap-1.5 rounded-(--radius) border border-input bg-card px-2.5">
          <SearchGlyph size={16} color={token("subtle")} />
          <Input
            ref={(el) => {
              inputRef = el;
            }}
            testID={`${props.testIDPrefix}-input`}
            value={props.value}
            onChange={({ value }) => props.onChange(value)}
            onBlur={() => {
              if (!props.value.trim()) {
                props.onExpandedChange(false);
              }
            }}
            placeholder={props.placeholder ?? "搜索"}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            class="min-w-0 flex-1 bg-transparent py-1 text-sm text-foreground placeholder:text-subtle"
          />
          <Button
            testID={`${props.testIDPrefix}-clear`}
            accessibilityLabel={props.value.length > 0 ? "清空搜索" : "收起搜索"}
            hitSlop={6}
            onPress={handleClearOrClose}
            class="h-6 w-6 items-center justify-center rounded-full active:bg-secondary"
          >
            <CloseGlyph size={14} color={token("subtle")} />
          </Button>
        </View>
      </If>
    </View>
  );
}
