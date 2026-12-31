import { Image, Overlay, Scroll, Text, View, windowSize, type ScrollRef } from "nsh";
import { Button } from "nsh/base";
import { Haptics } from "nsh/mobile";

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
                  } else if (currentZoom > 1.05 && scrollRef) {
                    currentZoom = 1;
                    scrollRef.zoomTo({ scale: 1, animated: true });
                  } else {
                    props.onClose();
                  }
                }}
                onLongPress={() => {
                  if (props.onSave) {
                    Haptics.impact("light");
                    props.onSave(imageUrl());
                  }
                }}
                class="items-center justify-center"
              >
                <Image
                  src={imageUrl()}
                  style={{
                    width: windowSize().width,
                    height: windowSize().height * 0.8,
                    objectFit: "contain",
                  }}
                />
              </View>
            </Scroll>

            <View class="absolute top-0 right-0 px-4 pt-[calc(env(safe-area-inset-top)+12px)]">
              <Button
                testID="image-viewer-close"
                accessibilityLabel="关闭"
                onPress={props.onClose}
                class="h-9 w-9 items-center justify-center rounded-full border border-border bg-card active:opacity-75"
              >
                <Text class="text-sm font-bold text-foreground">✕</Text>
              </Button>
            </View>
          </View>
        </Overlay>
      )}
    </If>
  );
}
