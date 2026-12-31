use crate::auth::require_admin;
use crate::guard;
use crate::util::*;
use serde_json::{json, Value};
use worker::*;

const PREFIX: &str = "/api/pub/themes/preview-music/";
const MAX_AUDIO: usize = 8 * 1024 * 1024;

// Only exact registered shared music URLs are accepted as customer music.
// Private uploads still go through the invitation's ownership and package checks.
pub async fn lookup(d: &D1Database, src: &str) -> Result<Option<Value>> {
    if !src.starts_with(PREFIX) { return Ok(None); }
    q_one(d, "SELECT id,title,genre,'/api/pub/' || r2_key AS src FROM music_library WHERE r2_key=?",
        &[s(src.strip_prefix("/api/pub/").unwrap_or(""))]).await
}

pub async fn list(_req: Request, ctx: Ctx) -> Result<Response> {
    let rows = q_all(&db(&ctx.env)?, "SELECT id,title,genre,'/api/pub/' || r2_key AS src,bytes FROM music_library ORDER BY created_at DESC,title", &[]).await?;
    ok(json!({"items":rows}))
}

pub async fn upload(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_admin(&req, &ctx.env).await);
    if rate_limited(&ctx.env, &format!("admin-music:{}",u.id)).await { return err(429,"Terlalu banyak unggahan"); }
    if query_param(&req,"licensed").as_deref() != Some("1") { return err(400,"Konfirmasi izin penggunaan musik diperlukan"); }
    let title = query_param(&req,"title").unwrap_or_default().trim().to_string();
    let genre = query_param(&req,"genre").unwrap_or_default().trim().to_string();
    if title.is_empty() || title.chars().count()>120 || genre.is_empty() || genre.chars().count()>80 {
        return err(400,"Judul dan genre musik wajib diisi");
    }
    let bytes = guard!(bounded_body(&mut req,MAX_AUDIO).await);
    if !sniff_audio(&bytes) { return err(415,"Berkas harus MP3"); }
    let d = db(&ctx.env)?;
    let id = new_id();
    let key = format!("themes/preview-music/{}.mp3",id);
    let size = bytes.len() as i64;
    let bucket = ctx.env.bucket("PUBLIC")?;
    r2_put(&bucket,&key,bytes,"audio/mpeg",Some("public, max-age=31536000, immutable")).await?;
    if let Err(e) = exec(&d,"INSERT INTO music_library(id,title,genre,r2_key,bytes,created_at) VALUES (?,?,?,?,?,?)",
        &[s(&id),s(&title),s(&genre),s(&key),n(size),s(&now_iso())]).await {
        let _ = bucket.delete(&key).await;
        return Err(e);
    }
    audit(&ctx.env,Some(&u.id),"music.upload",&id,json!({"title":title,"genre":genre,"bytes":size}),&client_ip(&req)).await;
    ok(json!({"id":id,"title":title,"genre":genre,"src":format!("/api/pub/{}",key),"bytes":size}))
}

pub async fn default_track(d: &D1Database, demo: &str) -> Result<Option<Value>> {
    let data: Value = serde_json::from_str(demo).unwrap_or(json!({}));
    let src = data["music"]["src"].as_str().unwrap_or("");
    Ok(lookup(d,src).await?.map(|v|json!({"src":v["src"],"title":v["title"]})))
}
