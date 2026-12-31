import { OffsetSyncSigner } from "bangumini-cache";
import {
  normalizeOffsetSyncConfig,
  offsetSyncObjectKey,
  type OffsetSyncConfig,
} from "../../../shared/offset-sync-config";

export type OffsetSyncRemoteFile = { content: string; etag: string } | null;

export interface OffsetSyncStorage {
  read(signal?: AbortSignal): Promise<OffsetSyncRemoteFile>;
  write(content: string, expectedEtag: string | null, signal?: AbortSignal): Promise<void>;
}

export class OffsetSyncPreconditionError extends Error {
  constructor() {
    super("远端文件已变化，请重新读取后合并");
    this.name = "OffsetSyncPreconditionError";
  }
}

export class OffsetSyncStorageError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "OffsetSyncStorageError";
  }
}

const MAX_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;

function checkByteLength(length: number | string | null | undefined): void {
  if (length !== null && length !== undefined && Number(length) > MAX_BYTES) {
    throw new OffsetSyncStorageError("同步文件超过 2 MiB，已停止读写");
  }
}

function checkContent(content: string): string {
  const bytes = OffsetSyncSigner.utf8ByteLength(content);
  checkByteLength(bytes);
  return content;
}

function requireStrongEtag(value: string | null | undefined): string {
  if (!value || !OffsetSyncSigner.validateStrongEtag(value)) {
    throw new OffsetSyncStorageError("远端未提供强 ETag，已停止同步以防止覆盖");
  }
  return value;
}

async function withDeadline<T>(
  outerSignal: AbortSignal | undefined,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  if (outerSignal?.aborted) {
    throw new OffsetSyncStorageError("远端存储请求已取消或超时");
  }

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  outerSignal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(onAbort, REQUEST_TIMEOUT_MS);

  try {
    return await operation(controller.signal);
  } catch (error) {
    if (error instanceof OffsetSyncPreconditionError || error instanceof OffsetSyncStorageError) {
      throw error;
    }
    if (controller.signal.aborted) {
      throw new OffsetSyncStorageError("远端存储请求已取消或超时");
    }
    const msg = error instanceof Error ? error.message : "远端存储请求失败，请检查配置或网络后重试";
    throw new OffsetSyncStorageError(msg);
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener("abort", onAbort);
  }
}

function joinWebdavUrl(baseUrl: string, key: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const encodedKey = key
    .split("/")
    .filter((seg) => seg.length > 0)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `${cleanBase}/${encodedKey}`;
}

interface SignedS3Payload {
  url: string;
  headers: Record<string, string>;
}

/**
 * Drop-in replacement for RN's `@aws-sdk/client-s3` + `webdav` + 3 polyfills.
 * Cryptographic signing (AWS SigV4) and validation run in Rust (`OffsetSyncSigner`),
 * while HTTP transport uses NSH's native Rust `fetch`.
 */
export function createOffsetSyncStorage(
  input: OffsetSyncConfig,
  account: string,
): OffsetSyncStorage {
  const config = normalizeOffsetSyncConfig(input);
  const key = offsetSyncObjectKey(config.prefix, account);

  if (config.provider === "s3") {
    return {
      read(signal) {
        return withDeadline(signal, async (activeSignal) => {
          const signed = JSON.parse(
            OffsetSyncSigner.signS3Request(
              JSON.stringify({
                method: "GET",
                endpoint: config.endpoint,
                region: config.region,
                bucket: config.bucket,
                key,
                forcePathStyle: config.forcePathStyle,
                accessKeyId: config.accessKeyId,
                secretAccessKey: config.secretAccessKey,
                sessionToken: config.sessionToken ?? null,
                body: "",
              }),
            ),
          ) as SignedS3Payload;

          const res = await fetch(signed.url, {
            method: "GET",
            headers: signed.headers,
            signal: activeSignal,
          });
          if (res.status === 404) return null;
          if (!res.ok) {
            throw new OffsetSyncStorageError(`远端存储请求失败（HTTP ${res.status}）`, res.status);
          }

          checkByteLength(res.headers.get("content-length"));
          const etag = requireStrongEtag(res.headers.get("etag"));
          const content = checkContent(await res.text());
          return { content, etag };
        });
      },

      write(content, expectedEtag, signal) {
        return withDeadline(signal, async (activeSignal) => {
          checkContent(content);
          const signed = JSON.parse(
            OffsetSyncSigner.signS3Request(
              JSON.stringify({
                method: "PUT",
                endpoint: config.endpoint,
                region: config.region,
                bucket: config.bucket,
                key,
                forcePathStyle: config.forcePathStyle,
                accessKeyId: config.accessKeyId,
                secretAccessKey: config.secretAccessKey,
                sessionToken: config.sessionToken ?? null,
                body: content,
                contentType: "application/json; charset=utf-8",
                ifMatch: expectedEtag === null ? null : requireStrongEtag(expectedEtag),
                ifNoneMatch: expectedEtag === null ? "*" : null,
              }),
            ),
          ) as SignedS3Payload;

          const res = await fetch(signed.url, {
            method: "PUT",
            headers: signed.headers,
            body: content,
            signal: activeSignal,
          });
          if (res.status === 409 || res.status === 412) {
            throw new OffsetSyncPreconditionError();
          }
          if (!res.ok) {
            throw new OffsetSyncStorageError(`远端存储请求失败（HTTP ${res.status}）`, res.status);
          }
        });
      },
    };
  }

  const authHeader = OffsetSyncSigner.buildWebdavAuthHeader(config.username, config.password);
  const objectUrl = joinWebdavUrl(config.url, key);

  return {
    read(signal) {
      return withDeadline(signal, async (activeSignal) => {
        const res = await fetch(objectUrl, {
          method: "GET",
          headers: {
            Authorization: authHeader,
            Accept: "application/json",
          },
          signal: activeSignal,
        });
        if (res.status === 404) return null;
        if (!res.ok) {
          throw new OffsetSyncStorageError(`远端存储请求失败（HTTP ${res.status}）`, res.status);
        }

        checkByteLength(res.headers.get("content-length"));
        const etag = requireStrongEtag(res.headers.get("etag"));
        const content = checkContent(await res.text());
        return { content, etag };
      });
    },

    write(content, expectedEtag, signal) {
      return withDeadline(signal, async (activeSignal) => {
        checkContent(content);
        const segments = key.split("/").filter((seg) => seg.length > 0);
        for (let i = 1; i < segments.length; i += 1) {
          const dirUrl = joinWebdavUrl(config.url, segments.slice(0, i).join("/"));
          const mkcolRes = await fetch(dirUrl, {
            method: "MKCOL",
            headers: { Authorization: authHeader },
            signal: activeSignal,
          });
          if (!mkcolRes.ok && mkcolRes.status !== 405) {
            throw new OffsetSyncStorageError(
              `WebDAV 创建目录失败（HTTP ${mkcolRes.status}）`,
              mkcolRes.status,
            );
          }
        }

        const conditionHeaders: Record<string, string> =
          expectedEtag === null
            ? { "If-None-Match": "*" }
            : { "If-Match": requireStrongEtag(expectedEtag) };

        const putRes = await fetch(objectUrl, {
          method: "PUT",
          headers: {
            Authorization: authHeader,
            "Content-Type": "application/json; charset=utf-8",
            ...conditionHeaders,
          },
          body: content,
          signal: activeSignal,
        });
        if (putRes.status === 409 || putRes.status === 412) {
          throw new OffsetSyncPreconditionError();
        }
        if (!putRes.ok) {
          throw new OffsetSyncStorageError(
            `远端存储请求失败（HTTP ${putRes.status}）`,
            putRes.status,
          );
        }
      });
    },
  };
}
