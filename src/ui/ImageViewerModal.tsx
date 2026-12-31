import { Image, Overlay, Scroll, Text, View, windowSize, type ScrollRef } from "nsh";
import { Button } from "nsh/base";

export function ImageViewerModal(props: {
  visible: boolean;
  url: string | null;
  onClose: () => void;
  onSave?: (url: string) => void;
}) {
  let scrollRef: ScrollRef | null = null;
  let currentZoom = 1;

  function toggleZoom() {
    if (!scrollRef) return;
    currentZoom = currentZoom > 1.1 ? 1 : 2.5;
    scrollRef.zoomTo({ scale: currentZoom, animated: true });
  }

  return (
    <If when={props.visible ? props.url : null}>
      {(imageUrl) => (
        <Overlay
          testID="image-viewer-overlay"
          onCancel={props.onClose}
          class="inset-0 bg-background"
        >
          <View class="flex-1 bg-background">
            <Scroll
              ref={(node) => {
                scrollRef = node;
              }}
              minimumZoomScale={1}
              maximumZoomScale={5}
              onScroll={(e) => {
                currentZoom = e.zoomScale;
              }}
              class="flex-1"
              contentClass="grow items-center justify-center"
            >
              <View
                role="button"
                testID="image-viewer-canvas"
                onPress={(e) => {
                  if (e.clickCount >= 2) {
                    toggleZoom();
                  }
                }}
                class="items-center justify-center"
              >
                <Image
                  src={imageUrl()}
                  style={{
                    width: windowSize().width,
                    height: windowSize().height * 0.78,
                    objectFit: "contain",
                  }}
                />
              </View>
            </Scroll>

            <View class="absolute inset-x-0 top-0 flex-row items-center justify-between px-4 pt-[calc(env(safe-area-inset-top)+12px)] pb-3">
              <If when={props.onSave}>
                <Button
                  testID="image-viewer-save"
                  onPress={() => props.onSave?.(imageUrl())}
                  class="rounded-full border border-border bg-card px-3.5 py-1.5 active:opacity-75"
                >
                  <Text class="text-xs font-bold text-primary">保存到相册</Text>
                </Button>
              </If>
              <View class="flex-row items-center gap-2">
                <Button
                  testID="image-viewer-zoom"
                  onPress={toggleZoom}
                  class="rounded-full border border-border bg-card px-3 py-1.5 active:opacity-75"
                >
                  <Text class="text-xs font-semibold text-foreground">缩放</Text>
                </Button>
                <Button
                  testID="image-viewer-close"
                  onPress={props.onClose}
                  class="rounded-full border border-border bg-card px-3 py-1.5 active:opacity-75"
                >
                  <Text class="text-xs font-bold text-foreground">关闭</Text>
                </Button>
              </View>
            </View>
          </View>
        </Overlay>
      )}
    </If>
  );
}
