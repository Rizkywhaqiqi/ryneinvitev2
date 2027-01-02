use crate::auth::require_user;
use crate::catalog::packages;
use crate::util::*;
use crate::guard;
use serde::Deserialize;
use serde_json::{json, Value};
use worker::*;

#[derive(Deserialize)]
struct OrderIn { package_code: String, referral_code: Option<String>, coupon_code: Option<String>, service: Option<String>, invitation_id: Option<String>, expected_amount:Option<i64>, expected_quantity:Option<i64>,theme_slug: Option<String>, checkout_key: Option<String> }

pub async fn quote(req: Request, ctx: Ctx) -> Result<Response> {
    let code = query_param(&req, "package").unwrap_or_default();
    let d = db(&ctx.env)?;
    let pk = packages(&d).await?;
    let Some(p) = pk.into_iter().find(|p| vs(p, "code") == code) else { return err(404, "Paket tidak ditemukan") };
    ok(json!({ "package": vs(&p, "code"), "name": vs(&p, "name"), "normal_price": vi(&p, "normal_price"), "price": vi(&p, "price"), "discount": vi(&p, "discount"), "total": vi(&p, "price"), "orders_enabled": var(&ctx.env,"ORDERS_ENABLED") != "false" }))
}

async fn replay(d: &D1Database, user: &str, key: &str) -> Result<Option<Value>> {
    q_one(d,"SELECT o.id,o.invoice_number,o.status,o.total,o.subtotal AS normal_price,o.discount_total AS discount,o.expires_at,o.referral_code,o.coupon_code,o.upgrade_invitation_id,(SELECT service FROM service_sales WHERE order_id=o.id) service,i.package_code,i.promo_applied,e.id AS entitlement_id FROM orders o JOIN order_items i ON i.order_id=o.id JOIN invitation_entitlements e ON e.order_item_id=i.id WHERE o.user_id=? AND o.checkout_key=?",&[s(user),s(key)]).await
}
fn replay_response(mut row: Value, package: &str, referral: Option<&str>,coupon:Option<&str>,service:&str,target:&str) -> Result<Response> {
    if vs(&row,"coupon_code")!=coupon.unwrap_or("") || vs(&row,"service")!=service || vs(&row,"upgrade_invitation_id")!=target || vs(&row,"package_code") != package || vs(&row,"referral_code") != referral.unwrap_or("") {
        return err(409,"Permintaan checkout telah digunakan. Buka riwayat pembelian.");
    }
    row["promo_applied"]=json!(vi(&row,"promo_applied")==1);
    ok(row)
}

pub fn checkout_enabled(env: &Env, admin: bool) -> bool {
    let mode = var(env,"ORDERS_ENABLED");
    match mode.as_str() {
        "true" => true,
        "admin" => admin,
        "" => var(env,"DOKU_ENV") != "production" && var(env,"PUBLIC_ORIGIN") != "https://ryneinvite.my.id",
        _ => false,
    }
}

pub async fn create(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    if !checkout_enabled(&ctx.env,u.is_admin()) { return err(503,"Pembelian belum dibuka."); }
    if rate_limited(&ctx.env,&format!("order:{}",u.id)).await { return err(429,"Terlalu banyak pesanan"); }
    let body = guard!(bounded_json::<OrderIn>(&mut req).await);
    let coupon=body.coupon_code.as_deref().map(|c|c.trim().to_uppercase()).filter(|c|!c.is_empty());
    let service=body.service.as_deref().unwrap_or("");
    let target=body.invitation_id.as_deref().unwrap_or("");
    if !service.is_empty() && (coupon.is_some()||body.referral_code.is_some()){return err(400,"Layanan tambahan tidak menerima kode promo")}
    let d = db(&ctx.env)?;
    let Some(p) = q_one(&d, "SELECT * FROM packages WHERE code = ?", &[s(&body.package_code)]).await? else { return err(404, "Paket tidak ditemukan") };
    let key = body.checkout_key.as_deref();
    if key.map(|k| k.len()<16 || k.len()>80 || !k.bytes().all(|b| b.is_ascii_alphanumeric() || b==b'-')).unwrap_or(false) {
        return err(400,"Identitas checkout tidak valid");
    }
    if service.is_empty() && body.invitation_id.is_some(){return err(400,"Pilih layanan tambahan")}
    // Free unsubmitted reservations only. Provider attempts require reconciliation.
    if coupon.is_some() || !service.is_empty(){
        exec(&d,"UPDATE orders SET status='cancelled' WHERE id IN (SELECT o.id FROM orders o WHERE o.status='pending' AND o.expires_at<=? AND (o.coupon_code=? OR (o.user_id=? AND o.kind='upgrade')) AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id) ORDER BY o.expires_at LIMIT 50)",&[n(now_ms()),os(coupon.as_deref()),s(&u.id)]).await?;
    }
    let pending = q_one(&d, "SELECT COUNT(*) AS c FROM orders WHERE user_id = ? AND status = 'pending' AND expires_at > ?", &[s(&u.id), n(now_ms())]).await?.map(|r| vi(&r, "c")).unwrap_or(0);
    let referral = match body.referral_code.as_deref().map(|c| c.trim().to_uppercase()).filter(|c| !c.is_empty()) {
        Some(code) => match q_one(&d, "SELECT user_id FROM referral_codes WHERE code = ?", &[s(&code)]).await? {
            Some(r) if vs(&r, "user_id") != u.id => Some(code),
            Some(_) => return err(400, "Kode referral milik sendiri tidak dapat digunakan"),
            None => return err(400, "Kode referral tidak ditemukan"),
        },
        None => None,
    };
    if let Some(k)=key {
        if let Some(row)=replay(&d,&u.id,k).await? { return replay_response(row,&body.package_code,referral.as_deref(),coupon.as_deref(),service,target); }
    }
    if service.is_empty() && !crate::catalog::available(&d,vi(&p,"rank"),body.theme_slug.as_deref()).await? {
        return err(409,"Desain untuk paket ini belum tersedia. Pilih desain lain di katalog.");
    }
    if pending >= 5 { return err(429, "Selesaikan pesanan yang masih menunggu pembayaran terlebih dahulu"); }
    let promo = q_one(&d, "SELECT reservation_minutes FROM promotions WHERE id = 'launch'", &[]).await?.map(|r| vi(&r, "reservation_minutes")).unwrap_or(60);
    let expires = now_ms() + promo.max(15) * 60_000;
    let (order_id, item_id, ent_id) = (new_id(), new_id(), new_id());
    let now = now_iso();
    let mut normal=vi(&p,"normal_price");
    let mut launch=vi(&p,"launch_price");
    let mut unit_price=normal;
    let mut quantity=0;
    if !service.is_empty(){
        let Some(inv)=crate::invitations::owned(&d,&u,target).await? else{return err(404,"Undangan tidak ditemukan")};
        let Some(offer)=q_one(&d,"SELECT * FROM service_prices WHERE service=? AND enabled=1",&[s(service)]).await? else{return err(409,"Layanan tidak aktif")};
        if vs(&inv,"package_code")!=body.package_code || vs(&inv,"entitlement_status")!="active" ||
            (service=="qr" && (vi(&inv,"qr_enabled")!=1 || voi(&inv,"active_until").is_some_and(|v|v<=now_ms()))) ||
            (service=="renew" && voi(&inv,"active_until").is_none_or(|v|v>now_ms())){return err(403,"Layanan tidak berlaku untuk undangan ini")}
        normal=vi(&offer,"amount");launch=normal;unit_price=normal;quantity=vi(&offer,"quantity");
        if service=="qr" && voi(&inv,"qr_limit").unwrap_or(10000)+quantity>voi(&inv,"guest_limit").unwrap_or(1000).min(10000){
            return err(409,"Kuota tiket tidak boleh melampaui kapasitas daftar tamu.")
        }
        if Some(normal)!=body.expected_amount||Some(quantity)!=body.expected_quantity{return err(409,"Harga berubah. Muat ulang penawaran.")}
    }
    if let Some(code)=&coupon {
        let Some(c)=q_one(&d,"SELECT * FROM coupons WHERE active=1 AND code=? AND EXISTS(SELECT 1 FROM json_each(eligible_packages) WHERE value=?)",&[s(code),s(&body.package_code)]).await? else{return err(400,"Kupon tidak berlaku untuk paket ini")};
        if referral.is_some() && vi(&c,"stackable_with_referral")==0{return err(400,"Pilih kupon atau referral")}
        let value=vi(&c,"discount_value");
        let discount=if vs(&c,"discount_type")=="percent"{normal.saturating_mul(value)/100}else{value};
        if discount<=0||discount>=normal{return err(400,"Nilai kupon tidak berlaku")}
        unit_price=normal-discount;
        if unit_price>launch && crate::catalog::promo_state(&d).await?["active"].as_bool()==Some(true){return err(409,"Harga peluncuran lebih hemat. Hapus kupon untuk melanjutkan.")}
        launch=normal;
    }
    let invoice = format!("RI-{}-{}", &now[0..10].replace('-', ""), rand_code(8));
    let partner=q_one(&d,"SELECT r.user_id,p.percent FROM referral_codes r JOIN partner_rates p ON p.user_id=r.user_id JOIN users u ON u.id=r.user_id WHERE r.code=? AND u.status='active'",&[os(referral.as_deref())]).await?.unwrap_or(json!({}));
    let rule = json!({"partner":partner["user_id"],"percent":vi(&partner,"percent"), "locked_at": now, "referral_code": referral, "note": "Aturan komisi dikunci saat pesanan dibuat" });
    // Reservation, order, item and entitlement commit together. Concurrent quotes cannot
    // orphan a reserved launch slot or consume it without an order.
    let mut batch=vec![
        stmt(&d, "INSERT INTO promotion_reservations (id,promotion_id,order_item_id,status,expires_at,created_at) SELECT ?,p.id,?,'reserved',?,? FROM promotions p WHERE p.id='launch' AND p.active=1 AND ? < ? AND p.used + (SELECT COUNT(*) FROM promotion_reservations r WHERE r.promotion_id=p.id AND r.status='reserved' AND r.expires_at > ?) < p.quota",
            &[s(&new_id()),s(&item_id),n(expires),s(&now),n(launch),n(normal),n(now_ms())])?,
        stmt(&d, "INSERT INTO orders (id,invoice_number,user_id,status,subtotal,discount_total,total,referral_code,commission_rule_json,expires_at,created_at,checkout_key,coupon_code,kind,upgrade_invitation_id) SELECT ?,?,?,'pending',?,? - unit,unit,?,?,?,?,?,?,?,? FROM (SELECT CASE WHEN EXISTS (SELECT 1 FROM promotion_reservations WHERE order_item_id=?) THEN ? ELSE ? END AS unit)",
            &[s(&order_id),s(&invoice),s(&u.id),n(normal),n(normal),os(referral.as_deref()),s(&rule.to_string()),n(expires),s(&now),os(key),os(coupon.as_deref()),s(if service.is_empty(){"new"}else{"upgrade"}),os(body.invitation_id.as_deref()),s(&item_id),n(launch),n(unit_price)])?,
        stmt(&d, "INSERT INTO order_items (id,order_id,package_code,normal_price,unit_price,promo_applied,discount,final_price) SELECT ?,id,?,subtotal,total,CASE WHEN EXISTS (SELECT 1 FROM promotion_reservations WHERE order_item_id=?) THEN 1 ELSE 0 END,discount_total,total FROM orders WHERE id=?",
            &[s(&item_id),s(&body.package_code),s(&item_id),s(&order_id)])?,
        stmt(&d, "INSERT INTO invitation_entitlements (id,user_id,order_item_id,package_code,status,source,created_at) VALUES (?,?,?,?,'pending','order',?)",
            &[s(&ent_id),s(&u.id),s(&item_id),s(&body.package_code),s(&now)])?,
    ];
    if !service.is_empty(){
        batch.push(stmt(&d,"INSERT INTO service_sales(order_id,invitation_id,service,quantity) VALUES(?,?,?,?)",&[s(&order_id),s(target),s(service),n(quantity)])?);
    }
    let result=d.batch(batch).await;
    if let Err(e)=result {
        if let Some(k)=key { if let Some(row)=replay(&d,&u.id,k).await? { return replay_response(row,&body.package_code,referral.as_deref(),coupon.as_deref(),service,target); } }
        if e.to_string().contains("coupon_unavailable"){return err(409,"Kupon kedaluwarsa, kuota habis atau telah digunakan")}
        if e.to_string().contains("service_unavailable"){return err(409,"Periksa pesanan tambahan yang masih menunggu pembayaran.")}
        if e.to_string().contains("pending_order_limit") { return err(429,"Selesaikan pesanan yang menunggu pembayaran"); } return Err(e); }
    let created = q_one(&d, "SELECT final_price,promo_applied FROM order_items WHERE id=?", &[s(&item_id)]).await?.ok_or_else(|| Error::RustError("Missing order item".into()))?;
    let unit = vi(&created,"final_price");
    let promo_applied = vi(&created,"promo_applied") == 1;
    audit(&ctx.env, Some(&u.id), "order.create", &order_id, json!({ "package": body.package_code, "total": unit, "promo": promo_applied }), &client_ip(&req)).await;
    ok(json!({ "id": order_id, "invoice_number": invoice, "total": unit, "normal_price": normal, "discount": normal - unit, "promo_applied": promo_applied, "expires_at": expires, "entitlement_id": ent_id, "status":"pending" }))
}

pub async fn list(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let rows = q_all(&db(&ctx.env)?, "SELECT o.id, o.invoice_number,o.coupon_code,(SELECT service FROM service_sales WHERE order_id=o.id) service,(SELECT quantity FROM service_sales WHERE order_id=o.id) quantity, o.status, o.subtotal, o.discount_total, o.total, o.expires_at, o.paid_at, o.created_at, i.package_code, i.promo_applied, e.id AS entitlement_id, inv.id AS invitation_id, p.status AS payment_status, CASE WHEN COALESCE(p.payment_url,'')<>'' THEN 1 ELSE 0 END AS payment_link_ready FROM orders o JOIN order_items i ON i.order_id = o.id LEFT JOIN invitation_entitlements e ON e.order_item_id=i.id LEFT JOIN invitations inv ON inv.id=e.invitation_id AND inv.owner_id=o.user_id AND inv.deleted_at IS NULL LEFT JOIN payments p ON p.order_id=o.id AND p.provider='doku' WHERE o.user_id = ? ORDER BY o.created_at DESC LIMIT 100", &[s(&u.id)]).await?;
    ok(json!({ "items": rows }))
}

pub async fn pay(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let id = ctx.param("id").cloned().unwrap_or_default();
    if !checkout_enabled(&ctx.env,u.is_admin()) { return err(503,"Pembelian belum dibuka."); }
    crate::doku::pay(&ctx.env, &u, &id).await
}

pub async fn check_status(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    if rate_limited(&ctx.env,&format!("payment-status:{}",u.id)).await { return err(429,"Terlalu banyak pemeriksaan status."); }
    let id = ctx.param("id").cloned().unwrap_or_default();
    crate::doku::check_status(&ctx.env, &u, &id).await
}


pub async fn cancel(req: Request, ctx: Ctx) -> Result<Response> {
    let u=guard!(require_user(&req,&ctx.env).await);
    let id=ctx.param("id").cloned().unwrap_or_default();
    let d=db(&ctx.env)?;
    let changed=exec(&d,"UPDATE orders SET status='cancelled' WHERE id=? AND user_id=? AND status='pending' AND NOT EXISTS(SELECT 1 FROM payments WHERE order_id=orders.id)",&[s(&id),s(&u.id)]).await?;
    // D1 may include trigger-driven row updates in meta.changes. The unique order ID
    // ensures at most one order is affected, so any nonzero change is success.
    if changed == 0 {
        let state = q_one(&d,"SELECT status FROM orders WHERE id=? AND user_id=?",&[s(&id),s(&u.id)]).await?;
        if !state.is_some_and(|row| vs(&row,"status")=="cancelled") { return err(409,"Pesanan tidak dapat dibatalkan. Jika pembayaran sudah diajukan, periksa status DOKU."); }
        return ok(json!({"ok":true})); // idempotent cancel retry
    }
    audit(&ctx.env,Some(&u.id),"order.cancel",&id,json!({}),&client_ip(&req)).await;
    ok(json!({"ok":true}))
}

pub async fn referrals(req: Request, ctx: Ctx) -> Result<Response> {
    let u=guard!(require_user(&req,&ctx.env).await);
    let stats=q_one(&db(&ctx.env)?,"SELECT COUNT(*) AS total,COALESCE(SUM(o.status='paid'),0) AS paid
       FROM orders o JOIN referral_codes r ON o.referral_code=r.code WHERE r.user_id=? AND o.user_id<>r.user_id",
       &[s(&u.id)]).await?;
    ok(json!({"stats":stats}))
}
