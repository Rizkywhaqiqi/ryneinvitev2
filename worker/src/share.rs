// Build the SPA head from the public snapshot only. Guest tokens stay in the
// browser URL, never in the canonical URL, image, or social metadata.
use crate::util::*;
use serde_json::Value;
use worker::*;

fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
        .replace('"', "&quot;").replace('\'', "&#39;")
}

fn date_label(raw: &str) -> Option<String> {
    let months = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
    let mut parts = raw.split('-');
    let year = parts.next()?.parse::<u16>().ok()?;
    let month = parts.next()?.parse::<usize>().ok()?;
    let day = parts.next()?.parse::<u8>().ok()?;
    if parts.next().is_some() || !(1..=31).contains(&day) {return None}
    Some(format!("{} {} {}",day,months.get(month.checked_sub(1)?)?,year))
}

fn image_path(snap: &Value) -> Option<String> {
    let payload = &snap["payload"];
    let photo = vs(&payload["data"]["cover"], "photo");
    let prefix = format!("/api/pub/media/{}/",vs(snap,"invitation_id"));
    let image = |s:&str| matches!(content_type_for(s),"image/jpeg"|"image/png"|"image/webp")
        && !s.contains("..") && s.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_./".contains(&c));
    if photo.starts_with(&prefix) && image(&photo) { return Some(photo); }
    let slots = payload["assets"]["slots"].as_array()?;
    let slot = slots.iter().find(|v| v["id"]=="cover-art" && image(&vs(v,"file")))
        .or_else(|| slots.iter().find(|v| v["scene"]=="cover" && image(&vs(v,"file"))))?;
    Some(format!("/api/rt/v/{}/{}",vs(snap,"template_version_id"),vs(slot,"file")))
}

fn metadata(snap:&Value, origin:&str, slug:&str) -> String {
    let data = &snap["payload"]["data"];
    let event = &data["events"][0];
    let kind = match data["invitation"]["category"].as_str() {
        Some("wedding") => "Undangan Pernikahan",
        Some("engagement") => "Undangan Lamaran",
        Some("birthday") => "Undangan Ulang Tahun",
        _ => "Undangan",
    };
    let name = [vs(data,"headline"),vs(&data["invitation"],"title")].into_iter()
        .find(|s| !s.trim().is_empty()).unwrap_or_default();
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(100).collect::<String>();
    let title = escape(&format!("{kind} {name}"));
    let date = date_label(&vs(event,"date")).map(|s| format!("{s} · ")).unwrap_or_default();
    let desc = escape(&format!("{date}Dengan penuh bahagia, kami mengundang Anda untuk hadir dan berbagi kebahagiaan bersama kami."));
    let url = escape(&format!("{origin}/u/{slug}"));
    let mut tags = format!(r#"<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="website">
<meta property="og:locale" content="id_ID">
<meta property="og:url" content="{url}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{desc}">"#);
    if let Some(path) = image_path(snap) {
        let image = escape(&format!("{origin}{path}"));
        let mime = content_type_for(&path);
        tags.push_str(&format!(r#"
<meta property="og:image" content="{image}">
<meta property="og:image:type" content="{mime}">
<meta property="og:image:alt" content="{title}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="{image}">"#));
    }
    tags
}

pub async fn page(env:&Env,slug:&str,head:bool) -> Result<Response> {
    let origin = var(env,"PUBLIC_ORIGIN");
    let origin = origin.trim_end_matches('/');
    let req = Request::new(&format!("{origin}/"),Method::Get)?;
    let mut shell = env.assets("ASSETS")?.fetch_request(req).await?;
    let mut html = shell.text().await?;
    let snap = crate::runtime::live_snapshot(env,slug).await?;
    let tags = match snap {
        Some(s) => metadata(&s,origin,slug),
        None => "<title>Undangan tidak tersedia</title>".to_string()
    };
    // Strip the default homepage metadata before inserting escaped values.
    for (start,end) in [("<title>","</title>"),("<meta\n      name=\"description\"",">"),("<meta name=\"description\"",">")] {
        if let Some(i) = html.find(start) {
            if let Some(n) = html[i..].find(end) {html.replace_range(i..i+n+end.len(),"");}
        }
    }
    html = html.replacen("</head>",&format!("{tags}\n</head>"),1);
    let mut r = Response::from_html(if head {String::new()} else {html})?;
    let h = r.headers_mut();
    h.set("cache-control","private, no-store")?;
    h.set("x-robots-tag","noindex")?;
    h.set("x-content-type-options","nosniff")?;
    h.set("x-frame-options","DENY")?;
    h.set("referrer-policy","no-referrer")?;
    h.set("permissions-policy","camera=(self), microphone=(), geolocation=(), payment=(), usb=()")?;
    Ok(r)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn escaped_snapshot_and_theme_fallback() {
        let snap=serde_json::json!({"invitation_id":"abc","template_version_id":"v1","payload":{"data":{"headline":"A & B </title><script>","events":[{"date":"2027-05-15"}],"cover":{"photo":"/api/pub/media/other/private.jpg"}},"assets":{"slots":[{"id":"cover-art","file":"assets/cover.webp"}]}}});
        let html=metadata(&snap,"https://example.test","party");
        assert!(html.contains("A &amp; B &lt;/title&gt;") && html.contains("15 Mei 2027"));
        assert!(!html.contains("<script>") && !html.contains("private.jpg"));
        assert!(html.contains("https://example.test/api/rt/v/v1/assets/cover.webp"));
    }
}
