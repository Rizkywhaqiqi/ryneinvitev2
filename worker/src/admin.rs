use crate::auth::require_admin;
use crate::importer::*;
use crate::util::*;
use crate::guard;
use serde_json::{json, Value};
use worker::*;

const TEMPLATE_EXT: [&str; 13] = ["html", "css", "js", "json", "webp", "png", "jpg", "jpeg", "svg", "woff2", "woff", "mp3", "txt"];
const THEME_EXT: [&str; 6] = ["json", "webp", "png", "jpg", "jpeg", "txt"];

pub async fn import_master(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_admin(&req, &ctx.env).await);
    let bytes = guard!(bounded_body(&mut req, MAX_ZIP).await);
    let ex = match extract(&bytes, &TEMPLATE_EXT) { Ok(e) => e, Err(m) => { audit(&ctx.env, Some(&u.id), "template.import_rejected", "", json!({ "reason": m }), &client_ip(&req)).await; return err(422, &m) } };
    if ex.files.iter().any(|(p, _)| p.ends_with(".html") && p != "index.html") { return err(422, "Hanya index.html yang diizinkan sebagai dokumen HTML"); }
    let (manifest, assets) = match validate_manifest(&ex.files) { Ok(v) => v, Err(m) => return err(422, &m) };
    let d = db(&ctx.env)?;
    let slug = manifest["id"].as_str().unwrap().to_string();
    let version = manifest["version"].as_str().unwrap().to_string();
    let now = now_iso();
    let tid = match q_one(&d, "SELECT id FROM templates WHERE slug = ?", &[s(&slug)]).await? {
        Some(t) => vs(&t, "id"),
        None => {
            let id = new_id();
            exec(&d, "INSERT INTO templates (id, slug, name, description, created_at) VALUES (?,?,?,?,?)", &[s(&id), s(&slug), s(manifest["name"].as_str().unwrap()), s(manifest["description"].as_str().unwrap()), s(&now)]).await?;
            id
        }
    };
    if q_one(&d, "SELECT id FROM template_versions WHERE template_id = ? AND version = ?", &[s(&tid), s(&version)]).await?.is_some() {
        return err(409, &format!("Versi {} sudah ada. Naikkan nomor versi di manifest.json", version));
    }
    let vid = new_id();
    let private = ctx.env.bucket("PRIVATE")?;
    let zip_key = format!("masters/{}/{}.zip", slug, version);
    r2_put(&private, &zip_key, bytes, "application/zip", None).await?;
    let mut file_list = vec![];
    for (path, data) in ex.files {
        r2_put(&private, &format!("quarantine/{}/{}", vid, path), data, content_type_for(&path), None).await?;
        file_list.push(path);
    }
    exec(&d, "INSERT INTO template_versions (id, template_id, version, status, manifest_json, assets_json, files_json, review_json, total_bytes, zip_key, uploaded_by, created_at) VALUES (?,?,?,'quarantined',?,?,?,?,?,?,?,?)",
        &[s(&vid), s(&tid), s(&version), s(&manifest.to_string()), s(&assets.to_string()), s(&json!(file_list).to_string()), s(&json!(ex.findings).to_string()), n(ex.total as i64), s(&zip_key), s(&u.id), s(&now)]).await?;
    audit(&ctx.env, Some(&u.id), "template.import", &vid, json!({ "template": slug, "version": version, "files": file_list.len() }), &client_ip(&req)).await;
    ok(json!({ "template_id": tid, "version_id": vid, "status": "quarantined", "findings": ex.findings, "files": file_list.len() }))
}

pub async fn templates(req: Request, ctx: Ctx) -> Result<Response> {
    guard!(require_admin(&req, &ctx.env).await);
    let d = db(&ctx.env)?;
    let ts = q_all(&d, "SELECT * FROM templates ORDER BY created_at", &[]).await?;
    let mut vs_ = q_all(&d, "SELECT id, template_id, version, status, review_json, total_bytes, created_at, approved_at, manifest_json FROM template_versions ORDER BY created_at DESC", &[]).await?;
    for v in vs_.iter_mut() { parse_json_field(v, &["review_json", "manifest_json"]); }
    let mut th = q_all(&d, "SELECT t.id, t.slug, t.name, t.template_id, t.template_version_id, t.category_code, t.collection, t.style_tags, t.status, t.thumbnail_url, t.featured, t.revision, t.updated_at, v.version FROM themes t JOIN template_versions v ON v.id = t.template_version_id ORDER BY t.sort, t.created_at", &[]).await?;
    for t in th.iter_mut() { parse_json_field(t, &["style_tags"]); }
    ok(json!({ "templates": ts, "versions": vs_, "themes": th }))
}

pub async fn version_action(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_admin(&req, &ctx.env).await);
    let vid = ctx.param("vid").cloned().unwrap_or_default();
    let action = ctx.param("action").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(v) = q_one(&d, "SELECT * FROM template_versions WHERE id = ?", &[s(&vid)]).await? else { return err(404, "Versi tidak ditemukan") };
    match action.as_str() {
        "preview" => {
            let pt = sign_token(&ctx.env, &format!("q:{}", vid), 2 * 3600 * 1000);
            ok(json!({ "url": format!("/api/render/version/{}?pt={}", vid, pt) }))
        }
        "approve" => {
            if vs(&v, "status") != "quarantined" { return err(409, "Hanya versi karantina yang dapat disetujui"); }
            let files: Vec<String> = serde_json::from_str(&vs(&v, "files_json")).unwrap_or_default();
            let private = ctx.env.bucket("PRIVATE")?;
            let public = ctx.env.bucket("PUBLIC")?;
            for f in &files {
                if let Some((b, ct)) = r2_get(&private, &format!("quarantine/{}/{}", vid, f)).await? {
                    if f == "thumbnail.webp" { r2_put(&public, &format!("thumbs/{}.webp", vid), b.clone(), &ct, Some("public, max-age=31536000, immutable")).await?; }
                    r2_put(&public, &format!("rt/{}/{}", vid, f), b, &ct, Some("public, max-age=31536000, immutable")).await?;
                }
            }
            let now = now_iso();
            let manifest: Value = serde_json::from_str(&vs(&v, "manifest_json")).unwrap_or(json!({}));
            let tid = vs(&v, "template_id");
            let mut stmts = vec![
                stmt(&d, "UPDATE template_versions SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ? AND status = 'quarantined'", &[s(&u.id), s(&now), s(&vid)])?,
                stmt(&d, "UPDATE templates SET current_version_id = ? WHERE id = ?", &[s(&vid), s(&tid)])?,
            ];
            let has_theme = q_one(&d, "SELECT id FROM themes WHERE template_id = ?", &[s(&tid)]).await?.is_some();
            if !has_theme {
                let slug = manifest["id"].as_str().unwrap_or("tema").to_string();
                stmts.push(stmt(&d, "INSERT INTO themes (id, slug, template_id, template_version_id, name, description, category_code, collection, style_tags, thumbnail_url, overrides_json, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'draft',?,?)",
                    &[s(&new_id()), s(&slug), s(&tid), s(&vid), s(manifest["name"].as_str().unwrap_or("")), s(manifest["description"].as_str().unwrap_or("")), s(manifest["category"].as_str().unwrap_or("wedding")), s(manifest["required_package"].as_str().unwrap_or("essential")), s(&manifest["style_tags"].to_string()), s(&format!("/api/pub/thumbs/{}.webp", vid)), s(&json!({ "colors": manifest["default_colors"], "fonts": manifest["default_fonts"] }).to_string()), s(&now), s(&now)])?);
            }
            d.batch(stmts).await?;
            audit(&ctx.env, Some(&u.id), "template.approve", &vid, json!({ "files": files.len() }), &client_ip(&req)).await;
            ok(json!({ "ok": true }))
        }
        "reject" => {
            exec(&d, "UPDATE template_versions SET status = 'rejected' WHERE id = ? AND status = 'quarantined'", &[s(&vid)]).await?;
            audit(&ctx.env, Some(&u.id), "template.reject", &vid, json!({}), &client_ip(&req)).await;
            ok(json!({ "ok": true }))
        }
        _ => err(404, "Aksi tidak dikenal"),
    }
}

pub async fn import_theme(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_admin(&req, &ctx.env).await);
    let tid = ctx.param("tid").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(t) = q_one(&d, "SELECT t.id, t.current_version_id, v.assets_json, v.manifest_json FROM templates t JOIN template_versions v ON v.id = t.current_version_id WHERE t.id = ?", &[s(&tid)]).await? else { return err(404, "Master belum memiliki versi aktif yang disetujui") };
    let bytes = guard!(bounded_body(&mut req, MAX_ZIP).await);
    let ex = match extract(&bytes, &THEME_EXT) { Ok(e) => e, Err(m) => return err(422, &m) };
    let Some(tj) = find(&ex.files, "theme.json") else { return err(422, "theme.json wajib ada") };
    let theme: Value = match serde_json::from_slice(tj) { Ok(v) => v, Err(_) => return err(422, "theme.json bukan JSON valid") };
    let slug = theme["id"].as_str().map(slugify).unwrap_or_default();
    if slug.is_empty() || theme["name"].as_str().is_none() { return err(422, "theme.json wajib memiliki id dan name"); }
    if find(&ex.files, "thumbnail.webp").is_none() { return err(422, "thumbnail.webp wajib ada"); }
    let cat = theme["category"].as_str().unwrap_or("wedding").to_string();
    if q_one(&d, "SELECT code FROM event_categories WHERE code = ?", &[s(&cat)]).await?.is_none() { return err(422, "Kategori tidak dikenal"); }
    let assets: Value = serde_json::from_str(&vs(&t, "assets_json")).unwrap_or(json!({}));
    let manifest: Value = serde_json::from_str(&vs(&t, "manifest_json")).unwrap_or(json!({}));
    let slots = assets["slots"].as_array().cloned().unwrap_or_default();
    let theme_id = match q_one(&d, "SELECT id FROM themes WHERE slug = ?", &[s(&slug)]).await? { Some(r) => vs(&r, "id"), None => new_id() };
    let public = ctx.env.bucket("PUBLIC")?;
    let rev = rand_code(6).to_lowercase();
    let mut over_slots = serde_json::Map::new();
    let mut report = vec![];
    for sl in &slots {
        let sid = sl["id"].as_str().unwrap_or("");
        match theme["slots"][sid].as_str() {
            Some(file) => match find(&ex.files, file) {
                Some(b) if sniff_image(b).is_some() => {
                    if sl["transparent"].as_bool().unwrap_or(false) && sniff_image(b) == Some("image/jpeg") { report.push(json!({ "slot": sid, "status": "incompatible", "note": "Slot memerlukan transparansi; JPEG ditolak, memakai aset master" })); continue; }
                    let key = format!("themes/{}/{}/{}", theme_id, rev, file.trim_start_matches("assets/"));
                    r2_put(&public, &key, b.clone(), sniff_image(b).unwrap(), Some("public, max-age=31536000, immutable")).await?;
                    over_slots.insert(sid.to_string(), json!({ "src": format!("/api/pub/{}", key) }));
                    report.push(json!({ "slot": sid, "status": "replaced" }));
                }
                _ => report.push(json!({ "slot": sid, "status": "missing_file", "note": "Berkas tidak ditemukan atau bukan gambar; memakai aset master" })),
            },
            None => report.push(json!({ "slot": sid, "status": "master_default" })),
        }
    }
    if let Some(o) = theme["slots"].as_object() { for k in o.keys() { if !slots.iter().any(|s| s["id"] == json!(k)) { report.push(json!({ "slot": k, "status": "unknown_slot", "note": "Slot tidak ada di master; diabaikan" })); } } }
    let thumb_key = format!("themes/{}/{}/thumbnail.webp", theme_id, rev);
    r2_put(&public, &thumb_key, find(&ex.files, "thumbnail.webp").unwrap().clone(), "image/webp", Some("public, max-age=31536000, immutable")).await?;
    let mut demo = theme["demo"].clone();
    if demo.is_object() {
        for (path, data) in &ex.files {
            if path.starts_with("assets/demo/") && sniff_image(data).is_some() {
                let key = format!("themes/{}/{}/{}", theme_id, rev, path.trim_start_matches("assets/"));
                r2_put(&public, &key, data.clone(), sniff_image(data).unwrap(), Some("public, max-age=31536000, immutable")).await?;
            }
        }
        let s_demo = demo.to_string().replace("\"assets/demo/", &format!("\"/api/pub/themes/{}/{}/demo/", theme_id, rev));
        demo = serde_json::from_str(&s_demo).unwrap_or(json!({}));
    } else { demo = json!({}); }
    let overrides = json!({ "slots": over_slots, "colors": theme.get("colors").cloned().unwrap_or(manifest["default_colors"].clone()), "fonts": theme.get("fonts").cloned().unwrap_or(manifest["default_fonts"].clone()), "typography": theme.get("typography").cloned().unwrap_or(json!({})) });
    let collection = theme["collection"].as_str().unwrap_or(manifest["required_package"].as_str().unwrap_or("essential")).to_string();
    let tags = theme.get("style_tags").cloned().unwrap_or(manifest["style_tags"].clone());
    let now = now_iso();
    exec(&d, "INSERT INTO themes (id, slug, template_id, template_version_id, name, description, category_code, collection, style_tags, thumbnail_url, overrides_json, demo_json, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'draft',?,?) ON CONFLICT(slug) DO UPDATE SET template_version_id = excluded.template_version_id, name = excluded.name, description = excluded.description, category_code = excluded.category_code, collection = excluded.collection, style_tags = excluded.style_tags, thumbnail_url = excluded.thumbnail_url, overrides_json = excluded.overrides_json, demo_json = excluded.demo_json, revision = revision + 1, updated_at = excluded.updated_at",
        &[s(&theme_id), s(&slug), s(&tid), s(&vs(&t, "current_version_id")), s(theme["name"].as_str().unwrap()), s(theme["description"].as_str().unwrap_or("")), s(&cat), s(&collection), s(&tags.to_string()), s(&format!("/api/pub/{}", thumb_key)), s(&overrides.to_string()), s(&demo.to_string()), s(&now), s(&now)]).await?;
    audit(&ctx.env, Some(&u.id), "theme.import", &theme_id, json!({ "slug": slug }), &client_ip(&req)).await;
    ok(json!({ "theme_id": theme_id, "slug": slug, "report": report }))
}

pub async fn theme_get(req: Request, ctx: Ctx) -> Result<Response> {
    guard!(require_admin(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(mut t) = q_one(&d, "SELECT t.*, v.assets_json, v.manifest_json, v.status AS version_status, v.version FROM themes t JOIN template_versions v ON v.id = t.template_version_id WHERE t.id = ?", &[s(&id)]).await? else { return err(404, "Tema tidak ditemukan") };
    parse_json_field(&mut t, &["assets_json", "manifest_json", "overrides_json", "demo_json", "style_tags"]);
    let pt = sign_token(&ctx.env, &format!("theme:{}", id), 4 * 3600 * 1000);
    t["preview_url"] = json!(format!("/api/render/theme/{}?pt={}", vs(&t, "slug"), pt));
    let versions = q_all(&d, "SELECT id, version FROM template_versions WHERE template_id = ? AND status = 'approved' ORDER BY created_at DESC", &[s(&vs(&t, "template_id"))]).await?;
    ok(json!({ "theme": t, "approved_versions": versions }))
}

pub async fn theme_save(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_admin(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let b = guard!(bounded_json::<Value>(&mut req).await);
    let d = db(&ctx.env)?;
    let Some(cur) = q_one(&d, "SELECT * FROM themes WHERE id = ?", &[s(&id)]).await? else { return err(404, "Tema tidak ditemukan") };
    let pick = |k: &str| b.get(k).and_then(|v| v.as_str()).map(|x| x.to_string()).unwrap_or_else(|| vs(&cur, k));
    let collection = pick("collection");
    if !["essential", "alive", "story"].contains(&collection.as_str()) { return err(400, "Koleksi tidak valid"); }
    let vid = pick("template_version_id");
    if q_one(&d, "SELECT id FROM template_versions WHERE id = ? AND template_id = ? AND status='approved'", &[s(&vid), s(&vs(&cur, "template_id"))]).await?.is_none() { return err(400, "Versi master tidak valid"); }
    let overrides = b.get("overrides").map(|v| v.to_string()).unwrap_or_else(|| vs(&cur, "overrides_json"));
    let mut demo = b.get("demo").cloned().unwrap_or_else(|| serde_json::from_str(&vs(&cur, "demo_json")).unwrap_or(json!({})));
    if !demo.is_object() { return err(400,"Data pratinjau tidak valid"); }
    if let Some(src) = b.get("music_src") {
        let Some(src) = src.as_str() else { return err(400,"Musik tidak valid") };
        demo["music"] = if src.is_empty() { json!({"src":"","title":""}) } else {
            let Some(track) = crate::music::lookup(&d,src).await? else { return err(400,"Musik tidak ada dalam koleksi") };
            json!({"src":track["src"],"title":track["title"]})
        };
    }
    let demo = demo.to_string();
    if demo.len() > 64 * 1024 { return err(413,"Data pratinjau terlalu besar"); }
    if b.get("style_tags").is_some_and(|v| !v.as_array().is_some_and(|a|a.iter().all(Value::is_string))) || pick("name").trim().is_empty(){return err(400,"Periksa nama dan tag");}
    let tags = b.get("style_tags").map(|v| v.to_string()).unwrap_or_else(|| vs(&cur, "style_tags"));
    if overrides.len() > 64 * 1024 { return err(413, "Konfigurasi terlalu besar"); }
    let featured = b.get("featured").and_then(|v| v.as_bool()).map(|x| x as i64).unwrap_or(vi(&cur, "featured"));
    let sort = b.get("sort").and_then(|v| v.as_i64()).unwrap_or(vi(&cur, "sort"));
    exec(&d, "UPDATE themes SET name = ?, description = ?, category_code = ?, collection = ?, style_tags = ?, overrides_json = ?, demo_json = ?, template_version_id = ?, featured = ?, sort = ?, revision = revision + 1, updated_at = ? WHERE id = ?",
        &[s(&pick("name")), s(&pick("description")), s(&pick("category_code")), s(&collection), s(&tags), s(&overrides), s(&demo), s(&vid), n(featured), n(sort), s(&now_iso()), s(&id)]).await?;
    audit(&ctx.env, Some(&u.id), "theme.update", &id, json!({}), &client_ip(&req)).await;
    ok(json!({ "ok": true }))
}

pub async fn theme_action(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_admin(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let action = ctx.param("action").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(t) = q_one(&d, "SELECT t.*, v.status AS vstatus, v.assets_json, v.manifest_json FROM themes t JOIN template_versions v ON v.id = t.template_version_id WHERE t.id = ?", &[s(&id)]).await? else { return err(404, "Tema tidak ditemukan") };
    let now = now_iso();
    let resp = match action.as_str() {
        "publish" => {
            if vs(&t, "vstatus") != "approved" { return err(409, "Versi master belum disetujui"); }
            exec(&d, "UPDATE themes SET status = 'published', updated_at = ? WHERE id = ?", &[s(&now), s(&id)]).await?;
            json!({ "ok": true })
        }
        "unpublish" => { exec(&d, "UPDATE themes SET status = 'unpublished', updated_at = ? WHERE id = ?", &[s(&now), s(&id)]).await?; json!({ "ok": true }) }
        "duplicate" => {
            let nid = new_id();
            let slug = format!("{}-salinan-{}", vs(&t, "slug"), rand_code(4).to_lowercase());
            exec(&d, "INSERT INTO themes (id, slug, template_id, template_version_id, name, description, category_code, collection, style_tags, thumbnail_url, overrides_json, demo_json, status, created_at, updated_at) SELECT ?, ?, template_id, template_version_id, name || ' (Salinan)', description, category_code, collection, style_tags, thumbnail_url, overrides_json, demo_json, 'draft', ?, ? FROM themes WHERE id = ?",
                &[s(&nid), s(&slug), s(&now), s(&now), s(&id)]).await?;
            json!({ "id": nid, "slug": slug })
        }
        "spec" => {
            let m: Value = serde_json::from_str(&vs(&t, "manifest_json")).unwrap_or(json!({}));
            let a: Value = serde_json::from_str(&vs(&t, "assets_json")).unwrap_or(json!({}));
            let o: Value = serde_json::from_str(&vs(&t, "overrides_json")).unwrap_or(json!({}));
            let mut spec = theme_spec(&m, &a, &o, &var(&ctx.env, "PUBLIC_ORIGIN"));
            let vid = vs(&t, "template_version_id");
            if let Some(arr) = spec["slots"].as_array_mut() {
                for sl in arr.iter_mut() {
                    if sl["current_asset_url"].is_null() { sl["current_asset_url"] = json!(format!("{}/api/rt/v/{}/{}", var(&ctx.env, "PUBLIC_ORIGIN"), vid, sl["spec"]["file"].as_str().unwrap_or(""))); }
                }
            }
            return ok(spec);
        }
        _ => return err(404, "Aksi tidak dikenal"),
    };
    audit(&ctx.env, Some(&u.id), &format!("theme.{}", action), &id, json!({}), &client_ip(&req)).await;
    ok(resp)
}

pub async fn theme_asset(mut req: Request, ctx: Ctx) -> Result<Response> {
    guard!(require_admin(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let bytes = guard!(bounded_body(&mut req, 6 * 1024 * 1024).await);
    let Some(ct) = sniff_image(&bytes) else { return err(415, "Aset harus WebP, PNG, atau JPEG") };
    if bytes.len() > 6 * 1024 * 1024 { return err(413, "Ukuran aset maksimal 6 MB"); }
    let key = format!("themes/{}/studio/{}.{}", id, new_id(), ext_for(ct));
    r2_put(&ctx.env.bucket("PUBLIC")?, &key, bytes, ct, Some("public, max-age=31536000, immutable")).await?;
    ok(json!({ "url": format!("/api/pub/{}", key), "content_type": ct }))
}

pub async fn overview(req: Request, ctx: Ctx) -> Result<Response> {
    guard!(require_admin(&req, &ctx.env).await);
    let d = db(&ctx.env)?;
    let one = |sql: &'static str| { let d = &d; async move { q_one(d, sql, &[]).await.map(|r| r.unwrap_or(json!({}))) } };
    let users = one("SELECT COUNT(*) AS total, SUM(role = 'superadmin') AS admins FROM users").await?;
    let invs = one("SELECT COUNT(*) AS total, SUM(status = 'published') AS published, SUM(status = 'draft') AS draft FROM invitations WHERE deleted_at IS NULL").await?;
    let orders = one("SELECT COUNT(*) AS total, SUM(status = 'paid') AS paid, SUM(status = 'pending') AS pending, COALESCE(SUM(CASE WHEN status = 'paid' THEN total END), 0) AS revenue FROM orders").await?;
    let ents = one("SELECT SUM(source = 'complimentary') AS complimentary, SUM(status = 'active') AS active, SUM(status = 'pending') AS pending FROM invitation_entitlements").await?;
    let storage = one("SELECT (SELECT COALESCE(SUM(bytes),0) FROM invitation_media) AS media_bytes, (SELECT COALESCE(SUM(total_bytes),0) FROM template_versions) AS template_bytes").await?;
    let promo = crate::catalog::promo_state(&d).await?;
    ok(json!({ "users": users, "invitations": invs, "orders": orders, "entitlements": ents, "storage": storage, "promotion": promo, "payments_enabled": crate::orders::checkout_enabled(&ctx.env,false) && crate::doku::configured(&ctx.env), "payment_mode":var(&ctx.env,"DOKU_ENV"), "mail_mode":var(&ctx.env,"BREVO_MODE") }))
}

pub async fn packages_get(req: Request, ctx: Ctx) -> Result<Response> {
    guard!(require_admin(&req, &ctx.env).await);
    let d = db(&ctx.env)?;
    let pk = crate::catalog::packages(&d).await?;
    let promo = q_one(&d, "SELECT * FROM promotions WHERE id = 'launch'", &[]).await?;
    let settings = q_all(&d, "SELECT key, value FROM application_settings", &[]).await?;
    let mut cats = q_all(&d, "SELECT * FROM event_categories ORDER BY sort", &[]).await?;
    for c in cats.iter_mut() { parse_json_field(c, &["labels_json", "fields_json", "sample_json"]); }
    ok(json!({ "packages": pk, "promotion": promo, "promotion_state": crate::catalog::promo_state(&d).await?, "settings": settings, "categories": cats }))
}

pub async fn packages_save(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_admin(&req, &ctx.env).await);
    let b = guard!(bounded_json::<Value>(&mut req).await);
    let d = db(&ctx.env)?;
    let now = now_iso();
    let mut stmts = vec![];
    for p in b["packages"].as_array().cloned().unwrap_or_default() {
        let (normal, launch) = (vi(&p, "normal_price"), vi(&p, "launch_price"));
        if normal <= 0 || launch <= 0 || launch > normal { return err(400, "Harga tidak valid: harga peluncuran harus lebih kecil atau sama dengan harga normal"); }
        stmts.push(stmt(&d, "UPDATE packages SET normal_price = ?, launch_price = ?, guest_limit = ?, qr_enabled = ?, qr_limit = ?, storage_mb = ?, music_upload = ?, active_days = ?, updated_at = ? WHERE code = ?",
            &[n(normal), n(launch), on(voi(&p, "guest_limit")), n(vi(&p, "qr_enabled")), on(voi(&p, "qr_limit")), on(voi(&p, "storage_mb")), n(vi(&p, "music_upload")), on(voi(&p, "active_days")), s(&now), s(&vs(&p, "code"))])?);
    }
    if let Some(pr) = b.get("promotion") {
        stmts.push(stmt(&d, "UPDATE promotions SET quota = ?, active = ?, reservation_minutes = ?, updated_at = ? WHERE id = 'launch'", &[n(vi(pr, "quota").max(0)), n(vi(pr, "active")), n(vi(pr, "reservation_minutes").clamp(15, 1440)), s(&now)])?);
    }
    for c in b["categories"].as_array().cloned().unwrap_or_default() {
        let code = slugify(&vs(&c, "code"));
        if code.is_empty() || code!=vs(&c,"code") || vs(&c,"name").trim().is_empty() || !c["labels_json"].is_object() || !c["sample_json"].is_object()
            || !c["fields_json"].as_array().is_some_and(|f|f.iter().all(Value::is_string))
            || !c["labels_json"].as_object().is_some_and(|m|m.values().all(Value::is_string))
            || crate::customer_data::public_data(&c["sample_json"]).is_err() {
            return err(400,"Periksa kode, label, kolom, dan contoh data kategori");
        }
        stmts.push(stmt(&d, "INSERT INTO event_categories (code, name, labels_json, fields_json, sample_json, active, sort) VALUES (?,?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET name = excluded.name, labels_json = excluded.labels_json, fields_json = excluded.fields_json, sample_json = excluded.sample_json, active = excluded.active, sort = excluded.sort",
            &[s(&code), s(&vs(&c, "name")), s(&c["labels_json"].to_string()), s(&c["fields_json"].to_string()), s(&c["sample_json"].to_string()), n(vi(&c, "active")), n(vi(&c, "sort"))])?);
    }
    if stmts.is_empty() { return err(400, "Tidak ada perubahan"); }
    if let Err(e)=d.batch(stmts).await {
        if e.to_string().contains("promo_quota_committed") { return err(409,"Kuota tidak boleh lebih kecil dari transaksi terbayar dan reservasi aktif"); }
        return Err(e);
    }
    audit(&ctx.env, Some(&u.id), "config.update", "packages", b.clone(), &client_ip(&req)).await;
    ok(json!({ "ok": true }))
}

pub async fn users(req: Request, ctx: Ctx) -> Result<Response> {
    guard!(require_admin(&req, &ctx.env).await);
    let rows = q_all(&db(&ctx.env)?, "SELECT u.id, u.email, u.name, u.role, u.status, u.created_at, (SELECT COUNT(*) FROM invitations i WHERE i.owner_id = u.id AND i.deleted_at IS NULL) AS invitations, (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.status = 'paid') AS paid_orders FROM users u ORDER BY u.created_at DESC LIMIT 500", &[]).await?;
    ok(json!({ "items": rows }))
}

pub async fn invitations(req: Request, ctx: Ctx) -> Result<Response> {
    guard!(require_admin(&req, &ctx.env).await);
    let rows = q_all(&db(&ctx.env)?, "SELECT i.id, i.slug, i.title, i.status, i.category_code, i.created_at, i.active_until, u.email, e.package_code, e.status AS entitlement_status, e.source, t.name AS theme_name FROM invitations i JOIN users u ON u.id = i.owner_id JOIN invitation_entitlements e ON e.invitation_id = i.id JOIN themes t ON t.id = i.theme_id WHERE i.deleted_at IS NULL ORDER BY i.created_at DESC LIMIT 500", &[]).await?;
    ok(json!({ "items": rows }))
}

pub async fn orders(req: Request, ctx: Ctx) -> Result<Response> {
    guard!(require_admin(&req, &ctx.env).await);
    let rows = q_all(&db(&ctx.env)?, "SELECT o.id, o.invoice_number, o.coupon_code,(SELECT CASE service WHEN 'qr' THEN 'Kuota QR' ELSE 'Perpanjangan' END FROM service_sales WHERE order_id=o.id) service,o.status, o.total, o.discount_total, o.created_at, o.paid_at, u.email, i.package_code, i.promo_applied FROM orders o JOIN users u ON u.id = o.user_id JOIN order_items i ON i.order_id = o.id ORDER BY o.created_at DESC LIMIT 500", &[]).await?;
    ok(json!({ "items": rows }))
}

pub async fn grant(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_admin(&req, &ctx.env).await);
    let b = guard!(bounded_json::<Value>(&mut req).await);
    let email = vs(&b, "email").trim().to_lowercase();
    let pkg = vs(&b, "package_code");
    let note = vs(&b, "note");
    if note.trim().len() < 5 { return err(400, "Alasan pemberian wajib diisi (min. 5 karakter)"); }
    let d = db(&ctx.env)?;
    let Some(target) = q_one(&d, "SELECT id FROM users WHERE email = ?", &[s(&email)]).await? else { return err(404, "Pengguna tidak ditemukan") };
    if q_one(&d, "SELECT code FROM packages WHERE code = ?", &[s(&pkg)]).await?.is_none() { return err(400, "Paket tidak valid"); }
    let id = new_id();
    exec(&d, "INSERT INTO invitation_entitlements (id, user_id, package_code, status, source, granted_by, note, activated_at, created_at) VALUES (?,?,?,'active','complimentary',?,?,?,?)",
        &[s(&id), s(&vs(&target, "id")), s(&pkg), s(&u.id), s(&note), s(&now_iso()), s(&now_iso())]).await?;
    audit(&ctx.env, Some(&u.id), "entitlement.grant_complimentary", &id, json!({ "email": email, "package": pkg, "note": note }), &client_ip(&req)).await;
    ok(json!({ "id": id }))
}

pub async fn audit_logs(req: Request, ctx: Ctx) -> Result<Response> {
    guard!(require_admin(&req, &ctx.env).await);
    let rows = q_all(&db(&ctx.env)?, "SELECT a.*, u.email AS actor_email FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.created_at DESC LIMIT 300", &[]).await?;
    ok(json!({ "items": rows }))
}



pub async fn email_queue(req: Request, ctx: Ctx) -> Result<Response> {
    guard!(require_admin(&req,&ctx.env).await);
    let items=q_all(&db(&ctx.env)?,"SELECT b.kind,b.status,b.attempts,b.http_status,b.created*1000 AS created_at,o.invoice_number
        FROM brevo_outbox b LEFT JOIN orders o ON b.kind='paid' AND o.id=substr(b.event_key,6) AND o.user_id=b.user_id
        ORDER BY b.created DESC LIMIT 250",&[]).await?;
    ok(json!({"items":items}))
}
