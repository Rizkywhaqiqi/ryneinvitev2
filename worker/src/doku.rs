// Explicitly gated Checkout adapter. Production activation requires reconciliation/refund tests.
use crate::auth::User;
use crate::util::*;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use hmac::{Hmac, Mac};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use worker::*;
const TARGET: &str = "/checkout/v1/payment";
const SANDBOX_API: &str = "https://api-sandbox.doku.com/checkout/v1/payment";
const WEBHOOK: &str = "/api/payments/doku/notification";
const HOLD: i64 = 8_640_000_000_000_000; // hold promo until provider status is resolved
struct Config { client: String, key: String, host: String, live: bool }
fn checkout_options(minutes: i64, live: bool) -> Value {
    if live {
        json!({"payment_due_date":minutes,"payment_method_types":["QRIS"]})
    } else {
        json!({"payment_due_date":minutes})
    }
}

fn consistent_methods(payment: &Value) -> bool {
    payment.get("payment_method_types").map(|m| m == &json!(["QRIS"])).unwrap_or(true)
}

fn valid_live_host(host: &str) -> bool {
    let Some(label) = host.strip_suffix(".doku.com") else { return false };
    !label.is_empty() && label.len() <= 63 && !label.contains("sandbox")
        && !label.starts_with('-') && !label.ends_with('-')
        && label.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}
fn config(env: &Env) -> Option<Config> {
    let live = match (var(env,"DOKU_ENV").as_str(), var(env,"DOKU_SANDBOX_ENABLED").as_str(), var(env,"DOKU_LIVE_ENABLED").as_str()) {
        ("sandbox","true","" | "false") if var(env,"PUBLIC_ORIGIN") != "https://ryneinvite.my.id" => false,
        ("production","false","true") if var(env,"PUBLIC_ORIGIN") == "https://ryneinvite.my.id" => true,
        _ => return None,
    };
    let host = if live { var(env,"DOKU_CHECKOUT_HOST") } else { "sandbox.doku.com".to_string() };
    if live && !valid_live_host(&host) { return None; }
    let client = env.secret("DOKU_CLIENT_ID").ok()?.to_string();
    let key = env.secret("DOKU_SECRET_KEY").ok()?.to_string();
    if client.is_empty() || key.is_empty() { None } else { Some(Config { client, key, live, host }) }
}

fn signature(client: &str, id: &str, stamp_type: &str, stamp: &str, target: &str, body: &[u8], key: &str) -> String {
    let digest = B64.encode(Sha256::digest(body));
    let canonical = format!("Client-Id:{}\nRequest-Id:{}\n{}:{}\nRequest-Target:{}\nDigest:{}", client,id,stamp_type,stamp,target,digest);
    let mut mac = Hmac::<Sha256>::new_from_slice(key.as_bytes()).expect("HMAC key");
    mac.update(canonical.as_bytes());
    format!("HMACSHA256={}", B64.encode(mac.finalize().into_bytes()))
}
// DOKU Non-SNAP GET signature omits Digest (HTTPS authenticates the response transport).
fn get_signature(client: &str, id: &str, stamp_type: &str, stamp: &str, target: &str, key: &str) -> String {
    let canonical = format!("Client-Id:{}\nRequest-Id:{}\n{}:{}\nRequest-Target:{}",client,id,stamp_type,stamp,target);
    let mut mac = Hmac::<Sha256>::new_from_slice(key.as_bytes()).expect("HMAC key");
    mac.update(canonical.as_bytes());
    format!("HMACSHA256={}",B64.encode(mac.finalize().into_bytes()))
}
fn header(h: &Headers, name: &str) -> String { h.get(name).ok().flatten().unwrap_or_default() }
fn safe_payment_url(host: &str, raw: &str) -> bool {
    Url::parse(raw).ok().map(|u| {
        let checkout_route = ["/checkout-link-v2/", "/checkout/link/"].iter().any(|prefix| {
            u.path().strip_prefix(*prefix).map(|suffix| !suffix.is_empty()).unwrap_or(false)
        });
        u.scheme() == "https" && u.host_str() == Some(host)
            && u.username().is_empty() && u.password().is_none() && u.port().is_none()
            && checkout_route
    }).unwrap_or(false)
}
// Use only the signed response from the selected API. DOKU documents the canonical
// checkout-link-v2 URL with its token_id as the final path segment. If a new URL
// variant is not allowlisted, never redirect to it; use the canonical sandbox
// route with the authenticated token instead. The order is still matched below.
fn checkout_payment_url(host: &str, payment: &Value) -> (Option<String>, &'static str) {
    let raw = payment["url"].as_str().unwrap_or("");
    let alternate = payment["checkout_url"].as_str().unwrap_or("");
    if !raw.is_empty() && !alternate.is_empty() && raw != alternate {
        return (None, "conflicting_urls");
    }
    let candidate = if raw.is_empty() { alternate } else { raw };
    if safe_payment_url(host, candidate) {
        return (Some(candidate.to_owned()), "provider_url");
    }
    if host != "sandbox.doku.com" { return (None, "unexpected_live_url"); }
    let token = payment["token_id"].as_str().unwrap_or("");
    if (16..=256).contains(&token.len()) && token.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
        let canonical = format!("https://sandbox.doku.com/checkout-link-v2/{}",token);
        if safe_payment_url(host, &canonical) { return (Some(canonical), "canonical_token"); }
    }
    (None, if candidate.is_empty() { "missing_url_and_token" } else { "unrecognized_url_and_token" })
}
// IDR orders contain whole rupiah. Some provider responses serialize whole values
// with a decimal suffix (e.g. 149000.00). Never round fractional payments.
fn whole_idr(raw: &str) -> Option<i64> {
    let (integer, fraction) = raw.split_once('.').map(|(i,f)| (i,Some(f))).unwrap_or((raw,None));
    if integer.is_empty() || !integer.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    if let Some(f) = fraction {
        if f.is_empty() || !f.bytes().all(|b| b == b'0') { return None; }
    }
    integer.parse::<i64>().ok()
}
fn amount(v: &Value) -> Option<i64> {
    match v {
        Value::Number(n) => whole_idr(&n.to_string()),
        Value::String(s) => whole_idr(s),
        _ => None,
    }
}
fn stamp() -> String {
    let s = now_iso(); format!("{}Z", &s[..19])
}
fn unavailable() -> Result<Response> {
    Ok(Response::from_json(&json!({"error":"Pembayaran belum diaktifkan. Hubungi pengelola.","code":"payment_not_configured"}))?.with_status(503))
}

pub async fn pay(env: &Env, user: &User, id: &str) -> Result<Response> {
    let Some(c) = config(env) else { return unavailable() };
    let d = db(env)?;
    let Some(order) = q_one(&d, "SELECT * FROM orders WHERE id = ? AND user_id = ?", &[s(id),s(&user.id)]).await? else { return err(404,"Pesanan tidak ditemukan") };
    if vs(&order,"status") != "pending" || vi(&order,"expires_at") < now_ms() { return err(409,"Pesanan sudah tidak dapat dibayar"); }
    let origin = var(env,"PUBLIC_ORIGIN").trim_end_matches('/').to_string();
    let valid_origin = Url::parse(&origin).ok().map(|u| u.scheme()=="https" && u.path()=="/" && u.query().is_none() && u.fragment().is_none() && u.username().is_empty() && u.password().is_none()).unwrap_or(false);
    if !valid_origin { return err(503,"URL publik HTTPS belum disiapkan"); }
    let total = vi(&order,"total");
    let invoice = vs(&order,"invoice_number");
    if total <= 0 { return err(409,"Nilai pesanan tidak valid"); }
    let expires = vi(&order,"expires_at");
    let make_body = |minutes: i64| json!({"order":{"amount":total,"currency":"IDR","invoice_number":invoice,"callback_url":format!("{}/dashboard/riwayat?order={}&returned=1",origin,id),"auto_redirect":true},
        "payment":checkout_options(minutes,c.live)}).to_string();
    let (payment_id, request_id, body, resuming);
    if let Some(p) = q_one(&d,"SELECT id,request_id,amount,status,payment_url,created_at,updated_at,checkout_request_json FROM payments WHERE order_id = ? AND provider = 'doku'",&[s(id)]).await? {
        if c.live {
            let prior: Value = serde_json::from_str(&vs(&p,"checkout_request_json")).unwrap_or(Value::Null);
            if prior["payment"]["payment_method_types"] != json!(["QRIS"]) {
                return err(409,"Metode pembayaran lama perlu ditinjau.");
            }
        }
        let url = vs(&p,"payment_url");
        if vs(&p,"status") == "pending" && safe_payment_url(&c.host, &url) { return ok(json!({"payment_url":url})); }
        if vs(&p,"status") != "created" || !url.is_empty() || vi(&p,"amount") != total {
            return err(409,"Pembayaran sedang ditinjau. Hubungi pengelola.");
        }
        // Legacy sandbox rows used this exact immutable origin and the original
        // order expiry and attempt timestamp. Never retry under a different
        // origin, ID, amount, invoice or expiry. Do not retry near minute
        // boundaries where legacy timestamp rounding can make the body ambiguous.
        let persisted_body = vs(&p,"checkout_request_json");
        if persisted_body.is_empty() && origin != "https://ryneinvite-staging.ryneproject.workers.dev" {
            return err(409,"Pemulihan otomatis belum tersedia untuk lingkungan ini.");
        }
        let created = js_sys::Date::parse(&vs(&p,"created_at"));
        let updated = js_sys::Date::parse(&vs(&p,"updated_at"));
        let now = now_ms();
        if !created.is_finite() || !updated.is_finite() || created > now as f64 || updated > now as f64 {
            return err(409,"Waktu pengajuan pembayaran tidak dapat diverifikasi.");
        }
        if now - (updated as i64) < 30_000 { return err(429,"Pembayaran sedang diproses. Coba lagi setelah 30 detik."); }
        let remaining = expires - created as i64;
        if (persisted_body.is_empty() && (remaining < 300_000 || remaining % 60_000 >= 59_000)) || expires - now < 60_000 {
            return err(409,"Pembayaran ini perlu diperiksa pengelola atau telah mendekati kedaluwarsa.");
        }
        payment_id = vs(&p,"id");
        request_id = vs(&p,"request_id");
        if request_id.is_empty() || request_id.len() > 128 { return err(409,"Identitas permintaan pembayaran tidak valid."); }
        // New attempts retain the original serialized request exactly. Legacy
        // staging attempts can only use the guarded reconstruction above.
        body = if persisted_body.is_empty() { make_body(remaining / 60_000) } else { persisted_body };
        let parsed: Value = match serde_json::from_str(&body) {
            Ok(v) => v, Err(_) => return err(409,"Rincian pengajuan pembayaran tidak valid."),
        };
        if amount(&parsed["order"]["amount"]) != Some(total)
            || parsed["order"]["invoice_number"].as_str() != Some(invoice.as_str())
            || parsed["order"]["currency"].as_str() != Some("IDR") {
            return err(409,"Rincian pengajuan pembayaran tidak sesuai.");
        }
        let old_update = vs(&p,"updated_at");
        let claimed = exec(&d,"UPDATE payments SET updated_at=?,checkout_request_json=COALESCE(checkout_request_json,?) WHERE id=? AND status='created' AND updated_at=? AND EXISTS (SELECT 1 FROM orders WHERE orders.id=payments.order_id AND status='pending' AND expires_at>?)",
            &[s(&now_iso()),s(&body),s(&payment_id),s(&old_update),n(now)]).await?;
        if claimed != 1 { return err(409,"Pembayaran sedang diproses. Perbarui status."); }
        resuming = true;
    } else {
        // Capture a single timestamp for the first request and the persisted
        // attempt so its payment_due_date can be reconstructed deterministically.
        let now = now_iso();
        let created = js_sys::Date::parse(&now) as i64;
        let minutes = (expires - created) / 60_000;
        if minutes < 5 { return err(409,"Waktu pembayaran hampir habis. Buat pesanan baru."); }
        payment_id = new_id();
        request_id = new_id();
        body = make_body(minutes);
        resuming = false;
        // Claim a single checkout before the network call. Hold promo during ambiguous outcomes.
        let result = d.batch(vec![
            stmt(&d,"INSERT OR IGNORE INTO payments (id,order_id,provider,request_id,amount,status,created_at,updated_at,checkout_request_json) SELECT ?,id,'doku',?,total,'created',?,?,? FROM orders WHERE id=? AND status='pending' AND expires_at > ?",
                &[s(&payment_id),s(&request_id),s(&now),s(&now),s(&body),s(id),n(now_ms())])?,
            stmt(&d,"UPDATE promotion_reservations SET expires_at=? WHERE status='reserved' AND order_item_id IN (SELECT i.id FROM order_items i JOIN payments p ON p.order_id=i.order_id WHERE p.id=?)",
                &[n(HOLD),s(&payment_id)])?,
        ]).await?;
        if result.first().and_then(|r|r.meta().ok().flatten()).and_then(|m|m.changes).unwrap_or(0) != 1 { return err(409,"Checkout sudah diproses. Muat ulang halaman."); }
    }
    let ts = stamp();
    let headers = Headers::new();
    headers.set("content-type","application/json")?;
    headers.set("client-id",&c.client)?;
    headers.set("request-id",&request_id)?;
    headers.set("request-timestamp",&ts)?;
    headers.set("signature",&signature(&c.client,&request_id,"Request-Timestamp",&ts,TARGET,body.as_bytes(),&c.key))?;
    // The pinned Workers compatibility date supports manual redirect handling.
    // Do not follow any redirect carrying signed checkout headers; only signed HTTP 200 or a documented idempotent 409 is accepted below.
    let mut init = RequestInit::new();
    init.with_method(Method::Post).with_headers(headers).with_body(Some(s(&body))).with_redirect(RequestRedirect::Manual);
    let mut response = match Fetch::Request(Request::new_with_init(if c.live { "https://api.doku.com/checkout/v1/payment" } else { SANDBOX_API },&init)?).send().await {
        Ok(r) => r, Err(_) => { console_warn!("doku.checkout_stage=transport"); return err(502,"Status pengajuan DOKU belum diketahui; hubungi pengelola."); }
    };
    let status = response.status_code();
    let (cid,rid,rts,sig) = (header(response.headers(),"client-id"),header(response.headers(),"request-id"),header(response.headers(),"response-timestamp"),header(response.headers(),"signature"));
    let bytes = response.bytes().await?;
    if !(status == 200 || (resuming && status == 409)) || cid != c.client || rid != request_id || rts.is_empty() ||
        !constant_eq(sig.as_bytes(),signature(&cid,&rid,"Response-Timestamp",&rts,TARGET,&bytes,&c.key).as_bytes()) {
        console_warn!("doku.checkout_stage=response_verification http_status={}", status);
        return err(502,"Respons DOKU belum dapat diverifikasi. Hubungi pengelola.");
    }
    let data: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    let response = &data["response"];
    let (validated_url, url_mode) = checkout_payment_url(&c.host, &response["payment"]);
    let url_ok = validated_url.is_some();
    let invoice_ok = response["order"]["invoice_number"].as_str() == Some(invoice.as_str());
    let amount_ok = amount(&response["order"]["amount"]) == Some(total);
    let currency_ok = response["order"].get("currency").map(|v| v.as_str() == Some("IDR")).unwrap_or(true);
    if (c.live && !consistent_methods(&response["payment"])) || !url_ok || !invoice_ok || !amount_ok || !currency_ok {
        // Diagnostic flags only: never log invoice, tokens, provider body or credentials.
        console_warn!("doku.checkout_stage=checkout_fields url_ok={} invoice_ok={} amount_ok={} currency_ok={} amount_is_number={} amount_is_string={} url_mode={}", url_ok, invoice_ok, amount_ok, currency_ok, response["order"]["amount"].is_number(), response["order"]["amount"].is_string(), url_mode);
        return err(502,"Rincian pembayaran DOKU tidak sesuai. Hubungi pengelola.");
    }
    let Some(url) = validated_url else { return err(502,"Tautan pembayaran DOKU belum dapat diverifikasi."); };
    console_warn!("doku.checkout_stage=checkout_verified url_mode={} resuming={}",url_mode,resuming);
    // A concurrent SUCCESS event must never be overwritten by pending.
    exec(&d,"UPDATE payments SET status='pending',payment_url=?,updated_at=? WHERE id=? AND status='created'",&[s(&url),s(&now_iso()),s(&payment_id)]).await?;
    ok(json!({"payment_url":url}))
}

// Customer-triggered reconciliation: authenticated, per payment, 60s cooldown.
// Never trust a browser callback or a provider error as proof of a final status.
pub async fn check_status(env: &Env, user: &User, order_id: &str) -> Result<Response> {
    let Some(c) = config(env) else { return unavailable(); };
    let d = db(env)?;
    let Some(p) = q_one(&d,"SELECT o.status AS order_status,o.invoice_number,o.total,p.id,p.request_id,p.status,p.amount,p.last_status_check_at FROM orders o LEFT JOIN payments p ON p.order_id=o.id AND p.provider='doku' WHERE o.id=? AND o.user_id=?",&[s(order_id),s(&user.id)]).await? else { return err(404,"Pesanan tidak ditemukan"); };
    let order_state = vs(&p,"order_status");
    if order_state != "pending" { return ok(json!({"ok":true,"status":order_state})); }
    let payment_id = vs(&p,"id");
    if payment_id.is_empty() { return ok(json!({"ok":true,"status":"not_started"})); }
    if !matches!(vs(&p,"status").as_str(),"created"|"pending") { return err(409,"Status pembayaran perlu diperiksa pengelola."); }
    let last = vs(&p,"last_status_check_at");
    let now = now_ms();
    if !last.is_empty() {
        let t = js_sys::Date::parse(&last);
        if t.is_finite() && now - (t as i64) < 60_000 { return err(429,"Status baru saja diperiksa. Coba lagi setelah 60 detik."); }
    }
    let invoice = vs(&p,"invoice_number");
    if invoice.is_empty() || invoice.len()>100 || !invoice.bytes().all(|b|b.is_ascii_alphanumeric() || b==b'-' || b==b'_') {
        return err(409,"Nomor invoice tidak valid.");
    }
    let claimed = exec(&d,"UPDATE payments SET last_status_check_at=? WHERE id=? AND status IN ('created','pending') AND COALESCE(last_status_check_at,'')=?",&[s(&now_iso()),s(&payment_id),s(&last)]).await?;
    if claimed != 1 { return err(409,"Status sedang diperiksa. Muat ulang riwayat."); }
    let target = format!("/orders/v1/status/{}",invoice);
    let url = format!("https://{}{}", if c.live { "api.doku.com" } else { "api-sandbox.doku.com" },target);
    let request_id=new_id();
    let ts=stamp();
    let headers=Headers::new();
    headers.set("client-id",&c.client)?;
    headers.set("request-id",&request_id)?;
    headers.set("request-timestamp",&ts)?;
    headers.set("signature",&get_signature(&c.client,&request_id,"Request-Timestamp",&ts,&target,&c.key))?;
    let mut init=RequestInit::new();
    init.with_method(Method::Get).with_headers(headers).with_redirect(RequestRedirect::Manual);
    let mut response=match Fetch::Request(Request::new_with_init(&url,&init)?).send().await {
        Ok(r)=>r, Err(_)=>return err(502,"DOKU belum dapat dihubungi. Status pembayaran tidak diubah."),
    };
    let status=response.status_code();
    let (cid,rid,rts,sig)=(header(response.headers(),"client-id"),header(response.headers(),"request-id"),header(response.headers(),"response-timestamp"),header(response.headers(),"signature"));
    let bytes=response.bytes().await?;
    let when=js_sys::Date::parse(&rts);
    if status!=200 || bytes.len()>128*1024 || cid!=c.client || rid!=request_id || !when.is_finite() || (when-now_ms() as f64).abs()>300_000.0
        || !(constant_eq(sig.as_bytes(),get_signature(&cid,&rid,"Response-Timestamp",&rts,&target,&c.key).as_bytes())
            || constant_eq(sig.as_bytes(),signature(&cid,&rid,"Response-Timestamp",&rts,&target,&bytes,&c.key).as_bytes())) {
        console_warn!("doku.status_stage=unverified http_status={}",status);
        return err(502,"Status dari DOKU belum dapat diverifikasi. Tidak ada perubahan pembayaran.");
    }
    let raw: Value=match serde_json::from_slice(&bytes) { Ok(v)=>v,Err(_)=>return err(502,"Format status DOKU tidak valid.") };
    let event=if raw.get("transaction").is_some() { &raw } else { &raw["response"] };
    if event["order"]["invoice_number"].as_str()!=Some(invoice.as_str())
        || event["transaction"]["original_request_id"].as_str()!=Some(vs(&p,"request_id").as_str())
        || amount(&event["order"]["amount"])!=Some(vi(&p,"amount"))
        || vi(&p,"total")!=vi(&p,"amount")
        || event["order"].get("currency").map(|v|v.as_str()!=Some("IDR")).unwrap_or(false) {
        console_warn!("doku.status_stage=details_mismatch");
        return err(502,"Rincian status DOKU tidak sesuai. Tidak ada perubahan pembayaran.");
    }
    apply_verified_event(env,&format!("status:{}",request_id),event).await
}

pub async fn notification(mut req: Request, ctx: Ctx) -> Result<Response> {
    let Some(c) = config(&ctx.env) else { return unavailable() };
    let (client,id,ts,sig) = (header(req.headers(),"client-id"),header(req.headers(),"request-id"),header(req.headers(),"request-timestamp"),header(req.headers(),"signature"));
    if client != c.client || id.is_empty() || id.len()>128 || ts.is_empty() || ts.len()>40 { return err(401,"Not authorized"); }
    let bytes = crate::guard!(bounded_body(&mut req, 128 * 1024).await);
    if bytes.len()>64*1024 { return err(413,"Too large"); }
    if !constant_eq(sig.as_bytes(),signature(&client,&id,"Request-Timestamp",&ts,WEBHOOK,&bytes,&c.key).as_bytes()) { return err(401,"Not authorized"); }
    let when = js_sys::Date::parse(&ts);
    if !when.is_finite() || when > now_ms() as f64 + 300_000.0 || when < now_ms() as f64 - 7.0*86_400_000.0 { return err(401,"Invalid timestamp"); }
    let Ok(event)=serde_json::from_slice::<Value>(&bytes) else { return err(400,"Invalid body") };
    apply_verified_event(&ctx.env,&id,&event).await
}

// Shared path for signed webhook and the authenticated Check Status response.
async fn apply_verified_event(env: &Env, event_id: &str, event: &Value) -> Result<Response> {
    let transaction=&event["transaction"]; let order=&event["order"];
    let state = vs(transaction,"status");
    let outcome = match state.as_str() {
        "SUCCESS" => "success",
        "EXPIRED" => "expired",
        // FAILED may be retryable; no grant, no release, no reversal.
        _ => return ok(json!({"ok":true,"status":"pending","provider_status":state})),
    };
    let request_id=vs(transaction,"original_request_id");
    let invoice=vs(order,"invoice_number");
    let d=db(env)?;
    let Some(p)=q_one(&d,"SELECT p.id,p.order_id,p.amount,p.status,o.total,o.invoice_number,o.expires_at FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.provider='doku' AND p.request_id=? AND o.invoice_number=?",&[s(&request_id),s(&invoice)]).await? else { return err(404,"Unknown invoice") };
    if amount(&order["amount"]) != Some(vi(&p,"amount")) || vi(&p,"total") != vi(&p,"amount") || order.get("currency").map(|v|v.as_str()!=Some("IDR")).unwrap_or(false) { return err(409,"Amount or currency mismatch"); }
    let existing = vs(&p,"status");
    if existing == outcome { return ok(json!({"ok":true,"status":outcome})); }
    if !matches!(existing.as_str(),"created"|"pending") { return err(409,"Payment state mismatch"); }
    // A channel expiry before overall checkout expiry must not release a reservation.
    if outcome == "expired" && vi(&p,"expires_at") > now_ms() {
        return ok(json!({"ok":true,"status":"pending","provider_status":"EXPIRED"}));
    }
    let now=now_iso();
    let normalized=json!({"invoice_number":invoice,"amount":vi(&p,"amount"),"status":state,"original_request_id":request_id});
    // The normalized event and state, entitlement and promotion updates are atomic.
    d.batch(vec![
        stmt(&d,"INSERT OR IGNORE INTO payment_events (id,provider,event_key,order_id,signature_valid,payload,outcome,created_at) VALUES (?,'doku',?,?,1,?,?,?)",&[s(&new_id()),s(event_id),s(&vs(&p,"order_id")),s(&normalized.to_string()),s(outcome),s(&now)])?,
        stmt(&d,"UPDATE payments SET status=?,updated_at=? WHERE id=? AND status IN ('created','pending') AND EXISTS (SELECT 1 FROM payment_events WHERE event_key=? AND provider='doku' AND order_id=? AND signature_valid=1 AND outcome=?)",&[s(outcome),s(&now),s(&vs(&p,"id")),s(event_id),s(&vs(&p,"order_id")),s(outcome)])?,
    ]).await?;
    let actual = q_one(&d,"SELECT status FROM payments WHERE id=?",&[s(&vs(&p,"id"))]).await?.map(|r|vs(&r,"status")).unwrap_or_default();
    if actual != outcome { return err(409,"Payment event conflict"); }
    ok(json!({"ok":true,"status":actual}))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn production_offers_only_qris() {
        assert_eq!(checkout_options(15,true),json!({"payment_due_date":15,"payment_method_types":["QRIS"]}));
        assert_eq!(checkout_options(15,false),json!({"payment_due_date":15}));
        assert!(!consistent_methods(&json!({"payment_method_types":["QRIS","CREDIT_CARD"]})));
        assert!(!consistent_methods(&json!({"payment_method_types":[]})));
        assert!(consistent_methods(&checkout_options(15,true)));
    }
    #[test]
    fn live_rejects_cross_environment_links() {
        assert!(!valid_live_host("sandbox.doku.com"));
        assert!(!valid_live_host("pay.doku.com.attacker.test"));
        assert!(!valid_live_host(""));
        assert!(!safe_payment_url("pay.doku.com", "https://sandbox.doku.com/checkout-link-v2/test"));
        assert!(checkout_payment_url("pay.doku.com", &json!({"token_id":"0123456789abcdef"})).0.is_none());
    }
    #[test]
    fn whole_rupiah_amounts_are_exact() {
        for value in [json!(149000), json!(149000.0), json!("149000"), json!("149000.00")] {
            assert_eq!(amount(&value), Some(149000));
        }
        for value in [json!(149000.5), json!("149000.01"), json!("149000.0001"), json!("-149000"), json!("149000."), json!("9223372036854775808"), json!(null), json!(true)] {
            assert_eq!(amount(&value), None);
        }
        assert_ne!(amount(&json!("148999.00")), Some(149000));
    }
    #[test]
    fn payment_url_is_restricted() {
        assert!(safe_payment_url("sandbox.doku.com", "https://sandbox.doku.com/checkout-link-v2/token"));
        assert!(!safe_payment_url("sandbox.doku.com", "https://sandbox.doku.com.evil.test/checkout-link-v2/token"));
        assert!(!safe_payment_url("sandbox.doku.com", "https://sandbox.doku.com@evil.test/checkout-link-v2/token"));
    }
    #[test]
    fn signed_checkout_url_uses_only_sandbox_routes() {
        let token = ["abc123","def456","ghi789"].concat();
        assert!(safe_payment_url("sandbox.doku.com", "https://sandbox.doku.com/checkout/link/abc123"));
        assert!(!safe_payment_url("sandbox.doku.com", "https://sandbox.doku.com/checkout-link-v2/"));
        assert!(!safe_payment_url("sandbox.doku.com", "https://sandbox.doku.com/redirect?url=https://evil.test"));
        assert!(!safe_payment_url("sandbox.doku.com", "https://jokul.doku.com/checkout-link-v2/token"));
        assert!(!safe_payment_url("sandbox.doku.com", "http://sandbox.doku.com/checkout-link-v2/token"));
        let (url, mode) = checkout_payment_url("sandbox.doku.com", &json!({"url":"https://unknown.test/not-used","token_id":token}));
        assert_eq!(mode,"canonical_token");
        assert_eq!(url.as_deref(),Some("https://sandbox.doku.com/checkout-link-v2/abc123def456ghi789"));
        assert!(checkout_payment_url("sandbox.doku.com", &json!({"url":"https://evil.test","token_id":"../../evil.test"})).0.is_none());
        assert!(checkout_payment_url("sandbox.doku.com", &json!({"url":"https://evil.test","checkout_url":"https://sandbox.doku.com/checkout-link-v2/token","token_id":token})).0.is_none());
        assert_eq!(checkout_payment_url("sandbox.doku.com", &json!({"checkout_url":"https://sandbox.doku.com/checkout-link-v2/token"})).1,"provider_url");
    }
    #[test]
    fn get_signature_is_bound_to_request_target() {
        let a=get_signature("client","id","Request-Timestamp","ts","/orders/v1/status/a","key");
        assert_ne!(a,get_signature("client","id","Request-Timestamp","ts","/orders/v1/status/b","key"));
        assert_ne!(a,signature("client","id","Request-Timestamp","ts","/orders/v1/status/a",b"","key"));
    }
    #[test]
    fn signature_changes_with_body_and_path() {
        let a=signature("client","id","Request-Timestamp","ts","/a",b"{}","key");
        assert_ne!(a,signature("client","id","Request-Timestamp","ts","/a",b"{ }","key"));
        assert_ne!(a,signature("client","id","Request-Timestamp","ts","/b",b"{}","key"));
    }
}

pub fn configured(env: &Env) -> bool { config(env).is_some() }
