# Bangumini for Android

[Bangumini](https://github.com/Bangumini/Bangumini) 的 Android 客户端，现已基于 [Native Shell (NSH)](https://github.com/longbridge/nsh) + Rust 原生引擎全面重构（替代原 React Native / Expo 架构）。

## 功能

- **收藏管理** — 按分类浏览全部收藏，正在追的条目按播放日历与手动偏置智能排序，支持拼音模糊筛选与 Rust SQLite 持久化的后台乐观更新队列。
- **每日放送** — 按星期查看当季番剧播出时间表，支持拼音模糊搜索与手动放送日期偏置。
- **条目搜索** — 搜索 Bangumi 条目库，支持按分类筛选与结果缓存。
- **条目详情** — 查看简介、制作人员、角色与声优、OP/ED/OST 关联音乐、评分排名；直接调整观看进度与收藏状态，支持原生缩放看图与保存封面到系统相册（Android MediaStore）。
- **新番预告** — 基于 AniList 浏览下一季新番列表，自动后台匹配 Bangumi 条目并缓存。
- **放送偏置云同步与更新** — 内置 Rust AWS SigV4 / WebDAV 客户端（零 JS 云 SDK / polyfill），凭据由 Android Keystore (AES-256-GCM) 加密保护，支持 `nsh/updater` 应用内更新。

## 架构概览

- **UI 与响应式层**：NSH TSX（QuickJS + Rust 细粒度信号响应式 + 原生 Android Views / Material 3 `TabBar` / `NavStack`）
- **核心领域逻辑 (`shared/`)**：纯 TypeScript，复用于客户端与 Node 单元测试
- **原生与系统能力 (`ext/bangumini-native/`)**：
  - `CacheDb`：`rusqlite` (bundled SQLite) 本地缓存与持久化后台任务队列
  - `SecureStore`：Android Keystore AES-256-GCM（通过 `android/libs/bangumini-android-bridge.jar`）
  - `MediaGallery`：Android MediaStore 相册写入
  - `OffsetSyncSigner`：纯 Rust HMAC-SHA256 / AWS SigV4 / WebDAV Basic Auth 与强 ETag 校验

## 开发

### 环境要求

- [Native Shell (`nsh`)](https://nsh.dev/docs/installation) `>= 0.12`
- [Rust](https://rustup.rs)（含 `aarch64-linux-android` target）
- [Android SDK](https://developer.android.com/studio)（含 `platforms;android-36`、`build-tools;36.0.0`、`ndk;28.2.13676358`）与 JDK 17
- [Node.js](https://nodejs.org/) 22+（仅用于 `pinyin-pro` 依赖及 `shared/` 单元测试）

### 快速开始

```bash
# 安装 pinyin-pro
npm install

# 桌面原生窗口开发（热重载）
nsh run

# Android 真机/模拟器开发（热重载）
nsh run --target android

# 类型检查与测试
nsh check
nsh test
npm run test:shared

# 打包 Android arm64-v8a Release APK
nsh package --target android --abi arm64-v8a
```
