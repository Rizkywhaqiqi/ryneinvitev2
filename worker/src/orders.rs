use crate::auth::require_user;
use crate::catalog::packages;
use crate::util::*;
use crate::guard;
use serde::Deserialize;
use serde_json::{json, Value};
use worker::*;

#[derive(Deserialize)]
struct OrderIn { package_code: String, referral_code: Option<String>, coupon_code: Option<String> }

pub async fn quote(req: Request, ctx: Ctx) -> Result<Response> {
    let code = query_param(&req, "package").unwrap_or_default();
    let d = db(&ctx.env)?;
    let pk = packages(&d).await?;
    let Some(p) = pk.into_iter().find(|p| vs(p, "code") == code) else { return err(404, "Paket tidak ditemukan") };
    ok(json!({ "package": vs(&p, "code"), "name": vs(&p, "name"), "normal_price": vi(&p, "normal_price"), "price": vi(&p, "price"), "discount": vi(&p, "discount"), "total": vi(&p, "price") }))
}

pub async fn create(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let Ok(body) = req.json::<OrderIn>().await else { return err(400, "Data tidak valid") };
    if body.coupon_code.as_deref().map(|c| !c.trim().is_empty()).unwrap_or(false) { return err(400, "Kupon belum tersedia pada tahap ini"); }
    let d = db(&ctx.env)?;
    let Some(p) = q_one(&d, "SELECT * FROM packages WHERE code = ?", &[s(&body.package_code)]).await? else { return err(404, "Paket tidak ditemukan") };
    let pending = q_one(&d, "SELECT COUNT(*) AS c FROM orders WHERE user_id = ? AND status = 'pending' AND expires_at > ?", &[s(&u.id), n(now_ms())]).await?.map(|r| vi(&r, "c")).unwrap_or(0);
    if pending >= 5 { return err(429, "Selesaikan pesanan yang masih menunggu pembayaran terlebih dahulu"); }
    let referral = match body.referral_code.as_deref().map(|c| c.trim().to_uppercase()).filter(|c| !c.is_empty()) {
        Some(code) => match q_one(&d, "SELECT user_id FROM referral_codes WHERE code = ?", &[s(&code)]).await? {
            Some(r) if vs(&r, "user_id") != u.id => Some(code),
            Some(_) => return err(400, "Kode referral milik sendiri tidak dapat digunakan"),
            None => return err(400, "Kode referral tidak ditemukan"),
        },
        None => None,
    };
    let promo = q_one(&d, "SELECT reservation_minutes FROM promotions WHERE id = 'launch'", &[]).await?.map(|r| vi(&r, "reservation_minutes")).unwrap_or(60);
    let expires = now_ms() + promo.max(15) * 60_000;
    let (order_id, item_id, ent_id) = (new_id(), new_id(), new_id());
    let now = now_iso();
    let normal = vi(&p, "normal_price");
    let launch = vi(&p, "launch_price");
    let mut promo_applied = false;
    if launch < normal {
        let changes = exec(&d, "INSERT INTO promotion_reservations (id, promotion_id, order_item_id, status, expires_at, created_at) SELECT ?, p.id, ?, 'reserved', ?, ? FROM promotions p WHERE p.id = 'launch' AND p.active = 1 AND p.used + (SELECT COUNT(*) FROM promotion_reservations r WHERE r.promotion_id = p.id AND r.status = 'reserved' AND r.expires_at > ?) < p.quota",
            &[s(&new_id()), s(&item_id), n(expires), s(&now), n(now_ms())]).await?;
        promo_applied = changes == 1;
    }
    let unit = if promo_applied { launch } else { normal };
    let invoice = format!("RI-{}-{}", &now[0..10].replace('-', ""), rand_code(8));
    let rule = json!({ "locked_at": now, "referral_code": referral, "note": "Aturan komisi dikunci saat pesanan dibuat" });
    d.batch(vec![
        stmt(&d, "INSERT INTO orders (id, invoice_number, user_id, status, subtotal, discount_total, total, referral_code, commission_rule_json, expires_at, created_at) VALUES (?,?,?,'pending',?,?,?,?,?,?,?)",
            &[s(&order_id), s(&invoice), s(&u.id), n(normal), n(normal - unit), n(unit), os(referral.as_deref()), s(&rule.to_string()), n(expires), s(&now)])?,
        stmt(&d, "INSERT INTO order_items (id, order_id, package_code, normal_price, unit_price, promo_applied, discount, final_price) VALUES (?,?,?,?,?,?,?,?)",
            &[s(&item_id), s(&order_id), s(&body.package_code), n(normal), n(unit), n(promo_applied as i64), n(normal - unit), n(unit)])?,
        stmt(&d, "INSERT INTO invitation_entitlements (id, user_id, order_item_id, package_code, status, source, created_at) VALUES (?,?,?,?,'pending','order',?)",
            &[s(&ent_id), s(&u.id), s(&item_id), s(&body.package_code), s(&now)])?,
    ]).await?;
    audit(&ctx.env, Some(&u.id), "order.create", &order_id, json!({ "package": body.package_code, "total": unit, "promo": promo_applied }), &client_ip(&req)).await;
    ok(json!({ "id": order_id, "invoice_number": invoice, "total": unit, "normal_price": normal, "discount": normal - unit, "promo_applied": promo_applied, "expires_at": expires, "entitlement_id": ent_id }))
}

pub async fn list(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let rows = q_all(&db(&ctx.env)?, "SELECT o.id, o.invoice_number, o.status, o.subtotal, o.discount_total, o.total, o.expires_at, o.paid_at, o.created_at, i.package_code, i.promo_applied FROM orders o JOIN order_items i ON i.order_id = o.id WHERE o.user_id = ? ORDER BY o.created_at DESC LIMIT 100", &[s(&u.id)]).await?;
    ok(json!({ "items": rows }))
}

pub async fn pay(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    let d = db(&ctx.env)?;
    let Some(o) = q_one(&d, "SELECT status, expires_at FROM orders WHERE id = ? AND user_id = ?", &[s(&id), s(&u.id)]).await? else { return err(404, "Pesanan tidak ditemukan") };
    if vs(&o, "status") != "pending" || vi(&o, "expires_at") < now_ms() { return err(409, "Pesanan sudah tidak dapat dibayar"); }
    if var(&ctx.env, "DOKU_CLIENT_ID").is_empty() || var(&ctx.env, "DOKU_SECRET_KEY").is_empty() {
        return Ok(Response::from_json(&json!({ "error": "Pembayaran DOKU belum diaktifkan. Kredensial sandbox merchant belum dikonfigurasi.", "code": "payment_not_configured" }))?.with_status(503));
    }
    err(501, "Integrasi DOKU Checkout dijadwalkan pada Fase 3 dan belum diaktifkan")
}

