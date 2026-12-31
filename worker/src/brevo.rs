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

async fn send(key: &str, to: &str, kind: &str, test: bool) -> Result<u16> {
    let Some((sender, subject, body)) = message(kind) else { return Ok(400) };
    let payload = json!({
        "sender":{"name":"RyneInvite","email":format!("{}@mail.ryneinvite.my.id",sender)},
        "to":[{"email":to}],
        "subject":if test {format!("[UJI STAGING] {}",subject)} else {subject.to_owned()},
        "textContent":if test {format!("Simulasi. Tidak ada transaksi nyata.\n\n{}",body)} else {body.to_owned()}
    });
    let h = Headers::new();
    h.set("api-key",key)?;
    h.set("content-type","application/json")?;
    let mut init = RequestInit::new();
    init.with_method(Method::Post).with_headers(h).with_redirect(RequestRedirect::Manual)
        .with_body(Some(s(&payload.to_string())));
    let req = Request::new_with_init("https://api.brevo.com/v3/smtp/email",&init)?;
    Ok(Fetch::Request(req).send().await?.status_code())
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
    let rows = q_all(&d, "SELECT b.event_key,b.kind,u.email FROM brevo_outbox b JOIN users u ON u.id=b.user_id WHERE b.status='pending' AND b.next_at<=unixepoch() AND b.created>=unixepoch()-86400 AND u.status='active' AND EXISTS(SELECT 1 FROM auth_identities a WHERE a.user_id=u.id AND a.provider='google') ORDER BY b.created LIMIT 5", &[]).await?;
    for row in rows {
        let id = vs(&row,"event_key");
        if exec(&d,"UPDATE brevo_outbox SET status='sending',attempts=attempts+1 WHERE event_key=? AND status='pending' AND next_at<=unixepoch()", &[s(&id)]).await? != 1 { continue; }
        let email = if test {dest.clone()} else {vs(&row,"email")};
        let status = match send(&key,&email,&vs(&row,"kind"),test).await {
            Ok(201) => "accepted",
            Ok(429) => "pending",
            Ok(400..=499) => "rejected",
            _ => "unknown",
        };
        exec(&d,"UPDATE brevo_outbox SET status=CASE WHEN ?='pending' AND attempts>=3 THEN 'rejected' ELSE ? END,next_at=unixepoch()+600 WHERE event_key=? AND status='sending'", &[s(status),s(status),s(&id)]).await?;
        if status=="pending" { break; }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn routes() {
        for (kind, sender) in [("paid","billing"),("published","notification"),("welcome","noreply")] {
            assert_eq!(message(kind).unwrap().0,sender);
        }
        assert!(message("pending").is_none());
    }
}
