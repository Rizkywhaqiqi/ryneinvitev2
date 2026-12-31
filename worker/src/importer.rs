use crate::util::*;
use serde_json::{json, Value};
use std::io::{Cursor, Read};

pub const MAX_ZIP: usize = 25 * 1024 * 1024;
const MAX_FILES: usize = 400;
const MAX_FILE: u64 = 8 * 1024 * 1024;
const MAX_TOTAL: u64 = 60 * 1024 * 1024;
const MAX_RATIO: u64 = 120;
const ALLOWED_HOSTS: [&str; 2] = ["fonts.googleapis.com", "fonts.gstatic.com"];
const PACKAGES: [&str; 3] = ["essential", "alive", "story"];
const CAPS: [&str; 10] = ["schedule", "location", "rsvp", "wishes", "gift", "guestpass", "music", "gallery", "story", "background_photo"];

pub struct Extracted {
    pub files: Vec<(String, Vec<u8>)>,
    pub total: u64,
    pub findings: Vec<Value>,
}

fn ext(p: &str) -> String { p.rsplit('.').next().unwrap_or("").to_ascii_lowercase() }

pub fn extract(bytes: &[u8], allowed_ext: &[&str]) -> std::result::Result<Extracted, String> {
    if bytes.len() > MAX_ZIP { return Err("Ukuran ZIP melebihi 25 MB".into()); }
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| "Berkas bukan ZIP yang valid".to_string())?;
    if zip.len() > MAX_FILES { return Err(format!("Jumlah berkas melebihi batas {}", MAX_FILES)); }
    let mut names = vec![];
    for i in 0..zip.len() {
        let f = zip.by_index_raw(i).map_err(|_| "Entri ZIP rusak".to_string())?;
        names.push((f.name().map_err(|_| "Nama entri ZIP tidak valid".to_string())?.into_owned(), f.is_dir()));
    }
    let prefix = {
        let firsts: Vec<&str> = names.iter().filter(|(n, _)| !n.starts_with("__MACOSX")).map(|(n, _)| n.split('/').next().unwrap_or("")).collect();
        let has_root_manifest = names.iter().any(|(n, _)| n == "manifest.json" || n == "theme.json");
        if !has_root_manifest && !firsts.is_empty() && firsts.iter().all(|f| *f == firsts[0]) { format!("{}/", firsts[0]) } else { String::new() }
    };
    let mut out = Extracted { files: vec![], total: 0, findings: vec![] };
    let mut seen = std::collections::HashSet::new();
    for i in 0..zip.len() {
        let mut f = zip.by_index(i).map_err(|_| "Entri ZIP rusak".to_string())?;
        let raw = f.name().map_err(|_| "Nama entri ZIP tidak valid".to_string())?.into_owned();
        if f.is_dir() || raw.starts_with("__MACOSX") || raw.ends_with(".DS_Store") { continue; }
        if f.enclosed_name().is_none() || raw.contains("..") || raw.starts_with('/') || raw.contains('\\') || raw.contains(':') {
            return Err(format!("Path berbahaya ditolak: {}", raw));
        }
        if f.is_symlink() { return Err(format!("Symlink tidak diizinkan: {}", raw)); }
        let path = raw.strip_prefix(&prefix).unwrap_or(&raw).to_string();
        if path.split('/').any(|seg| seg.starts_with('.')) { return Err(format!("Berkas tersembunyi tidak diizinkan: {}", path)); }
        if !path.chars().all(|c| c.is_ascii_alphanumeric() || "-_./".contains(c)) { return Err(format!("Nama berkas tidak valid: {}", path)); }
        if !seen.insert(path.to_ascii_lowercase()) { return Err(format!("Nama berkas duplikat: {}", path)); }
        let e = ext(&path);
        if !allowed_ext.contains(&e.as_str()) { return Err(format!("Jenis berkas tidak diizinkan: {}", path)); }
        if f.size() > MAX_FILE { return Err(format!("Berkas terlalu besar: {}", path)); }
        let comp = f.compressed_size().max(1);
        if f.size() / comp > MAX_RATIO && f.size() > 1024 * 1024 { return Err(format!("Rasio kompresi mencurigakan (ZIP bomb): {}", path)); }
        let mut buf = Vec::new();
        (&mut f).take(MAX_FILE + 1).read_to_end(&mut buf).map_err(|_| format!("Gagal membaca {}", path))?;
        if buf.len() as u64 > MAX_FILE { return Err(format!("Berkas terlalu besar: {}", path)); }
        out.total += buf.len() as u64;
        if out.total > MAX_TOTAL { return Err("Total ukuran ekstraksi melebihi 60 MB".into()); }
        validate_content(&path, &e, &buf, &mut out.findings)?;
        out.files.push((path, buf));
    }
    Ok(out)
}

fn external_urls(text: &str) -> Vec<String> {
    let mut found = vec![];
    for pat in ["http://", "https://", "//"] {
        let mut idx = 0;
        while let Some(p) = text[idx..].find(pat) {
            let start = idx + p;
            let prev = text[..start].chars().last().unwrap_or(' ');
            idx = start + pat.len();
            if pat == "//" && (prev == ':' || !"\"'(=".contains(prev)) { continue; }
            let rest = &text[start + pat.len()..];
            let host: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-').collect();
            if host.is_empty() || host == "www.w3.org" { continue; }
            if !ALLOWED_HOSTS.contains(&host.as_str()) { found.push(host); }
        }
    }
    found.sort();
    found.dedup();
    found
}

fn validate_content(path: &str, e: &str, buf: &[u8], findings: &mut Vec<Value>) -> std::result::Result<(), String> {
    match e {
        "webp" | "png" | "jpg" | "jpeg" => { if sniff_image(buf) != Some(content_type_for(path)) { return Err(format!("Isi gambar tidak sesuai ekstensi: {}", path)); } }
        "woff2" => { if buf.len() < 4 || &buf[0..4] != b"wOF2" { return Err(format!("Font tidak valid: {}", path)); } }
        "woff" => { if buf.len() < 4 || &buf[0..4] != b"wOFF" { return Err(format!("Font tidak valid: {}", path)); } }
        "mp3" => { if !sniff_audio(buf) { return Err(format!("Audio tidak valid: {}", path)); } }
        _ => {
            let text = std::str::from_utf8(buf).map_err(|_| format!("Berkas teks harus UTF-8: {}", path))?;
            let lower = text.to_ascii_lowercase();
            if e == "svg" {
                for bad in ["<script", "javascript:", "<foreignobject", "<!entity", "<iframe", "xlink:href=\"http", "href=\"http"] {
                    if lower.contains(bad) { return Err(format!("SVG tidak aman ({}): {}", bad, path)); }
                }
                if lower.split_whitespace().any(|w| w.starts_with("on") && w.contains('=')) { return Err(format!("SVG mengandung event handler: {}", path)); }
            }
            if ["html", "css", "js", "svg"].contains(&e) {
                let ext_hosts = external_urls(text);
                if !ext_hosts.is_empty() { return Err(format!("Dependensi eksternal tidak diizinkan di {}: {}", path, ext_hosts.join(", "))); }
            }
            if e == "js" || e == "html" {
                for (needle, note) in [("eval(", "eval"), ("new function", "Function constructor"), ("fetch(", "fetch"), ("xmlhttprequest", "XMLHttpRequest"), ("websocket", "WebSocket"), ("document.cookie", "akses cookie"), ("localstorage", "localStorage"), ("sessionstorage", "sessionStorage"), ("importscripts", "importScripts"), ("window.top", "window.top"), ("parent.location", "navigasi parent"), ("window.open", "popup"), ("<iframe", "iframe"), ("<object", "object"), ("<embed", "embed"), ("innerhtml", "innerHTML")] {
                    if lower.contains(needle) {
                        findings.push(json!({ "file": path, "rule": note, "severity": if ["innerHTML"].contains(&note) { "info" } else { "warning" }, "note": "Diblokir oleh CSP/sandbox saat runtime; tinjau sebelum menyetujui." }));
                    }
                }
            }
        }
    }
    Ok(())
}

pub fn find<'a>(files: &'a [(String, Vec<u8>)], name: &str) -> Option<&'a Vec<u8>> {
    files.iter().find(|(p, _)| p == name).map(|(_, b)| b)
}

pub fn validate_manifest(files: &[(String, Vec<u8>)]) -> std::result::Result<(Value, Value), String> {
    for req in ["manifest.json", "index.html", "style.css", "motion.js", "assets.json", "thumbnail.webp"] {
        if find(files, req).is_none() { return Err(format!("Berkas wajib tidak ada: {}", req)); }
    }
    let m: Value = serde_json::from_slice(find(files, "manifest.json").unwrap()).map_err(|_| "manifest.json bukan JSON valid".to_string())?;
    for k in ["id", "name", "version", "description", "required_package", "category", "runtime", "entry"] {
        if !m.get(k).map(|v| v.is_string()).unwrap_or(false) { return Err(format!("manifest.{} wajib diisi", k)); }
    }
    for k in ["style_tags", "bindings", "optional_sections", "capabilities"] {
        if !m.get(k).map(|v| v.is_array()).unwrap_or(false) { return Err(format!("manifest.{} harus berupa array", k)); }
    }
    let id = m["id"].as_str().unwrap();
    if slugify(id) != id { return Err("manifest.id hanya boleh huruf kecil, angka, dan tanda hubung".into()); }
    if !PACKAGES.contains(&m["required_package"].as_str().unwrap()) { return Err("manifest.required_package harus essential, alive, atau story".into()); }
    if m["runtime"].as_str() != Some("ryne-runtime@1") { return Err("manifest.runtime harus ryne-runtime@1".into()); }
    if m["entry"].as_str() != Some("index.html") { return Err("manifest.entry harus index.html".into()); }
    for c in m["capabilities"].as_array().unwrap() {
        if !CAPS.contains(&c.as_str().unwrap_or("")) { return Err(format!("Kapabilitas tidak dikenal: {}", c)); }
    }
    let a: Value = serde_json::from_slice(find(files, "assets.json").unwrap()).map_err(|_| "assets.json bukan JSON valid".to_string())?;
    let slots = a.get("slots").and_then(|s| s.as_array()).ok_or("assets.json harus memiliki array slots")?;
    let mut ids = std::collections::HashSet::new();
    for sl in slots {
        let sid = sl.get("id").and_then(|v| v.as_str()).ok_or("Setiap slot wajib memiliki id")?;
        if !ids.insert(sid.to_string()) { return Err(format!("Slot id duplikat: {}", sid)); }
        let file = sl.get("file").and_then(|v| v.as_str()).ok_or(format!("Slot {} wajib memiliki file", sid))?;
        if find(files, file).is_none() { return Err(format!("File slot {} tidak ditemukan: {}", sid, file)); }
    }
    if let Some(hs) = a.get("hotspots").and_then(|h| h.as_array()) {
        for h in hs {
            let slot = h.get("slot").and_then(|v| v.as_str()).unwrap_or("");
            if !ids.contains(slot) { return Err(format!("Hotspot {} merujuk slot yang tidak ada", h.get("id").unwrap_or(&json!("?")))); }
        }
    }
    let index = String::from_utf8_lossy(find(files, "index.html").unwrap()).to_ascii_lowercase();
    if !index.contains("<head") { return Err("index.html wajib memiliki <head>".into()); }
    if m["capabilities"].as_array().is_some_and(|items| items.iter().any(|v| v.as_str() == Some("background_photo"))) && !index.contains("data-ryne-background-photo") {
        return Err("Kapabilitas background_photo memerlukan slot data-ryne-background-photo pada index.html".into());
    }
    Ok((m, a))
}

pub fn theme_spec(manifest: &Value, assets: &Value, overrides: &Value, origin: &str) -> Value {
    let slots: Vec<Value> = assets["slots"].as_array().cloned().unwrap_or_default().into_iter().filter(|s| s["replaceable"].as_bool().unwrap_or(true)).map(|s| {
        let id = s["id"].as_str().unwrap_or("").to_string();
        let current = overrides["slots"][&id]["src"].as_str().map(|x| format!("{}{}", origin, x));
        let prompt = format!("Buat aset {} untuk scene '{}' berukuran {}x{} px (rasio {}). {}. {}Gaya harus konsisten dengan tema, tanpa teks dan tanpa watermark.",
            s["purpose"].as_str().unwrap_or("visual"), s["scene"].as_str().unwrap_or("-"), s["width"], s["height"], s["aspect"].as_str().unwrap_or("bebas"),
            s["role"].as_str().unwrap_or(""), if s["transparent"].as_bool().unwrap_or(false) { "Latar belakang transparan (PNG/WebP alpha). " } else { "" });
        json!({ "slot": id, "spec": s, "current_asset_url": current, "ai_prompt": prompt })
    }).collect();
    json!({ "standard": "ryne.theme@1", "master": manifest["id"], "master_version": manifest["version"], "slots": slots,
        "theme_json_example": { "id": "nama-tema-baru", "name": "Nama Tema", "category": manifest["category"], "style_tags": manifest["style_tags"], "colors": overrides["colors"], "fonts": overrides["fonts"], "slots": { "slot-id": "assets/nama-file.webp" } } })
}

