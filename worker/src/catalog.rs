use crate::util::*;
use serde_json::{json, Value};
use worker::*;

pub async fn promo_state(d: &D1Database) -> Result<Value> {
    let p = q_one(d, "SELECT p.id, p.name, p.quota, p.used, p.active, (SELECT COUNT(*) FROM promotion_reservations r WHERE r.promotion_id = p.id AND r.status = 'reserved' AND r.expires_at > ?) AS reserved FROM promotions p WHERE p.id = 'launch'",
        &[n(now_ms())]).await?.unwrap_or(json!({}));
    let remaining = (vi(&p, "quota") - vi(&p, "used") - vi(&p, "reserved")).max(0);
    let active = vi(&p, "active") == 1 && remaining > 0;
    Ok(json!({ "name": vs(&p, "name"), "quota": vi(&p, "quota"), "paid": vi(&p, "used"), "reserved": vi(&p, "reserved"), "remaining": remaining, "active": active }))
}

pub async fn packages(d: &D1Database) -> Result<Vec<Value>> {
    let promo = promo_state(d).await?;
    let active = promo["active"].as_bool().unwrap_or(false);
    let mut rows = q_all(d, "SELECT packages.*,(SELECT COUNT(*) FROM themes t JOIN packages tier ON tier.code=t.collection JOIN event_categories c ON c.code=t.category_code JOIN template_versions v ON v.id=t.template_version_id WHERE c.active=1 AND v.status='approved' AND t.status='published' AND tier.rank<=packages.rank) AS design_count FROM packages ORDER BY rank", &[]).await?;
    for r in rows.iter_mut() {
        parse_json_field(r, &["features_json"]);
        // Historical package snapshots still contain this retired field.
        if let Some(fields) = r.as_object_mut() { fields.remove("gallery_limit"); }
        let normal = vi(r, "normal_price");
        let launch = vi(r, "launch_price");
        let price = if active && launch < normal { launch } else { normal };
        r["price"] = json!(price);
        r["discount"] = json!(normal - price);
    }
    Ok(rows)
}

pub async fn available(d:&D1Database,rank:i64,slug:Option<&str>)->Result<bool>{
    Ok(q_one(d,"SELECT t.id FROM themes t JOIN packages tier ON tier.code=t.collection JOIN event_categories c ON c.code=t.category_code JOIN template_versions v ON v.id=t.template_version_id WHERE c.active=1 AND v.status='approved' AND t.status='published' AND tier.rank<=? AND (? IS NULL OR t.slug=?) LIMIT 1",&[n(rank),os(slug),os(slug)]).await?.is_some())
}

pub async fn package_rank(d: &D1Database, code: &str) -> Result<i64> {
    Ok(q_one(d, "SELECT rank FROM packages WHERE code = ?", &[s(code)]).await?.map(|r| vi(&r, "rank")).unwrap_or(0))
}

pub async fn config(_req: Request, ctx: Ctx) -> Result<Response> {
    let d = db(&ctx.env)?;
    let pk = packages(&d).await?;
    let promo = promo_state(&d).await?;
    let mut cats = q_all(&d, "SELECT code, name, labels_json, fields_json FROM event_categories WHERE active = 1 ORDER BY sort", &[]).await?;
    for c in cats.iter_mut() { parse_json_field(c, &["labels_json", "fields_json"]); }
    let mut r = Response::from_json(&json!({ "packages": pk, "promotion": promo, "categories": cats }))?;
    r.headers_mut().set("cache-control", "no-store")?;
    Ok(r)
}

const THEME_COLS: &str = "t.id, t.slug, t.name, t.description, t.category_code, t.collection, t.style_tags, t.thumbnail_url, t.featured, t.template_id, m.name AS master_name, p.rank AS collection_rank, p.name AS collection_name";

pub async fn catalog(_req: Request, ctx: Ctx) -> Result<Response> {
    let d = db(&ctx.env)?;
    let mut rows = q_all(&d, &format!("SELECT {} FROM themes t JOIN templates m ON m.id = t.template_id JOIN packages p ON p.code = t.collection JOIN template_versions v ON v.id = t.template_version_id WHERE EXISTS(SELECT 1 FROM event_categories c WHERE c.code=t.category_code AND c.active=1) AND t.status = 'published' AND v.status = 'approved' ORDER BY t.featured DESC, t.sort, t.created_at", THEME_COLS), &[]).await?;
    for r in rows.iter_mut() { parse_json_field(r, &["style_tags"]); }
    let mut resp = Response::from_json(&json!({ "items": rows }))?;
    resp.headers_mut().set("cache-control", "public, max-age=60")?;
    Ok(resp)
}

pub async fn catalog_item(_req: Request, ctx: Ctx) -> Result<Response> {
    let slug = ctx.param("slug").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let row = q_one(&d, &format!("SELECT {}, v.manifest_json FROM themes t JOIN templates m ON m.id = t.template_id JOIN packages p ON p.code = t.collection JOIN template_versions v ON v.id = t.template_version_id WHERE EXISTS(SELECT 1 FROM event_categories c WHERE c.code=t.category_code AND c.active=1) AND t.slug = ? AND t.status = 'published' AND v.status = 'approved'", THEME_COLS), &[s(&slug)]).await?;
    let Some(mut r) = row else { return err(404, "Template tidak ditemukan") };
    parse_json_field(&mut r, &["style_tags", "manifest_json"]);
    let m = r["manifest_json"].take();
    r["capabilities"] = m.get("capabilities").cloned().unwrap_or(json!([]));
    r["optional_sections"] = m.get("optional_sections").cloned().unwrap_or(json!([]));
    r.as_object_mut().map(|o| o.remove("manifest_json"));
    let siblings = q_all(&d, "SELECT slug, name, category_code, thumbnail_url FROM themes WHERE template_id = ? AND status = 'published' AND category_code IN (SELECT code FROM event_categories WHERE active=1) AND template_version_id IN (SELECT id FROM template_versions WHERE status='approved') AND slug <> ?", &[s(&vs(&r, "template_id")), s(&slug)]).await?;
    ok(json!({ "item": r, "variations": siblings }))
}
