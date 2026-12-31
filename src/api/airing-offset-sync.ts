import { createHash, randomUUID } from "crypto";
import { SecureStore } from "bangumini-native";
import {
  readAiringOffsetAccountState,
  setAiringOffsetAccount,
  subscribeAiringOffsetState,
  updateAiringOffsetAccountState,
} from "./airing-offset";
import { createAiringOffsetSyncManager } from "./airing-offset-sync-manager";
import { createOffsetSyncConfigStore } from "./offset-sync-config-store";
import {
  createOffsetSyncStorage,
  OffsetSyncPreconditionError,
  OffsetSyncStorageError,
} from "./offset-sync-storage";
import { ensureCacheReady } from "../store/cache";

const configs = createOffsetSyncConfigStore({
  async getItem(key) {
    await ensureCacheReady();
    return SecureStore.getItem(key);
  },
  async setItem(key, value) {
    await ensureCacheReady();
    return SecureStore.setItem(key, value);
  },
  async deleteItem(key) {
    await ensureCacheReady();
    return SecureStore.deleteItem(key);
  },
  async hash(value) {
    return createHash("sha256").update(value).digest("hex");
  },
  randomId: () => randomUUID(),
});

export const airingOffsetSync = createAiringOffsetSyncManager({
  setAccount: setAiringOffsetAccount,
  readLocal: readAiringOffsetAccountState,
  updateLocal: updateAiringOffsetAccountState,
  subscribeLocal: subscribeAiringOffsetState,
  configs,
  createStorage: createOffsetSyncStorage,
  isPreconditionError: (error) => error instanceof OffsetSyncPreconditionError,
  formatStorageError: (error) => {
    if (error instanceof OffsetSyncPreconditionError) return "远端文件已变化，请重试同步";
    if (error instanceof OffsetSyncStorageError) return error.message;
    return error instanceof Error ? error.message : "远端存储请求失败，请检查配置或网络后重试";
  },
  newRevision: () => randomUUID(),
});
