use crate::auth::{require_user, User};
use crate::catalog::package_rank;
use crate::runtime::{invitation_payload, purge_invitation};
use crate::util::*;
use crate::guard;
use serde::Deserialize;
use serde_json::{json, Value};
use worker::*;

const MAX_DATA: usize = 96 * 1024;

pub async fn owned(d: &D1Database, u: &User, id: &str) -> Result<Option<Value>> {
    q_one(d, "SELECT i.*, e.id AS entitlement_id, e.package_code, e.status AS entitlement_status, p.rank AS package_rank, p.name AS package_name, p.guest_limit, p.qr_enabled, p.qr_limit, p.gallery_limit, p.storage_mb, p.music_upload, p.active_days FROM invitations i JOIN invitation_entitlements e ON e.invitation_id = i.id JOIN packages p ON p.code = e.package_code WHERE i.id = ? AND i.owner_id = ? AND i.deleted_at IS NULL",
        &[s(id), s(&u.id)]).await
}

async fn theme_allowed(d: &D1Database, slug: &str, rank: i64) -> Result<std::result::Result<Value, &'static str>> {
    let Some(t) = q_one(d, "SELECT t.id, t.slug, t.category_code, t.collection, t.status, v.status AS vstatus FROM themes t JOIN template_versions v ON v.id = t.template_version_id WHERE t.slug = ?", &[s(slug)]).await? else { return Ok(Err("Template tidak ditemukan")) };
    if vs(&t, "status") != "published" || vs(&t, "vstatus") != "approved" { return Ok(Err("Template belum tersedia")); }
    if package_rank(d, &vs(&t, "collection")).await? > rank { return Ok(Err("Template ini memerlukan paket yang lebih tinggi")); }
    Ok(Ok(t))
}

pub async fn entitlements(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let rows = q_all(&db(&ctx.env)?, "SELECT e.id, e.package_code, e.status, e.source, e.invitation_id, e.created_at, p.name AS package_name, p.rank FROM invitation_entitlements e JOIN packages p ON p.code = e.package_code WHERE e.user_id = ? AND e.status <> 'revoked' ORDER BY e.created_at DESC", &[s(&u.id)]).await?;
    ok(json!({ "items": rows }))
}

pub async fn list(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let rows = q_all(&db(&ctx.env)?, "SELECT i.id, i.slug, i.title, i.category_code, i.status, i.active_until, i.published_at, i.updated_at, e.package_code, e.status AS entitlement_status, t.name AS theme_name, t.slug AS theme_slug, t.thumbnail_url, (SELECT COUNT(*) FROM guests g WHERE g.invitation_id = i.id) AS guest_count FROM invitations i JOIN invitation_entitlements e ON e.invitation_id = i.id JOIN themes t ON t.id = i.theme_id WHERE i.owner_id = ? AND i.deleted_at IS NULL ORDER BY i.created_at DESC", &[s(&u.id)]).await?;
    ok(json!({ "items": rows }))
}

#[derive(Deserialize)]
struct CreateIn { entitlement_id: String, theme_slug: String, title: Option<String> }

pub async fn create(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let Ok(body) = req.json::<CreateIn>().await else { return err(400, "Data tidak valid") };
    let d = db(&ctx.env)?;
    let Some(ent) = q_one(&d, "SELECT e.*, p.rank FROM invitation_entitlements e JOIN packages p ON p.code = e.package_code WHERE e.id = ? AND e.user_id = ? AND e.status <> 'revoked'", &[s(&body.entitlement_id), s(&u.id)]).await? else { return err(404, "Hak undangan tidak ditemukan") };
    if !vs(&ent, "invitation_id").is_empty() { return err(409, "Hak undangan ini sudah digunakan"); }
    let theme = match theme_allowed(&d, &body.theme_slug, vi(&ent, "rank")).await? { Ok(t) => t, Err(m) => return err(403, m) };
    let (_, sample) = crate::runtime::category_sample(&d, &vs(&theme, "category_code")).await?;
    let mut data = sample.clone();
    for k in ["gift"] { if let Some(o) = data.get_mut(k) { if let Some(acc) = o.get_mut("accounts") { *acc = json!([]); } } }
    let id = new_id();
    let title = body.title.filter(|t| !t.trim().is_empty()).unwrap_or_else(|| sample["invitation"]["title"].as_str().unwrap_or("Undangan Baru").to_string());
    let slug = format!("{}-{}", slugify(&title), rand_code(5).to_lowercase());
    let now = now_iso();
    let res = d.batch(vec![
        stmt(&d, "INSERT INTO invitations (id, owner_id, slug, title, category_code, theme_id, data_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
            &[s(&id), s(&u.id), s(&slug), s(title.trim()), s(&vs(&theme, "category_code")), s(&vs(&theme, "id")), s(&data.to_string()), s(&now), s(&now)])?,
        stmt(&d, "UPDATE invitation_entitlements SET invitation_id = ? WHERE id = ? AND user_id = ? AND invitation_id IS NULL", &[s(&id), s(&body.entitlement_id), s(&u.id)])?,
    ]).await?;
    let changed = res.get(1).and_then(|r| r.meta().ok().flatten()).and_then(|m| m.changes).unwrap_or(0);
    if changed != 1 {
        exec(&d, "DELETE FROM invitations WHERE id = ?", &[s(&id)]).await?;
        return err(409, "Hak undangan ini sudah digunakan");
    }
    audit(&ctx.env, Some(&u.id), "invitation.create", &id, json!({ "entitlement": body.entitlement_id }), &client_ip(&req)).await;
    ok(json!({ "id": id, "slug": slug }))
}

pub async fn detail(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(mut inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    parse_json_field(&mut inv, &["data_json"]);
    let theme = q_one(&d, "SELECT t.slug, t.name, t.collection, t.category_code, v.manifest_json FROM themes t JOIN template_versions v ON v.id = t.template_version_id WHERE t.id = ?", &[s(&vs(&inv, "theme_id"))]).await?.unwrap_or(json!({}));
    let manifest: Value = serde_json::from_str(&vs(&theme, "manifest_json")).unwrap_or(json!({}));
    let (labels, _) = crate::runtime::category_sample(&d, &vs(&inv, "category_code")).await?;
    let fields = q_one(&d, "SELECT fields_json FROM event_categories WHERE code = ?", &[s(&vs(&inv, "category_code"))]).await?.map(|r| serde_json::from_str::<Value>(&vs(&r, "fields_json")).unwrap_or(json!([]))).unwrap_or(json!([]));
    let media = q_all(&d, "SELECT id, r2_key, kind, bytes, created_at FROM invitation_media WHERE invitation_id = ? ORDER BY created_at", &[s(&id)]).await?;
    let preview_token = sign_token(&ctx.env, &format!("inv:{}", id), 6 * 3600 * 1000);
    ok(json!({ "invitation": inv, "theme": { "slug": vs(&theme, "slug"), "name": vs(&theme, "name"), "collection": vs(&theme, "collection"), "capabilities": manifest["capabilities"], "optional_sections": manifest["optional_sections"] }, "labels": labels, "fields": fields, "media": media, "preview_token": preview_token }))
}

#[derive(Deserialize)]
struct SaveIn { title: Option<String>, data: Value }

pub async fn save(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let Ok(body) = req.json::<SaveIn>().await else { return err(400, "Data tidak valid") };
    if !body.data.is_object() { return err(400, "Format data tidak valid"); }
    let mut data = body.data;
    if let Some(o) = data.as_object_mut() { for k in ["guest", "labels", "invitation", "contract"] { o.remove(k); } }
    let raw = data.to_string();
    if raw.len() > MAX_DATA { return err(413, "Data undangan terlalu besar"); }
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    if vi(&inv, "music_upload") == 0 {
        if let Some(src) = data["music"]["src"].as_str() { if src.starts_with("/api/pub/media/") { return err(403, "Paket ini belum mendukung unggah musik sendiri"); } }
    }
    let title = body.title.map(|t| t.trim().chars().take(100).collect::<String>()).filter(|t| !t.is_empty()).unwrap_or_else(|| vs(&inv, "title"));
    exec(&d, "UPDATE invitations SET data_json = ?, title = ?, updated_at = ? WHERE id = ?", &[s(&raw), s(&title), s(&now_iso()), s(&id)]).await?;
    ok(json!({ "ok": true, "saved_at": now_iso(), "needs_republish": vs(&inv, "status") == "published" }))
}

#[derive(Deserialize)]
struct ThemeIn { theme_slug: String }

pub async fn change_theme(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let Ok(body) = req.json::<ThemeIn>().await else { return err(400, "Data tidak valid") };
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    let theme = match theme_allowed(&d, &body.theme_slug, vi(&inv, "package_rank")).await? { Ok(t) => t, Err(m) => return err(403, m) };
    exec(&d, "UPDATE invitations SET theme_id = ?, category_code = ?, updated_at = ? WHERE id = ?", &[s(&vs(&theme, "id")), s(&vs(&theme, "category_code")), s(&now_iso()), s(&id)]).await?;
    audit(&ctx.env, Some(&u.id), "invitation.theme_change", &id, json!({ "theme": body.theme_slug }), &client_ip(&req)).await;
    ok(json!({ "ok": true }))
}

pub async fn publish(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    if vs(&inv, "entitlement_status") != "active" { return err(402, "Undangan hanya dapat dipublikasikan setelah pembayaran terverifikasi"); }
    if let Some(until) = voi(&inv, "active_until") { if until < now_ms() { return err(403, "Masa aktif undangan telah berakhir"); } }
    let Some(theme) = q_one(&d, "SELECT t.overrides_json, t.template_version_id, t.collection, t.status, v.status AS vstatus, v.assets_json FROM themes t JOIN template_versions v ON v.id = t.template_version_id WHERE t.id = ?", &[s(&vs(&inv, "theme_id"))]).await? else { return err(404, "Template tidak ditemukan") };
    if vs(&theme, "vstatus") != "approved" || vs(&theme, "status") != "published" { return err(409, "Template sedang tidak tersedia"); }
    if package_rank(&d, &vs(&theme, "collection")).await? > vi(&inv, "package_rank") { return err(403, "Template ini memerlukan paket yang lebih tinggi"); }
    let mut merged = inv.clone();
    merged["overrides_json"] = theme["overrides_json"].clone();
    merged["assets_json"] = theme["assets_json"].clone();
    let payload = invitation_payload(&d, &merged, "live", "").await?;
    let active_until = voi(&inv, "active_until").or_else(|| voi(&inv, "active_days").map(|days| now_ms() + days * 86_400_000));
    let rev = vi(&inv, "published_revision") + 1;
    let slug = vs(&inv, "slug");
    let snap = json!({ "invitation_id": id, "revision": rev, "template_version_id": vs(&theme, "template_version_id"), "active_until": active_until, "payload": payload });
    r2_put(&ctx.env.bucket("PRIVATE")?, &format!("snap/{}.json", slug), snap.to_string().into_bytes(), "application/json", None).await?;
    exec(&d, "UPDATE invitations SET status = 'published', published_revision = ?, published_template_version_id = ?, published_at = COALESCE(published_at, ?), active_until = ?, updated_at = ? WHERE id = ?",
        &[n(rev), s(&vs(&theme, "template_version_id")), s(&now_iso()), on(active_until), s(&now_iso()), s(&id)]).await?;
    purge_invitation(&ctx.env, &slug).await;
    audit(&ctx.env, Some(&u.id), "invitation.publish", &id, json!({ "revision": rev }), &client_ip(&req)).await;
    ok(json!({ "ok": true, "slug": slug, "revision": rev }))
}

pub async fn unpublish_inner(env: &Env, d: &D1Database, id: &str, slug: &str, status: &str) -> Result<()> {
    env.bucket("PRIVATE")?.delete(format!("snap/{}.json", slug)).await?;
    exec(d, "UPDATE invitations SET status = ?, updated_at = ? WHERE id = ?", &[s(status), s(&now_iso()), s(id)]).await?;
    purge_invitation(env, slug).await;
    Ok(())
}

pub async fn unpublish(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    unpublish_inner(&ctx.env, &d, &id, &vs(&inv, "slug"), "unpublished").await?;
    ok(json!({ "ok": true }))
}

pub async fn remove(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    unpublish_inner(&ctx.env, &d, &id, &vs(&inv, "slug"), "unpublished").await?;
    exec(&d, "UPDATE invitations SET deleted_at = ? WHERE id = ?", &[s(&now_iso()), s(&id)]).await?;
    audit(&ctx.env, Some(&u.id), "invitation.delete", &id, json!({}), &client_ip(&req)).await;
    ok(json!({ "ok": true }))
}

pub async fn upload_media(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    let bytes = req.bytes().await?;
    let (kind, ct) = if let Some(ct) = sniff_image(&bytes) { ("image", ct) } else if sniff_audio(&bytes) { ("audio", "audio/mpeg") } else { return err(415, "Format berkas harus WebP, JPEG, PNG, atau MP3") };
    let max = if kind == "image" { 4 * 1024 * 1024 } else { 8 * 1024 * 1024 };
    if bytes.len() > max { return err(413, if kind == "image" { "Ukuran foto maksimal 4 MB" } else { "Ukuran musik maksimal 8 MB" }); }
    if kind == "audio" && vi(&inv, "music_upload") == 0 { return err(403, "Paket ini belum mendukung unggah musik sendiri"); }
    let usage = q_one(&d, "SELECT COALESCE(SUM(CASE WHEN kind = 'image' THEN 1 ELSE 0 END),0) AS c, COALESCE(SUM(bytes),0) AS b FROM invitation_media WHERE invitation_id = ?", &[s(&id)]).await?.unwrap_or(json!({}));
    if kind == "image" { if let Some(limit) = voi(&inv, "gallery_limit") { if vi(&usage, "c") >= limit { return err(403, "Batas jumlah foto paket ini telah tercapai"); } } }
    if let Some(mb) = voi(&inv, "storage_mb") { if vi(&usage, "b") + bytes.len() as i64 > mb * 1024 * 1024 { return err(403, "Kuota penyimpanan paket ini telah penuh"); } }
    let mid = new_id();
    let key = format!("media/{}/{}.{}", id, mid, ext_for(ct));
    let size = bytes.len() as i64;
    let storage = voi(&inv, "storage_mb").map(|mb| mb * 1024 * 1024);
    let gallery = voi(&inv, "gallery_limit");
    let changed = exec(&d, "INSERT INTO invitation_media (id, invitation_id, user_id, r2_key, kind, content_type, bytes, created_at) SELECT ?,?,?,?,?,?,?,? WHERE (? IS NULL OR COALESCE((SELECT SUM(bytes) FROM invitation_media WHERE invitation_id = ?),0) + ? <= ?) AND (? <> 'image' OR ? IS NULL OR (SELECT COUNT(*) FROM invitation_media WHERE invitation_id = ? AND kind = 'image') < ?)",
        &[s(&mid), s(&id), s(&u.id), s(&key), s(kind), s(ct), n(size), s(&now_iso()),
          on(storage), s(&id), n(size), on(storage), s(kind), on(gallery), s(&id), on(gallery)]).await?;
    if changed != 1 { return err(403, "Kuota media paket ini telah penuh"); }
    if let Err(e) = r2_put(&ctx.env.bucket("PUBLIC")?, &key, bytes, ct, Some("public, max-age=31536000, immutable")).await {
        exec(&d, "DELETE FROM invitation_media WHERE id = ?", &[s(&mid)]).await?;
        return Err(e);
    }
    ok(json!({ "id": mid, "url": format!("/api/pub/{}", key), "kind": kind }))
}

#[derive(Deserialize)]
struct GuestIn { name: String, phone: Option<String>, group_name: Option<String>, pax: Option<i64> }

pub async fn guests(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    let rows = q_all(&d, "SELECT g.id, g.name, g.phone, g.group_name, g.pax, g.token, g.created_at, r.attendance, r.pax AS rsvp_pax, c.created_at AS checked_in_at FROM guests g LEFT JOIN rsvp r ON r.guest_id = g.id LEFT JOIN checkins c ON c.guest_id = g.id WHERE g.invitation_id = ? ORDER BY g.created_at DESC", &[s(&id)]).await?;
    let rsvps = q_all(&d, "SELECT name, attendance, pax, guest_id, created_at FROM rsvp WHERE invitation_id = ? ORDER BY created_at DESC LIMIT 500", &[s(&id)]).await?;
    let wishes = q_all(&d, "SELECT id, name, message, hidden, created_at FROM guest_wishes WHERE invitation_id = ? ORDER BY created_at DESC LIMIT 500", &[s(&id)]).await?;
    ok(json!({ "items": rows, "rsvp": rsvps, "wishes": wishes, "guest_limit": inv["guest_limit"], "slug": vs(&inv, "slug"), "status": vs(&inv, "status") }))
}

pub async fn add_guest(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let Ok(body) = req.json::<GuestIn>().await else { return err(400, "Data tidak valid") };
    let name = body.name.trim();
    if name.is_empty() || name.len() > 80 { return err(400, "Nama tamu wajib diisi (maks. 80 karakter)"); }
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    if let Some(limit) = voi(&inv, "guest_limit") {
        let c = q_one(&d, "SELECT COUNT(*) AS c FROM guests WHERE invitation_id = ?", &[s(&id)]).await?.map(|r| vi(&r, "c")).unwrap_or(0);
        if c >= limit { return err(403, "Batas jumlah tamu paket ini telah tercapai"); }
    }
    let gid = new_id();
    let token = rand_hex(12);
    exec(&d, "INSERT INTO guests (id, invitation_id, name, phone, group_name, pax, token, pass_code, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
        &[s(&gid), s(&id), s(name), os(body.phone.as_deref()), os(body.group_name.as_deref()), n(body.pax.unwrap_or(1).clamp(1, 10)), s(&token), s(&rand_hex(16)), s(&now_iso())]).await?;
    ok(json!({ "id": gid, "token": token }))
}

pub async fn delete_guest(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let gid = ctx.param("gid").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    if owned(&d, &u, &id).await?.is_none() { return err(404, "Undangan tidak ditemukan") }
    d.batch(vec![
        stmt(&d, "UPDATE rsvp SET guest_id = NULL WHERE guest_id = ? AND invitation_id = ?", &[s(&gid), s(&id)])?,
        stmt(&d, "UPDATE guest_wishes SET guest_id = NULL WHERE guest_id = ? AND invitation_id = ?", &[s(&gid), s(&id)])?,
        stmt(&d, "DELETE FROM checkins WHERE guest_id = ? AND invitation_id = ?", &[s(&gid), s(&id)])?,
        stmt(&d, "DELETE FROM guests WHERE id = ? AND invitation_id = ?", &[s(&gid), s(&id)])?,
    ]).await?;
    ok(json!({ "ok": true }))
}

pub async fn export_guests(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    let rows = q_all(&d, "SELECT g.name, g.phone, g.group_name, g.pax, g.token, r.attendance, r.pax AS rsvp_pax, c.created_at AS checked_in_at FROM guests g LEFT JOIN rsvp r ON r.guest_id = g.id LEFT JOIN checkins c ON c.guest_id = g.id WHERE g.invitation_id = ? ORDER BY g.name", &[s(&id)]).await?;
    let esc = |x: String| { let x = if x.starts_with(['=', '+', '-', '@']) { format!("'{}", x) } else { x }; format!("\"{}\"", x.replace('"', "\"\"")) };
    let origin = var(&ctx.env, "PUBLIC_ORIGIN");
    let mut csv = String::from("Nama,Telepon,Grup,Jumlah,RSVP,Jumlah RSVP,Check-in,Tautan\n");
    for r in rows {
        csv.push_str(&[vs(&r, "name"), vs(&r, "phone"), vs(&r, "group_name"), vs(&r, "pax"), vs(&r, "attendance"), vs(&r, "rsvp_pax"), vs(&r, "checked_in_at"), format!("{}/u/{}?to={}", origin, vs(&inv, "slug"), vs(&r, "token"))].into_iter().map(esc).collect::<Vec<_>>().join(","));
        csv.push('\n');
    }
    let mut resp = Response::from_bytes(csv.into_bytes())?;
    resp.headers_mut().set("content-type", "text/csv; charset=utf-8")?;
    resp.headers_mut().set("content-disposition", "attachment; filename=\"daftar-tamu.csv\"")?;
    Ok(resp)
}

pub async fn public_guest(req: Request, ctx: Ctx) -> Result<Response> {
    let slug = ctx.param("slug").cloned().unwrap_or_default();
    let token = query_param(&req, "to").unwrap_or_default();
    if token.len() != 24 { return ok(json!({ "guest": null })); }
    let row = q_one(&db(&ctx.env)?, "SELECT g.name, g.pax FROM guests g JOIN invitations i ON i.id = g.invitation_id WHERE g.token = ? AND i.slug = ? AND i.status = 'published' AND i.deleted_at IS NULL AND (i.active_until IS NULL OR i.active_until > ?)", &[s(&token), s(&slug), n(now_ms())]).await?;
    let mut r = Response::from_json(&json!({ "guest": row }))?;
    r.headers_mut().set("cache-control", "private, no-store")?;
    Ok(r)
}

#[derive(Deserialize)]
struct RsvpIn { name: String, attendance: String, pax: Option<i64>, guest_token: Option<String> }

async fn published_inv(d: &D1Database, slug: &str) -> Result<Option<Value>> {
    q_one(d, "SELECT id, data_json FROM invitations WHERE slug = ? AND status = 'published' AND deleted_at IS NULL AND (active_until IS NULL OR active_until > ?)", &[s(slug), n(now_ms())]).await
}
async fn guest_id(d: &D1Database, inv_id: &str, token: Option<&str>) -> Result<Option<String>> {
    let Some(t) = token.filter(|t| t.len() == 24) else { return Ok(None) };
    Ok(q_one(d, "SELECT id FROM guests WHERE token = ? AND invitation_id = ?", &[s(t), s(inv_id)]).await?.map(|r| vs(&r, "id")))
}

pub async fn submit_rsvp(mut req: Request, ctx: Ctx) -> Result<Response> {
    let slug = ctx.param("slug").cloned().unwrap_or_default();
    if rate_limited(&ctx.env, &format!("rsvp:{}", client_ip(&req))).await { return err(429, "Terlalu banyak permintaan"); }
    let Ok(body) = req.json::<RsvpIn>().await else { return err(400, "Data tidak valid") };
    if !["hadir", "tidak", "ragu"].contains(&body.attendance.as_str()) { return err(400, "Pilihan kehadiran tidak valid"); }
    let name = body.name.trim();
    if name.is_empty() || name.len() > 80 { return err(400, "Nama wajib diisi"); }
    let d = db(&ctx.env)?;
    let Some(inv) = published_inv(&d, &slug).await? else { return err(404, "Undangan tidak aktif") };
    let data: Value = serde_json::from_str(&vs(&inv, "data_json")).unwrap_or(json!({}));
    if data["rsvp"]["enabled"].as_bool() == Some(false) { return err(403, "RSVP tidak diaktifkan"); }
    let max = data["rsvp"]["max_pax"].as_i64().unwrap_or(5).clamp(1, 20);
    let pax = body.pax.unwrap_or(1).clamp(0, max);
    let inv_id = vs(&inv, "id");
    let gid = guest_id(&d, &inv_id, body.guest_token.as_deref()).await?;
    let now = now_iso();
    match gid {
        Some(g) => { exec(&d, "INSERT INTO rsvp (id, invitation_id, guest_id, name, attendance, pax, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(guest_id) DO UPDATE SET attendance = excluded.attendance, pax = excluded.pax, name = excluded.name, updated_at = excluded.updated_at",
            &[s(&new_id()), s(&inv_id), s(&g), s(name), s(&body.attendance), n(pax), s(&now), s(&now)]).await?; }
        None => { exec(&d, "INSERT INTO rsvp (id, invitation_id, name, attendance, pax, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
            &[s(&new_id()), s(&inv_id), s(name), s(&body.attendance), n(pax), s(&now), s(&now)]).await?; }
    }
    ok(json!({ "ok": true }))
}

#[derive(Deserialize)]
struct WishIn { name: String, message: String, guest_token: Option<String> }

pub async fn submit_wish(mut req: Request, ctx: Ctx) -> Result<Response> {
    let slug = ctx.param("slug").cloned().unwrap_or_default();
    if rate_limited(&ctx.env, &format!("wish:{}", client_ip(&req))).await { return err(429, "Terlalu banyak permintaan"); }
    let Ok(body) = req.json::<WishIn>().await else { return err(400, "Data tidak valid") };
    let name = body.name.trim();
    let msg = body.message.trim();
    if name.is_empty() || name.len() > 80 || msg.is_empty() || msg.chars().count() > 500 { return err(400, "Nama dan ucapan wajib diisi (maks. 500 karakter)"); }
    let d = db(&ctx.env)?;
    let Some(inv) = published_inv(&d, &slug).await? else { return err(404, "Undangan tidak aktif") };
    let inv_id = vs(&inv, "id");
    let gid = guest_id(&d, &inv_id, body.guest_token.as_deref()).await?;
    exec(&d, "INSERT INTO guest_wishes (id, invitation_id, guest_id, name, message, created_at) VALUES (?,?,?,?,?,?)",
        &[s(&new_id()), s(&inv_id), os(gid.as_deref()), s(name), s(msg), s(&now_iso())]).await?;
    ok(json!({ "ok": true }))
}

pub async fn list_wishes(_req: Request, ctx: Ctx) -> Result<Response> {
    let slug = ctx.param("slug").cloned().unwrap_or_default();
    let rows = q_all(&db(&ctx.env)?, "SELECT w.name, w.message, w.created_at FROM guest_wishes w JOIN invitations i ON i.id = w.invitation_id WHERE i.slug = ? AND i.status = 'published' AND w.hidden = 0 ORDER BY w.created_at DESC LIMIT 50", &[s(&slug)]).await?;
    let mut r = Response::from_json(&json!({ "items": rows }))?;
    r.headers_mut().set("cache-control", "public, max-age=20")?;
    Ok(r)
}
