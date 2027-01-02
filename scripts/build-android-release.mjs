import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const envPath = resolve(process.cwd(), ".env.signing.local");
const fileEnv = {};

if (existsSync(envPath)) {
  for (const rawLine of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    fileEnv[key] = val;
  }
}

const keystore =
  process.env.ANDROID_RELEASE_KEYSTORE_PATH ||
  fileEnv.ANDROID_RELEASE_KEYSTORE_PATH ||
  "bangumini-release.keystore";
const alias =
  process.env.ANDROID_RELEASE_KEY_ALIAS || fileEnv.ANDROID_RELEASE_KEY_ALIAS;
const password =
  process.env.ANDROID_RELEASE_STORE_PASSWORD ||
  process.env.NSH_KEYSTORE_PASSWORD ||
  fileEnv.ANDROID_RELEASE_STORE_PASSWORD;

if (!existsSync(resolve(process.cwd(), keystore))) {
  console.error(`找不到签名文件：${keystore}`);
  console.error("请先准备签名文件并在 .env.signing.local 中配置签名参数。");
  process.exit(1);
}

if (!alias || !password) {
  console.error(
    "缺少签名参数：请在 .env.signing.local 或环境变量中设置 ANDROID_RELEASE_KEY_ALIAS 与 ANDROID_RELEASE_STORE_PASSWORD。",
  );
  process.exit(1);
}

const extraArgs = process.argv.slice(2);
const nshBin = process.platform === "win32" ? "nsh.exe" : "nsh";
const res = spawnSync(
  nshBin,
  [
    "package",
    "--target",
    "android",
    "--abi",
    "arm64-v8a",
    "--keystore",
    keystore,
    "--key-alias",
    alias,
    ...extraArgs,
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      NSH_KEYSTORE_PASSWORD: password,
    },
  },
);

process.exit(res.status ?? 1);
