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
    q_one(d, "SELECT i.*, e.id AS entitlement_id, e.package_code, e.status AS entitlement_status, json_extract(e.package_snapshot, '$.rank') AS package_rank, json_extract(e.package_snapshot, '$.name') AS package_name, json_extract(e.package_snapshot, '$.guest_limit') AS guest_limit, json_extract(e.package_snapshot, '$.qr_enabled') AS qr_enabled, json_extract(e.package_snapshot, '$.qr_limit') AS qr_limit, json_extract(e.package_snapshot, '$.storage_mb') AS storage_mb, json_extract(e.package_snapshot, '$.music_upload') AS music_upload, json_extract(e.package_snapshot, '$.active_days') AS active_days FROM invitations i JOIN invitation_entitlements e ON e.invitation_id = i.id JOIN packages p ON p.code = e.package_code WHERE i.id = ? AND i.owner_id = ? AND i.deleted_at IS NULL",
        &[s(id), s(&u.id)]).await
}

async fn theme_allowed(d: &D1Database, slug: &str, rank: i64) -> Result<std::result::Result<Value, &'static str>> {
    let Some(t) = q_one(d, "SELECT t.id, t.slug, t.category_code, t.collection, t.status, t.demo_json, v.status AS vstatus FROM themes t JOIN template_versions v ON v.id = t.template_version_id WHERE t.slug = ?", &[s(slug)]).await? else { return Ok(Err("Template tidak ditemukan")) };
    if vs(&t, "status") != "published" || vs(&t, "vstatus") != "approved" { return Ok(Err("Template belum tersedia")); }
    if !crate::catalog::available(d,rank,Some(slug)).await? { return Ok(Err("Template ini memerlukan paket yang lebih tinggi")); }
    Ok(Ok(t))
}

pub async fn entitlements(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let rows = q_all(&db(&ctx.env)?, "SELECT e.id, e.package_code, e.status, e.source, e.invitation_id, e.created_at, json_extract(e.package_snapshot, '$.name') AS package_name, json_extract(e.package_snapshot, '$.rank') AS rank FROM invitation_entitlements e JOIN packages p ON p.code = e.package_code WHERE e.user_id = ? AND NOT EXISTS(SELECT 1 FROM service_sales ss JOIN order_items oi ON oi.order_id=ss.order_id WHERE oi.id=e.order_item_id) AND (e.status = 'active' OR (e.status = 'pending' AND EXISTS (SELECT 1 FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id=e.order_item_id AND o.status='pending' AND o.expires_at > CAST(strftime('%s','now') AS INTEGER)*1000))) ORDER BY e.created_at DESC", &[s(&u.id)]).await?;
    ok(json!({ "items": rows }))
}

pub async fn list(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let rows = q_all(&db(&ctx.env)?, "SELECT i.id, i.slug, i.title, i.category_code, i.status, i.active_until, i.published_at, i.published_revision, i.updated_at, e.package_code, e.status AS entitlement_status, t.name AS theme_name, t.slug AS theme_slug, t.thumbnail_url, (SELECT COUNT(*) FROM guests g WHERE g.invitation_id = i.id) AS guest_count,
        (SELECT COUNT(*) FROM guest_wishes w WHERE w.invitation_id=i.id) AS wish_count,
        (SELECT COALESCE(SUM(r.pax),0) FROM rsvp r WHERE r.invitation_id=i.id AND r.attendance='hadir') AS attending,
        (SELECT COUNT(*) FROM checkins c WHERE c.invitation_id=i.id) AS checkin_count,
        json_extract(e.package_snapshot,'$.qr_enabled') AS qr_enabled,json_extract(e.package_snapshot,'$.qr_limit') AS qr_limit, json_extract(e.package_snapshot,'$.guest_limit') AS guest_limit FROM invitations i JOIN invitation_entitlements e ON e.invitation_id = i.id JOIN themes t ON t.id = i.theme_id WHERE i.owner_id = ? AND i.deleted_at IS NULL ORDER BY i.created_at DESC", &[s(&u.id)]).await?;
    ok(json!({ "items": rows }))
}

#[derive(Deserialize)]
struct CreateIn { entitlement_id: String, theme_slug: String, title: Option<String> }

pub async fn create(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let body = guard!(bounded_json::<CreateIn>(&mut req).await);
    let d = db(&ctx.env)?;
    let Some(ent) = q_one(&d, "SELECT e.*, json_extract(e.package_snapshot, '$.rank') AS rank FROM invitation_entitlements e JOIN packages p ON p.code = e.package_code WHERE e.id = ? AND e.user_id = ? AND NOT EXISTS(SELECT 1 FROM service_sales ss JOIN order_items oi ON oi.order_id=ss.order_id WHERE oi.id=e.order_item_id) AND (e.status = 'active' OR (e.status = 'pending' AND EXISTS (SELECT 1 FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id=e.order_item_id AND o.status='pending' AND o.expires_at > CAST(strftime('%s','now') AS INTEGER)*1000)))", &[s(&body.entitlement_id), s(&u.id)]).await? else { return err(404, "Hak undangan tidak ditemukan") };
    if !vs(&ent, "invitation_id").is_empty() { return err(409, "Hak undangan ini sudah digunakan"); }
    let theme = match theme_allowed(&d, &body.theme_slug, vi(&ent, "rank")).await? { Ok(t) => t, Err(m) => return err(403, m) };
    let (_, sample) = crate::runtime::category_sample(&d, &vs(&theme, "category_code")).await?;
    let mut data = sample.clone();
    if let Some(track) = crate::music::default_track(&d,&vs(&theme,"demo_json")).await? { data["music"] = track; }
    for k in ["gift"] { if let Some(o) = data.get_mut(k) { if let Some(acc) = o.get_mut("accounts") { *acc = json!([]); } } }
    let id = new_id();
    let title = body.title.map(|t| t.trim().chars().take(100).collect::<String>()).filter(|t| !t.is_empty()).unwrap_or_else(|| sample["invitation"]["title"].as_str().unwrap_or("Undangan Baru").to_string());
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
    let preview_token = sign_token(&ctx.env, &format!("inv:{}", id), 30 * 60 * 1000);
    ok(json!({ "invitation": inv, "theme": { "slug": vs(&theme, "slug"), "name": vs(&theme, "name"), "collection": vs(&theme, "collection"), "master": manifest["id"], "background_photo": crate::customer_data::supports_background(&manifest), "capabilities": manifest["capabilities"], "optional_sections": manifest["optional_sections"] }, "labels": labels, "fields": fields, "media": media, "preview_token": preview_token }))
}

#[derive(Deserialize)]
struct SaveIn { title: Option<String>, data: Value }

pub async fn save(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let body = guard!(bounded_json::<SaveIn>(&mut req).await);
    if !body.data.is_object() { return err(400, "Format data tidak valid"); }
    let data = match crate::customer_data::public_data(&body.data) { Ok(v) => v, Err(m) => return err(400,m) };
    if data["rsvp"]["max_pax"].as_i64().is_some_and(|v|!(1..=20).contains(&v)){return err(400,"Batas RSVP harus 1–20 orang");}
    let raw = data.to_string();
    if raw.len() > MAX_DATA { return err(413, "Data undangan terlalu besar"); }
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    if vs(&inv,"entitlement_status") == "revoked" { return err(403,"Hak undangan tidak aktif"); }
    if !crate::customer_data::validate_media(&d,&inv,&data).await? { return err(403,"Media bukan milik undangan atau tidak sesuai paket"); }
    let title = body.title.map(|t| t.trim().chars().take(100).collect::<String>()).filter(|t| !t.is_empty()).unwrap_or_else(|| vs(&inv, "title"));
    let required:Vec<_>=crate::customer_data::media_refs(&data).into_iter()
        .filter_map(|(url,_)|url.strip_prefix("/api/pub/").filter(|k|k.starts_with("media/"))).collect();
    let result=exec(&d,"UPDATE invitations SET data_json=?,title=?,updated_at=? WHERE id=? AND deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM json_each(?) r WHERE NOT EXISTS(SELECT 1 FROM invitation_media m WHERE m.invitation_id=invitations.id AND m.r2_key=r.value))",
        &[s(&raw),s(&title),s(&now_iso()),s(&id),s(&json!(required).to_string())]).await?;
    if result==0{return err(409,"Media berubah. Muat ulang sebelum menyimpan.")}
    ok(json!({ "ok": true, "saved_at": now_iso(), "needs_republish": vs(&inv, "status") == "published" }))
}

#[derive(Deserialize)]
struct ThemeIn { theme_slug: String }

pub async fn change_theme(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let body = guard!(bounded_json::<ThemeIn>(&mut req).await);
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    if vs(&inv,"entitlement_status") == "revoked" { return err(403,"Hak undangan tidak aktif"); }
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
    let Some(theme) = q_one(&d, "SELECT t.overrides_json, t.template_version_id, t.collection, t.status, v.status AS vstatus, v.assets_json, v.manifest_json FROM themes t JOIN template_versions v ON v.id = t.template_version_id WHERE t.id = ?", &[s(&vs(&inv, "theme_id"))]).await? else { return err(404, "Template tidak ditemukan") };
    if vs(&theme, "vstatus") != "approved" || vs(&theme, "status") != "published" { return err(409, "Template sedang tidak tersedia"); }
    if package_rank(&d, &vs(&theme, "collection")).await? > vi(&inv, "package_rank") { return err(403, "Template ini memerlukan paket yang lebih tinggi"); }
    let raw: Value = serde_json::from_str(&vs(&inv,"data_json")).unwrap_or(json!({}));
    let clean = match crate::customer_data::public_data(&raw) { Ok(v) => v, Err(m) => return err(400,m) };
    if !crate::customer_data::validate_media(&d,&inv,&clean).await? { return err(403,"Media bukan milik undangan atau tidak sesuai paket"); }
    let mut merged = inv.clone();
    merged["data_json"] = json!(clean.to_string());
    merged["overrides_json"] = theme["overrides_json"].clone();
    merged["assets_json"] = theme["assets_json"].clone();
    merged["manifest_json"] = theme["manifest_json"].clone();
    let payload = invitation_payload(&d, &merged, "live", "").await?;
    let active_until = voi(&inv, "active_until").or_else(|| Some(now_ms() + voi(&inv, "active_days").unwrap_or(180).clamp(1,3650) * 86_400_000));
    let rev = vi(&inv, "published_revision") + 1;
    let slug = vs(&inv, "slug");
    let snap = json!({ "invitation_id": id, "revision": rev, "template_version_id": vs(&theme, "template_version_id"), "active_until": active_until, "payload": payload });
    let bucket = ctx.env.bucket("PRIVATE")?;
    let key = format!("snap/{}/{}.json",id,new_id());
    r2_put(&bucket, &key, snap.to_string().into_bytes(), "application/json", None).await?;
    let changed = exec(&d, "UPDATE invitations SET status = 'published', published_revision = ?, published_template_version_id = ?, published_at = COALESCE(published_at, ?), active_until = ?, updated_at = ?, snapshot_key = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NULL AND published_revision = ? AND status = ? AND updated_at = ? AND EXISTS (SELECT 1 FROM invitation_entitlements WHERE invitation_id = ? AND status='active')",
        &[n(rev), s(&vs(&theme, "template_version_id")), s(&now_iso()), on(active_until), s(&now_iso()), s(&key), s(&id),s(&u.id),n(rev-1),s(&vs(&inv,"status")),s(&vs(&inv,"updated_at")),s(&id)]).await?;
    // The primary-key UPDATE can match at most one invitation. D1 also counts outbox triggers.
    if changed == 0 { let _ = bucket.delete(&key).await; return err(409,"Undangan berubah. Muat ulang dan coba lagi."); }
    let old = vs(&inv,"snapshot_key");
    if !old.is_empty() { let _ = bucket.delete(&old).await; }
    purge_invitation(&ctx.env, &slug).await;
    audit(&ctx.env, Some(&u.id), "invitation.publish", &id, json!({ "revision": rev }), &client_ip(&req)).await;
    ok(json!({ "ok": true, "slug": slug, "revision": rev }))
}

pub async fn unpublish_inner(env: &Env, d: &D1Database, id: &str, slug: &str, status: &str) -> Result<()> {
    let old = q_one(d,"SELECT snapshot_key FROM invitations WHERE id=?",&[s(id)]).await?.map(|v| vs(&v,"snapshot_key")).unwrap_or_default();
    exec(d, "UPDATE invitations SET status = ?, updated_at = ?, snapshot_key=NULL, published_revision=published_revision+1 WHERE id = ?", &[s(status), s(&now_iso()), s(id)]).await?;
    let bucket = env.bucket("PRIVATE")?;
    if !old.is_empty() { let _ = bucket.delete(&old).await; }
    let _ = bucket.delete(format!("snap/{}.json", slug)).await;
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
    let changed=exec(&d,"UPDATE invitations SET deleted_at=? WHERE id=? AND deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM service_sales x JOIN orders o ON o.id=x.order_id WHERE x.invitation_id=invitations.id AND o.status='pending')",&[s(&now_iso()),s(&id)]).await?;
    if changed==0{return err(409,"Selesaikan atau batalkan pesanan tambahan sebelum menghapus undangan.")}
    unpublish_inner(&ctx.env, &d, &id, &vs(&inv, "slug"), "unpublished").await?;
    let media = q_all(&d,"SELECT r2_key FROM invitation_media WHERE invitation_id=?",&[s(&id)]).await?;
    for row in media {
        let key=vs(&row,"r2_key");
        let private=ctx.env.bucket("PRIVATE")?.delete(&key).await;
        let legacy=ctx.env.bucket("PUBLIC")?.delete(&key).await;
        if private.is_ok() && legacy.is_ok() {
            d.batch(vec![stmt(&d,"DELETE FROM invitation_media WHERE r2_key=?",&[s(&key)])?,stmt(&d,"DELETE FROM media_cleanup WHERE key=?",&[s(&key)])?]).await?;
        }
    }
    audit(&ctx.env, Some(&u.id), "invitation.delete", &id, json!({}), &client_ip(&req)).await;
    ok(json!({ "ok": true }))
}

pub async fn upload_media(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    if vs(&inv,"entitlement_status") != "active" { return err(402,"Unggah media tersedia setelah pembayaran terverifikasi"); }
    if voi(&inv,"active_until").is_some_and(|v| v <= now_ms()) { return err(403,"Masa aktif berakhir"); }
    if rate_limited(&ctx.env,&format!("upload:{}",u.id)).await { return err(429,"Terlalu banyak unggahan"); }
    // Bound photo uploads before buffering; callers without a type get the photo limit.
    // A caller claiming audio still must pass the content sniff and actual-kind size limit.
    let claimed = req.headers().get("content-type")?.unwrap_or_default();
    let audio_claim = claimed.split(';').next().unwrap_or("").trim().eq_ignore_ascii_case("audio/mpeg");
    if audio_claim && vi(&inv, "music_upload") == 0 { return err(403, "Paket ini belum mendukung unggah musik sendiri"); }
    let request_limit = if audio_claim { 8 * 1024 * 1024 } else { 1024 * 1024 };
    let bytes = guard!(bounded_body(&mut req, request_limit).await);
    let (kind, ct) = if let Some(ct) = sniff_image(&bytes) { ("image", ct) } else if sniff_audio(&bytes) { ("audio", "audio/mpeg") } else { return err(415, "Format berkas harus WebP, JPEG, PNG, atau MP3") };
    let max = if kind == "image" { 1024 * 1024 } else { 8 * 1024 * 1024 };
    if bytes.len() > max { return err(413, if kind == "image" { "Ukuran foto maksimal 1 MB" } else { "Ukuran musik maksimal 8 MB" }); }
    if kind == "audio" && vi(&inv, "music_upload") == 0 { return err(403, "Paket ini belum mendukung unggah musik sendiri"); }
    let mid = new_id();
    let key = format!("media/{}/{}.{}", id, mid, ext_for(ct));
    let size = bytes.len() as i64;
    // Test the byte budget in the INSERT itself so concurrent uploads cannot overspend.
    let storage = voi(&inv, "storage_mb").unwrap_or(96).clamp(0,256) * 1024 * 1024;
    let changed = exec(&d, "INSERT INTO invitation_media (id, invitation_id, user_id, r2_key, kind, content_type, bytes, created_at) SELECT ?,?,?,?,?,?,?,? WHERE COALESCE((SELECT SUM(bytes) FROM invitation_media WHERE invitation_id=?),0) + ? <= ? AND (? <> 'audio' OR (SELECT COUNT(*) FROM invitation_media WHERE invitation_id=? AND kind='audio') < 3) AND EXISTS(SELECT 1 FROM invitations i JOIN invitation_entitlements e ON e.invitation_id=i.id WHERE i.id=? AND i.deleted_at IS NULL AND e.status='active')",
        &[s(&mid), s(&id), s(&u.id), s(&key), s(kind), s(ct), n(size), s(&now_iso()),
          s(&id), n(size), n(storage), s(kind),s(&id),s(&id)]).await?;
    if changed != 1 { return err(403, "Kuota media paket ini telah penuh"); }
    if let Err(e) = r2_put(&ctx.env.bucket("PRIVATE")?, &key, bytes, ct, Some("private, no-store")).await {
        exec(&d, "DELETE FROM invitation_media WHERE id = ?", &[s(&mid)]).await?;
        return Err(e);
    }
    ok(json!({ "id": mid, "url": format!("/api/pub/{}", key), "kind": kind,"bytes":size,"r2_key":key }))
}

#[derive(Deserialize)]
struct GuestIn { name: String, phone: Option<String>, group_name: Option<String>, pax: Option<i64> }

pub async fn guests(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    let rows = q_all(&d, "SELECT g.id, g.name, g.phone, g.group_name, g.pax, g.token, g.created_at, r.attendance, r.pax AS rsvp_pax, c.id AS receipt,c.created_at AS checked_in_at FROM guests g LEFT JOIN rsvp r ON r.guest_id = g.id LEFT JOIN checkins c ON c.guest_id = g.id WHERE g.invitation_id = ? ORDER BY g.created_at DESC", &[s(&id)]).await?;
    let rsvps = q_all(&d, "SELECT name, attendance, pax, guest_id, created_at,updated_at FROM rsvp WHERE invitation_id = ? ORDER BY created_at DESC LIMIT 500", &[s(&id)]).await?;
    let wishes = q_all(&d, "SELECT id, name, message, hidden, created_at FROM guest_wishes WHERE invitation_id = ? ORDER BY created_at DESC LIMIT 500", &[s(&id)]).await?;
    let total = q_one(&d, "SELECT COALESCE(SUM(pax),0) AS attending FROM rsvp WHERE invitation_id=? AND attendance='hadir'", &[s(&id)]).await?.unwrap_or_default();
    let staff=q_all(&d,"SELECT u.id,u.name,u.email FROM event_staff s JOIN users u ON u.id=s.user_id WHERE s.invitation_id=?",&[s(&id)]).await?;
    ok(json!({ "staff":staff,"attending":total["attending"], "items": rows, "rsvp": rsvps, "wishes": wishes, "guest_limit": inv["guest_limit"],"qr_limit":inv["qr_limit"],"qr_enabled":vi(&inv,"qr_enabled")==1,"qr_active":voi(&inv,"active_until").is_none_or(|v| v>now_ms()) && vs(&inv,"status")=="published" && vs(&inv,"entitlement_status")=="active" && pass_active(&ctx.env,&inv).await?, "slug": vs(&inv, "slug"), "published_revision": inv["published_revision"], "status": vs(&inv, "status") }))
}

pub async fn add_guest(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let body = guard!(bounded_json::<GuestIn>(&mut req).await);
    let name = body.name.trim();
    if name.is_empty() || name.len() > 80 { return err(400, "Nama tamu wajib diisi (maks. 80 karakter)"); }
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    if let Some(limit) = voi(&inv, "guest_limit") {
        let c = q_one(&d, "SELECT COUNT(*) AS c FROM guests WHERE invitation_id = ?", &[s(&id)]).await?.map(|r| vi(&r, "c")).unwrap_or(0);
        if c >= limit { return err(403, "Batas jumlah tamu paket ini telah tercapai"); }
    }
    if vs(&inv,"entitlement_status") != "active" { return err(402,"Tambah tamu tersedia setelah pembayaran terverifikasi"); }
    if body.phone.as_ref().is_some_and(|v|v.chars().count()>40) || body.group_name.as_ref().is_some_and(|v|v.chars().count()>80) { return err(400,"Data tamu terlalu panjang"); }
    let gid = new_id();
    let token = rand_hex(12);
    let limit=voi(&inv,"guest_limit").unwrap_or(1000).clamp(0,10000);
    let changed=exec(&d, "INSERT INTO guests (id, invitation_id, name, phone, group_name, pax, token, pass_code, created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM guests WHERE invitation_id=?) < ?",
        &[s(&gid), s(&id), s(name), os(body.phone.as_deref()), os(body.group_name.as_deref()), n(body.pax.unwrap_or(1).clamp(1, 10)), s(&token), s(&rand_hex(16)), s(&now_iso()),s(&id),n(limit)]).await?;
    if changed != 1 { return err(403,"Batas jumlah tamu paket ini telah tercapai"); }
    ok(json!({ "id": gid, "token": token }))
}

pub async fn delete_guest(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let gid = ctx.param("gid").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    if owned(&d, &u, &id).await?.is_none() { return err(404, "Undangan tidak ditemukan") }
    if q_one(&d,"SELECT id FROM checkins WHERE invitation_id=? AND guest_id=?",&[s(&id),s(&gid)]).await?.is_some(){return err(409,"Tamu yang sudah check-in tidak dapat dihapus");}
    d.batch(vec![
        stmt(&d, "UPDATE rsvp SET guest_id = NULL WHERE guest_id = ? AND invitation_id = ?", &[s(&gid), s(&id)])?,
        stmt(&d, "UPDATE guest_wishes SET guest_id = NULL WHERE guest_id = ? AND invitation_id = ?", &[s(&gid), s(&id)])?,

        stmt(&d, "DELETE FROM guests WHERE id = ? AND invitation_id = ?", &[s(&gid), s(&id)])?,
    ]).await?;
    ok(json!({ "ok": true }))
}

pub async fn export_guests(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(inv) = owned(&d, &u, &id).await? else { return err(404, "Undangan tidak ditemukan") };
    let rows = q_all(&d, "SELECT g.name, g.phone, g.group_name, g.pax, g.token, r.attendance, r.pax AS rsvp_pax, c.id AS receipt,c.created_at AS checked_in_at FROM guests g LEFT JOIN rsvp r ON r.guest_id = g.id LEFT JOIN checkins c ON c.guest_id = g.id WHERE g.invitation_id = ? ORDER BY g.name", &[s(&id)]).await?;
    let esc = |x: String| { let x = if x.trim_start().starts_with(['=', '+', '-', '@']) || x.starts_with(['\t','\r','\n']) { format!("'{}", x) } else { x }; format!("\"{}\"", x.replace('"', "\"\"")) };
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
    let mut row = q_one(&db(&ctx.env)?, "SELECT g.name, g.pax,g.pass_code,(SELECT created_at FROM checkins WHERE guest_id=g.id) checked_at,i.id,i.slug,i.snapshot_key,i.published_revision,json_extract(e.package_snapshot,'$.qr_enabled') AS qr_enabled FROM guests g JOIN invitations i ON i.id = g.invitation_id JOIN invitation_entitlements e ON e.invitation_id=i.id WHERE g.token = ? AND i.slug = ? AND i.status = 'published' AND EXISTS(SELECT 1 FROM invitation_entitlements e WHERE e.invitation_id=i.id AND e.status='active') AND EXISTS(SELECT 1 FROM users u WHERE u.id=i.owner_id AND u.status='active') AND i.deleted_at IS NULL AND (i.active_until IS NULL OR i.active_until > ?)", &[s(&token), s(&slug), n(now_ms())]).await?;
    let mut pass=None;
    let mut title=String::new();
    let mut accent=String::new();
    let mut checked_at=Value::Null;
    if let Some(g)=row.as_ref(){
        if vi(g,"qr_enabled")==1 {
            if let Some(snap)=crate::runtime::read_snapshot(&ctx.env,g).await? {
                let payload=&snap["payload"];
                if payload["data"]["guestpass"]["enabled"].as_bool()==Some(true) {
                    pass=Some(vs(g,"pass_code"));
                    checked_at=g["checked_at"].clone();
                    title=vs(&payload["data"]["invitation"],"title");
                    accent=vs(&payload["theme"]["colors"],"accent");
                }
            }
        }
    }
    let guest=row.take().map(|g|json!({"name":g["name"],"pax":g["pax"]}));
    let mut r = Response::from_json(&json!({ "guest": guest,"pass":pass,"checked_at":checked_at,"title":title,"accent":accent }))?;
    r.headers_mut().set("cache-control", "private, no-store")?;
    Ok(r)
}

#[derive(Deserialize)]
struct RsvpIn { name: String, attendance: String, pax: Option<i64>, guest_token: Option<String> }

async fn published_inv(env: &Env,d: &D1Database,slug: &str) -> Result<Option<Value>> {
    let Some(mut row)=q_one(d,"SELECT i.id,i.slug,i.snapshot_key,i.published_revision FROM invitations i JOIN invitation_entitlements e ON e.invitation_id=i.id JOIN users u ON u.id=i.owner_id WHERE i.slug=? AND i.status='published' AND EXISTS(SELECT 1 FROM users u WHERE u.id=i.owner_id AND u.status='active') AND i.deleted_at IS NULL AND (i.active_until IS NULL OR i.active_until>?) AND e.status='active' AND u.status='active'",&[s(slug),n(now_ms())]).await? else { return Ok(None) };
    let Some(snap)=crate::runtime::read_snapshot(env,&row).await? else { return Ok(None) };
    row["data_json"]=json!(snap["payload"]["data"].to_string());
    Ok(Some(row))
}
async fn guest_id(d: &D1Database, inv_id: &str, token: Option<&str>) -> Result<Option<String>> {
    let Some(t) = token.filter(|t| t.len() == 24) else { return Ok(None) };
    Ok(q_one(d, "SELECT id FROM guests WHERE token = ? AND invitation_id = ?", &[s(t), s(inv_id)]).await?.map(|r| vs(&r, "id")))
}

pub async fn submit_rsvp(mut req: Request, ctx: Ctx) -> Result<Response> {
    let slug = ctx.param("slug").cloned().unwrap_or_default();
    if rate_limited(&ctx.env, &format!("rsvp:{}", client_ip(&req))).await { return err(429, "Terlalu banyak permintaan"); }
    let body = guard!(bounded_json::<RsvpIn>(&mut req).await);
    if !["hadir", "tidak", "ragu"].contains(&body.attendance.as_str()) { return err(400, "Pilihan kehadiran tidak valid"); }
    let name = body.name.trim();
    if name.is_empty() || name.len() > 80 { return err(400, "Nama wajib diisi"); }
    let d = db(&ctx.env)?;
    let Some(inv) = published_inv(&ctx.env,&d, &slug).await? else { return err(404, "Undangan tidak aktif") };
    let data: Value = serde_json::from_str(&vs(&inv, "data_json")).unwrap_or(json!({}));
    if data["rsvp"]["enabled"].as_bool() == Some(false) || data["sections"]["rsvp"].as_bool() == Some(false) { return err(403, "RSVP tidak diaktifkan"); }
    let max = data["rsvp"]["max_pax"].as_i64().unwrap_or(5).clamp(1, 20);
    let pax = if body.attendance=="tidak" {0} else {body.pax.unwrap_or(1)};
    if body.attendance!="tidak" && !(1..=max).contains(&pax){return err(400,&format!("Pilih antara 1 dan {max} orang untuk undangan ini."));}
    let inv_id = vs(&inv, "id");
    let gid = guest_id(&d, &inv_id, body.guest_token.as_deref()).await?;
    if body.guest_token.as_ref().is_some_and(|v| !v.is_empty()) && gid.is_none() { return err(403,"Tautan tamu tidak valid"); }
    let now = now_iso();
    match gid {
        Some(g) => { exec(&d, "INSERT INTO rsvp (id, invitation_id, guest_id, name, attendance, pax, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(guest_id) DO UPDATE SET attendance = excluded.attendance, pax = excluded.pax, name = excluded.name, updated_at = excluded.updated_at",
            &[s(&new_id()), s(&inv_id), s(&g), s(name), s(&body.attendance), n(pax), s(&now), s(&now)]).await?; }
        None => { let changed=exec(&d, "INSERT INTO rsvp (id, invitation_id, name, attendance, pax, created_at, updated_at) SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM rsvp WHERE invitation_id=? AND guest_id IS NULL)<1000",
            &[s(&new_id()), s(&inv_id), s(name), s(&body.attendance), n(pax), s(&now), s(&now),s(&inv_id)]).await?; if changed!=1 { return err(429,"Kuota RSVP umum tercapai"); } }
    }
    ok(json!({ "ok": true }))
}

#[derive(Deserialize)]
struct WishIn { name: String, message: String, guest_token: Option<String> }

pub async fn submit_wish(mut req: Request, ctx: Ctx) -> Result<Response> {
    let slug = ctx.param("slug").cloned().unwrap_or_default();
    if rate_limited(&ctx.env, &format!("wish:{}", client_ip(&req))).await { return err(429, "Terlalu banyak permintaan"); }
    let body = guard!(bounded_json::<WishIn>(&mut req).await);
    let name = body.name.trim();
    let msg = body.message.trim();
    if name.is_empty() || name.len() > 80 || msg.is_empty() || msg.chars().count() > 500 { return err(400, "Nama dan ucapan wajib diisi (maks. 500 karakter)"); }
    let d = db(&ctx.env)?;
    let Some(inv) = published_inv(&ctx.env,&d, &slug).await? else { return err(404, "Undangan tidak aktif") };
    let inv_id = vs(&inv, "id");
    let gid = guest_id(&d, &inv_id, body.guest_token.as_deref()).await?;
    let data: Value=serde_json::from_str(&vs(&inv,"data_json")).unwrap_or(json!({}));
    if data["wishes"]["enabled"].as_bool()==Some(false) || data["sections"]["wishes"].as_bool()==Some(false) { return err(403,"Ucapan tidak diaktifkan"); }
    if body.guest_token.as_ref().is_some_and(|v| !v.is_empty()) && gid.is_none() { return err(403,"Tautan tamu tidak valid"); }
    let changed=exec(&d, "INSERT INTO guest_wishes (id, invitation_id, guest_id, name, message, created_at) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM guest_wishes WHERE invitation_id=?)<2000",
        &[s(&new_id()), s(&inv_id), os(gid.as_deref()), s(name), s(msg), s(&now_iso()),s(&inv_id)]).await?;
    if changed!=1 { return err(429,"Kuota ucapan tercapai"); }
    ok(json!({ "ok": true }))
}

pub async fn list_wishes(_req: Request, ctx: Ctx) -> Result<Response> {
    let slug = ctx.param("slug").cloned().unwrap_or_default();
    let d=db(&ctx.env)?;
    let Some(inv)=published_inv(&ctx.env,&d,&slug).await? else { return ok(json!({"items":[]})); };
    let data: Value=serde_json::from_str(&vs(&inv,"data_json")).unwrap_or(json!({}));
    if data["wishes"]["enabled"].as_bool()==Some(false) || data["sections"]["wishes"].as_bool()==Some(false) { return ok(json!({"items":[]})); }
    let rows = q_all(&db(&ctx.env)?, "SELECT w.name, w.message, w.created_at FROM guest_wishes w JOIN invitations i ON i.id = w.invitation_id WHERE i.slug = ? AND i.status = 'published' AND EXISTS(SELECT 1 FROM users u WHERE u.id=i.owner_id AND u.status='active') AND i.deleted_at IS NULL AND (i.active_until IS NULL OR i.active_until > CAST(strftime('%s','now') AS INTEGER)*1000) AND EXISTS(SELECT 1 FROM invitation_entitlements e WHERE e.invitation_id=i.id AND e.status='active') AND w.hidden = 0 ORDER BY w.created_at DESC LIMIT 50", &[s(&slug)]).await?;
    let mut r = Response::from_json(&json!({ "items": rows }))?;
    r.headers_mut().set("cache-control", "no-store")?;
    Ok(r)
}





#[derive(Deserialize)]
struct Visibility { hidden: bool }

pub async fn moderate(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let body = guard!(bounded_json::<Visibility>(&mut req).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let wid = ctx.param("wid").cloned().unwrap_or_default();
    let changed = exec(&db(&ctx.env)?, "UPDATE guest_wishes SET hidden=? WHERE id=? AND invitation_id=? AND EXISTS(SELECT 1 FROM invitations i WHERE i.id=guest_wishes.invitation_id AND i.owner_id=? AND i.deleted_at IS NULL)",
        &[n(body.hidden as i64),s(&wid),s(&id),s(&u.id)]).await?;
    if changed != 1 { return err(404,"Ucapan tidak ditemukan"); }
    audit(&ctx.env,Some(&u.id),"wish.visibility",&wid,json!({"hidden":body.hidden}),&client_ip(&req)).await;
    ok(json!({"ok":true}))
}

async fn pass_active(env: &Env, row: &Value) -> Result<bool> {
    if vi(row, "qr_enabled") != 1 { return Ok(false); }
    let Some(snap) = crate::runtime::read_snapshot(env,row).await? else { return Ok(false) };
    Ok(snap["payload"]["data"]["guestpass"]["enabled"].as_bool()==Some(true))
}

#[derive(Deserialize)]
struct Scan { pass: Option<String>, query: Option<String>, guest_id: Option<String>, name: Option<String>, pax: Option<i64> }

pub async fn checkin(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let preview=req.path().ends_with("/checkin-preview");
    let input=guard!(bounded_json::<Scan>(&mut req).await);
    let d = db(&ctx.env)?;
    let Some(inv)=q_one(&d,"SELECT i.id,i.slug,i.status,i.snapshot_key,i.published_revision,e.status entitlement_status,json_extract(e.package_snapshot,'$.qr_enabled') qr_enabled, (SELECT COUNT(*) FROM checkins WHERE invitation_id=i.id)>=COALESCE(json_extract(e.package_snapshot,'$.qr_limit'),10000) AS quota_full FROM invitations i JOIN invitation_entitlements e ON e.invitation_id=i.id WHERE i.deleted_at IS NULL AND (i.active_until IS NULL OR i.active_until>unixepoch()*1000) AND EXISTS(SELECT 1 FROM users WHERE id=i.owner_id AND status='active') AND i.id=? AND (i.owner_id=? OR EXISTS(SELECT 1 FROM event_staff WHERE invitation_id=i.id AND user_id=?))",&[s(&id),s(&u.id),s(&u.id)]).await? else{return err(404,"Undangan tidak ditemukan")};
    if vs(&inv,"status")!="published" || vs(&inv,"entitlement_status")!="active" || !pass_active(&ctx.env,&inv).await? {
        return err(403,"Check-in tidak aktif pada terbitan ini");
    }
    if let Some(query)=input.query {
        let q=query.trim();
        if !preview || !(2..=80).contains(&q.chars().count()){return err(400,"Masukkan minimal dua huruf nama tamu.");}
        let items=q_all(&d,"SELECT g.id,g.name,g.pax,g.group_name,c.created_at checked_at FROM guests g LEFT JOIN checkins c ON c.guest_id=g.id WHERE g.invitation_id=? AND instr(lower(g.name),lower(?))>0 ORDER BY g.name,g.id LIMIT 20",&[s(&id),s(q)]).await?;
        return ok(json!({"items":items}));
    }
    let pass=input.pass.unwrap_or_default();
    let manual=input.guest_id.unwrap_or_default();
    if manual.is_empty() && (pass.len()!=32 || !pass.bytes().all(|b|b.is_ascii_hexdigit())) {return err(400,"Kode QR tidak valid");}
    if !manual.is_empty() && (!pass.is_empty() || manual.len()>80) {return err(400,"Pilih satu tiket.");}
    let Some(g)=q_one(&d,"SELECT g.id,g.name,g.pax,g.group_name,g.pass_code,c.created_at checked_at FROM guests g LEFT JOIN checkins c ON c.guest_id=g.id WHERE g.invitation_id=? AND ((?<>'' AND g.pass_code=?) OR (?<>'' AND g.id=?))",&[s(&id),s(&pass),s(&pass),s(&manual),s(&manual)]).await? else {return err(404,"Tiket tidak ditemukan untuk acara ini.");};
    if preview {return ok(json!({"name":g["name"],"pax":g["pax"],"group_name":g["group_name"],"checked_at":g["checked_at"],"full":vi(&inv,"quota_full")==1}));}
    if (!manual.is_empty() || input.name.is_some() || input.pax.is_some()) && (input.name!=Some(vs(&g,"name")) || input.pax!=Some(vi(&g,"pax"))) {return err(409,"Data berubah. Periksa tiket kembali.");}
    let gid=vs(&g,"id");
    let code=vs(&g,"pass_code");
    let changed=exec(&d,"INSERT INTO checkins(id,invitation_id,guest_id,checked_by,created_at)
        SELECT ?,i.id,g.id,?,? FROM invitations i JOIN guests g ON g.invitation_id=i.id
        JOIN invitation_entitlements e ON e.invitation_id=i.id
        WHERE i.id=? AND (i.owner_id=? OR EXISTS(SELECT 1 FROM event_staff WHERE invitation_id=i.id AND user_id=?)) AND EXISTS(SELECT 1 FROM users WHERE id=i.owner_id AND status='active') AND i.deleted_at IS NULL AND i.status='published'
        AND (i.active_until IS NULL OR i.active_until>?) AND i.published_revision=? AND e.status='active'
        AND g.id=? AND g.pass_code=? AND g.name=? AND g.pax=? AND json_extract(e.package_snapshot,'$.qr_enabled')=1
        AND (SELECT COUNT(*) FROM checkins WHERE invitation_id=i.id)<COALESCE(json_extract(e.package_snapshot,'$.qr_limit'),10000)
        ON CONFLICT(guest_id) DO NOTHING",
        &[s(&new_id()),s(&u.id),s(&now_iso()),s(&id),s(&u.id),s(&u.id),n(now_ms()),n(vi(&inv,"published_revision")),s(&gid),s(&code),s(&vs(&g,"name")),n(vi(&g,"pax"))]).await?;
    if changed!=1 {
        if q_one(&d,"SELECT id FROM checkins WHERE guest_id=? AND invitation_id=?",&[s(&gid),s(&id)]).await?.is_some(){
            return err(409,"Tamu sudah check-in");
        }
        return err(409,"Kuota habis atau undangan berubah. Muat ulang daftar tamu.");
    }
    ok(json!({"name":g["name"],"pax":g["pax"]}))
}

fn valid_guest(g:&GuestIn)->bool{
    (1..=80).contains(&g.name.trim().chars().count()) && (1..=10).contains(&g.pax.unwrap_or(1))
    && g.phone.as_ref().is_none_or(|v|v.chars().count()<=40)
    && g.group_name.as_ref().is_none_or(|v|v.chars().count()<=80)
}

pub async fn manage(mut req:Request,ctx:Ctx)->Result<Response>{
    let u=guard!(require_user(&req,&ctx.env).await);
    let id=ctx.param("id").cloned().unwrap_or_default();
    let d=db(&ctx.env)?;
    let Some(inv)=owned(&d,&u,&id).await? else{return err(404,"Undangan tidak ditemukan")};
    if vs(&inv,"entitlement_status")!="active"{return err(403,"Hak undangan tidak aktif")}
    let b=guard!(bounded_json::<Value>(&mut req).await);
    let gid=vs(&b,"id");
    if gid.len()>100{return err(400,"ID tidak valid")}
    let action=vs(&b,"action");
    match action.as_str(){
        "edit"=>{
            let Ok(g)=serde_json::from_value::<GuestIn>(b.clone()) else{return err(400,"Periksa data tamu")};
            if !valid_guest(&g){return err(400,"Periksa nama, nomor telepon, grup dan jumlah orang")}
            if exec(&d,"UPDATE guests SET name=?,phone=?,group_name=?,pax=? WHERE id=? AND invitation_id=? AND NOT EXISTS(SELECT 1 FROM checkins WHERE guest_id=guests.id)",
                &[s(g.name.trim()),os(g.phone.as_deref()),os(g.group_name.as_deref()),n(g.pax.unwrap_or(1)),s(&gid),s(&id)]).await?==0{return err(409,"Tamu tidak ditemukan atau sudah check-in")}
        }
        "import"=>{
            let Ok(rows)=serde_json::from_value::<Vec<GuestIn>>(b["rows"].clone()) else{return err(400,"Format tidak sesuai")};
            if rows.is_empty()||rows.len()>200||!rows.iter().all(valid_guest){return err(400,"Periksa data. Maksimal 200 baris per impor.")}
            let hash=sha256_hex(b["rows"].to_string().as_bytes());
            let values:Vec<Value>=rows.iter().map(|g|json!([new_id(),g.name.trim(),g.phone,g.group_name,g.pax.unwrap_or(1),rand_hex(12),rand_hex(16)])).collect();
            let cap=voi(&inv,"guest_limit").unwrap_or(1000).clamp(0,10000);
            let result=d.batch(vec![
                stmt(&d,"INSERT INTO guest_imports VALUES(?,CASE WHEN (SELECT count(*) FROM guests WHERE invitation_id=?) + ? <= ? THEN ? END)",&[s(&id),s(&id),n(values.len() as i64),n(cap),s(&hash)])?,
                stmt(&d,"INSERT INTO guests(id,invitation_id,name,phone,group_name,pax,token,pass_code,created_at) SELECT value->>0,?,value->>1,value->>2,value->>3,value->>4,value->>5,value->>6,? FROM json_each(?)",&[s(&id),s(&now_iso()),s(&json!(values).to_string())])?
            ]).await;
            if result.is_err(){return err(409,"Impor dibatalkan. Periksa kuota dan apakah daftar ini sudah diimpor.")}
        }
        "undo"=>{
            if exec(&d,"DELETE FROM checkins WHERE invitation_id=? AND guest_id=? AND id=?",&[s(&id),s(&gid),s(&vs(&b,"receipt"))]).await?==0{return err(409,"Check-in berubah. Muat ulang daftar.")}
        }
        "grant"=>{
            let email=vs(&b,"email").trim().to_lowercase();
            if vi(&inv,"qr_enabled")!=1{return err(403,"Paket tidak mendukung QR")}
            if exec(&d,"INSERT OR IGNORE INTO event_staff SELECT ?,id,? FROM users WHERE email=? AND status='active' AND id<>?",&[s(&id),s(&now_iso()),s(&email),s(&u.id)]).await?==0{return err(409,"Periksa akun petugas atau akses yang sudah ada")}
        }
        "revoke"=>{exec(&d,"DELETE FROM event_staff WHERE invitation_id=? AND user_id=?",&[s(&id),s(&gid)]).await?;}
        "media"=>{
            let Some(m)=q_one(&d,"SELECT r2_key FROM invitation_media WHERE id=? AND invitation_id=? AND user_id=?",&[s(&gid),s(&id),s(&u.id)]).await? else{return err(404,"Media tidak ditemukan")};
            let key=vs(&m,"r2_key");
            if vs(&inv,"status")=="published"{
                let Some(snap)=crate::runtime::read_snapshot(&ctx.env,&inv).await? else{return err(409,"Terbitan tidak dapat diperiksa")};
                if snap.to_string().contains(&key){return err(409,"Media masih digunakan di terbitan. Perbarui terbitan dahulu.")}
            }
            let changed=exec(&d,"DELETE FROM invitation_media WHERE id=? AND invitation_id=? AND EXISTS(SELECT 1 FROM invitations WHERE id=? AND published_revision=? AND instr(data_json,?)=0)",&[s(&gid),s(&id),s(&id),n(vi(&inv,"published_revision")),s(&key)]).await?;
            if changed==0{return err(409,"Lepas media dari draf lalu simpan sebelum menghapus.")}
            let private=ctx.env.bucket("PRIVATE")?.delete(&key).await;
            let public=ctx.env.bucket("PUBLIC")?.delete(&key).await;
            if private.is_ok() && public.is_ok(){exec(&d,"DELETE FROM media_cleanup WHERE key=?",&[s(&key)]).await?;}
        }
        _=>return err(400,"Aksi tidak dikenal")
    }
    audit(&ctx.env,Some(&u.id),&format!("event.{action}"),&id,json!({"target":gid}),&client_ip(&req)).await;
    ok(json!({"ok":true}))
}

pub async fn assigned(req:Request,ctx:Ctx)->Result<Response>{
    let u=guard!(require_user(&req,&ctx.env).await);
    let items=q_all(&db(&ctx.env)?,"SELECT i.id,i.title,i.status,i.active_until FROM event_staff s JOIN invitations i ON i.id=s.invitation_id WHERE s.user_id=? AND i.deleted_at IS NULL ORDER BY s.created_at DESC",&[s(&u.id)]).await?;
    ok(json!({"items":items}))
}
