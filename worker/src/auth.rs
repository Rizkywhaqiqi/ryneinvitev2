use crate::util::*;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::Deserialize;
use serde_json::{json, Value};
use worker::*;

const ITER: u32 = 100_000;
const SESSION_MS: i64 = 30 * 24 * 3600 * 1000;

pub struct User {
    pub id: String,
    pub email: String,
    pub name: String,
    pub role: String,
    pub csrf: String,
}
impl User {
    pub fn is_admin(&self) -> bool { self.role == "superadmin" }
}

// Use the platform's native WebCrypto implementation rather than running
// 100,000 SHA-256 rounds in WASM. Preserve the stored hash format and cost.
async fn password_bits(pw: &str, salt: &[u8]) -> Result<Vec<u8>> {
    use js_sys::{Array, Function, Object, Promise, Reflect, Uint8Array};
    use wasm_bindgen::{JsCast, JsValue};
    use wasm_bindgen_futures::JsFuture;
    fn failure(_: JsValue) -> Error { Error::RustError("Password derivation unavailable".into()) }
    async fn call(subtle: &JsValue, method: &str, args: &Array) -> Result<JsValue> {
        let f = Reflect::get(subtle, &JsValue::from_str(method)).map_err(failure)?
            .dyn_into::<Function>().map_err(failure)?;
        let promise = f.apply(subtle, args).map_err(failure)?.dyn_into::<Promise>().map_err(failure)?;
        JsFuture::from(promise).await.map_err(failure)
    }
    let crypto = Reflect::get(&js_sys::global(), &JsValue::from_str("crypto")).map_err(failure)?;
    let subtle = Reflect::get(&crypto, &JsValue::from_str("subtle")).map_err(failure)?;
    let usage = Array::new(); usage.push(&JsValue::from_str("deriveBits"));
    let args = Array::new();
    args.push(&JsValue::from_str("raw")); args.push(&Uint8Array::from(pw.as_bytes()));
    args.push(&JsValue::from_str("PBKDF2")); args.push(&JsValue::FALSE); args.push(&usage);
    let key = call(&subtle, "importKey", &args).await?;
    let alg = Object::new();
    Reflect::set(&alg, &JsValue::from_str("name"), &JsValue::from_str("PBKDF2")).map_err(failure)?;
    Reflect::set(&alg, &JsValue::from_str("hash"), &JsValue::from_str("SHA-256")).map_err(failure)?;
    Reflect::set(&alg, &JsValue::from_str("salt"), &Uint8Array::from(salt)).map_err(failure)?;
    Reflect::set(&alg, &JsValue::from_str("iterations"), &JsValue::from_f64(ITER as f64)).map_err(failure)?;
    let args = Array::new();
    args.push(&alg); args.push(&key); args.push(&JsValue::from_f64(256.0));
    let result = Uint8Array::new(&call(&subtle, "deriveBits", &args).await?).to_vec();
    if result.len() != 32 { return Err(Error::RustError("Invalid password hash size".into())); }
    Ok(result)
}

pub async fn hash_password(pw: &str) -> Result<String> {
    let salt = rand_bytes(16);
    let out = password_bits(pw, &salt).await?;
    Ok(format!("pbkdf2_sha256${}${}${}", ITER, B64.encode(salt), B64.encode(out)))
}
pub async fn verify_password(pw: &str, stored: &str) -> Result<bool> {
    let p: Vec<&str> = stored.split('$').collect();
    if p.len() != 4 || p[0] != "pbkdf2_sha256" { return Ok(false); }
    let iter: u32 = p[1].parse().unwrap_or(0);
    let (Ok(salt), Ok(hash)) = (B64.decode(p[2]), B64.decode(p[3])) else { return Ok(false) };
    if iter != ITER || salt.len() != 16 || hash.len() != 32 { return Ok(false); }
    let out = password_bits(pw, &salt).await?;
    Ok(constant_eq(&out, &hash))
}

pub(crate) fn cookie(req: &Request, name: &str) -> Option<String> {
    let raw = req.headers().get("cookie").ok().flatten()?;
    raw.split(';').find_map(|c| {
        let (k, v) = c.trim().split_once('=')?;
        (k == name).then(|| v.to_string())
    })
}

pub async fn current_user(req: &Request, env: &Env) -> Result<Option<User>> {
    let Some(tok) = cookie(req, "ri_session") else { return Ok(None) };
    let d = db(env)?;
    let row = q_one(&d, "SELECT u.id, u.email, u.name, u.role, u.status, s.csrf FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.revoked_at IS NULL AND s.expires_at > ?",
        &[s(&sha256_hex(tok.as_bytes())), n(now_ms())]).await?;
    Ok(row.filter(|r| vs(r, "status") == "active").map(|r| User {
        id: vs(&r, "id"), email: vs(&r, "email"), name: vs(&r, "name"), role: vs(&r, "role"), csrf: vs(&r, "csrf"),
    }))
}

pub async fn require_user(req: &Request, env: &Env) -> Guarded<User> {
    let u = current_user(req, env).await.map_err(|_| fail(500, "Terjadi kesalahan server"))?
        .ok_or_else(|| fail(401, "Silakan masuk terlebih dahulu"))?;
    if req.method() != Method::Get && req.method() != Method::Head {
        let sent = req.headers().get("x-csrf-token").ok().flatten().unwrap_or_default();
        if !constant_eq(sent.as_bytes(), u.csrf.as_bytes()) {
            return Err(fail(403, "Token keamanan tidak valid. Muat ulang halaman."));
        }
    }
    Ok(u)
}
pub async fn require_admin(req: &Request, env: &Env) -> Guarded<User> {
    let u = require_user(req, env).await?;
    if !u.is_admin() { return Err(fail(403, "Akses ditolak")); }
    Ok(u)
}

fn session_cookies(token: &str, csrf: &str, max_age: i64) -> (String, String) {
    (
        format!("ri_session={}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age={}", token, max_age),
        format!("ri_csrf={}; Path=/; Secure; SameSite=Lax; Max-Age={}", csrf, max_age),
    )
}

async fn new_session(env: &Env, user_id: &str) -> Result<(String, String)> {
    let token = rand_hex(32);
    let csrf = rand_hex(16);
    exec(&db(env)?, "INSERT INTO sessions (id, user_id, csrf, expires_at, created_at) VALUES (?,?,?,?,?)",
        &[s(&sha256_hex(token.as_bytes())), s(user_id), s(&csrf), n(now_ms() + SESSION_MS), s(&now_iso())]).await?;
    Ok((token, csrf))
}

fn attach_session(mut resp: Response, token: &str, csrf: &str) -> Result<Response> {
    let (a, b) = session_cookies(token, csrf, SESSION_MS / 1000);
    resp.headers_mut().append("set-cookie", &a)?;
    resp.headers_mut().append("set-cookie", &b)?;
    Ok(resp)
}

async fn create_session(env: &Env, user_id: &str, body: Value) -> Result<Response> {
    let (token, csrf) = new_session(env, user_id).await?;
    let resp = Response::from_json(&json!({ "user": body, "csrf": csrf }))?;
    attach_session(resp, &token, &csrf)
}

pub(crate) async fn redirect_session(env: &Env, user_id: &str, resp: Response) -> Result<Response> {
    let (token, csrf) = new_session(env, user_id).await?;
    attach_session(resp, &token, &csrf)
}

#[derive(Deserialize)]
struct RegisterIn { email: String, password: String, name: String, referral: Option<String> }

pub(crate) fn valid_email(e: &str) -> bool {
    let e = e.trim();
    e.len() <= 120 && e.contains('@') && e.split('@').nth(1).map(|d| d.contains('.')).unwrap_or(false) && !e.contains(' ')
}

pub async fn register(mut req: Request, ctx: Ctx) -> Result<Response> {
    if var(&ctx.env,"AUTH_GOOGLE_ONLY") == "true" { return err(403,"Gunakan akun Google untuk masuk."); }
    let ip = client_ip(&req);
    if rate_limited(&ctx.env, &format!("auth:{}", ip)).await { return err(429, "Terlalu banyak percobaan. Coba lagi nanti."); }
    let body = crate::guard!(bounded_json::<RegisterIn>(&mut req).await);
    let email = body.email.trim().to_lowercase();
    if !valid_email(&email) { return err(400, "Email tidak valid"); }
    if body.password.len() < 8 || body.password.len() > 128 { return err(400, "Kata sandi minimal 8 karakter"); }
    let name = body.name.trim();
    if name.is_empty() || name.len() > 80 { return err(400, "Nama wajib diisi"); }
    let d = db(&ctx.env)?;
    if q_one(&d, "SELECT id FROM users WHERE email = ?", &[s(&email)]).await?.is_some() {
        return err(409, "Email sudah terdaftar");
    }
    let role = "customer"; // never grant privileges based on self-asserted email
    let referrer = match body.referral.as_deref().map(|r| r.trim().to_uppercase()).filter(|r| !r.is_empty()) {
        Some(code) => q_one(&d, "SELECT user_id FROM referral_codes WHERE code = ?", &[s(&code)]).await?.map(|_| code),
        None => None,
    };
    let id = new_id();
    let now = now_iso();
    d.batch(vec![
        stmt(&d, "INSERT INTO users (id, email, name, password_hash, role, referred_by, created_at) VALUES (?,?,?,?,?,?,?)",
            &[s(&id), s(&email), s(name), s(&hash_password(&body.password).await?), s(role), os(referrer.as_deref()), s(&now)])?,
        stmt(&d, "INSERT INTO referral_codes (user_id, code, created_at) VALUES (?,?,?)", &[s(&id), s(&rand_code(7)), s(&now)])?,
    ]).await?;
    audit(&ctx.env, Some(&id), "auth.register", &id, json!({ "role": role }), &ip).await;
    create_session(&ctx.env, &id, json!({ "id": id, "email": email, "name": name, "role": role })).await
}

#[derive(Deserialize)]
struct LoginIn { email: String, password: String }

pub async fn login(mut req: Request, ctx: Ctx) -> Result<Response> {
    if var(&ctx.env,"AUTH_GOOGLE_ONLY") == "true" { return err(403,"Gunakan akun Google untuk masuk."); }
    let ip = client_ip(&req);
    if rate_limited(&ctx.env, &format!("auth:{}", ip)).await { return err(429, "Terlalu banyak percobaan. Coba lagi nanti."); }
    let body = crate::guard!(bounded_json::<LoginIn>(&mut req).await);
    let email = body.email.trim().to_lowercase();
    if !valid_email(&email) || body.password.len() > 128 { return err(401, "Email atau kata sandi salah"); }
    let d = db(&ctx.env)?;
    let since = js_sys::Date::new(&wasm_bindgen::JsValue::from_f64((now_ms() - 15 * 60 * 1000) as f64)).to_iso_string();
    let fails = q_one(&d, "SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'auth.login_failed' AND target = ? AND created_at > ?",
        &[s(&email), s(&String::from(since))]).await?.map(|r| vi(&r, "c")).unwrap_or(0);
    if fails >= 10 { return err(429, "Akun dikunci sementara karena terlalu banyak percobaan gagal."); }
    let row = q_one(&d, "SELECT id, email, name, role, status, password_hash FROM users WHERE email = ?", &[s(&email)]).await?;
    match row {
        Some(r) if vs(&r, "status") == "active" && verify_password(&body.password, &vs(&r, "password_hash")).await? => {
            let id = vs(&r, "id");
            create_session(&ctx.env, &id, json!({ "id": id, "email": vs(&r, "email"), "name": vs(&r, "name"), "role": vs(&r, "role") })).await
        }
        _ => {
            audit(&ctx.env, None, "auth.login_failed", &email, json!({}), &ip).await;
            err(401, "Email atau kata sandi salah")
        }
    }
}

pub async fn logout(req: Request, ctx: Ctx) -> Result<Response> {
    if let Some(u) = current_user(&req, &ctx.env).await? {
        let sent = req.headers().get("x-csrf-token")?.unwrap_or_default();
        if !constant_eq(sent.as_bytes(), u.csrf.as_bytes()) { return err(403, "Token keamanan tidak valid"); }
    }
    if let Some(tok) = cookie(&req, "ri_session") {
        exec(&db(&ctx.env)?, "UPDATE sessions SET revoked_at = ? WHERE id = ?", &[n(now_ms()), s(&sha256_hex(tok.as_bytes()))]).await?;
    }
    let (a, b) = session_cookies("", "", 0);
    let mut resp = Response::from_json(&json!({ "ok": true }))?;
    resp.headers_mut().append("set-cookie", &a)?;
    resp.headers_mut().append("set-cookie", &b)?;
    Ok(resp)
}

pub async fn me(req: Request, ctx: Ctx) -> Result<Response> {
    match current_user(&req, &ctx.env).await? {
        Some(u) => {
            let d = db(&ctx.env)?;
            let code = q_one(&d, "SELECT code FROM referral_codes WHERE user_id = ?", &[s(&u.id)]).await?.map(|r| vs(&r, "code"));
            let profile = q_one(&d,"SELECT phone,referred_by, password_hash LIKE 'pbkdf2_sha256$%' AS has_password FROM users WHERE id=?",&[s(&u.id)]).await?.unwrap_or(Value::Null);
            ok(json!({ "user": { "id": u.id, "email": u.email, "name": u.name, "role": u.role, "referral_code": code,"referred_by":profile["referred_by"], "phone": profile["phone"], "has_password": vi(&profile,"has_password")==1 }, "csrf": u.csrf }))
        }
        None => ok(json!({ "user": null })),
    }
}

#[derive(Deserialize)]
struct ProfileIn { name: Option<String>, phone: Option<String>, current_password: Option<String>, new_password: Option<String> }

pub async fn update_profile(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = crate::guard!(require_user(&req, &ctx.env).await);
    let body = crate::guard!(bounded_json::<ProfileIn>(&mut req).await);
    let d = db(&ctx.env)?;
    let mut changes = vec![];
    if let Some(name) = body.name.as_deref() {
        let name = name.trim();
        if name.is_empty() || name.len() > 80 { return err(400, "Nama tidak valid"); }
        changes.push(stmt(&d, "UPDATE users SET name=? WHERE id=?", &[s(name),s(&u.id)])?);
    }
    if let Some(phone) = body.phone.as_deref() {
        let phone = phone.trim();
        if phone.len() > 32 || !phone.chars().all(|c| c.is_ascii_digit() || "+ -()".contains(c)) { return err(400,"Nomor telepon tidak valid"); }
        changes.push(stmt(&d, "UPDATE users SET phone=? WHERE id=?", &[os(if phone.is_empty() { None } else { Some(phone) }),s(&u.id)])?);
    }
    let mut password_changed = false;
    match (body.current_password, body.new_password) {
        (Some(cur), Some(newp)) => {
            if rate_limited(&ctx.env,&format!("password:{}",u.id)).await { return err(429,"Terlalu banyak percobaan"); }
            if newp.len() < 8 || newp.len() > 128 || cur.len() > 128 { return err(400,"Kata sandi baru minimal 8 karakter"); }
            let row = q_one(&d,"SELECT password_hash FROM users WHERE id=?",&[s(&u.id)]).await?.unwrap_or(Value::Null);
            if !verify_password(&cur,&vs(&row,"password_hash")).await? { return err(400,"Kata sandi saat ini salah"); }
            changes.push(stmt(&d,"UPDATE users SET password_hash=? WHERE id=?",&[s(&hash_password(&newp).await?),s(&u.id)])?);
            changes.push(stmt(&d,"UPDATE sessions SET revoked_at=? WHERE user_id=? AND csrf<>?",&[n(now_ms()),s(&u.id),s(&u.csrf)])?);
            password_changed = true;
        }
        (None,None) => {},
        _ => return err(400,"Isi kedua kolom kata sandi untuk mengubahnya"),
    }
    if !changes.is_empty() { d.batch(changes).await?; }
    if password_changed { audit(&ctx.env,Some(&u.id),"auth.password_changed",&u.id,json!({}),&client_ip(&req)).await; }
    ok(json!({"ok":true}))
}
