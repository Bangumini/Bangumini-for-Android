import { cleanup, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import { Haptics } from "nsh/mobile";
import { formatAiringOffsetDays } from "../../shared/airing-offset";
import type { OffsetSyncConfig } from "../../shared/offset-sync-config";
import { airingOffsetSync } from "../api/airing-offset-sync";
import type { OffsetSyncStatus } from "../api/airing-offset-sync-types";
import { ToggleSwitch } from "./ToggleSwitch";

export function AiringOffsetSyncPanel() {
  const statusSignal = signal<OffsetSyncStatus>(airingOffsetSync.getSnapshot());
  const unsubscribe = airingOffsetSync.subscribe(() => {
    statusSignal.set(airingOffsetSync.getSnapshot());
  });
  cleanup(() => unsubscribe());

  const provider = signal<OffsetSyncConfig["provider"]>("webdav");
  const url = signal("");
  const username = signal("");
  const password = signal("");
  const endpoint = signal("");
  const region = signal("auto");
  const bucket = signal("");
  const accessKeyId = signal("");
  const secretAccessKey = signal("");
  const prefix = signal("bangumini");
  const forcePathStyle = signal(true);
  const autoSync = signal(true);
  const busy = signal(false);
  const notice = signal<string | null>(null);
  const formLoaded = signal(false);

  async function loadExistingConfig() {
    if (formLoaded()) return;
    formLoaded.set(true);
    try {
      const existing = await airingOffsetSync.getConfig();
      if (!existing) return;
      provider.set(existing.provider);
      prefix.set(existing.prefix);
      autoSync.set(existing.autoSync);
      if (existing.provider === "webdav") {
        url.set(existing.url);
        username.set(existing.username);
        password.set(existing.password);
      } else {
        endpoint.set(existing.endpoint);
        region.set(existing.region);
        bucket.set(existing.bucket);
        accessKeyId.set(existing.accessKeyId);
        secretAccessKey.set(existing.secretAccessKey);
        forcePathStyle.set(existing.forcePathStyle);
      }
    } catch {
      // ignore initial form load error
    }
  }

  function buildConfig(): OffsetSyncConfig {
    if (provider() === "webdav") {
      return {
        provider: "webdav",
        url: url().trim(),
        username: username().trim(),
        password: password(),
        prefix: prefix().trim() || "bangumini",
        autoSync: autoSync(),
      };
    }
    return {
      provider: "s3",
      endpoint: endpoint().trim(),
      region: region().trim() || "auto",
      bucket: bucket().trim(),
      accessKeyId: accessKeyId().trim(),
      secretAccessKey: secretAccessKey(),
      prefix: prefix().trim() || "bangumini",
      forcePathStyle: forcePathStyle(),
      autoSync: autoSync(),
    };
  }

  async function runAction(label: string, fn: () => Promise<void>) {
    busy.set(true);
    notice.set(null);
    try {
      await fn();
      Haptics.notification("success");
      notice.set(`${label}成功`);
    } catch (err) {
      Haptics.notification("error");
      notice.set(err instanceof Error ? err.message : `${label}失败`);
    } finally {
      busy.set(false);
    }
  }

  return (
    <View class="gap-3 rounded-(--radius-lg) border border-border bg-card p-4">
      <View class="flex-row items-center justify-between gap-2">
        <View class="min-w-0 flex-1 gap-0.5">
          <Text class="text-base font-extrabold text-card-foreground">放送偏置云同步</Text>
          <Text class="text-xs text-muted-foreground">
            Rust AWS SigV4 / WebDAV 引擎，配置加密存于 Keystore
          </Text>
        </View>
        <ToggleSwitch
          testID="sync-enabled-switch"
          checked={statusSignal().enabled}
          disabled={!statusSignal().account || busy()}
          accessibilityLabel="开启放送偏置云同步"
          onChange={(checked) => {
            void runAction(checked ? "开启同步" : "关闭同步", async () => {
              await airingOffsetSync.setEnabled(checked);
              if (checked) await loadExistingConfig();
            });
          }}
        />
      </View>

      <If when={!statusSignal().account}>
        <Text class="text-xs text-subtle">登录 Bangumi 账号后可配置多设备偏置同步。</Text>
      </If>

      <If when={Boolean(statusSignal().account && statusSignal().enabled)}>
        <View class="gap-3 pt-1">
          <View class="flex-row gap-2">
            <Button
              testID="sync-provider-webdav"
              selected={provider() === "webdav"}
              onPress={() => provider.set("webdav")}
              class="flex-1 items-center rounded-(--radius-sm) border border-border bg-secondary py-1.5 selected:border-primary selected:bg-primary-muted"
            >
              <Text
                class={
                  provider() === "webdav"
                    ? "text-xs font-bold text-primary"
                    : "text-xs font-medium text-muted-foreground"
                }
              >
                WebDAV
              </Text>
            </Button>
            <Button
              testID="sync-provider-s3"
              selected={provider() === "s3"}
              onPress={() => provider.set("s3")}
              class="flex-1 items-center rounded-(--radius-sm) border border-border bg-secondary py-1.5 selected:border-primary selected:bg-primary-muted"
            >
              <Text
                class={
                  provider() === "s3"
                    ? "text-xs font-bold text-primary"
                    : "text-xs font-medium text-muted-foreground"
                }
              >
                S3 / R2
              </Text>
            </Button>
          </View>

          <If
            when={provider() === "webdav"}
            else={
              <View class="gap-2">
                <Input
                  value={endpoint()}
                  onChange={({ value }) => endpoint.set(value)}
                  placeholder="S3 Endpoint (https://...)"
                  class="rounded-(--radius-sm) border border-input bg-secondary px-3 py-2 text-xs text-foreground placeholder:text-subtle"
                />
                <View class="flex-row gap-2">
                  <Input
                    value={region()}
                    onChange={({ value }) => region.set(value)}
                    placeholder="Region (auto)"
                    class="flex-1 rounded-(--radius-sm) border border-input bg-secondary px-3 py-2 text-xs text-foreground placeholder:text-subtle"
                  />
                  <Input
                    value={bucket()}
                    onChange={({ value }) => bucket.set(value)}
                    placeholder="Bucket"
                    class="flex-1 rounded-(--radius-sm) border border-input bg-secondary px-3 py-2 text-xs text-foreground placeholder:text-subtle"
                  />
                </View>
                <Input
                  value={accessKeyId()}
                  onChange={({ value }) => accessKeyId.set(value)}
                  placeholder="Access Key ID"
                  class="rounded-(--radius-sm) border border-input bg-secondary px-3 py-2 text-xs text-foreground placeholder:text-subtle"
                />
                <Input
                  value={secretAccessKey()}
                  onChange={({ value }) => secretAccessKey.set(value)}
                  placeholder="Secret Access Key"
                  masked
                  class="rounded-(--radius-sm) border border-input bg-secondary px-3 py-2 text-xs text-foreground placeholder:text-subtle"
                />
                <View class="flex-row items-center justify-between py-1">
                  <Text class="text-xs text-muted-foreground">Path-Style URL（R2 / MinIO 推荐开启）</Text>
                  <ToggleSwitch
                    checked={forcePathStyle()}
                    onChange={(v) => forcePathStyle.set(v)}
                    accessibilityLabel="Path-Style URL"
                  />
                </View>
              </View>
            }
          >
            <View class="gap-2">
              <Input
                value={url()}
                onChange={({ value }) => url.set(value)}
                placeholder="WebDAV 地址 (https://...)"
                class="rounded-(--radius-sm) border border-input bg-secondary px-3 py-2 text-xs text-foreground placeholder:text-subtle"
              />
              <Input
                value={username()}
                onChange={({ value }) => username.set(value)}
                placeholder="WebDAV 用户名"
                class="rounded-(--radius-sm) border border-input bg-secondary px-3 py-2 text-xs text-foreground placeholder:text-subtle"
              />
              <Input
                value={password()}
                onChange={({ value }) => password.set(value)}
                placeholder="WebDAV 密码"
                masked
                class="rounded-(--radius-sm) border border-input bg-secondary px-3 py-2 text-xs text-foreground placeholder:text-subtle"
              />
            </View>
          </If>

          <Input
            value={prefix()}
            onChange={({ value }) => prefix.set(value)}
            placeholder="远端目录前缀（默认 bangumini）"
            class="rounded-(--radius-sm) border border-input bg-secondary px-3 py-2 text-xs text-foreground placeholder:text-subtle"
          />

          <View class="flex-row items-center justify-between">
            <Text class="text-xs text-muted-foreground">修改偏置后自动同步</Text>
            <ToggleSwitch
              checked={autoSync()}
              onChange={(v) => autoSync.set(v)}
              accessibilityLabel="自动同步"
            />
          </View>

          <View class="flex-row flex-wrap gap-2">
            <Button
              disabled={busy()}
              onPress={() =>
                void runAction("连接测试", async () => {
                  await airingOffsetSync.testConnection(buildConfig());
                })
              }
              class="rounded-(--radius-sm) border border-border bg-secondary px-3 py-1.5 active:opacity-75 disabled:opacity-40"
            >
              <Text class="text-xs font-semibold text-foreground">测试连接</Text>
            </Button>
            <Button
              disabled={busy()}
              onPress={() =>
                void runAction("保存配置", () => airingOffsetSync.saveConfig(buildConfig()))
              }
              class="rounded-(--radius-sm) bg-primary px-3 py-1.5 active:bg-primary/85 disabled:opacity-40"
            >
              <Text class="text-xs font-bold text-primary-foreground">保存配置</Text>
            </Button>
            <If when={statusSignal().configured}>
              <Button
                disabled={busy() || statusSignal().phase === "syncing"}
                onPress={() => void runAction("同步", () => airingOffsetSync.syncNow())}
                class="rounded-(--radius-sm) border border-primary bg-primary-muted px-3 py-1.5 active:opacity-75 disabled:opacity-40"
              >
                <Text class="text-xs font-bold text-primary">
                  {statusSignal().phase === "syncing" ? "同步中…" : "立即同步"}
                </Text>
              </Button>
              <Button
                disabled={busy()}
                onPress={() => void runAction("断开同步", () => airingOffsetSync.disconnect())}
                class="rounded-(--radius-sm) border border-border bg-secondary px-3 py-1.5 active:opacity-75 disabled:opacity-40"
              >
                <Text class="text-xs font-semibold text-destructive">断开</Text>
              </Button>
            </If>
          </View>

          <If when={statusSignal().conflicts.length > 0}>
            <View class="gap-2 rounded-(--radius-sm) border border-warning bg-secondary p-3">
              <Text class="text-xs font-bold text-warning">
                发现 {statusSignal().conflicts.length} 条同步冲突，请选择保留版本：
              </Text>
              <Each of={statusSignal().conflicts} key={(c) => c.subjectId}>
                {(conflict) => (
                  <View class="gap-1.5 rounded-(--radius-sm) bg-card p-2.5">
                    <Text class="text-xs font-semibold text-foreground">
                      条目 #{conflict().subjectId}：本机 {formatAiringOffsetDays(conflict().local.days)} / 远端{" "}
                      {formatAiringOffsetDays(conflict().remote.days)}
                    </Text>
                    <View class="flex-row gap-2">
                      <Button
                        onPress={() =>
                          void runAction("保留本机", () =>
                            airingOffsetSync.resolveConflict(conflict().subjectId, "local"),
                          )
                        }
                        class="flex-1 items-center rounded-(--radius-sm) border border-border bg-secondary py-1"
                      >
                        <Text class="text-xs text-foreground">保留本机</Text>
                      </Button>
                      <Button
                        onPress={() =>
                          void runAction("采用远端", () =>
                            airingOffsetSync.resolveConflict(conflict().subjectId, "remote"),
                          )
                        }
                        class="flex-1 items-center rounded-(--radius-sm) bg-primary py-1"
                      >
                        <Text class="text-xs font-bold text-primary-foreground">采用远端</Text>
                      </Button>
                    </View>
                  </View>
                )}
              </Each>
            </View>
          </If>

          <If when={notice() || statusSignal().error}>
            <Text class="text-xs text-primary">{notice() ?? statusSignal().error ?? ""}</Text>
          </If>
        </View>
      </If>
    </View>
  );
}
