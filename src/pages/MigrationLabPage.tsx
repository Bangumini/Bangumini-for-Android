import {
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
  UrlScheme,
  View,
  windowSize,
} from "nsh";
import { AlertDialog, Button } from "nsh/base";
import { Haptics, isAvailable as isMobileAvailable } from "nsh/mobile";
import { MediaGallery, OffsetSyncSigner, SecureStore } from "bangumini-native";
import { authLastCallback, authUser } from "../store/auth";
import {
  clearAllCache,
  ensureCacheReady,
  getCacheStats,
  runSqliteBenchmark,
  type SqliteCacheStats,
} from "../store/cache";

interface ChecklistItem {
  id: string;
  label: string;
  status: string;
  tone: "ready" | "next";
}

const MIGRATION_CHECKLIST: readonly ChecklistItem[] = [
  { id: "shared", label: "复用 shared/api、sortCollections 与 offset-sync-config", status: "已验证", tone: "ready" },
  { id: "ui", label: "原生视图 + 虚拟 List + 语义主题 Token", status: "已验证", tone: "ready" },
  { id: "nav", label: "NavStack + 原生 Material 3 TabBar", status: "已验证", tone: "ready" },
  { id: "sqlite", label: "Rust SQLite 扩展 (ext/bangumini-cache rusqlite)", status: "已验证", tone: "ready" },
  { id: "oauth", label: "Bangumi OAuth 深链回调 (schemes + UrlScheme)", status: "已验证", tone: "ready" },
  { id: "keystore", label: "Android Keystore AES-256-GCM + MediaStore 相册桥接", status: "已验证", tone: "ready" },
  { id: "sync", label: "Rust S3 SigV4 / WebDAV 偏移量同步（零 JS SDK）", status: "已验证", tone: "ready" },
];

export function MigrationLabPage() {
  const stats = signal<SqliteCacheStats | null>(null);
  const lastLog = signal<string>("点击下方按钮实测 Rust SQLite、Keystore 与 SigV4 能力");

  async function refreshStats() {
    try {
      const next = await getCacheStats();
      stats.set(next);
    } catch (err) {
      lastLog.set(`读取 SQLite 状态失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  void refreshStats();

  async function handleBenchmark() {
    try {
      const elapsedMs = await runSqliteBenchmark(500);
      await refreshStats();
      Haptics.notification("success");
      lastLog.set(`Rust SQLite 500 行事务写入+读取+清理耗时：${elapsedMs.toFixed(2)} ms`);
    } catch (err) {
      lastLog.set(`压测失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function handleSecureStoreTest() {
    try {
      await ensureCacheReady();
      const probeKey = "__poc_secure_probe";
      const probeVal = `secret-${Date.now()}`;
      await SecureStore.setItem(probeKey, probeVal);
      const readBack = await SecureStore.getItem(probeKey);
      await SecureStore.deleteItem(probeKey);
      const afterDelete = await SecureStore.getItem(probeKey);
      if (readBack !== probeVal || afterDelete !== null) {
        throw new Error("读写校验不一致");
      }
      Haptics.notification("success");
      lastLog.set(`SecureStore (${SecureStore.backend()}) 加密读写+删除校验通过`);
    } catch (err) {
      Haptics.notification("error");
      lastLog.set(`SecureStore 测试失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function handleSigV4Test() {
    try {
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
      lastLog.set(
        ok
          ? `Rust S3 SigV4 签名成功：${signed.url} (${authHeader.slice(0, 38)}…)`
          : "Rust S3 SigV4 签名校验失败",
      );
    } catch (err) {
      lastLog.set(`SigV4 签名失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function testClipboard() {
    const sample = `Bangumini-NSH PoC (${platform.os})`;
    await Clipboard.writeText(sample);
    const readBack = await Clipboard.readText();
    Haptics.notification("success");
    lastLog.set(`Clipboard 读写成功：${readBack ?? ""}`);
  }

  function testHaptics() {
    Haptics.impact("medium");
    lastLog.set("已触发 Haptics.impact('medium')");
  }

  async function testAlert() {
    const res = await AlertDialog.show({
      title: "原生 AlertDialog 测试",
      description: "这是 NSH 调起的平台原生弹窗，替代自定义 Modal Dialog。",
      actions: [
        { id: "cancel", label: "取消", role: "cancel" },
        { id: "confirm", label: "确认", role: "default" },
      ],
    });
    lastLog.set(`AlertDialog 返回 action = ${res.action ?? "null"}`);
  }

  async function handleClearCache() {
    const removed = await clearAllCache();
    await refreshStats();
    Haptics.notification("success");
    lastLog.set(`已清空 Rust SQLite（共删除 ${removed} 条记录）`);
  }

  function toggleTheme() {
    const next = colorScheme() === "dark" ? "light" : "dark";
    setColorScheme(next);
    Haptics.selection();
    lastLog.set(`已切换主题为 ${next}`);
  }

  function toggleFps() {
    const next = !fpsEnabled();
    setFpsEnabled(next);
    lastLog.set(next ? "已开启帧率监控浮层" : "已关闭帧率监控浮层");
  }

  async function openBangumiHome() {
    await openUrl("https://bgm.tv");
    lastLog.set("已通过 openUrl 拉起外部浏览器");
  }

  return (
    <Scroll
      testID="lab-scroll"
      class="flex-1 bg-background"
      contentClass="gap-4 p-4 pb-24"
    >
      <View class="gap-2 rounded-(--radius-lg) border border-border bg-card p-4">
        <Text class="text-base font-bold text-card-foreground">NSH 运行时 & 原生桥接状态</Text>
        <View class="gap-1">
          <Text class="text-xs text-muted-foreground">
            平台：{platform.os}（移动端原生控件：{isMobileAvailable ? "可用" : "桌面/无头适配"}）
          </Text>
          <Text class="text-xs text-muted-foreground">
            视口：{Math.round(windowSize().width)} × {Math.round(windowSize().height)} pt · 外观：{colorScheme()}
          </Text>
          <Text class="text-xs text-muted-foreground">
            数据库引擎：{stats()?.backend ?? "初始化中…"} · SQLite {stats()?.sqlite_version ?? "—"}
          </Text>
          <Text class="text-xs text-muted-foreground">
            安全存储：{SecureStore.backend()} · 相册写入：{MediaGallery.available() ? "Android MediaStore 就绪" : "仅 Android"}
          </Text>
          <Text class="text-xs text-muted-foreground">
            KV 缓存：{stats()?.kv_count ?? 0} 条 · 收藏缓存：{stats()?.collection_count ?? 0} 条 · 文件大小：
            {stats() ? `${(stats()!.db_bytes / 1024).toFixed(1)} KB` : "—"}
          </Text>
          <Text class="text-xs text-muted-foreground">
            当前账号：{authUser()?.username ? `@${authUser()!.username}` : "未登录"} · UrlScheme：
            {authLastCallback() ?? UrlScheme.url() ?? "bangumini:// (已注册)"}
          </Text>
        </View>
        <View class="mt-1 rounded-(--radius-sm) bg-secondary px-3 py-2">
          <Text testID="lab-status-log" class="text-xs text-primary">
            {lastLog()}
          </Text>
        </View>
      </View>

      <View class="gap-2.5 rounded-(--radius-lg) border border-border bg-card p-4">
        <Text class="text-base font-bold text-card-foreground">原生与 Rust 扩展实测</Text>
        <View class="flex-row flex-wrap gap-2">
          <Button
            testID="lab-btn-sqlite-bench"
            onPress={() => void handleBenchmark()}
            class="rounded-(--radius) bg-primary px-3.5 py-2 active:bg-primary/85"
          >
            <Text class="text-xs font-bold text-primary-foreground">SQLite 500 行压测</Text>
          </Button>
          <Button
            testID="lab-btn-secure-store"
            onPress={() => void handleSecureStoreTest()}
            class="rounded-(--radius) bg-primary px-3.5 py-2 active:bg-primary/85"
          >
            <Text class="text-xs font-bold text-primary-foreground">SecureStore 加密读写</Text>
          </Button>
          <Button
            testID="lab-btn-sigv4"
            onPress={handleSigV4Test}
            class="rounded-(--radius) bg-primary px-3.5 py-2 active:bg-primary/85"
          >
            <Text class="text-xs font-bold text-primary-foreground">Rust S3 SigV4 签名</Text>
          </Button>
          <Button
            testID="lab-btn-refresh-stats"
            onPress={() => void refreshStats()}
            class="rounded-(--radius) border border-border bg-secondary px-3.5 py-2 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-foreground">刷新 SQLite 统计</Text>
          </Button>
          <Button
            testID="lab-btn-haptics"
            onPress={testHaptics}
            class="rounded-(--radius) border border-border bg-secondary px-3.5 py-2 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-foreground">触觉反馈 Haptics</Text>
          </Button>
          <Button
            testID="lab-btn-clipboard"
            onPress={() => void testClipboard()}
            class="rounded-(--radius) border border-border bg-secondary px-3.5 py-2 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-foreground">剪贴板读写</Text>
          </Button>
          <Button
            testID="lab-btn-alert"
            onPress={() => void testAlert()}
            class="rounded-(--radius) border border-border bg-secondary px-3.5 py-2 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-foreground">原生弹窗 AlertDialog</Text>
          </Button>
          <Button
            testID="lab-btn-theme"
            onPress={toggleTheme}
            class="rounded-(--radius) border border-border bg-secondary px-3.5 py-2 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-foreground">切换深/浅色</Text>
          </Button>
          <Button
            testID="lab-btn-fps"
            onPress={toggleFps}
            class="rounded-(--radius) border border-border bg-secondary px-3.5 py-2 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-foreground">
              {fpsEnabled() ? "关闭 FPS 浮层" : "开启 FPS 浮层"}
            </Text>
          </Button>
          <Button
            testID="lab-btn-openurl"
            onPress={() => void openBangumiHome()}
            class="rounded-(--radius) border border-border bg-secondary px-3.5 py-2 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-foreground">打开 bgm.tv</Text>
          </Button>
          <Button
            testID="lab-btn-clear-cache"
            onPress={() => void handleClearCache()}
            class="rounded-(--radius) border border-border bg-secondary px-3.5 py-2 active:opacity-75"
          >
            <Text class="text-xs font-semibold text-destructive">清空 SQLite 缓存</Text>
          </Button>
        </View>
      </View>

      <View class="gap-2 rounded-(--radius-lg) border border-border bg-card p-4">
        <Text class="text-base font-bold text-card-foreground">全量替换 RN / Expo 验证清单</Text>
        <View class="gap-2">
          <Each of={MIGRATION_CHECKLIST} key={(item) => item.id}>
            {(item) => (
              <View class="flex-row items-center justify-between rounded-(--radius-sm) bg-secondary px-3 py-2">
                <Text class="flex-1 pr-2 text-xs text-foreground">{item().label}</Text>
                <View
                  class={
                    item().tone === "ready"
                      ? "rounded-(--radius-sm) bg-success-muted px-2 py-0.5"
                      : "rounded-(--radius-sm) bg-primary-muted px-2 py-0.5"
                  }
                >
                  <Text
                    class={
                      item().tone === "ready"
                        ? "text-xs font-bold text-success"
                        : "text-xs font-bold text-primary"
                    }
                  >
                    {item().status}
                  </Text>
                </View>
              </View>
            )}
          </Each>
        </View>
      </View>
    </Scroll>
  );
}
