// Authorization-code OIDC; all Google tokens remain server-side.
use crate::auth::{cookie, redirect_session, valid_email};
use crate::util::*;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64URL, Engine};
use js_sys::{Array, Function, Promise, Reflect, Uint8Array};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use wasm_bindgen::{JsCast, JsValue};
use wasm_bindgen_futures::JsFuture;
use worker::*;

const AUTH: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN: &str = "https://oauth2.googleapis.com/token";
const JWKS: &str = "https://www.googleapis.com/oauth2/v3/certs";
const COOKIE: &str = "ri_oauth_state";
const TTL_MS: i64 = 600_000;

struct Config { client: String, secret: String, redirect: String }
fn config(env: &Env) -> Option<Config> {
    let client = var(env, "GOOGLE_CLIENT_ID");
    // Secrets only: do not accept a public Vite variable.
    let secret = env.secret("GOOGLE_CLIENT_SECRET").ok()?.to_string();
    let origin = var(env, "PUBLIC_ORIGIN").trim_end_matches('/').to_string();
    let url = Url::parse(&origin).ok()?;
    if !(url.scheme() == "https" || (url.scheme() == "http" && url.host_str() == Some("localhost")))
        || url.host_str().is_none() || url.path() != "/" || url.query().is_some()
        || url.fragment().is_some() || !url.username().is_empty() || url.password().is_some()
        || !client.ends_with(".apps.googleusercontent.com") || secret.trim().is_empty() {
        return None;
    }
    Some(Config { client, secret, redirect: format!("{}/api/auth/google/callback", origin) })
}

fn next_path(raw: &str) -> String {
    let path = raw.split('?').next().unwrap_or("");
    let allowed = ["/dashboard", "/checkout", "/editor", "/tamu", "/admin"];
    if raw.len() <= 1024 && !raw.contains('\\') && !raw.chars().any(char::is_control)
        && allowed.iter().any(|p| path == *p || path.starts_with(&format!("{}/", p))) {
        raw.to_string()
    } else { "/dashboard".into() }
}

fn redirect(location: &str) -> Result<Response> {
    let mut response = Response::empty()?.with_status(303);
    response.headers_mut().set("location", location)?;
    response.headers_mut().set("cache-control", "no-store")?;
    response.headers_mut().set("referrer-policy", "no-referrer")?;
    Ok(response)
}
fn state_cookie(state: &str, age: i64) -> String {
    format!("{}={}; Path=/api/auth/google; HttpOnly; Secure; SameSite=Lax; Max-Age={}", COOKIE, state, age)
}
fn finish_error(reason: &str) -> Result<Response> {
    let mut r = redirect(&format!("/masuk?google_error={}", reason))?;
    r.headers_mut().append("set-cookie", &state_cookie("", 0))?;
    Ok(r)
}

pub async fn providers(_req: Request, ctx: Ctx) -> Result<Response> {
    ok(json!({ "google": config(&ctx.env).is_some(), "password": var(&ctx.env,"AUTH_GOOGLE_ONLY") != "true" }))
}

pub async fn start(req: Request, ctx: Ctx) -> Result<Response> {
    let Some(c) = config(&ctx.env) else { return finish_error("unavailable") };
    // OAuth state is a host-only cookie. Canonicalize an explicitly configured staging
    // alias *before* setting it so Google returns to the same host.
    let canonical = var(&ctx.env,"PUBLIC_ORIGIN").trim_end_matches('/').to_string();
    let request_url = req.url()?;
    let request_origin = request_url.origin().ascii_serialization();
    if request_origin != canonical {
        if request_origin != var(&ctx.env,"RENDER_PARENT_ORIGIN_ALIAS") { return err(403,"Domain login tidak diizinkan"); }
        let mut target = Url::parse(&format!("{}/api/auth/google/start",canonical)).map_err(|_| Error::RustError("Invalid OAuth origin".into()))?;
        if let Some(query) = request_url.query() { target.set_query(Some(query)); }
        return redirect(target.as_str());
    }

    if rate_limited(&ctx.env, &format!("oauth:{}", client_ip(&req))).await { return err(429, "Coba lagi nanti"); }
    let d = db(&ctx.env)?;
    let state = rand_hex(32);
    let nonce = rand_hex(32);
    let verifier = rand_hex(32);
    let challenge = B64URL.encode(Sha256::digest(verifier.as_bytes()));
    let next = next_path(&query_param(&req, "next").unwrap_or_default());
    let referral = query_param(&req, "ref").map(|s| s.trim().to_uppercase())
        .filter(|s| !s.is_empty() && s.len() <= 32 && s.chars().all(|c| c.is_ascii_alphanumeric()));
    // Expired rows never authorize. Opportunistic cleanup also bounds D1 storage.
    exec(&d, "DELETE FROM oauth_states WHERE expires_at <= ?", &[n(now_ms())]).await?;
    exec(&d, "INSERT INTO oauth_states (state_hash, nonce, code_verifier, next_path, referral_code, expires_at) VALUES (?,?,?,?,?,?)",
        &[s(&sha256_hex(state.as_bytes())), s(&nonce), s(&verifier), s(&next), os(referral.as_deref()), n(now_ms() + TTL_MS)]).await?;
    let mut url = Url::parse(AUTH).map_err(|_| Error::RustError("Invalid OAuth endpoint".into()))?;
    url.query_pairs_mut()
        .append_pair("client_id", &c.client).append_pair("redirect_uri", &c.redirect)
        .append_pair("response_type", "code").append_pair("scope", "openid email profile")
        .append_pair("state", &state).append_pair("nonce", &nonce)
        .append_pair("code_challenge", &challenge).append_pair("code_challenge_method", "S256");
    let mut r = redirect(url.as_str())?;
    r.headers_mut().append("set-cookie", &state_cookie(&state, TTL_MS / 1000))?;
    Ok(r)
}

async fn exchange(code: &str, c: &Config, verifier: &str) -> Result<Value> {
    let mut url = Url::parse(TOKEN).map_err(|_| Error::RustError("Invalid token endpoint".into()))?;
    url.query_pairs_mut()
        .append_pair("code", code).append_pair("client_id", &c.client)
        .append_pair("client_secret", &c.secret).append_pair("redirect_uri", &c.redirect)
        .append_pair("grant_type", "authorization_code").append_pair("code_verifier", verifier);
    let form = url.query().unwrap_or("").to_string();
    let headers = Headers::new();
    headers.set("content-type", "application/x-www-form-urlencoded")?;
    // Manual redirect handling works on the pinned Workers compatibility date.
    // Never follow redirects with the authorization code or client secret; require HTTP 200.
    let mut init = RequestInit::new();
    init.with_method(Method::Post).with_headers(headers).with_body(Some(JsValue::from_str(&form)))
        .with_redirect(RequestRedirect::Manual);
    let mut response = Fetch::Request(Request::new_with_init(TOKEN, &init)?).send().await?;
    if response.status_code() != 200 {
        let status = response.status_code();
        // Allowlist only the error category, never log provider bodies, codes, tokens or secrets.
        let category = match response.json::<Value>().await.ok().as_ref().and_then(|v| v["error"].as_str()) {
            Some("invalid_client") => "invalid_client",
            Some("invalid_grant") => "invalid_grant",
            Some("redirect_uri_mismatch") => "redirect_uri_mismatch",
            Some("unauthorized_client") => "unauthorized_client",
            _ => "other",
        };
        console_warn!("oauth.exchange_http_status={} category={}", status, category);
        return Err(Error::RustError("Google exchange failed".into()));
    }
    response.json().await
}

fn js_failure(_: JsValue) -> Error { Error::RustError("Google signature verification failed".into()) }
async fn crypto_call(subtle: &JsValue, method: &str, args: &Array) -> Result<JsValue> {
    let f = Reflect::get(subtle, &JsValue::from_str(method)).map_err(js_failure)?
        .dyn_into::<Function>().map_err(js_failure)?;
    let promise = f.apply(subtle, args).map_err(js_failure)?.dyn_into::<Promise>().map_err(js_failure)?;
    JsFuture::from(promise).await.map_err(js_failure)
}
async fn verify_signature(jwk: &Value, message: &str, signature: &[u8]) -> Result<bool> {
    let crypto = Reflect::get(&js_sys::global(), &JsValue::from_str("crypto")).map_err(js_failure)?;
    let subtle = Reflect::get(&crypto, &JsValue::from_str("subtle")).map_err(js_failure)?;
    let key = js_sys::JSON::parse(&jwk.to_string()).map_err(js_failure)?;
    let alg = js_sys::JSON::parse(r#"{"name":"RSASSA-PKCS1-v1_5","hash":"SHA-256"}"#).map_err(js_failure)?;
    let usage = Array::new(); usage.push(&JsValue::from_str("verify"));
    let args = Array::new();
    args.push(&JsValue::from_str("jwk")); args.push(&key); args.push(&alg);
    args.push(&JsValue::FALSE); args.push(&usage);
    let imported = crypto_call(&subtle, "importKey", &args).await?;
    let args = Array::new();
    args.push(&JsValue::from_str("RSASSA-PKCS1-v1_5")); args.push(&imported);
    args.push(&Uint8Array::from(signature)); args.push(&Uint8Array::from(message.as_bytes()));
    Ok(crypto_call(&subtle, "verify", &args).await?.as_bool() == Some(true))
}

fn decode_json(part: &str) -> Option<Value> { serde_json::from_slice(&B64URL.decode(part).ok()?).ok() }
fn claims_valid(v: &Value, client: &str, nonce: &str, now: i64) -> bool {
    let iss = v["iss"].as_str().unwrap_or("");
    let exp = v["exp"].as_i64().unwrap_or(0);
    let iat = v["iat"].as_i64().unwrap_or(0);
    let sub = v["sub"].as_str().unwrap_or("");
    let email = v["email"].as_str().unwrap_or("");
    let audience = v["aud"].as_str() == Some(client) ||
        v["aud"].as_array().map(|a| a.len() == 1 && a[0].as_str() == Some(client)).unwrap_or(false);
    matches!(iss, "accounts.google.com" | "https://accounts.google.com") && audience
        && (v.get("azp").is_none() || v["azp"].as_str() == Some(client))
        && exp > now && iat > 0 && iat <= now + 60 && iat >= now - 900
        && v["nonce"].as_str() == Some(nonce)
        && !sub.is_empty() && sub.len() <= 255 && v["email_verified"].as_bool() == Some(true)
        && valid_email(email)
}
async fn verify_id_token(token: &str, c: &Config, nonce: &str) -> Result<Option<Value>> {
    if token.len() > 16_384 { return Ok(None); }
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 3 { return Ok(None); }
    let (Some(header), Some(claims), Ok(sig)) = (decode_json(parts[0]), decode_json(parts[1]), B64URL.decode(parts[2])) else { return Ok(None) };
    if header["alg"].as_str() != Some("RS256") || !claims_valid(&claims, &c.client, nonce, now_ms() / 1000) { return Ok(None); }
    let Some(kid) = header["kid"].as_str() else { return Ok(None) };
    let mut init = RequestInit::new();
    init.with_method(Method::Get).with_redirect(RequestRedirect::Manual);
    let mut response = Fetch::Request(Request::new_with_init(JWKS, &init)?).send().await?;
    if response.status_code() != 200 { console_warn!("oauth.jwks_http_status={}", response.status_code()); return Ok(None); }
    let keys: Value = response.json().await?;
    let Some(jwk) = keys["keys"].as_array().and_then(|ks| ks.iter().find(|k|
        k["kid"].as_str() == Some(kid) && k["kty"].as_str() == Some("RSA")
        && k["alg"].as_str() == Some("RS256") && k["use"].as_str() == Some("sig"))) else { return Ok(None) };
    if verify_signature(jwk, &format!("{}.{}", parts[0], parts[1]), &sig).await? { Ok(Some(claims)) } else { Ok(None) }
}

pub async fn callback(req: Request, ctx: Ctx) -> Result<Response> {
    let Some(c) = config(&ctx.env) else { return finish_error("unavailable") };
    let state = query_param(&req, "state").unwrap_or_default();
    let browser = cookie(&req, COOKIE).unwrap_or_default();
    if state.len() != 64 || !constant_eq(state.as_bytes(), browser.as_bytes()) { return finish_error("invalid"); }
    let d = db(&ctx.env)?;
    let hash = sha256_hex(state.as_bytes());
    let Some(attempt) = q_one(&d, "SELECT * FROM oauth_states WHERE state_hash = ? AND expires_at > ?", &[s(&hash), n(now_ms())]).await? else { return finish_error("invalid") };
    // Only one callback may consume this attempt even on concurrent requests.
    if exec(&d, "DELETE FROM oauth_states WHERE state_hash = ? AND expires_at > ?", &[s(&hash), n(now_ms())]).await? != 1 {
        return finish_error("invalid");
    }
    if query_param(&req, "error").is_some() { return finish_error("cancelled"); }
    let code = query_param(&req, "code").unwrap_or_default();
    if code.is_empty() || code.len() > 4096 { return finish_error("invalid"); }
    let tokens = match exchange(&code, &c, &vs(&attempt, "code_verifier")).await {
        Ok(t) => t, Err(_) => { console_warn!("oauth.failure_stage=exchange"); return finish_error("failed"); }
    };
    let claims = match verify_id_token(&vs(&tokens, "id_token"), &c, &vs(&attempt, "nonce")).await {
        Ok(Some(v)) => v, _ => { console_warn!("oauth.failure_stage=identity"); return finish_error("failed"); }
    };
    let sub = vs(&claims, "sub");
    let email = vs(&claims, "email").trim().to_lowercase();
    let existing = q_one(&d, "SELECT u.id, u.status FROM auth_identities a JOIN users u ON u.id = a.user_id WHERE a.provider = 'google' AND a.subject = ?", &[s(&sub)]).await?;
    let user_id = if let Some(u) = existing {
        if vs(&u, "status") != "active" { return finish_error("blocked"); }
        vs(&u, "id")
    } else {
        // A legacy password account may have claimed any email; never silently merge.
        if q_one(&d, "SELECT id FROM users WHERE email = ?", &[s(&email)]).await?.is_some() {
            return finish_error("existing");
        }
        let id = new_id();
        let name = vs(&claims, "name").trim().chars().take(80).collect::<String>();
        let name = if name.is_empty() { "Pengguna Google" } else { &name };
        let refcode = vs(&attempt, "referral_code");
        let referred_by = if !refcode.is_empty() && q_one(&d, "SELECT user_id FROM referral_codes WHERE code = ?", &[s(&refcode)]).await?.is_some() { Some(refcode.as_str()) } else { None };
        let now = now_iso();
        // The sentinel is not a password hash and cannot pass verify_password.
        if d.batch(vec![
            stmt(&d, "INSERT INTO users (id,email,name,password_hash,role,referred_by,created_at) VALUES (?,?,?,'google-only','customer',?,?)", &[s(&id), s(&email), s(name), os(referred_by), s(&now)])?,
            stmt(&d, "INSERT INTO auth_identities (provider,subject,user_id,created_at) VALUES ('google',?,?,?)", &[s(&sub), s(&id), s(&now)])?,
            stmt(&d, "INSERT INTO referral_codes (user_id,code,created_at) VALUES (?,?,?)", &[s(&id), s(&rand_code(7)), s(&now)])?,
        ]).await.is_err() { console_warn!("oauth.failure_stage=account_create"); return finish_error("failed"); }
        id
    };
    audit(&ctx.env, Some(&user_id), "auth.google_login", &user_id, json!({}), &client_ip(&req)).await;
    let mut r = redirect(&next_path(&vs(&attempt, "next_path")))?;
    r.headers_mut().append("set-cookie", &state_cookie("", 0))?;
    redirect_session(&ctx.env, &user_id, r).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn redirect_is_local() {
        for v in ["//evil.test", "/\\evil.test", "https://evil.test", "/other", "/dashboard\n"] {
            assert_eq!(next_path(v), "/dashboard");
        }
        assert_eq!(next_path("/checkout?paket=story"), "/checkout?paket=story");
    }
    #[test]
    fn token_checks_claims() {
        let mut v = json!({"iss":"https://accounts.google.com","aud":"client","sub":"123","email":"a@example.com",
            "email_verified":true,"exp":1100,"iat":990,"nonce":"nonce"});
        assert!(claims_valid(&v,"client","nonce",1000));
        for (k,bad) in [("aud",json!("other")),("iss",json!("https://evil.test")),("exp",json!(999)),
            ("nonce",json!("wrong")),("email_verified",json!(false)),("sub",json!("")),("azp",json!("other"))] {
            let old=v[k].take(); v[k]=bad;
            assert!(!claims_valid(&v,"client","nonce",1000),"{k}");
            if old.is_null() { v.as_object_mut().unwrap().remove(k); } else { v[k]=old; }
        }
    }
}

