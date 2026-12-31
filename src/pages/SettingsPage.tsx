import {
  appInfo,
  Clipboard,
  colorScheme,
  fpsEnabled,
  openUrl,
  platform,
  Scroll,
  setColorScheme,
  setFpsEnabled,
  signal,
  Text,
  View,
} from "nsh";
import { AlertDialog, Button, Input } from "nsh/base";
import { Haptics } from "nsh/mobile";
import {
  checkForUpdate,
  downloadUpdate,
  installAndRestart,
  type AppUpdate,
} from "nsh/updater";
import { MediaGallery, OffsetSyncSigner, SecureStore } from "bangumini-native";
import {
  isCrossSeasonCountEnabled,
  setCrossSeasonCountEnabled,
} from "../api/cross-season-count";
import {
  setCopySubjectTitleWithSeason,
  shouldCopySubjectTitleWithSeason,
} from "../api/subject-title-copy";
import {
  authBusy,
  authLoggedIn,
  authUser,
  loginWithAccessToken,
  logout,
  startOAuthLogin,
} from "../store/auth";
import {
  cleanupExpiredCache,
  clearAllCache,
  ensureCacheReady,
  getCacheStats,
  runSqliteBenchmark,
  type SqliteCacheStats,
} from "../store/cache";
import { resetCollectionsState } from "../store/collections";
import { AiringOffsetSyncPanel } from "../ui/AiringOffsetSyncPanel";
import { ToggleSwitch } from "../ui/ToggleSwitch";

type UpdateUiState =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "downloaded"
  | "error";

export function SettingsPage() {
  const tokenDraft = signal("");
  const copyWithSeason = signal(true);
  const crossSeasonCount = signal(false);
  const stats = signal<SqliteCacheStats | null>(null);
  const diagLog = signal<string>("Rust SQLite + Android Keystore + SigV4 就绪");

  const updateState = signal<UpdateUiState>("idle");
  const updateInfo = signal<AppUpdate | null>(null);
  const updateProgress = signal(0);
  const updateError = signal<string | null>(null);

  const info = appInfo();

  void shouldCopySubjectTitleWithSeason().then((v) => copyWithSeason.set(v));
  void isCrossSeasonCountEnabled().then((v) => crossSeasonCount.set(v));

  async function refreshStats() {
    try {
      stats.set(await getCacheStats());
    } catch {
      // ignore
    }
  }
  void refreshStats();

  async function saveToken() {
    if (!tokenDraft().trim()) return;
    const ok = await loginWithAccessToken(tokenDraft());
    if (ok) {
      Haptics.notification("success");
      tokenDraft.set("");
      await AlertDialog.show({
        title: "已更新",
        description: "Access Token 已加密保存",
        actions: [{ id: "ok", label: "好的", role: "default" }],
      });
    }
  }

  async function handleSignOut() {
    Haptics.selection();
    resetCollectionsState();
    await logout();
  }

  async function handleCleanupExpired() {
    const deleted = await cleanupExpiredCache();
    await refreshStats();
    Haptics.notification("success");
    diagLog.set(`已清理 ${deleted} 条过期 SQLite 缓存`);
  }

  async function handleClearAllCache() {
    const deleted = await clearAllCache();
    await refreshStats();
    Haptics.notification("success");
    diagLog.set(`已清空 SQLite 缓存（共删除 ${deleted} 条）`);
  }

  async function handleCheckUpdate() {
    updateState.set("checking");
    updateError.set(null);
    try {
      const found = await checkForUpdate();
      if (found) {
        updateInfo.set(found);
        updateState.set("available");
      } else {
        updateInfo.set(null);
        updateState.set("up-to-date");
      }
    } catch (err) {
      updateError.set(err instanceof Error ? err.message : "检查更新失败");
      updateState.set("error");
    }
  }

  async function handleDownloadUpdate() {
    const target = updateInfo();
    if (!target) return;
    if (!target.canInstall) {
      await openUrl(target.url);
      return;
    }
    updateState.set("downloading");
    updateProgress.set(0);
    try {
      await downloadUpdate(({ received, total }) => {
        if (total && total > 0) {
          updateProgress.set(Math.min(100, Math.round((received / total) * 100)));
        }
      });
      updateProgress.set(100);
      updateState.set("downloaded");
      Haptics.notification("success");
    } catch (err) {
      updateError.set(err instanceof Error ? err.message : "下载更新失败");
      updateState.set("error");
    }
  }

  async function handleInstallUpdate() {
    try {
      await installAndRestart();
    } catch (err) {
      updateError.set(err instanceof Error ? err.message : "启动安装失败");
      updateState.set("error");
    }
  }

  async function handleSqliteBench() {
    const elapsedMs = await runSqliteBenchmark(500);
    await refreshStats();
    Haptics.notification("success");
    diagLog.set(`Rust SQLite 500 行事务写入+读取+清理耗时：${elapsedMs.toFixed(2)} ms`);
  }

  async function handleSecureStoreSelfTest() {
    await ensureCacheReady();
    const key = "__settings_secure_probe";
    const value = `secret-${Date.now()}`;
    await SecureStore.setItem(key, value);
    const readBack = await SecureStore.getItem(key);
    await SecureStore.deleteItem(key);
    const after = await SecureStore.getItem(key);
    if (readBack !== value || after !== null) {
      diagLog.set("SecureStore 校验失败");
      return;
    }
    Haptics.notification("success");
    diagLog.set(`SecureStore (${SecureStore.backend()}) 加密读写+删除校验通过`);
  }

  function handleSigV4SelfTest() {
    const signed = JSON.parse(
      OffsetSyncSigner.signS3Request(
        JSON.stringify({
          method: "PUT",
          endpoint: "https://r2.example.com",
          region: "auto",
          bucket: "bangumini",
          key: "offsets/demo.json",
          forcePathStyle: true,
          accessKeyId: "AKIA_DEMO",
          secretAccessKey: "SECRET_DEMO",
          body: "{\"version\":1}",
          contentType: "application/json; charset=utf-8",
          ifNoneMatch: "*",
        }),
      ),
    ) as { url: string; headers: Record<string, string> };
    const authHeader = signed.headers.authorization ?? "";
    const ok = authHeader.startsWith("AWS4-HMAC-SHA256 ") && OffsetSyncSigner.validateStrongEtag("\"v1\"");
    Haptics.notification(ok ? "success" : "error");
    diagLog.set(
      ok
        ? `Rust S3 SigV4 签名成功：${signed.url} (${authHeader.slice(0, 38)}…)`
        : "Rust S3 SigV4 签名失败",
    );
  }

  async function handleClipboardSelfTest() {
    const sample = `Bangumini-NSH (${platform.os})`;
    await Clipboard.writeText(sample);
    const readBack = await Clipboard.readText();
    Haptics.notification("success");
    diagLog.set(`Clipboard 读写成功：${readBack ?? ""}`);
  }

  return (
    <Scroll
      testID="settings-scroll"
      class="flex-1 bg-background"
      contentClass="gap-4 p-4 pb-24"
    >
      <View class="gap-3 rounded-(--radius-lg) border border-border bg-card p-4">
        <Text class="text-base font-extrabold text-card-foreground">账号</Text>
        <View class="flex-row items-center justify-between gap-2">
          <View class="min-w-0 flex-1 gap-0.5">
            <Text class="text-sm font-bold text-foreground">
              {authLoggedIn() ? authUser()?.nickname || authUser()?.username || "已登录" : "未登录"}
            </Text>
            <Text class="text-xs text-muted-foreground">
              {authLoggedIn() ? `@${authUser()?.username ?? ""}` : "登录后同步收藏与观看进度"}
            </Text>
          </View>
          <If when={!authLoggedIn()}>
            <Button
              testID="settings-oauth-btn"
              onPress={() => void startOAuthLogin()}
              class="rounded-(--radius-sm) bg-primary px-3 py-1.5 active:bg-primary/85"
            >
              <Text class="text-xs font-bold text-primary-foreground">OAuth 登录</Text>
            </Button>
          </If>
        </View>

        <Input
          testID="settings-token-input"
          value={tokenDraft()}
          onChange={({ value }) => tokenDraft.set(value)}
          onSubmit={() => void saveToken()}
          placeholder="更新 Personal Access Token"
          masked
          class="rounded-(--radius-sm) border border-input bg-secondary px-3 py-2 text-sm text-foreground placeholder:text-subtle"
        />
        <Button
          testID="settings-token-save"
          disabled={!tokenDraft().trim() || authBusy()}
          onPress={() => void saveToken()}
          class="items-center rounded-(--radius-sm) bg-primary py-2.5 active:bg-primary/85 disabled:opacity-40"
        >
          <Text class="text-sm font-bold text-primary-foreground">
            {authBusy() ? "保存中…" : "保存 Token"}
          </Text>
        </Button>
      </View>

      <View class="gap-3 rounded-(--radius-lg) border border-border bg-card p-4">
        <Text class="text-base font-extrabold text-card-foreground">偏好</Text>

        <View class="flex-row items-center justify-between gap-3">
          <View class="min-w-0 flex-1 gap-0.5">
            <Text class="text-sm font-bold text-foreground">复制条目名保留季名</Text>
            <Text class="text-xs text-muted-foreground">
              关闭后会尝试去掉第 2 季、Season 2 等后缀
            </Text>
          </View>
          <ToggleSwitch
            testID="pref-copy-season"
            checked={copyWithSeason()}
            accessibilityLabel="复制条目名保留季名"
            onChange={(v) => {
              copyWithSeason.set(v);
              void setCopySubjectTitleWithSeason(v);
            }}
          />
        </View>

        <View class="flex-row items-center justify-between gap-3">
          <View class="min-w-0 flex-1 gap-0.5">
            <Text class="text-sm font-bold text-foreground">跨季连续计数</Text>
            <Text class="text-xs text-muted-foreground">
              开启后条目详情页按整个系列连续显示集数（如第二季第 1 集显示第 13 集）
            </Text>
          </View>
          <ToggleSwitch
            testID="pref-cross-season"
            checked={crossSeasonCount()}
            accessibilityLabel="跨季连续计数"
            onChange={(v) => {
              crossSeasonCount.set(v);
              void setCrossSeasonCountEnabled(v);
            }}
          />
        </View>

        <View class="flex-row items-center justify-between gap-3">
          <View class="min-w-0 flex-1 gap-0.5">
            <Text class="text-sm font-bold text-foreground">深色主题</Text>
            <Text class="text-xs text-muted-foreground">当前外观：{colorScheme()}</Text>
          </View>
          <ToggleSwitch
            testID="pref-dark-mode"
            checked={colorScheme() === "dark"}
            accessibilityLabel="深色主题"
            onChange={(checked) => setColorScheme(checked ? "dark" : "light")}
          />
        </View>
      </View>

      <AiringOffsetSyncPanel />

      <View class="gap-3 rounded-(--radius-lg) border border-border bg-card p-4">
        <Text class="text-base font-extrabold text-card-foreground">缓存与原生引擎</Text>
        <View class="gap-1">
          <Text class="text-xs text-muted-foreground">
            引擎：{stats()?.backend ?? "初始化中…"} · SQLite {stats()?.sqlite_version ?? "—"}
          </Text>
          <Text class="text-xs text-muted-foreground">
            安全存储：{SecureStore.backend()} · 相册保存：{MediaGallery.available() ? "Android MediaStore 就绪" : "仅 Android"}
          </Text>
          <Text class="text-xs text-muted-foreground">
            KV：{stats()?.kv_count ?? 0} · 收藏：{stats()?.collection_count ?? 0} · 队列：{stats()?.task_count ?? 0} · 体积：
            {stats() ? `${(stats()!.db_bytes / 1024).toFixed(1)} KB` : "—"}
          </Text>
        </View>

        <View class="rounded-(--radius-sm) bg-secondary px-3 py-2">
          <Text testID="settings-diag-log" class="text-xs text-primary">
            {diagLog()}
          </Text>
        </View>

        <View class="flex-row flex-wrap gap-2">
          <Button
            testID="settings-clean-expired"
            onPress={() => void handleCleanupExpired()}
            class="rounded-(--radius-sm) border border-primary bg-primary-muted px-3 py-1.5 active:opacity-75"
          >
            <Text class="text-xs font-bold text-primary">清理过期缓存</Text>
          </Button>
          <Button
            testID="settings-clear-all"
            onPress={() => void handleClearAllCache()}
            class="rounded-(--radius-sm) border border-border bg-secondary px-3 py-1.5 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-destructive">清空全部缓存</Text>
          </Button>
          <Button
            testID="lab-btn-sqlite-bench"
            onPress={() => void handleSqliteBench()}
            class="rounded-(--radius-sm) border border-border bg-secondary px-3 py-1.5 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-foreground">SQLite 500 行压测</Text>
          </Button>
          <Button
            testID="lab-btn-secure-store"
            onPress={() => void handleSecureStoreSelfTest()}
            class="rounded-(--radius-sm) border border-border bg-secondary px-3 py-1.5 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-foreground">SecureStore 校验</Text>
          </Button>
          <Button
            testID="lab-btn-sigv4"
            onPress={handleSigV4SelfTest}
            class="rounded-(--radius-sm) border border-border bg-secondary px-3 py-1.5 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-foreground">SigV4 自检</Text>
          </Button>
          <Button
            testID="lab-btn-clipboard"
            onPress={() => void handleClipboardSelfTest()}
            class="rounded-(--radius-sm) border border-border bg-secondary px-3 py-1.5 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-foreground">剪贴板自检</Text>
          </Button>
          <Button
            testID="settings-fps-toggle"
            onPress={() => setFpsEnabled(!fpsEnabled())}
            class="rounded-(--radius-sm) border border-border bg-secondary px-3 py-1.5 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-foreground">
              {fpsEnabled() ? "关闭 FPS" : "开启 FPS"}
            </Text>
          </Button>
        </View>
      </View>

      <View class="gap-3 rounded-(--radius-lg) border border-border bg-card p-4">
        <Text class="text-base font-extrabold text-card-foreground">版本更新与关于</Text>
        <Text class="text-xs text-muted-foreground">
          {info.name || "Bangumini"} v{info.version || "1.0.12"} · 平台：{platform.os}
        </Text>

        <If when={updateState() === "available" ? updateInfo() : null}>
          {(upd) => (
            <View class="gap-2">
              <Text class="text-xs font-bold text-primary">发现新版本 v{upd().version}</Text>
              <Button
                onPress={() => void handleDownloadUpdate()}
                class="items-center rounded-(--radius-sm) bg-primary py-2 active:bg-primary/85"
              >
                <Text class="text-sm font-bold text-primary-foreground">
                  {upd().canInstall ? "下载更新" : "前往发布页"}
                </Text>
              </Button>
            </View>
          )}
        </If>

        <If when={updateState() === "downloading"}>
          <Text class="text-xs text-primary">正在下载更新 {updateProgress()}%…</Text>
        </If>

        <If when={updateState() === "downloaded"}>
          <Button
            onPress={() => void handleInstallUpdate()}
            class="items-center rounded-(--radius-sm) bg-primary py-2 active:bg-primary/85"
          >
            <Text class="text-sm font-bold text-primary-foreground">安装新版本</Text>
          </Button>
        </If>

        <If when={updateState() === "up-to-date"}>
          <Text class="text-xs text-success">已是最新版本</Text>
        </If>

        <If when={updateState() === "error" ? updateError() : null}>
          {(msg) => <Text class="text-xs text-destructive">{msg()}</Text>}
        </If>

        <View class="flex-row gap-2">
          <Button
            testID="settings-check-update"
            disabled={updateState() === "checking"}
            onPress={() => void handleCheckUpdate()}
            class="flex-1 items-center rounded-(--radius-sm) border border-primary bg-primary-muted py-2 active:opacity-75 disabled:opacity-50"
          >
            <Text class="text-xs font-bold text-primary">
              {updateState() === "checking" ? "检查中…" : "检查更新"}
            </Text>
          </Button>
          <Button
            testID="settings-open-repo"
            onPress={() => void openUrl("https://github.com/Bangumini/Bangumini-for-Android")}
            class="flex-1 items-center rounded-(--radius-sm) border border-border bg-secondary py-2 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-foreground">项目主页</Text>
          </Button>
        </View>
      </View>

      <If when={authLoggedIn()}>
        <Button
          testID="settings-logout-btn"
          onPress={() => void handleSignOut()}
          class="items-center rounded-(--radius) border border-destructive bg-card py-3 active:opacity-75"
        >
          <Text class="text-sm font-bold text-destructive">退出登录</Text>
        </Button>
      </If>
    </Scroll>
  );
}
