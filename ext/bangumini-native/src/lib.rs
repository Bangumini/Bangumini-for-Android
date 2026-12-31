mod android_bridge;
mod sync_crypto;

use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine;
use nsh_core::prelude::*;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

struct DbState {
    conn: Connection,
    path: String,
}

static DB: OnceLock<Mutex<Option<DbState>>> = OnceLock::new();

fn db_slot() -> &'static Mutex<Option<DbState>> {
    DB.get_or_init(|| Mutex::new(None))
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn open_connection(path: &str) -> Result<DbState, String> {
    let resolved = if path.trim().is_empty() || path == ":memory:" {
        ":memory:".to_owned()
    } else {
        let p = Path::new(path);
        if let Some(parent) = p.parent()
            && !parent.as_os_str().is_empty()
        {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("failed to create db directory: {e}"))?;
        }
        path.to_owned()
    };

    let conn = if resolved == ":memory:" {
        Connection::open_in_memory().map_err(|e| format!("sqlite open_in_memory failed: {e}"))?
    } else {
        Connection::open(&resolved).map_err(|e| format!("sqlite open failed: {e}"))?
    };

    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;

        CREATE TABLE IF NOT EXISTS kv_cache (
            cache_key TEXT PRIMARY KEY,
            payload_json TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            accessed_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS collections_cache (
            subject_id INTEGER PRIMARY KEY,
            collection_type INTEGER NOT NULL,
            payload_json TEXT NOT NULL,
            updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS collection_task_queue (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            status TEXT NOT NULL,
            attempt_count INTEGER NOT NULL DEFAULT 0,
            last_error TEXT,
            run_after INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS secure_fallback (
            secret_key TEXT PRIMARY KEY,
            secret_value TEXT NOT NULL,
            updated_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_collections_type
            ON collections_cache (collection_type);
        CREATE INDEX IF NOT EXISTS idx_task_queue_status_run
            ON collection_task_queue (status, run_after, created_at);
        ",
    )
    .map_err(|e| format!("sqlite schema init failed: {e}"))?;

    Ok(DbState {
        conn,
        path: resolved,
    })
}

fn with_db<T>(f: impl FnOnce(&mut DbState) -> Result<T, String>) -> Result<T, String> {
    let mut guard = db_slot()
        .lock()
        .map_err(|_| "sqlite mutex poisoned".to_owned())?;
    if guard.is_none() {
        *guard = Some(open_connection(":memory:")?);
    }
    let state = guard.as_mut().expect("db initialized");
    f(state)
}

async fn run_blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    blocking(f)
        .await
        .map_err(|e| format!("blocking task failed: {e}"))?
}

#[derive(Deserialize)]
struct CollectionRowInput {
    subject_id: i64,
    #[serde(rename = "type")]
    collection_type: i32,
}

#[derive(Serialize)]
struct TaskRowOutput {
    id: String,
    kind: String,
    payload: serde_json::Value,
    status: String,
    #[serde(rename = "attemptCount")]
    attempt_count: i64,
    #[serde(rename = "lastError")]
    last_error: Option<String>,
    #[serde(rename = "runAfter")]
    run_after: i64,
    #[serde(rename = "createdAt")]
    created_at: i64,
    #[serde(rename = "updatedAt")]
    updated_at: i64,
}

#[derive(Serialize)]
struct CacheStats {
    backend: &'static str,
    sqlite_version: &'static str,
    path: String,
    kv_count: i64,
    collection_count: i64,
    task_count: i64,
    db_bytes: u64,
}

/// Rust-backed SQLite cache and persistent task queue replacing expo-sqlite for Bangumini.
#[module]
pub struct CacheDb;

#[module]
impl CacheDb {
    /// Initializes SQLite at `db_path` (or `:memory:` when empty).
    pub async fn init(db_path: String) -> Result<String, String> {
        run_blocking(move || {
            let state = open_connection(&db_path)?;
            let resolved = state.path.clone();
            let mut guard = db_slot()
                .lock()
                .map_err(|_| "sqlite mutex poisoned".to_owned())?;
            *guard = Some(state);
            Ok(resolved)
        })
        .await
    }

    /// Reads a cached JSON string by key. Pass `max_age_ms <= 0` to ignore TTL.
    pub async fn get_value(key: String, max_age_ms: f64) -> Result<Option<String>, String> {
        run_blocking(move || {
            with_db(|state| {
                let row: Option<(String, i64)> = state
                    .conn
                    .query_row(
                        "SELECT payload_json, updated_at FROM kv_cache WHERE cache_key = ?1",
                        params![&key],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )
                    .optional()
                    .map_err(|e| format!("sqlite get_value failed: {e}"))?;

                let Some((payload, updated_at)) = row else {
                    return Ok(None);
                };

                let now = now_ms();
                if max_age_ms > 0.0 && (now - updated_at) as f64 > max_age_ms {
                    return Ok(None);
                }

                let _ = state.conn.execute(
                    "UPDATE kv_cache SET accessed_at = ?1 WHERE cache_key = ?2",
                    params![now, &key],
                );
                Ok(Some(payload))
            })
        })
        .await
    }

    /// Inserts or updates a cached JSON string.
    pub async fn set_value(key: String, payload_json: String) -> Result<(), String> {
        run_blocking(move || {
            with_db(|state| {
                let now = now_ms();
                state
                    .conn
                    .execute(
                        "INSERT INTO kv_cache (cache_key, payload_json, updated_at, accessed_at)
                         VALUES (?1, ?2, ?3, ?3)
                         ON CONFLICT(cache_key) DO UPDATE SET
                             payload_json = excluded.payload_json,
                             updated_at = excluded.updated_at,
                             accessed_at = excluded.accessed_at",
                        params![&key, &payload_json, now],
                    )
                    .map_err(|e| format!("sqlite set_value failed: {e}"))?;
                Ok(())
            })
        })
        .await
    }

    /// Deletes a single KV cache entry.
    pub async fn delete_value(key: String) -> Result<(), String> {
        run_blocking(move || {
            with_db(|state| {
                state
                    .conn
                    .execute("DELETE FROM kv_cache WHERE cache_key = ?1", params![&key])
                    .map_err(|e| format!("sqlite delete_value failed: {e}"))?;
                Ok(())
            })
        })
        .await
    }

    /// Removes KV cache entries whose `accessed_at` is older than `max_age_ms`.
    pub async fn cleanup_expired(max_age_ms: f64) -> Result<u32, String> {
        run_blocking(move || {
            with_db(|state| {
                let cutoff = now_ms() - (max_age_ms.max(0.0) as i64);
                let deleted = state
                    .conn
                    .execute("DELETE FROM kv_cache WHERE accessed_at < ?1", params![cutoff])
                    .map_err(|e| format!("sqlite cleanup_expired failed: {e}"))?;
                Ok(deleted as u32)
            })
        })
        .await
    }

    /// Replaces cached collections for a type (or all when `collection_type == 0`) inside a transaction.
    pub async fn replace_collections(
        collection_type: i32,
        items_json: String,
    ) -> Result<u32, String> {
        run_blocking(move || {
            let items: Vec<serde_json::Value> = serde_json::from_str(&items_json)
                .map_err(|e| format!("invalid collections json: {e}"))?;

            with_db(|state| {
                let now = now_ms();
                let tx = state
                    .conn
                    .transaction()
                    .map_err(|e| format!("sqlite transaction failed: {e}"))?;

                if collection_type == 0 {
                    tx.execute("DELETE FROM collections_cache", [])
                        .map_err(|e| format!("sqlite clear collections failed: {e}"))?;
                } else {
                    tx.execute(
                        "DELETE FROM collections_cache WHERE collection_type = ?1",
                        params![collection_type],
                    )
                    .map_err(|e| format!("sqlite clear collection type failed: {e}"))?;
                }

                let mut written: u32 = 0;
                {
                    let mut stmt = tx
                        .prepare(
                            "INSERT OR REPLACE INTO collections_cache
                             (subject_id, collection_type, payload_json, updated_at)
                             VALUES (?1, ?2, ?3, ?4)",
                        )
                        .map_err(|e| format!("sqlite prepare failed: {e}"))?;

                    for item in &items {
                        let meta: CollectionRowInput = serde_json::from_value(item.clone())
                            .map_err(|e| format!("collection item missing subject_id/type: {e}"))?;
                        let serialized = serde_json::to_string(item)
                            .map_err(|e| format!("serialize item failed: {e}"))?;
                        stmt.execute(params![
                            meta.subject_id,
                            meta.collection_type,
                            serialized,
                            now
                        ])
                        .map_err(|e| format!("sqlite upsert collection failed: {e}"))?;
                        written += 1;
                    }
                }

                tx.commit()
                    .map_err(|e| format!("sqlite commit failed: {e}"))?;
                Ok(written)
            })
        })
        .await
    }

    /// Upserts a single `UserCollection` JSON row.
    pub async fn upsert_collection(item_json: String) -> Result<(), String> {
        run_blocking(move || {
            let meta: CollectionRowInput = serde_json::from_str(&item_json)
                .map_err(|e| format!("collection item missing subject_id/type: {e}"))?;
            with_db(|state| {
                let now = now_ms();
                state
                    .conn
                    .execute(
                        "INSERT OR REPLACE INTO collections_cache
                         (subject_id, collection_type, payload_json, updated_at)
                         VALUES (?1, ?2, ?3, ?4)",
                        params![meta.subject_id, meta.collection_type, &item_json, now],
                    )
                    .map_err(|e| format!("sqlite upsert_collection failed: {e}"))?;
                Ok(())
            })
        })
        .await
    }

    /// Reads a single cached collection by `subject_id`.
    pub async fn get_collection(subject_id: i64) -> Result<Option<String>, String> {
        run_blocking(move || {
            with_db(|state| {
                state
                    .conn
                    .query_row(
                        "SELECT payload_json FROM collections_cache WHERE subject_id = ?1",
                        params![subject_id],
                        |r| r.get::<_, String>(0),
                    )
                    .optional()
                    .map_err(|e| format!("sqlite get_collection failed: {e}"))
            })
        })
        .await
    }

    /// Reads cached collections as a JSON array (`collection_type == 0` reads all types).
    pub async fn get_collections(collection_type: i32) -> Result<String, String> {
        run_blocking(move || {
            with_db(|state| {
                let mut rows_out: Vec<String> = Vec::new();
                if collection_type == 0 {
                    let mut stmt = state
                        .conn
                        .prepare("SELECT payload_json FROM collections_cache ORDER BY updated_at DESC")
                        .map_err(|e| format!("sqlite query failed: {e}"))?;
                    let iter = stmt
                        .query_map([], |r| r.get::<_, String>(0))
                        .map_err(|e| format!("sqlite map failed: {e}"))?;
                    for item in iter {
                        rows_out.push(item.map_err(|e| format!("sqlite row failed: {e}"))?);
                    }
                } else {
                    let mut stmt = state
                        .conn
                        .prepare(
                            "SELECT payload_json FROM collections_cache
                             WHERE collection_type = ?1
                             ORDER BY updated_at DESC",
                        )
                        .map_err(|e| format!("sqlite query failed: {e}"))?;
                    let iter = stmt
                        .query_map(params![collection_type], |r| r.get::<_, String>(0))
                        .map_err(|e| format!("sqlite map failed: {e}"))?;
                    for item in iter {
                        rows_out.push(item.map_err(|e| format!("sqlite row failed: {e}"))?);
                    }
                }
                Ok(format!("[{}]", rows_out.join(",")))
            })
        })
        .await
    }

    /// Upserts a persistent background collection sync task.
    pub async fn upsert_task(
        id: String,
        kind: String,
        payload_json: String,
        status: String,
        attempt_count: i32,
        last_error: Option<String>,
        run_after: f64,
    ) -> Result<(), String> {
        run_blocking(move || {
            with_db(|state| {
                let now = now_ms();
                let run_after_i64 = run_after as i64;
                state
                    .conn
                    .execute(
                        "INSERT INTO collection_task_queue
                         (id, kind, payload_json, status, attempt_count, last_error, run_after, created_at, updated_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
                         ON CONFLICT(id) DO UPDATE SET
                             kind = excluded.kind,
                             payload_json = excluded.payload_json,
                             status = excluded.status,
                             attempt_count = excluded.attempt_count,
                             last_error = excluded.last_error,
                             run_after = excluded.run_after,
                             updated_at = excluded.updated_at",
                        params![
                            &id,
                            &kind,
                            &payload_json,
                            &status,
                            attempt_count,
                            last_error.as_deref(),
                            run_after_i64,
                            now
                        ],
                    )
                    .map_err(|e| format!("sqlite upsert_task failed: {e}"))?;
                Ok(())
            })
        })
        .await
    }

    /// Lists all active (pending/running/failed) background tasks as a JSON array.
    pub async fn list_tasks() -> Result<String, String> {
        run_blocking(move || {
            with_db(|state| {
                let mut stmt = state
                    .conn
                    .prepare(
                        "SELECT id, kind, payload_json, status, attempt_count, last_error, run_after, created_at, updated_at
                         FROM collection_task_queue
                         WHERE status != 'done'
                         ORDER BY created_at ASC",
                    )
                    .map_err(|e| format!("sqlite list_tasks prepare failed: {e}"))?;
                let iter = stmt
                    .query_map([], |r| {
                        let payload_str: String = r.get(2)?;
                        let payload = serde_json::from_str(&payload_str)
                            .unwrap_or(serde_json::Value::Null);
                        Ok(TaskRowOutput {
                            id: r.get(0)?,
                            kind: r.get(1)?,
                            payload,
                            status: r.get(3)?,
                            attempt_count: r.get(4)?,
                            last_error: r.get(5)?,
                            run_after: r.get(6)?,
                            created_at: r.get(7)?,
                            updated_at: r.get(8)?,
                        })
                    })
                    .map_err(|e| format!("sqlite list_tasks query failed: {e}"))?;

                let mut tasks = Vec::new();
                for item in iter {
                    tasks.push(item.map_err(|e| format!("sqlite task row failed: {e}"))?);
                }
                serde_json::to_string(&tasks).map_err(|e| format!("serialize tasks failed: {e}"))
            })
        })
        .await
    }

    /// Recovers tasks left in `running` state after an unexpected process termination.
    pub async fn recover_running_tasks() -> Result<u32, String> {
        run_blocking(move || {
            with_db(|state| {
                let now = now_ms();
                let updated = state
                    .conn
                    .execute(
                        "UPDATE collection_task_queue
                         SET status = 'pending', run_after = ?1, updated_at = ?1
                         WHERE status = 'running'",
                        params![now],
                    )
                    .map_err(|e| format!("sqlite recover_running_tasks failed: {e}"))?;
                Ok(updated as u32)
            })
        })
        .await
    }

    /// Deletes a background task by ID.
    pub async fn delete_task(id: String) -> Result<(), String> {
        run_blocking(move || {
            with_db(|state| {
                state
                    .conn
                    .execute("DELETE FROM collection_task_queue WHERE id = ?1", params![&id])
                    .map_err(|e| format!("sqlite delete_task failed: {e}"))?;
                Ok(())
            })
        })
        .await
    }

    /// Runs a small write/read benchmark inside a single SQLite transaction and returns elapsed ms.
    pub async fn benchmark(rows: u32) -> Result<f64, String> {
        run_blocking(move || {
            let count = rows.clamp(1, 5000);
            let start = std::time::Instant::now();
            with_db(|state| {
                let now = now_ms();
                let tx = state
                    .conn
                    .transaction()
                    .map_err(|e| format!("bench tx failed: {e}"))?;
                {
                    let mut stmt = tx
                        .prepare(
                            "INSERT OR REPLACE INTO kv_cache
                             (cache_key, payload_json, updated_at, accessed_at)
                             VALUES (?1, ?2, ?3, ?3)",
                        )
                        .map_err(|e| format!("bench prepare failed: {e}"))?;
                    for i in 0..count {
                        let key = format!("__bench:{i}");
                        let val = format!("{{\"index\":{i},\"title\":\"Benchmark Item {i}\"}}");
                        stmt.execute(params![key, val, now])
                            .map_err(|e| format!("bench insert failed: {e}"))?;
                    }
                }
                let read_count: i64 = tx
                    .query_row(
                        "SELECT COUNT(*) FROM kv_cache WHERE cache_key LIKE '__bench:%'",
                        [],
                        |r| r.get(0),
                    )
                    .map_err(|e| format!("bench read failed: {e}"))?;
                tx.execute("DELETE FROM kv_cache WHERE cache_key LIKE '__bench:%'", [])
                    .map_err(|e| format!("bench cleanup failed: {e}"))?;
                tx.commit().map_err(|e| format!("bench commit failed: {e}"))?;
                if read_count < count as i64 {
                    return Err(format!("expected {count} bench rows, got {read_count}"));
                }
                Ok(start.elapsed().as_secs_f64() * 1000.0)
            })
        })
        .await
    }

    /// Returns JSON stats for diagnostics.
    pub async fn stats() -> Result<String, String> {
        run_blocking(move || {
            with_db(|state| {
                let kv_count: i64 = state
                    .conn
                    .query_row("SELECT COUNT(*) FROM kv_cache", [], |r| r.get(0))
                    .map_err(|e| format!("sqlite count kv failed: {e}"))?;
                let collection_count: i64 = state
                    .conn
                    .query_row("SELECT COUNT(*) FROM collections_cache", [], |r| r.get(0))
                    .map_err(|e| format!("sqlite count collections failed: {e}"))?;
                let task_count: i64 = state
                    .conn
                    .query_row(
                        "SELECT COUNT(*) FROM collection_task_queue WHERE status != 'done'",
                        [],
                        |r| r.get(0),
                    )
                    .map_err(|e| format!("sqlite count tasks failed: {e}"))?;
                let db_bytes = if state.path == ":memory:" {
                    0
                } else {
                    std::fs::metadata(&state.path).map(|m| m.len()).unwrap_or(0)
                };

                let payload = CacheStats {
                    backend: "rusqlite (Rust nshm)",
                    sqlite_version: rusqlite::version(),
                    path: state.path.clone(),
                    kv_count,
                    collection_count,
                    task_count,
                    db_bytes,
                };
                serde_json::to_string(&payload).map_err(|e| format!("serialize stats failed: {e}"))
            })
        })
        .await
    }

    /// Clears all cache tables (preserving pending tasks and secure credentials) and returns deleted row count.
    pub async fn clear_all() -> Result<u32, String> {
        run_blocking(move || {
            with_db(|state| {
                let a = state
                    .conn
                    .execute("DELETE FROM kv_cache", [])
                    .map_err(|e| format!("clear kv failed: {e}"))?;
                let b = state
                    .conn
                    .execute("DELETE FROM collections_cache", [])
                    .map_err(|e| format!("clear collections failed: {e}"))?;
                Ok((a + b) as u32)
            })
        })
        .await
    }
}

/// Encrypted credential storage replacing expo-secure-store:
/// Android Keystore (AES-256-GCM) on Android, private SQLite table on desktop/tests.
#[module]
pub struct SecureStore;

#[module]
impl SecureStore {
    /// Active backend name for diagnostics.
    pub fn backend() -> String {
        #[cfg(target_os = "android")]
        {
            "Android Keystore (AES-256-GCM)".to_owned()
        }
        #[cfg(not(target_os = "android"))]
        {
            "SQLite fallback (desktop/test)".to_owned()
        }
    }

    /// Reads a secret by key.
    pub async fn get_item(key: String) -> Result<Option<String>, String> {
        run_blocking(move || {
            #[cfg(target_os = "android")]
            {
                android_bridge::secure_get(&key)
            }
            #[cfg(not(target_os = "android"))]
            {
                with_db(|state| {
                    state
                        .conn
                        .query_row(
                            "SELECT secret_value FROM secure_fallback WHERE secret_key = ?1",
                            params![&key],
                            |r| r.get::<_, String>(0),
                        )
                        .optional()
                        .map_err(|e| format!("secure_fallback get failed: {e}"))
                })
            }
        })
        .await
    }

    /// Stores a secret value under `key`.
    pub async fn set_item(key: String, value: String) -> Result<(), String> {
        run_blocking(move || {
            #[cfg(target_os = "android")]
            {
                android_bridge::secure_set(&key, &value)
            }
            #[cfg(not(target_os = "android"))]
            {
                with_db(|state| {
                    let now = now_ms();
                    state
                        .conn
                        .execute(
                            "INSERT INTO secure_fallback (secret_key, secret_value, updated_at)
                             VALUES (?1, ?2, ?3)
                             ON CONFLICT(secret_key) DO UPDATE SET
                                 secret_value = excluded.secret_value,
                                 updated_at = excluded.updated_at",
                            params![&key, &value, now],
                        )
                        .map_err(|e| format!("secure_fallback set failed: {e}"))?;
                    Ok(())
                })
            }
        })
        .await
    }

    /// Deletes a secret by key.
    pub async fn delete_item(key: String) -> Result<(), String> {
        run_blocking(move || {
            #[cfg(target_os = "android")]
            {
                android_bridge::secure_delete(&key)
            }
            #[cfg(not(target_os = "android"))]
            {
                with_db(|state| {
                    state
                        .conn
                        .execute(
                            "DELETE FROM secure_fallback WHERE secret_key = ?1",
                            params![&key],
                        )
                        .map_err(|e| format!("secure_fallback delete failed: {e}"))?;
                    Ok(())
                })
            }
        })
        .await
    }
}

/// Saves downloaded cover images into the Android MediaStore gallery, replacing BanguminiMediaModule.kt.
#[module]
pub struct MediaGallery;

#[module]
impl MediaGallery {
    /// True on Android where MediaStore gallery writing is wired.
    pub fn available() -> bool {
        cfg!(target_os = "android")
    }

    /// Saves a base64-encoded image into `Pictures/<album_name>` on Android and returns the MediaStore content URI.
    pub async fn save_image_base64(
        base64_data: String,
        mime_type: String,
        album_name: String,
    ) -> Result<String, String> {
        run_blocking(move || {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(base64_data.trim())
                .map_err(|e| format!("invalid base64 image payload: {e}"))?;
            if bytes.is_empty() {
                return Err("image payload is empty".to_owned());
            }

            #[cfg(target_os = "android")]
            {
                android_bridge::save_image_bytes(&bytes, &mime_type, &album_name)
            }
            #[cfg(not(target_os = "android"))]
            {
                let _ = (mime_type, album_name);
                Err("MediaGallery.saveImageBase64 is only available on Android".to_owned())
            }
        })
        .await
    }
}

/// Rust cryptographic signer and validators for S3 (AWS SigV4) and WebDAV offset sync,
/// eliminating @aws-sdk/client-s3, webdav, and JS polyfills.
#[module]
pub struct OffsetSyncSigner;

#[module]
impl OffsetSyncSigner {
    /// Signs an S3 GET/PUT request using AWS Signature Version 4 and returns JSON `{ url, headers }`.
    pub fn sign_s3_request(params_json: String) -> Result<String, String> {
        let input: sync_crypto::S3SignInput = serde_json::from_str(&params_json)
            .map_err(|e| format!("invalid S3SignInput JSON: {e}"))?;
        let signed = sync_crypto::sign_s3_request(input)?;
        serde_json::to_string(&signed).map_err(|e| format!("serialize SignedHttpRequest failed: {e}"))
    }

    /// Builds an HTTP Basic Authorization header for WebDAV.
    pub fn build_webdav_auth_header(username: String, password: String) -> String {
        sync_crypto::build_webdav_auth_header(&username, &password)
    }

    /// Validates that an ETag is a strong quoted ETag (rejects weak `W/"..."` and unquoted values).
    pub fn validate_strong_etag(etag: String) -> bool {
        sync_crypto::validate_strong_etag(&etag)
    }

    /// Returns exact UTF-8 byte length of `content`.
    pub fn utf8_byte_length(content: String) -> u32 {
        content.len() as u32
    }
}

#[native_module("bangumini-native")]
fn native(registry: &mut Registry) {
    registry
        .module::<CacheDb>()
        .module::<SecureStore>()
        .module::<MediaGallery>()
        .module::<OffsetSyncSigner>();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sqlite_kv_collections_and_tasks_roundtrip() {
        let state = open_connection(":memory:").expect("open in-memory db");
        let now = now_ms();
        state
            .conn
            .execute(
                "INSERT INTO kv_cache (cache_key, payload_json, updated_at, accessed_at)
                 VALUES (?1, ?2, ?3, ?3)",
                params!["calendar", "[1,2,3]", now],
            )
            .expect("insert kv");

        let payload: String = state
            .conn
            .query_row(
                "SELECT payload_json FROM kv_cache WHERE cache_key = ?1",
                params!["calendar"],
                |r| r.get(0),
            )
            .expect("select kv");
        assert_eq!(payload, "[1,2,3]");

        state
            .conn
            .execute(
                "INSERT INTO collection_task_queue
                 (id, kind, payload_json, status, attempt_count, last_error, run_after, created_at, updated_at)
                 VALUES (?1, ?2, ?3, 'running', 1, NULL, ?4, ?4, ?4)",
                params!["t1", "set-collection-type", "{\"subjectId\":400602}", now],
            )
            .expect("insert task");

        let recovered = state
            .conn
            .execute(
                "UPDATE collection_task_queue SET status = 'pending' WHERE status = 'running'",
                [],
            )
            .expect("recover running");
        assert_eq!(recovered, 1);
    }
}
