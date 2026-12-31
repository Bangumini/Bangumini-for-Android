use std::collections::BTreeMap;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use url::Url;

const MAX_SYNC_BYTES: usize = 2 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct S3SignInput {
    pub method: String,
    pub endpoint: String,
    pub region: String,
    pub bucket: String,
    pub key: String,
    #[serde(default = "default_true")]
    pub force_path_style: bool,
    pub access_key_id: String,
    pub secret_access_key: String,
    pub session_token: Option<String>,
    #[serde(default)]
    pub body: String,
    pub content_type: Option<String>,
    pub if_match: Option<String>,
    pub if_none_match: Option<String>,
    /// Optional override (`YYYYMMDDTHHMMSSZ`) for deterministic tests.
    pub amz_date: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Serialize)]
pub struct SignedHttpRequest {
    pub url: String,
    pub headers: BTreeMap<String, String>,
}

pub fn sha256_hex(data: &[u8]) -> String {
    let digest = Sha256::digest(data);
    hex_lower(&digest)
}

pub fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    const BLOCK_SIZE: usize = 64;
    let mut normalized = [0u8; BLOCK_SIZE];
    if key.len() > BLOCK_SIZE {
        let hashed = Sha256::digest(key);
        normalized[..32].copy_from_slice(&hashed);
    } else {
        normalized[..key.len()].copy_from_slice(key);
    }

    let mut o_key_pad = [0x5cu8; BLOCK_SIZE];
    let mut i_key_pad = [0x36u8; BLOCK_SIZE];
    for i in 0..BLOCK_SIZE {
        o_key_pad[i] ^= normalized[i];
        i_key_pad[i] ^= normalized[i];
    }

    let mut inner = Sha256::new();
    inner.update(i_key_pad);
    inner.update(data);
    let inner_hash = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(o_key_pad);
    outer.update(inner_hash);
    let out = outer.finalize();
    let mut res = [0u8; 32];
    res.copy_from_slice(&out);
    res
}

fn hex_lower(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

/// Converts Unix seconds into UTC `YYYYMMDDTHHMMSSZ` (Howard Hinnant's civil-from-days algorithm).
fn utc_amz_date_now() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    format_amz_date(secs)
}

fn format_amz_date(unix_secs: i64) -> String {
    let days = unix_secs.div_euclid(86_400);
    let rem = unix_secs.rem_euclid(86_400);
    let hour = rem / 3_600;
    let minute = (rem % 3_600) / 60;
    let second = rem % 60;

    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let mut year = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    if month <= 2 {
        year += 1;
    }

    format!("{year:04}{month:02}{day:02}T{hour:02}{minute:02}{second:02}Z")
}

fn uri_encode_segment(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for &b in input.as_bytes() {
        let unreserved = b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~');
        if unreserved {
            out.push(b as char);
        } else {
            out.push('%');
            out.push_str(&format!("{b:02X}"));
        }
    }
    out
}

fn uri_encode_path(path: &str) -> String {
    if path.is_empty() || path == "/" {
        return "/".to_owned();
    }
    let mut out = String::new();
    for segment in path.trim_start_matches('/').split('/') {
        out.push('/');
        out.push_str(&uri_encode_segment(segment));
    }
    out
}

pub fn validate_strong_etag(etag: &str) -> bool {
    let bytes = etag.as_bytes();
    if bytes.len() < 3 || bytes[0] != b'"' || bytes[bytes.len() - 1] != b'"' {
        return false;
    }
    bytes[1..bytes.len() - 1]
        .iter()
        .all(|&b| b == 0x21 || (0x23..=0x7e).contains(&b) || b >= 0x80)
}

pub fn build_webdav_auth_header(username: &str, password: &str) -> String {
    let raw = format!("{username}:{password}");
    let encoded = base64::engine::general_purpose::STANDARD.encode(raw.as_bytes());
    format!("Basic {encoded}")
}

pub fn sign_s3_request(input: S3SignInput) -> Result<SignedHttpRequest, String> {
    if input.body.len() > MAX_SYNC_BYTES {
        return Err("同步文件超过 2 MiB，已停止读写".to_owned());
    }

    let method = input.method.trim().to_ascii_uppercase();
    if method.is_empty() {
        return Err("S3 HTTP method cannot be empty".to_owned());
    }

    let mut base_url = Url::parse(input.endpoint.trim())
        .map_err(|e| format!("invalid S3 endpoint URL: {e}"))?;
    let base_host = base_url
        .host_str()
        .ok_or_else(|| "S3 endpoint missing host".to_owned())?
        .to_owned();

    let trimmed_key = input.key.trim_start_matches('/');
    let trimmed_bucket = input.bucket.trim().trim_matches('/');
    let base_path = base_url.path().trim_end_matches('/').to_owned();

    let raw_path = if input.force_path_style {
        if base_path.is_empty() {
            format!("/{trimmed_bucket}/{trimmed_key}")
        } else {
            format!("{base_path}/{trimmed_bucket}/{trimmed_key}")
        }
    } else {
        base_url
            .set_host(Some(&format!("{trimmed_bucket}.{base_host}")))
            .map_err(|e| format!("invalid virtual-hosted bucket hostname: {e}"))?;
        if base_path.is_empty() {
            format!("/{trimmed_key}")
        } else {
            format!("{base_path}/{trimmed_key}")
        }
    };

    let canonical_uri = uri_encode_path(&raw_path);
    base_url.set_path(&canonical_uri);

    let host_header = match base_url.port() {
        Some(port) => format!("{}:{port}", base_url.host_str().unwrap_or(&base_host)),
        None => base_url.host_str().unwrap_or(&base_host).to_owned(),
    };

    let amz_date = input
        .amz_date
        .filter(|s| s.len() == 16 && s.ends_with('Z'))
        .unwrap_or_else(utc_amz_date_now);
    let date_stamp = &amz_date[0..8];
    let payload_hash = sha256_hex(input.body.as_bytes());

    let mut signed_headers_map: BTreeMap<String, String> = BTreeMap::new();
    signed_headers_map.insert("host".to_owned(), host_header);
    signed_headers_map.insert("x-amz-content-sha256".to_owned(), payload_hash.clone());
    signed_headers_map.insert("x-amz-date".to_owned(), amz_date.clone());

    if let Some(ct) = input.content_type.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        signed_headers_map.insert("content-type".to_owned(), ct.to_owned());
    }
    if let Some(st) = input.session_token.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        signed_headers_map.insert("x-amz-security-token".to_owned(), st.to_owned());
    }
    if let Some(im) = input.if_match.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        signed_headers_map.insert("if-match".to_owned(), im.to_owned());
    }
    if let Some(inm) = input.if_none_match.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        signed_headers_map.insert("if-none-match".to_owned(), inm.to_owned());
    }

    let mut canonical_headers = String::new();
    let mut signed_header_names = Vec::with_capacity(signed_headers_map.len());
    for (k, v) in &signed_headers_map {
        canonical_headers.push_str(k);
        canonical_headers.push(':');
        canonical_headers.push_str(v.trim());
        canonical_headers.push('\n');
        signed_header_names.push(k.as_str());
    }
    let signed_headers = signed_header_names.join(";");

    let canonical_request = format!(
        "{method}\n{canonical_uri}\n\n{canonical_headers}\n{signed_headers}\n{payload_hash}"
    );
    let credential_scope = format!("{date_stamp}/{}/s3/aws4_request", input.region.trim());
    let string_to_sign = format!(
        "AWS4-HMAC-SHA256\n{amz_date}\n{credential_scope}\n{}",
        sha256_hex(canonical_request.as_bytes())
    );

    let k_secret = format!("AWS4{}", input.secret_access_key);
    let k_date = hmac_sha256(k_secret.as_bytes(), date_stamp.as_bytes());
    let k_region = hmac_sha256(&k_date, input.region.trim().as_bytes());
    let k_service = hmac_sha256(&k_region, b"s3");
    let k_signing = hmac_sha256(&k_service, b"aws4_request");
    let signature = hex_lower(&hmac_sha256(&k_signing, string_to_sign.as_bytes()));

    let authorization = format!(
        "AWS4-HMAC-SHA256 Credential={}/{credential_scope}, SignedHeaders={signed_headers}, Signature={signature}",
        input.access_key_id.trim()
    );

    let mut out_headers = BTreeMap::new();
    for (k, v) in signed_headers_map {
        if k != "host" {
            out_headers.insert(k, v);
        }
    }
    out_headers.insert("authorization".to_owned(), authorization);

    Ok(SignedHttpRequest {
        url: base_url.to_string(),
        headers: out_headers,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rfc4231_hmac_sha256_case_2() {
        let mac = hmac_sha256(b"Jefe", b"what do ya want for nothing?");
        assert_eq!(
            hex_lower(&mac),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
    }

    #[test]
    fn format_amz_date_known_epoch() {
        // 2013-05-24T00:00:00Z = 1369353600
        assert_eq!(format_amz_date(1_369_353_600), "20130524T000000Z");
    }

    #[test]
    fn aws_sigv4_get_object_official_vector() {
        // AWS S3 SigV4 docs GET Object example:
        // https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html
        let signed = sign_s3_request(S3SignInput {
            method: "GET".to_owned(),
            endpoint: "https://s3.amazonaws.com".to_owned(),
            region: "us-east-1".to_owned(),
            bucket: "examplebucket".to_owned(),
            key: "test.txt".to_owned(),
            force_path_style: false,
            access_key_id: "AKIAIOSFODNN7EXAMPLE".to_owned(),
            secret_access_key: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY".to_owned(),
            session_token: None,
            body: String::new(),
            content_type: None,
            if_match: None,
            if_none_match: None,
            amz_date: Some("20130524T000000Z".to_owned()),
        })
        .expect("sign s3 request");

        assert_eq!(signed.url, "https://examplebucket.s3.amazonaws.com/test.txt");
        let auth = signed.headers.get("authorization").expect("auth header");
        assert!(auth.starts_with(
            "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature="
        ));
        assert_eq!(
            signed.headers.get("x-amz-content-sha256").map(String::as_str),
            Some("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
        );
    }

    #[test]
    fn strong_etag_and_webdav_auth() {
        assert!(validate_strong_etag("\"abc123\""));
        assert!(!validate_strong_etag("W/\"abc123\""));
        assert!(!validate_strong_etag("abc123"));
        assert!(!validate_strong_etag("\"\""));
        assert_eq!(
            build_webdav_auth_header("aladdin", "opensesame"),
            "Basic YWxhZGRpbjpvcGVuc2VzYW1l"
        );
    }
}
