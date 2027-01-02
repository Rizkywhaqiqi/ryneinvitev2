mod brevo;
mod admin;
mod auth;
mod catalog;
mod commerce;
mod customer_data;
mod doku;
mod importer;
mod invitations;
mod music;
mod orders;
mod oauth;
mod runtime;
mod support;
mod share;
mod seo;
mod util;

use worker::*;

fn security_headers(mut resp: Response, path: &str) -> Result<Response> {
    let h = resp.headers_mut();
    if !path.starts_with("/api/render/") {
        h.set("x-frame-options", "DENY")?;
        if h.get("content-security-policy")?.is_none() { h.set("content-security-policy", "default-src 'none'; frame-ancestors 'none'")?; }
    }
    h.set("x-content-type-options", "nosniff")?;
    if path.starts_with("/api/") { h.set("x-robots-tag", "noindex")?; }
    if h.get("referrer-policy")?.is_none() { h.set("referrer-policy", "no-referrer")?; }
    if h.get("cache-control")?.is_none() { h.set("cache-control", "no-store")?; }
    Ok(resp)
}

#[event(fetch)]
async fn fetch(req: Request, env: Env, _ctx: Context) -> Result<Response> {
    let path = req.path();
    if let Some(slug) = path.strip_prefix("/u/") {
        let slug = slug.trim_end_matches('/');
        if matches!(req.method(), Method::Get | Method::Head) && !slug.is_empty() && slug.len() <= 80
            && slug.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-') {
            return share::page(&env, slug, req.method() == Method::Head).await;
        }
    }
    if matches!(req.method(), Method::Get | Method::Head) && seo::handles(&path) {
        return seo::serve(&env,req).await;
    }
    if !path.starts_with("/api/") {
        return env.assets("ASSETS")?.fetch_request(req).await;
    }
    // Public URL reachability probe only. Payment notifications remain signed POSTs.
    if path == "/api/payments/doku/notification" {
        match req.method() {
            Method::Get => return security_headers(Response::from_json(&serde_json::json!({"ok":true}))?, &path),
            Method::Head => return security_headers(Response::ok("")?, &path),
            _ => {}
        }
    }
    if req.method() != Method::Get && req.method() != Method::Head {
        if path != "/api/payments/doku/notification" {
            if let Some(origin) = req.headers().get("origin")? {
                if origin != req.url()?.origin().ascii_serialization() {
                    return security_headers(util::fail(403,"Origin permintaan tidak diizinkan"), &path);
                }
            }
        }
    }
    let router = Router::new()
        .get_async("/api/health", |_, _| async { Response::from_json(&serde_json::json!({ "ok": true, "runtime": "rust-workers" })) })
        .post_async("/api/auth/register", auth::register)
        .post_async("/api/auth/login", auth::login)
        .post_async("/api/auth/logout", auth::logout)
        .get_async("/api/auth/me", auth::me)
        .get_async("/api/auth/providers", oauth::providers)
        .get_async("/api/auth/google/start", oauth::start)
        .get_async("/api/auth/google/callback", oauth::callback)
        .put_async("/api/auth/profile", auth::update_profile)
        .get_async("/api/public/config", catalog::config)
        .get_async("/api/public/catalog", catalog::catalog)
        .get_async("/api/public/music", music::list)
        .get_async("/api/public/catalog/:slug", catalog::catalog_item)
        .get_async("/api/public/quote", orders::quote)
        .get_async("/api/public/inv/:slug/guest", invitations::public_guest)
        .post_async("/api/public/inv/:slug/rsvp", invitations::submit_rsvp)
        .post_async("/api/public/inv/:slug/wishes", invitations::submit_wish)
        .get_async("/api/public/inv/:slug/wishes", invitations::list_wishes)
        .get_async("/api/rt/sdk.js", runtime::sdk)
        .get_async("/api/rt/v/:vid/*path", runtime::runtime_file)
        .get_async("/api/rt/q/:token/:vid/*path", runtime::quarantine_file)
        .get_async("/api/pub/*key", runtime::public_object)
        .get_async("/api/render/theme/:slug", runtime::render_theme)
        .get_async("/api/render/version/:vid", runtime::render_version)
        .get_async("/api/render/draft/:id", runtime::render_draft)
        .get_async("/api/render/inv/:slug", runtime::render_invitation)
        .get_async("/api/me/assignments", invitations::assigned)
        .post_async("/api/invitations/:id/manage", invitations::manage)
        .get_async("/api/me/entitlements", invitations::entitlements)
        .get_async("/api/me/referrals", orders::referrals)
        .get_async("/api/me/support", support::mine)
        .post_async("/api/me/support", support::create)
        .get_async("/api/admin/support", support::inbox)
        .put_async("/api/admin/support/:id", support::resolve)
        .get_async("/api/admin/emails", admin::email_queue)
        .put_async("/api/invitations/:id/wishes/:wid", invitations::moderate)
        .post_async("/api/invitations/:id/checkin-preview", invitations::checkin)
        .post_async("/api/invitations/:id/checkin", invitations::checkin)
        .get_async("/api/me/commerce", commerce::portal)
        .post_async("/api/me/withdraw", commerce::withdraw)
        .get_async("/api/admin/commerce", commerce::console)
        .post_async("/api/admin/commerce", commerce::configure)
        .get_async("/api/me/orders", orders::list)
        .post_async("/api/orders", orders::create)
        .post_async("/api/orders/:id/pay", orders::pay)
        .post_async("/api/orders/:id/status", orders::check_status)
        .post_async("/api/orders/:id/cancel", orders::cancel)
        .post_async("/api/payments/doku/notification", doku::notification)
        .get_async("/api/invitations", invitations::list)
        .post_async("/api/invitations", invitations::create)
        .get_async("/api/invitations/:id", invitations::detail)
        .put_async("/api/invitations/:id", invitations::save)
        .delete_async("/api/invitations/:id", invitations::remove)
        .put_async("/api/invitations/:id/theme", invitations::change_theme)
        .post_async("/api/invitations/:id/publish", invitations::publish)
        .post_async("/api/invitations/:id/unpublish", invitations::unpublish)
        .post_async("/api/invitations/:id/media", invitations::upload_media)
        .get_async("/api/invitations/:id/guests", invitations::guests)
        .post_async("/api/invitations/:id/guests", invitations::add_guest)
        .get_async("/api/invitations/:id/guests-export", invitations::export_guests)
        .delete_async("/api/invitations/:id/guests/:gid", invitations::delete_guest)
        .get_async("/api/admin/overview", admin::overview)
        .get_async("/api/admin/templates", admin::templates)
        .post_async("/api/admin/music", music::upload)
        .post_async("/api/admin/templates/import", admin::import_master)
        .post_async("/api/admin/templates/:tid/themes/import", admin::import_theme)
        .post_async("/api/admin/versions/:vid/:action", admin::version_action)
        .get_async("/api/admin/themes/:id", admin::theme_get)
        .put_async("/api/admin/themes/:id", admin::theme_save)
        .post_async("/api/admin/themes/:id/asset", admin::theme_asset)
        .post_async("/api/admin/themes/:id/:action", admin::theme_action)
        .get_async("/api/admin/config", admin::packages_get)
        .put_async("/api/admin/config", admin::packages_save)
        .get_async("/api/admin/users", admin::users)
        .get_async("/api/admin/invitations", admin::invitations)
        .get_async("/api/admin/orders", admin::orders)
        .post_async("/api/admin/entitlements/grant", admin::grant)
        .get_async("/api/admin/audit", admin::audit_logs);
    let resp = match router.run(req, env).await {
        Ok(r) => r,
        Err(e) => {
            console_error!("handler error on {}", path);
            let _ = e;
            Response::from_json(&serde_json::json!({ "error": "Terjadi kesalahan server" }))?.with_status(500)
        }
    };
    security_headers(resp, &path)
}



#[event(scheduled)]
pub async fn process_mail(_event: ScheduledEvent, env: Env, _ctx: ScheduleContext) {
    if brevo::drain(&env).await.is_err() { console_warn!("brevo.outbox_failed"); }
}
