import { batch, openUrl, signal, UrlScheme } from "nsh";
import { SecureStore } from "bangumini-native";
import {
  getMyself,
  setTokenProvider,
  setUnauthorizedHandler,
} from "../../shared/api/client";
import type { User } from "../../shared/api/types";
import { airingOffsetSync } from "../api/airing-offset-sync";
import { switchAiringOffsetAccount } from "./airing-offsets";
import { ensureCacheReady } from "./cache";
import { startCollectionTaskWorker } from "./collection-tasks";

const TOKEN_KEY = "auth:access_token";
const REFRESH_KEY = "auth:refresh_token";
const EXPIRY_KEY = "auth:expires_at";
const USER_KEY = "auth:user";

const CLIENT_ID = "bgm602569f1d18f7f061";
const CLIENT_SECRET = "29dbdbd38d77fa4b23d32a05a7c9ebce";
const AUTHORIZE_URL = "https://bgm.tv/oauth/authorize";
const TOKEN_URL = "https://bgm.tv/oauth/access_token";
const REDIRECT_URI = "bangumini://oauth/callback";

const userSignal = signal<User | null>(null);
const tokenSignal = signal<string>("");
const checkingSignal = signal<boolean>(true);
const busySignal = signal<boolean>(false);
const errorSignal = signal<string | null>(null);
const lastCallbackSignal = signal<string | null>(null);

let initialized = false;
let schemeListenerRegistered = false;

export const authUser = () => userSignal();
export const authLoggedIn = () => Boolean(tokenSignal() && userSignal());
export const authChecking = () => checkingSignal();
export const authBusy = () => busySignal();
export const authError = () => errorSignal();
export const authLastCallback = () => lastCallbackSignal();

export function getAuthorizeUrl(): string {
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: "code",
    redirect_uri: REDIRECT_URI,
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

export async function initializeAuth(): Promise<void> {
  if (!schemeListenerRegistered) {
    schemeListenerRegistered = true;
    UrlScheme.on("open", ({ url }) => {
      void handleOAuthCallbackUrl(url);
    });
  }

  if (initialized) return;
  initialized = true;

  setTokenProvider(async () => tokenSignal());
  setUnauthorizedHandler(async () => {
    await logout();
    errorSignal.set("登录状态已过期，请重新登录");
  });

  checkingSignal.set(true);
  try {
    await ensureCacheReady();
    const [storedToken, storedUserRaw] = await Promise.all([
      SecureStore.getItem(TOKEN_KEY),
      SecureStore.getItem(USER_KEY),
    ]);

    if (storedToken) {
      tokenSignal.set(storedToken);
      if (storedUserRaw) {
        try {
          userSignal.set(JSON.parse(storedUserRaw) as User);
        } catch {
          // ignore corrupt cached user
        }
      }
      if (!userSignal()) {
        const me = await getMyself();
        userSignal.set(me);
        await SecureStore.setItem(USER_KEY, JSON.stringify(me));
      }
      const uname = userSignal()?.username ?? null;
      await switchAiringOffsetAccount(uname);
      void airingOffsetSync.setAccount(uname);
      if (uname) startCollectionTaskWorker();
    } else {
      await switchAiringOffsetAccount(null);
      void airingOffsetSync.setAccount(null);
    }
  } catch {
    // 保留现有状态，离线时仍可查看已缓存用户
  } finally {
    checkingSignal.set(false);
  }
}

export async function startOAuthLogin(): Promise<void> {
  errorSignal.set(null);
  await openUrl(getAuthorizeUrl());
}

export async function handleOAuthCallbackUrl(rawUrl: string): Promise<boolean> {
  lastCallbackSignal.set(rawUrl);
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== "bangumini:") return false;
  const code = parsed.searchParams.get("code");
  const errParam = parsed.searchParams.get("error");
  if (errParam) {
    errorSignal.set(`OAuth 授权失败：${errParam}`);
    return true;
  }
  if (!code) return false;

  busySignal.set(true);
  errorSignal.set(null);
  try {
    const body = new URLSearchParams();
    body.append("grant_type", "authorization_code");
    body.append("client_id", CLIENT_ID);
    body.append("client_secret", CLIENT_SECRET);
    body.append("code", code);
    body.append("redirect_uri", REDIRECT_URI);

    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`换取 Token 失败 (${res.status}): ${text}`);
    }

    const tokenData = (await res.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };

    if (!tokenData.access_token) {
      throw new Error("Bangumi 未返回 access_token");
    }

    await persistSession(
      tokenData.access_token,
      tokenData.refresh_token,
      tokenData.expires_in ? Date.now() + tokenData.expires_in * 1000 : undefined,
    );
    return true;
  } catch (err) {
    errorSignal.set(err instanceof Error ? err.message : "OAuth 登录失败");
    return true;
  } finally {
    busySignal.set(false);
  }
}

export async function loginWithAccessToken(rawToken: string): Promise<boolean> {
  const trimmed = rawToken.trim();
  if (!trimmed) {
    errorSignal.set("请输入有效的 Personal Access Token");
    return false;
  }

  busySignal.set(true);
  errorSignal.set(null);
  try {
    await persistSession(trimmed);
    return true;
  } catch (err) {
    await logout();
    errorSignal.set(err instanceof Error ? err.message : "Token 校验失败");
    return false;
  } finally {
    busySignal.set(false);
  }
}

async function persistSession(
  accessToken: string,
  refreshToken?: string,
  expiresAt?: number,
): Promise<void> {
  tokenSignal.set(accessToken);
  const me = await getMyself();
  batch(() => {
    userSignal.set(me);
    errorSignal.set(null);
  });

  await ensureCacheReady();
  // Android 上通过 BanguminiAndroidBridge.jar 走 Android Keystore AES-256-GCM 加密存储
  await SecureStore.setItem(TOKEN_KEY, accessToken);
  await SecureStore.setItem(USER_KEY, JSON.stringify(me));
  if (refreshToken) {
    await SecureStore.setItem(REFRESH_KEY, refreshToken);
  } else {
    await SecureStore.deleteItem(REFRESH_KEY);
  }
  if (expiresAt) {
    await SecureStore.setItem(EXPIRY_KEY, String(expiresAt));
  } else {
    await SecureStore.deleteItem(EXPIRY_KEY);
  }
  await switchAiringOffsetAccount(me.username);
  void airingOffsetSync.setAccount(me.username);
  startCollectionTaskWorker();
}

export async function logout(): Promise<void> {
  batch(() => {
    tokenSignal.set("");
    userSignal.set(null);
    errorSignal.set(null);
  });
  await ensureCacheReady();
  await Promise.all([
    SecureStore.deleteItem(TOKEN_KEY),
    SecureStore.deleteItem(REFRESH_KEY),
    SecureStore.deleteItem(EXPIRY_KEY),
    SecureStore.deleteItem(USER_KEY),
  ]);
  await switchAiringOffsetAccount(null);
  void airingOffsetSync.setAccount(null);
}
