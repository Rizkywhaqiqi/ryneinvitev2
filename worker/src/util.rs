use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use wasm_bindgen::JsValue;
use worker::*;

pub type Ctx = RouteContext<()>;
pub type Guarded<T> = std::result::Result<T, Response>;

#[macro_export]
macro_rules! guard {
    ($e:expr) => {
        match $e {
            Ok(v) => v,
            Err(r) => return Ok(r),
        }
    };
}

pub fn now_ms() -> i64 {
    js_sys::Date::now() as i64
}
pub fn now_iso() -> String {
    js_sys::Date::new_0().to_iso_string().into()
}
pub fn rand_bytes(n: usize) -> Vec<u8> {
    let mut b = vec![0u8; n];
    getrandom::getrandom(&mut b).expect("rng");
    b
}
pub fn rand_hex(n: usize) -> String {
    hex::encode(rand_bytes(n))
}
pub fn new_id() -> String {
    rand_hex(12)
}
pub fn rand_code(len: usize) -> String {
    const A: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    rand_bytes(len).iter().map(|b| A[(*b as usize) % A.len()] as char).collect()
}
pub fn sha256_hex(b: &[u8]) -> String {
    hex::encode(Sha256::digest(b))
}

pub fn s(v: &str) -> JsValue {
    JsValue::from_str(v)
}
pub fn n(v: i64) -> JsValue {
    JsValue::from_f64(v as f64)
}
pub fn os(v: Option<&str>) -> JsValue {
    v.map(JsValue::from_str).unwrap_or(JsValue::NULL)
}
pub fn on(v: Option<i64>) -> JsValue {
    v.map(|x| JsValue::from_f64(x as f64)).unwrap_or(JsValue::NULL)
}

pub fn ok(v: Value) -> Result<Response> {
    Response::from_json(&v)
}
pub fn err(status: u16, msg: &str) -> Result<Response> {
    Ok(Response::from_json(&json!({ "error": msg }))?.with_status(status))
}
pub fn fail(status: u16, msg: &str) -> Response {
    Response::from_json(&json!({ "error": msg })).unwrap().with_status(status)
}

pub fn vs(v: &Value, k: &str) -> String {
    match v.get(k) {
        Some(Value::String(x)) => x.clone(),
        Some(Value::Number(x)) => x.to_string(),
        _ => String::new(),
    }
}
pub fn vi(v: &Value, k: &str) -> i64 {
    v.get(k).and_then(|x| x.as_f64()).map(|f| f as i64).unwrap_or(0)
}
pub fn voi(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(|x| x.as_f64()).map(|f| f as i64)
}
pub fn parse_json_field(v: &mut Value, keys: &[&str]) {
    for k in keys {
        if let Some(Value::String(raw)) = v.get(*k) {
            let parsed = serde_json::from_str::<Value>(raw).unwrap_or(Value::Null);
            v[*k] = parsed;
        }
    }
}

pub fn db(env: &Env) -> Result<D1Database> {
    env.d1("DB")
}
pub async fn q_all(db: &D1Database, sql: &str, args: &[JsValue]) -> Result<Vec<Value>> {
    db.prepare(sql).bind(args)?.all().await?.results::<Value>()
}
pub async fn q_one(db: &D1Database, sql: &str, args: &[JsValue]) -> Result<Option<Value>> {
    db.prepare(sql).bind(args)?.first::<Value>(None).await
}
pub async fn exec(db: &D1Database, sql: &str, args: &[JsValue]) -> Result<usize> {
    let r = db.prepare(sql).bind(args)?.run().await?;
    Ok(r.meta()?.and_then(|m| m.changes).unwrap_or(0) as usize)
}
pub fn stmt(db: &D1Database, sql: &str, args: &[JsValue]) -> Result<D1PreparedStatement> {
    db.prepare(sql).bind(args)
}

pub fn var(env: &Env, k: &str) -> String {
    env.var(k).map(|v| v.to_string()).or_else(|_| env.secret(k).map(|v| v.to_string())).unwrap_or_default()
}

pub fn client_ip(req: &Request) -> String {
    req.headers().get("cf-connecting-ip").ok().flatten()
        .unwrap_or_default()
}

pub async fn audit(env: &Env, actor: Option<&str>, action: &str, target: &str, detail: Value, ip: &str) {
    if let Ok(d) = db(env) {
        let _ = exec(&d, "INSERT INTO audit_logs (id, actor_id, action, target, detail, ip, created_at) VALUES (?,?,?,?,?,?,?)",
            &[s(&new_id()), os(actor), s(action), s(target), s(&detail.to_string()), s(ip), s(&now_iso())]).await;
    }
}

pub async fn rate_limited(env: &Env, key: &str) -> bool {
    match env.rate_limiter("RL") {
        Ok(rl) => match rl.limit(key.to_string()).await {
            Ok(o) => !o.success,
            Err(_) => true,
        },
        Err(_) => true,
    }
}

pub fn content_type_for(path: &str) -> &'static str {
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "html" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "json" => "application/json",
        "webp" => "image/webp",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "svg" => "image/svg+xml",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "mp3" => "audio/mpeg",
        "txt" | "md" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

pub fn sniff_image(b: &[u8]) -> Option<&'static str> {
    if b.len() > 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP" { return Some("image/webp"); }
    if b.len() > 8 && &b[0..8] == b"\x89PNG\r\n\x1a\n" { return Some("image/png"); }
    if b.len() > 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF { return Some("image/jpeg"); }
    None
}
pub fn sniff_audio(b: &[u8]) -> bool {
    b.len() > 3 && (&b[0..3] == b"ID3" || (b[0] == 0xFF && (b[1] & 0xE0) == 0xE0))
}
pub fn ext_for(ct: &str) -> &'static str {
    match ct { "image/webp" => "webp", "image/png" => "png", "image/jpeg" => "jpg", "audio/mpeg" => "mp3", _ => "bin" }
}

pub async fn r2_put(bucket: &Bucket, key: &str, bytes: Vec<u8>, ct: &str, cache: Option<&str>) -> Result<()> {
    bucket.put(key, bytes).http_metadata(HttpMetadata {
        content_type: Some(ct.to_string()),
        cache_control: cache.map(|c| c.to_string()),
        ..Default::default()
    }).execute().await?;
    Ok(())
}
pub async fn r2_get(bucket: &Bucket, key: &str) -> Result<Option<(Vec<u8>, String)>> {
    match bucket.get(key).execute().await? {
        Some(obj) => {
            let ct = obj.http_metadata().content_type.unwrap_or_else(|| content_type_for(key).to_string());
            let bytes = match obj.body() { Some(b) => b.bytes().await?, None => vec![] };
            Ok(Some((bytes, ct)))
        }
        None => Ok(None),
    }
}

pub fn hmac_hex(key: &str, msg: &str) -> String {
    use hmac::{Hmac, Mac};
    let mut m = Hmac::<Sha256>::new_from_slice(key.as_bytes()).expect("hmac");
    m.update(msg.as_bytes());
    hex::encode(m.finalize().into_bytes())
}

fn runtime_key(env: &Env) -> Option<String> {
    let key = env.secret("RUNTIME_SIGNING_KEY").ok()?.to_string();
    if key.len() == 64 && key.bytes().all(|b| b.is_ascii_hexdigit()) &&
        key.bytes().any(|b| b != key.as_bytes()[0]) { Some(key) } else { None }
}
pub fn sign_token(env: &Env, scope: &str, ttl_ms: i64) -> String {
    let Some(key) = runtime_key(env) else { return String::new() };
    let exp = now_ms() + ttl_ms;
    let payload = format!("{}.{}", scope, exp);
    format!("{}.{}", payload, &hmac_hex(&key, &payload)[..32])
}
pub fn verify_token(env: &Env, token: &str, scope: &str) -> bool {
    let Some(key) = runtime_key(env) else { return false };
    let parts: Vec<&str> = token.rsplitn(3, '.').collect();
    if parts.len() != 3 { return false; }
    let (sig, exp, sc) = (parts[0], parts[1], parts[2]);
    if sc != scope { return false; }
    let exp_n: i64 = exp.parse().unwrap_or(0);
    if exp_n < now_ms() { return false; }
    let expect = &hmac_hex(&key, &format!("{}.{}", sc, exp))[..32];
    constant_eq(expect.as_bytes(), sig.as_bytes())
}
pub fn constant_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() { return false; }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

pub fn query_param(req: &Request, k: &str) -> Option<String> {
    req.url().ok()?.query_pairs().find(|(a, _)| a == k).map(|(_, v)| v.to_string())
}

pub fn deep_merge(base: &mut Value, over: &Value) {
    match (base, over) {
        (Value::Object(b), Value::Object(o)) => {
            for (k, v) in o {
                deep_merge(b.entry(k.clone()).or_insert(Value::Null), v);
            }
        }
        (b, o) => *b = o.clone(),
    }
}

pub fn slugify(x: &str) -> String {
    let mut out = String::new();
    for c in x.to_lowercase().chars() {
        if c.is_ascii_alphanumeric() { out.push(c); } else if !out.ends_with('-') && !out.is_empty() { out.push('-'); }
    }
    out.trim_matches('-').chars().take(40).collect()
}

pub async fn bounded_body(req: &mut Request, max: usize) -> Guarded<Vec<u8>> {
    use futures_util::StreamExt;
    if req.headers().get("content-length").ok().flatten().and_then(|v| v.parse::<usize>().ok()).is_some_and(|n| n > max) {
        return Err(fail(413, "Ukuran permintaan terlalu besar"));
    }
    let stream = req.stream().map_err(|_| fail(400, "Body permintaan tidak valid"))?;
    futures_util::pin_mut!(stream);
    let mut out = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| fail(400, "Body permintaan tidak valid"))?;
        if chunk.len() > max.saturating_sub(out.len()) { return Err(fail(413, "Ukuran permintaan terlalu besar")); }
        out.extend_from_slice(&chunk);
    }
    Ok(out)
}

pub async fn bounded_json<T: serde::de::DeserializeOwned>(req: &mut Request) -> Guarded<T> {
    let bytes = bounded_body(req, 128 * 1024).await?;
    serde_json::from_slice(&bytes).map_err(|_| fail(400, "Data tidak valid"))
}
