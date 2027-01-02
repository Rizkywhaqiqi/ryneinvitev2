use serde_json::{json, Value};
use crate::util::*;
use worker::*;

// Only the public ryne.data@1 contract is exported. Unknown data is discarded,
// malformed shapes are rejected; never forward arbitrary account/order fields.
fn project(value: &Value, shape: &Value, gallery: bool) -> std::result::Result<Value, &'static str> {
    match shape {
        Value::Object(fields) => {
            let obj = value.as_object().ok_or("Struktur data undangan tidak valid")?;
            let mut result = serde_json::Map::new();
            for (k, template) in fields {
                if let Some(v) = obj.get(k) {
                    if !v.is_null() { result.insert(k.clone(), project(v, template, k == "gallery")?); }
                }
            }
            Ok(Value::Object(result))
        }
        Value::Array(items) => {
            let arr = value.as_array().ok_or("Daftar data tidak valid")?;
            // Gallery metadata is bounded by the invitation JSON byte limit.
            if !gallery && arr.len() > 100 { return Err("Daftar data terlalu panjang"); }
            arr.iter().map(|v| project(v, &items[0], false)).collect::<std::result::Result<Vec<_>, _>>().map(Value::Array)
        }
        Value::String(_) => {
            let v = value.as_str().ok_or("Teks tidak valid")?;
            if v.chars().count() > 4000 { return Err("Teks terlalu panjang"); }
            Ok(value.clone())
        }
        Value::Bool(_) if value.is_boolean() => Ok(value.clone()),
        Value::Number(_) if value.as_i64().is_some() => Ok(value.clone()),
        _ => Err("Jenis data tidak valid"),
    }
}

pub fn public_data(value: &Value) -> std::result::Result<Value, &'static str> {
    project(value, &json!({
        "headline":"","quote":{"text":"","source":""},"cover":{"photo":""},"background":{"photo":""},
        "hosts":[{"name":"","full_name":"","parents":"","age":"","photo":""}],
        "events":[{"id":"","name":"","date":"","start":"","end":"","timezone":"","venue":{"name":"","address":"","map_url":""}}],
        "rundown":[{"time":"","end":"","title":"","event":"","description":""}], "gallery":[{"src":"","caption":""}],
        "story":[{"year":"","title":"","text":""}],
        "dresscode":{"text":"","colors":[""]},
        "gift":{"accounts":[{"bank":"","number":"","holder":""}],"address":""},
        "rsvp":{"enabled":true,"max_pax":2},"wishes":{"enabled":true},"guestpass":{"enabled":false},
        "music":{"src":"","title":""},
        "sections":{"gallery":true,"story":true,"dresscode":true,"gift":true,"rsvp":true,"wishes":true,"music":true,"rundown":true}
    }), false)
}

// Serat's original approved master is supported without re-importing its ZIP.
pub fn supports_background(manifest: &Value) -> bool {
    manifest["id"].as_str() == Some("serat") ||
        manifest["capabilities"].as_array().is_some_and(|items| items.iter().any(|v| v.as_str() == Some("background_photo")))
}

pub(crate) fn media_refs(data: &Value) -> Vec<(&str, &'static str)> {
    let mut refs = Vec::new();
    if let Some(v) = data["cover"]["photo"].as_str() { refs.push((v, "image")); }
    if let Some(v) = data["background"]["photo"].as_str() { refs.push((v, "image")); }
    for (list, key) in [("hosts","photo"),("gallery","src")] {
        if let Some(items) = data[list].as_array() {
            for item in items { if let Some(v) = item[key].as_str() { refs.push((v, "image")); } }
        }
    }
    if let Some(v) = data["music"]["src"].as_str() { refs.push((v, "audio")); }
    refs
}

pub fn references_media(data: &Value, key: &str) -> bool {
    let url = format!("/api/pub/{}", key);
    media_refs(data).iter().any(|(v, _)| *v == url.as_str())
}

pub async fn validate_media(d: &D1Database, inv: &Value, data: &Value) -> Result<bool> {
    let id = vs(inv,"id");
    let rows = q_all(d,"SELECT r2_key,kind FROM invitation_media WHERE invitation_id = ? AND user_id = ?",&[s(&id),s(&vs(inv,"owner_id"))]).await?;
    let owned: std::collections::HashMap<_,_> = rows.iter()
        .map(|r| (vs(r,"r2_key"),vs(r,"kind"))).collect();
    for (url,kind) in media_refs(data) {
        if url.is_empty() { continue; }
        if kind == "audio" && crate::music::lookup(d,url).await?.is_some() { continue; }
        let Some(key) = url.strip_prefix("/api/pub/media/") else { return Ok(false) };
        if !key.starts_with(&format!("{}/",id)) || owned.get(&format!("media/{}",key)).map(String::as_str) != Some(kind) { return Ok(false); }
        if kind == "audio" && vi(inv,"music_upload") == 0 { return Ok(false); }
    }
    Ok(true)
}

pub fn sign_media(data: &mut Value, token: &str) {
    match data {
        Value::String(v) if v.starts_with("/api/pub/media/") => { v.push_str("?pt="); v.push_str(token); }
        Value::Object(o) => { for v in o.values_mut() { sign_media(v,token); } }
        Value::Array(a) => { for v in a { sign_media(v,token); } }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn gallery_has_no_item_cap_but_other_lists_keep_their_guards() {
        let photos = vec![json!({"src": "photo.webp"}); 101];
        assert_eq!(public_data(&json!({"gallery":photos})).unwrap()["gallery"], json!(photos));
        assert!(public_data(&json!({"hosts":photos})).is_err());
    }
    #[test]
    fn strips_private_and_unknown_fields() {
        let d = public_data(&json!({"headline":"Example","email":"private","hosts":[{"name":"A","phone":"private"}],"gift":{"accounts":[{"number":"123","secret":"x"}]}})).unwrap();
        assert_eq!(d,json!({"headline":"Example","hosts":[{"name":"A"}],"gift":{"accounts":[{"number":"123"}]}}));
        assert!(public_data(&json!({"hosts":"bad"})).is_err());
    }
    #[test]
    fn background_is_opt_in_for_other_masters() {
        assert!(supports_background(&json!({"id":"serat"})));
        assert!(supports_background(&json!({"id":"future","capabilities":["background_photo"]})));
        assert!(!supports_background(&json!({"id":"other","capabilities":["music"]})));
    }
    #[test]
    fn background_photo_is_projected_and_authorized_as_image() {
        let url = "/api/pub/media/a/background.webp";
        let mut data = public_data(&json!({"background":{"photo":url,"unknown":"private"}})).unwrap();
        assert_eq!(data, json!({"background":{"photo":url}}));
        assert_eq!(media_refs(&data), vec![(url, "image")]);
        assert!(references_media(&data, "media/a/background.webp"));
        sign_media(&mut data, "token");
        assert_eq!(data["background"]["photo"], "/api/pub/media/a/background.webp?pt=token");
        assert!(!references_media(&json!({"background":{"photo":""}}), "media/a/background.webp"));
        assert!(public_data(&json!({"background":{"photo":123}})).is_err());
    }
    #[test]
    fn media_reference_exact_and_token_not_persisted() {
        let mut d=json!({"cover":{"photo":"/api/pub/media/a/b.png"},"headline":"/api/pub/media/a/c.png"});
        assert!(references_media(&d,"media/a/b.png"));
        assert!(!references_media(&d,"media/a/c.png"));
        sign_media(&mut d,"token");
        assert_eq!(d["cover"]["photo"],"/api/pub/media/a/b.png?pt=token");
    }
}
