use crate::util::*;
use serde_json::json;
use worker::*;

fn message(kind: &str) -> Option<(&'static str, &'static str, &'static str)> {
    match kind {
        "welcome" => Some(("noreply", "Selamat datang di RyneInvite", "Akun Google kamu sudah terhubung. Kamu bisa mulai membuat undangan dari dashboard.")),
        "paid" => Some(("billing", "Pembayaran RyneInvite berhasil", "Pembayaran sudah kami terima. Buka Riwayat di dashboard RyneInvite untuk melihat detail pesanan.")),
        "published" => Some(("notification", "Undangan kamu sudah terbit", "Undanganmu sudah terbit. Buka dashboard RyneInvite untuk menyalin tautan undangan.")),
        _ => None,
    }
}

fn outcome(code: u16) -> &'static str {
    match code {
        201 => "accepted",
        429 => "pending",
        408 => "unknown",
        400..=499 => "rejected",
        _ => "unknown",
    }
}

async fn send(key: &str, to: &str, kind: &str, test: bool, invoice: &str, total: i64) -> Result<(u16,String)> {
    let Some((sender, subject, body)) = message(kind) else { return Ok((400,String::new())) };
    let detail = if kind=="paid" {
        if invoice.is_empty() || total < 0 || !invoice.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b)) {
            return Ok((400,String::new()));
        }
        format!("\n\nInvoice: {invoice}\nTotal: Rp{total}")
    } else { String::new() };
    let body = format!("{body}{detail}");
    let label = if test { "Simulasi staging. Tidak ada transaksi nyata." } else { "RyneInvite" };
    let html = format!("<main style='font:16px/1.6 sans-serif;color:#232333'><strong>{label}</strong><h2>{subject}</h2><p>{}</p></main>",body.replace('\n',"<br>"));
    let payload = json!({
        "sender":{"name":"RyneInvite","email":format!("{}@mail.ryneinvite.my.id",sender)},
        "to":[{"email":to}],
        "subject":if test {format!("[UJI STAGING] {}",subject)} else {subject.to_owned()},
        "htmlContent":html,
        "textContent":if test {format!("Simulasi. Tidak ada transaksi nyata.\n\n{}",body)} else {body.to_owned()}
    });
    let h = Headers::new();
    h.set("api-key",key)?;
    h.set("content-type","application/json")?;
    let mut init = RequestInit::new();
    init.with_method(Method::Post).with_headers(h).with_redirect(RequestRedirect::Manual)
        .with_body(Some(s(&payload.to_string())));
    let req = Request::new_with_init("https://api.brevo.com/v3/smtp/email",&init)?;
    let mut res = Fetch::Request(req).send().await?;
    let code = res.status_code();
    let mid = if code==201 {
        res.json::<serde_json::Value>().await.ok().and_then(|v| v["messageId"].as_str().map(str::to_owned))
            .filter(|x| x.len()<=320 && x.bytes().all(|b| b.is_ascii_graphic())).unwrap_or_default()
    } else { String::new() };
    Ok((code,mid))
}

pub async fn drain(env: &Env) -> Result<()> {
    let origin = var(env,"PUBLIC_ORIGIN");
    let test = match (var(env,"BREVO_MODE").as_str(),origin.as_str(),var(env,"DOKU_ENV").as_str()) {
        ("test","https://ryneinvite-staging.ryneproject.workers.dev" | "https://staging.ryneinvite.my.id","sandbox") => true,
        ("live","https://ryneinvite.my.id","production") => false,
        _ => return Ok(()),
    };
    let dest = var(env,"BREVO_TEST_TO");
    if test && dest != "ryneproject@gmail.com" { return Ok(()); }
    let key = env.secret("BREVO_API_KEY")?.to_string();
    if key.trim().is_empty() { return Ok(()); }
    let d = db(env)?;
    // Never resend ambiguous attempts automatically. Review sending/unknown in Brevo.
    exec(&d,"UPDATE brevo_outbox SET status='unknown' WHERE status='sending' AND next_at<=unixepoch()", &[]).await?;
    exec(&d,"UPDATE brevo_outbox SET status='expired' WHERE status='pending' AND created<unixepoch()-86400", &[]).await?;
    let rows = q_all(&d, "SELECT b.event_key,b.kind,u.email,o.invoice_number,o.total FROM brevo_outbox b JOIN users u ON u.id=b.user_id LEFT JOIN orders o ON b.kind='paid' AND b.event_key='paid:'||o.id AND o.user_id=b.user_id WHERE b.status='pending' AND b.next_at<=unixepoch() AND b.created>=unixepoch()-86400 AND u.status='active' AND EXISTS(SELECT 1 FROM auth_identities a WHERE a.user_id=u.id AND a.provider='google') ORDER BY b.created LIMIT 5", &[]).await?;
    for row in rows {
        let id = vs(&row,"event_key");
        if exec(&d,"UPDATE brevo_outbox SET status='sending',next_at=unixepoch()+900,attempts=attempts+1 WHERE event_key=? AND status='pending' AND next_at<=unixepoch()", &[s(&id)]).await? != 1 { continue; }
        let email = if test {dest.clone()} else {vs(&row,"email")};
        let (code,mid) = send(&key,&email,&vs(&row,"kind"),test,&vs(&row,"invoice_number"),vi(&row,"total")).await.unwrap_or_default();
        let status = outcome(code);
        exec(&d,"UPDATE brevo_outbox SET status=CASE WHEN ?='pending' AND attempts>=3 THEN 'rejected' ELSE ? END,http_status=NULLIF(?,0),message_id=NULLIF(?,''),next_at=unixepoch()+600 WHERE event_key=? AND status='sending'", &[s(status),s(status),n(code as i64),s(&mid),s(&id)]).await?;
        if status=="pending" { break; }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_throttling_retries() {
        assert_eq!(outcome(201),"accepted");
        assert_eq!(outcome(429),"pending");
        assert_eq!(outcome(401),"rejected");
        for code in [0,408,500,503] { assert_eq!(outcome(code),"unknown"); }
    }
    #[test]
    fn routes() {
        for (kind, sender) in [("paid","billing"),("published","notification"),("welcome","noreply")] {
            assert_eq!(message(kind).unwrap().0,sender);
        }
        assert!(message("pending").is_none());
    }
}
