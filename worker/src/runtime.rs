use crate::util::*;
use serde_json::{json, Value};
use worker::*;

const SDK: &str = include_str!("sdk.js");
const IMMUTABLE: &str = "public, max-age=31536000, immutable";

fn origin(env: &Env) -> String { var(env, "PUBLIC_ORIGIN").trim_end_matches('/').to_string() }
fn rt_origin(env: &Env) -> String {
    let r = var(env, "RUNTIME_ORIGIN");
    if r.is_empty() { origin(env) } else { r.trim_end_matches('/').to_string() }
}

fn bytes_response(bytes: Vec<u8>, ct: &str, cache: &str) -> Result<Response> {
    let mut r = Response::from_bytes(bytes)?;
    let h = r.headers_mut();
    h.set("content-type", ct)?;
    h.set("cache-control", cache)?;
    h.set("x-content-type-options", "nosniff")?;
    h.set("cross-origin-resource-policy", "cross-origin")?;
    if ct.starts_with("image/svg") {
        h.set("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")?;
    }
    Ok(r)
}

fn safe_path(p: &str) -> bool {
    !p.is_empty() && !p.contains("..") && !p.starts_with('/') && !p.contains('\\') && p.len() < 200
}

pub async fn sdk(_req: Request, _ctx: Ctx) -> Result<Response> {
    bytes_response(SDK.as_bytes().to_vec(), "text/javascript; charset=utf-8", "public, max-age=3600")
}

pub async fn runtime_file(_req: Request, ctx: Ctx) -> Result<Response> {
    let vid = ctx.param("vid").cloned().unwrap_or_default();
    let path = ctx.param("path").cloned().unwrap_or_default();
    if !safe_path(&path) || path == "index.html" || path == "manifest.json" { return err(404, "Tidak ditemukan"); }
    match r2_get(&ctx.env.bucket("PUBLIC")?, &format!("rt/{}/{}", vid, path)).await? {
        Some((b, ct)) => bytes_response(b, &ct, IMMUTABLE),
        None => err(404, "Tidak ditemukan"),
    }
}

pub async fn quarantine_file(_req: Request, ctx: Ctx) -> Result<Response> {
    let tok = ctx.param("token").cloned().unwrap_or_default();
    let vid = ctx.param("vid").cloned().unwrap_or_default();
    let path = ctx.param("path").cloned().unwrap_or_default();
    if !verify_token(&ctx.env, &tok, &format!("q:{}", vid)) || !safe_path(&path) { return err(403, "Akses pratinjau kedaluwarsa"); }
    match r2_get(&ctx.env.bucket("PRIVATE")?, &format!("quarantine/{}/{}", vid, path)).await? {
        Some((b, ct)) => bytes_response(b, &ct, "private, no-store"),
        None => err(404, "Tidak ditemukan"),
    }
}

pub async fn public_object(req: Request, ctx: Ctx) -> Result<Response> {
    let key = ctx.param("key").cloned().unwrap_or_default();
    if safe_path(&key) && key.starts_with("media/") { return customer_media(req,ctx,&key).await; }
    let allowed = ["themes/", "thumbs/"].iter().any(|p| key.starts_with(p));
    if !allowed || !safe_path(&key) { return err(404, "Tidak ditemukan"); }
    match r2_get(&ctx.env.bucket("PUBLIC")?, &key).await? {
        Some((b, ct)) => bytes_response(b, &ct, IMMUTABLE),
        None => err(404, "Tidak ditemukan"),
    }
}

// Check D1 and the exact published snapshot before serving each private media object.
// The former public bucket is a migration fallback ONLY after authorization.
async fn customer_media(req: Request, ctx: Ctx, key: &str) -> Result<Response> {
    let d=db(&ctx.env)?;
    let Some(row)=q_one(&d,"SELECT i.id,i.owner_id,i.slug,i.status,i.active_until,i.snapshot_key,i.published_revision,e.status AS entitlement_status FROM invitation_media m JOIN invitations i ON i.id=m.invitation_id AND i.owner_id=m.user_id JOIN invitation_entitlements e ON e.invitation_id=i.id JOIN users u ON u.id=i.owner_id WHERE m.r2_key=? AND i.deleted_at IS NULL AND u.status='active' AND e.status='active'",&[s(key)]).await? else { return err(404,"Tidak ditemukan") };
    let id=vs(&row,"id");
    let owner=crate::auth::current_user(&req,&ctx.env).await?.is_some_and(|u|u.id==vs(&row,"owner_id"));
    let token=query_param(&req,"pt").unwrap_or_default();
    let preview=verify_token(&ctx.env,&token,&format!("inv:{}",id));
    let live=if !owner && !preview && vs(&row,"status")=="published" && voi(&row,"active_until").is_none_or(|t|t>now_ms()) {
        match read_snapshot(&ctx.env,&row).await? {
            Some(snap) => crate::customer_data::references_media(&snap["payload"]["data"],key),
            None => false
        }
    } else { false };
    if !owner && !preview && !live { return err(404,"Tidak ditemukan"); }
    let object=match r2_get(&ctx.env.bucket("PRIVATE")?,key).await? {
        Some(v)=>Some(v),None=>r2_get(&ctx.env.bucket("PUBLIC")?,key).await?
    };
    match object {
        Some((b,ct))=>bytes_response(b,&ct,"private, no-store"),
        None=>err(404,"Tidak ditemukan")
    }
}

pub async fn read_snapshot(env: &Env, row: &Value) -> Result<Option<Value>> {
    let mut key=vs(row,"snapshot_key");
    if key.is_empty() { key=format!("snap/{}.json",vs(row,"slug")); }
    let Some((bytes,_))=r2_get(&env.bucket("PRIVATE")?,&key).await? else { return Ok(None) };
    let snap: Value=serde_json::from_slice(&bytes).unwrap_or(json!({}));
    if vs(&snap,"invitation_id") != vs(row,"id") || vi(&snap,"revision") != vi(row,"published_revision") || voi(&snap,"active_until").is_some_and(|t|t<=now_ms()) { return Ok(None); }
    Ok(Some(snap))
}

// An explicitly configured staging alias may render its own previews.
// Never reflect an arbitrary Host, query parameter, or Origin header into CSP.
fn select_parent_origin(primary: &str, alias: &str, requested: &str) -> String {
    if !alias.is_empty() && requested == alias
        && Url::parse(alias).ok().is_some_and(|u| u.scheme() == "https"
            && u.origin().ascii_serialization() == alias
            && u.username().is_empty() && u.password().is_none()) {
        alias.to_string()
    } else {
        primary.to_string()
    }
}

fn render_parent_origin(env: &Env, req: &Request) -> String {
    let requested = req.url().ok().map(|u| u.origin().ascii_serialization()).unwrap_or_default();
    select_parent_origin(&origin(env), &var(env, "RENDER_PARENT_ORIGIN_ALIAS"), &requested)
}

fn csp(env: &Env, nonce: &str, parent_origin: &str) -> String {
    let rt = rt_origin(env);
    format!(
        "default-src 'none'; script-src {rt}/api/rt/ 'nonce-{nonce}'; style-src {rt}/api/rt/ 'unsafe-inline' https://fonts.googleapis.com; font-src {rt}/api/rt/ https://fonts.gstatic.com; img-src {rt}/api/rt/ {rt}/api/pub/ data: blob:; media-src {rt}/api/rt/ {rt}/api/pub/; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri {rt}/api/rt/; form-action 'none'; frame-ancestors {app}; sandbox allow-scripts",
        rt = rt, nonce = nonce, app = parent_origin
    )
}

pub fn build_html(env: &Env, req: &Request, index: &str, base: &str, payload: &Value, cache: &str) -> Result<Response> {
    let nonce = rand_hex(12);
    let parent_origin = render_parent_origin(env, req);
    let mut payload = payload.clone();
    payload["parentOrigin"] = json!(parent_origin);
    let data = payload.to_string().replace('<', "\\u003c").replace('\u{2028}', "\\u2028").replace('\u{2029}', "\\u2029");
    let inject = format!(
        "<base href=\"{}\"><script nonce=\"{}\">window.__RYNE__={};</script><script src=\"{}/api/rt/sdk.js?v=7\"></script>",
        base, nonce, data, rt_origin(env)
    );
    let lower = index.to_ascii_lowercase();
    let html = match lower.find("<head").and_then(|i| lower[i..].find('>').map(|j| i + j + 1)) {
        Some(pos) => format!("{}{}{}", &index[..pos], inject, &index[pos..]),
        None => format!("<!doctype html><html><head>{}</head><body>{}</body></html>", inject, index),
    };
    let mut r = Response::from_html(html)?;
    let h = r.headers_mut();
    h.set("content-security-policy", &csp(env, &nonce, &parent_origin))?;
    h.set("x-content-type-options", "nosniff")?;
    h.set("referrer-policy", "no-referrer")?;
    h.set("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()")?;
    h.set("cache-control", cache)?;
    Ok(r)
}

fn message_page(env: &Env, req: &Request, title: &str, text: &str) -> Result<Response> {
    let html = format!("<!doctype html><html><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><style>body{{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Georgia,serif;background:#f4efe8;color:#2a2420;text-align:center;padding:24px}}h1{{font-weight:400}}</style></head><body><div><h1>{}</h1><p>{}</p></div></body></html>", title, text);
    build_html(env, req, &html, &format!("{}/api/rt/", rt_origin(env)), &json!({}), "no-store")
}

pub async fn category_sample(d: &D1Database, code: &str) -> Result<(Value, Value)> {
    let row = q_one(d, "SELECT labels_json, sample_json FROM event_categories WHERE code = ?", &[s(code)]).await?.unwrap_or(json!({}));
    let labels = serde_json::from_str(&vs(&row, "labels_json")).unwrap_or(json!({}));
    let sample = serde_json::from_str(&vs(&row, "sample_json")).unwrap_or(json!({}));
    Ok((labels, sample))
}

async fn load_index(env: &Env, vid: &str, quarantined: bool) -> Result<Option<String>> {
    let (bucket, key) = if quarantined { (env.bucket("PRIVATE")?, format!("quarantine/{}/index.html", vid)) } else { (env.bucket("PUBLIC")?, format!("rt/{}/index.html", vid)) };
    Ok(r2_get(&bucket, &key).await?.map(|(b, _)| String::from_utf8_lossy(&b).to_string()))
}

pub fn base_for(env: &Env, vid: &str, status: &str) -> String {
    if status == "approved" { format!("{}/api/rt/v/{}/", rt_origin(env), vid) }
    else { format!("{}/api/rt/q/{}/{}/", rt_origin(env), sign_token(env, &format!("q:{}", vid), 2 * 3600 * 1000), vid) }
}

pub async fn demo_payload(d: &D1Database, theme: &Value, mode: &str, origin: &str) -> Result<Value> {
    let (labels, mut data) = category_sample(d, &vs(theme, "category_code")).await?;
    let demo: Value = serde_json::from_str(&vs(theme, "demo_json")).unwrap_or(json!({}));
    deep_merge(&mut data, &demo);
    data["contract"] = json!("ryne.data@1");
    data["labels"] = labels;
    data["invitation"]["category"] = json!(vs(theme, "category_code"));
    let overrides: Value = serde_json::from_str(&vs(theme, "overrides_json")).unwrap_or(json!({}));
    let assets: Value = serde_json::from_str(&vs(theme, "assets_json")).unwrap_or(json!({}));
    let manifest: Value = serde_json::from_str(&vs(theme, "manifest_json")).unwrap_or(json!({}));
    let background_photo = crate::customer_data::supports_background(&manifest);
    Ok(json!({ "mode": mode, "data": data, "theme": overrides, "assets": assets, "master": manifest["id"], "background_photo": background_photo, "parentOrigin": origin }))
}

const THEME_Q: &str = "SELECT t.*, v.status AS version_status, v.assets_json, v.manifest_json FROM themes t JOIN template_versions v ON v.id = t.template_version_id";

pub async fn render_theme(req: Request, ctx: Ctx) -> Result<Response> {
    let slug = ctx.param("slug").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(theme) = q_one(&d, &format!("{} WHERE t.slug = ?", THEME_Q), &[s(&slug)]).await? else { return message_page(&ctx.env, &req, "Tidak ditemukan", "Template ini tidak tersedia.") };
    let pt = query_param(&req, "pt").unwrap_or_default();
    let privileged = verify_token(&ctx.env, &pt, &format!("theme:{}", vs(&theme, "id")));
    let public = vs(&theme, "status") == "published" && vs(&theme, "version_status") == "approved";
    if !public && !privileged { return message_page(&ctx.env, &req, "Belum tersedia", "Template ini belum dipublikasikan."); }
    let vid = vs(&theme, "template_version_id");
    let vstatus = vs(&theme, "version_status");
    let Some(index) = load_index(&ctx.env, &vid, vstatus != "approved").await? else { return message_page(&ctx.env, &req, "Tidak ditemukan", "Berkas template tidak ditemukan.") };
    let payload = demo_payload(&d, &theme, if privileged { "preview" } else { "demo" }, &origin(&ctx.env)).await?;
    let cache = if privileged { "private, no-store" } else { "public, max-age=120" };
    build_html(&ctx.env, &req, &index, &base_for(&ctx.env, &vid, &vstatus), &payload, cache)
}

pub async fn render_version(req: Request, ctx: Ctx) -> Result<Response> {
    let vid = ctx.param("vid").cloned().unwrap_or_default();
    let pt = query_param(&req, "pt").unwrap_or_default();
    if !verify_token(&ctx.env, &pt, &format!("q:{}", vid)) { return message_page(&ctx.env, &req, "Akses ditolak", "Tautan pratinjau tidak valid."); }
    let d = db(&ctx.env)?;
    let Some(v) = q_one(&d, "SELECT status, manifest_json, assets_json FROM template_versions WHERE id = ?", &[s(&vid)]).await? else { return err(404, "Tidak ditemukan") };
    let manifest: Value = serde_json::from_str(&vs(&v, "manifest_json")).unwrap_or(json!({}));
    let cat = manifest["category"].as_str().unwrap_or("wedding").to_string();
    let fake = json!({ "category_code": cat, "demo_json": "{}", "overrides_json": "{}", "assets_json": vs(&v, "assets_json"), "manifest_json": vs(&v, "manifest_json") });
    let payload = demo_payload(&d, &fake, "preview", &origin(&ctx.env)).await?;
    let st = vs(&v, "status");
    let Some(index) = load_index(&ctx.env, &vid, st != "approved").await? else { return err(404, "Berkas tidak ditemukan") };
    build_html(&ctx.env, &req, &index, &base_for(&ctx.env, &vid, &st), &payload, "private, no-store")
}

pub async fn render_draft(req: Request, ctx: Ctx) -> Result<Response> {
    let id = ctx.param("id").cloned().unwrap_or_default();
    let pt = query_param(&req, "pt").unwrap_or_default();
    if !verify_token(&ctx.env, &pt, &format!("inv:{}", id)) { return message_page(&ctx.env, &req, "Akses ditolak", "Tautan pratinjau tidak valid."); }
    let d = db(&ctx.env)?;
    let Some(inv) = q_one(&d, "SELECT i.*, t.overrides_json, t.template_version_id, v.status AS version_status, v.assets_json, v.manifest_json FROM invitations i JOIN themes t ON t.id = i.theme_id JOIN template_versions v ON v.id = t.template_version_id JOIN invitation_entitlements e ON e.invitation_id=i.id JOIN users u ON u.id=i.owner_id WHERE i.id = ? AND i.deleted_at IS NULL AND e.status <> 'revoked' AND u.status='active'", &[s(&id)]).await? else { return err(404, "Tidak ditemukan") };
    let mut payload = invitation_payload(&d, &inv, "preview", &origin(&ctx.env)).await?;
    crate::customer_data::sign_media(&mut payload["data"],&pt);
    let vid = vs(&inv, "template_version_id");
    let st = vs(&inv, "version_status");
    let Some(index) = load_index(&ctx.env, &vid, st != "approved").await? else { return err(404, "Berkas tidak ditemukan") };
    build_html(&ctx.env, &req, &index, &base_for(&ctx.env, &vid, &st), &payload, "private, no-store")
}

pub async fn invitation_payload(d: &D1Database, inv: &Value, mode: &str, origin: &str) -> Result<Value> {
    let (labels, _) = category_sample(d, &vs(inv, "category_code")).await?;
    let raw: Value = serde_json::from_str(&vs(inv, "data_json")).unwrap_or(json!({}));
    let mut data = crate::customer_data::public_data(&raw).unwrap_or(json!({}));
    data["contract"] = json!("ryne.data@1");
    data["labels"] = labels;
    data["invitation"] = json!({ "id": vs(inv, "id"), "slug": vs(inv, "slug"), "title": vs(inv, "title"), "category": vs(inv, "category_code") });
    let overrides: Value = serde_json::from_str(&vs(inv, "overrides_json")).unwrap_or(json!({}));
    let assets: Value = serde_json::from_str(&vs(inv, "assets_json")).unwrap_or(json!({}));
    let manifest: Value = serde_json::from_str(&vs(inv, "manifest_json")).unwrap_or(json!({}));
    let background_photo = crate::customer_data::supports_background(&manifest);
    if !background_photo { if let Some(obj) = data.as_object_mut() { obj.remove("background"); } }
    Ok(json!({ "mode": mode, "data": data, "theme": overrides, "assets": assets, "master": manifest["id"], "background_photo": background_photo, "parentOrigin": origin }))
}

pub async fn live_snapshot(env: &Env, slug: &str) -> Result<Option<Value>> {
    let d=db(env)?;
    let Some(row)=q_one(&d,"SELECT i.id,i.slug,i.snapshot_key,i.published_revision,i.active_until FROM invitations i JOIN invitation_entitlements e ON e.invitation_id=i.id JOIN users u ON u.id=i.owner_id WHERE i.slug=? AND i.status='published' AND i.deleted_at IS NULL AND (i.active_until IS NULL OR i.active_until>?) AND e.status='active' AND u.status='active'",&[s(slug),n(now_ms())]).await? else {return Ok(None)};
    read_snapshot(env,&row).await
}

pub async fn render_invitation(req: Request, ctx: Ctx) -> Result<Response> {
    let slug=ctx.param("slug").cloned().unwrap_or_default();
    let Some(snap)=live_snapshot(&ctx.env,&slug).await? else {
        return message_page(&ctx.env, &req, "Undangan tidak tersedia","Undangan ini belum dipublikasikan atau sudah tidak aktif.");
    };
    let vid=vs(&snap,"template_version_id");
    let Some(index)=load_index(&ctx.env,&vid,false).await? else { return message_page(&ctx.env, &req, "Tidak tersedia","Template undangan tidak ditemukan."); };
    let mut payload=snap["payload"].clone();
    // Old snapshots may have been created before the allowlist.
    let mut data=crate::customer_data::public_data(&payload["data"]).unwrap_or(json!({}));
    for key in ["contract","labels","invitation"] {
        // Legacy metadata was overwritten by the server during publication.
        data[key]=payload["data"][key].clone();
    }
    payload["data"]=data;
    payload["parentOrigin"]=json!(origin(&ctx.env));
    build_html(&ctx.env, &req, &index,&base_for(&ctx.env,&vid,"approved"),&payload,"private, no-store")
}

pub async fn purge_invitation(env: &Env, slug: &str) {
    let key = format!("{}/api/render/inv/{}", rt_origin(env), slug);
    let _ = Cache::default().delete(key.as_str(), false).await;
}


#[cfg(test)]
mod origin_tests {
    use super::select_parent_origin;
    #[test]
    fn only_explicit_alias_can_change_frame_parent() {
        let primary = "https://old.example";
        let alias = "https://staging.example";
        assert_eq!(select_parent_origin(primary, alias, alias), alias);
        assert_eq!(select_parent_origin(primary, alias, primary), primary);
        assert_eq!(select_parent_origin(primary, alias, "https://evil.example"), primary);
        assert_eq!(select_parent_origin(primary, "", alias), primary);
        assert_eq!(select_parent_origin(primary, "https://staging.example/path", "https://staging.example/path"), primary);
        assert_eq!(select_parent_origin(primary, "http://staging.example", "http://staging.example"), primary);
        assert_eq!(select_parent_origin(primary, "https://staging.example;frame-ancestors *", "https://staging.example;frame-ancestors *"), primary);
    }
}
