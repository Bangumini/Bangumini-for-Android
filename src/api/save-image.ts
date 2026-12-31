import { Buffer } from "buffer";
import { MediaGallery } from "bangumini-native";

export function canSaveToGallery(): boolean {
  return MediaGallery.available();
}

/**
 * Downloads an image URL via NSH's native `fetch` and writes it to Android MediaStore
 * (`Pictures/Bangumini`) via our Rust JNI -> BanguminiAndroidBridge.jar bridge.
 */
export async function saveImageUrlToGallery(
  url: string,
  albumName = "Bangumini",
): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`下载图片失败 (HTTP ${res.status})`);
  }

  const contentType = res.headers.get("content-type") || "image/jpeg";
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength === 0) {
    throw new Error("图片数据为空");
  }

  const base64 = Buffer.from(bytes).toString("base64");
  return MediaGallery.saveImageBase64(base64, contentType, albumName);
}
