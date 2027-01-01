import type { JSX } from "nsh";
import { Carousel, CarouselContent, CarouselItem } from "nsh/base";

export interface SwipePagerProps<T extends string | number> {
  /** 0-based active page index */
  index: number;
  /** Ordered page keys, one full-width slide per entry */
  pages: readonly T[];
  onChange: (index: number) => void;
  accessibilityLabel?: string;
  testID?: string;
  children: (page: () => T, index: () => number) => JSX.Element;
}

/**
 * 原生横向滑页容器：基于 NSH Carousel（底层为平台原生横向滚动视图），
 * 逐帧跟手滑动并按页吸附，自动处理与内部纵向 List 的嵌套滚动冲突。
 */
export function SwipePager<T extends string | number>(props: SwipePagerProps<T>) {
  return (
    <Carousel
      index={props.index}
      onChange={({ index }) => {
        if (index !== props.index && index >= 0 && index < props.pages.length) {
          props.onChange(index);
        }
      }}
      accessibilityLabel={props.accessibilityLabel}
      testID={props.testID}
      class="flex-1"
    >
      <CarouselContent class="flex-1 w-full">
        <Each of={props.pages} key={(p) => String(p)}>
          {(pageKey, pageIndex) => (
            <CarouselItem class="h-full w-full">
              {props.children(pageKey, pageIndex)}
            </CarouselItem>
          )}
        </Each>
      </CarouselContent>
    </Carousel>
  );
}
