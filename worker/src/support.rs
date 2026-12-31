use crate::auth::{require_admin, require_user};
use crate::guard;
use crate::util::*;
use serde::Deserialize;
use serde_json::json;
use worker::*;

pub async fn mine(req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let items = q_all(&db(&ctx.env)?, "SELECT r.id, r.invitation_id, i.title, r.created_at, r.message, r.reply, r.extension_days, r.resolved_at FROM support_requests r LEFT JOIN invitations i ON i.id=r.invitation_id WHERE r.user_id=? ORDER BY r.created_at DESC LIMIT 100", &[s(&u.id)]).await?;
    ok(json!({"items":items}))
}

#[derive(Deserialize)]
struct Ticket {
    invitation_id: Option<String>,
    message: String,
}

pub async fn create(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u = guard!(require_user(&req, &ctx.env).await);
    let t = guard!(bounded_json::<Ticket>(&mut req).await);
    let msg = t.message.trim();
    if msg.is_empty() || msg.chars().count()>1200 {
        return err(400, "Isi pertanyaan hingga 1.200 karakter");
    }
    let d = db(&ctx.env)?;
    if let Some(id) = &t.invitation_id {
        let Some(inv) = crate::invitations::owned(&d, &u, id).await? else {
            return err(404, "Undangan tidak ditemukan");
        };
        if vs(&inv,"entitlement_status")!="active" || voi(&inv,"active_until").is_none_or(|until|until>now_ms()){
            return err(409, "Perpanjangan hanya tersedia setelah masa aktif berakhir");
        }
    }
    let id = new_id();
    let count = exec(&d, "INSERT INTO support_requests(id,user_id,invitation_id,message,created_at) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING",
        &[s(&id),s(&u.id),os(t.invitation_id.as_deref()),s(msg),s(&now_iso())]).await?;
    if count==0 {return err(409,"Pengajuan sebelumnya masih menunggu jawaban");}
    ok(json!({"id":id}))
}

pub async fn inbox(req: Request, ctx: Ctx) -> Result<Response> {
    guard!(require_admin(&req, &ctx.env).await);
    let items=q_all(&db(&ctx.env)?,"SELECT r.*,u.email,i.title,i.active_until FROM support_requests r JOIN users u ON u.id=r.user_id LEFT JOIN invitations i ON i.id=r.invitation_id ORDER BY (r.resolved_at IS NOT NULL), CASE WHEN r.resolved_at IS NULL THEN r.created_at END, r.resolved_at DESC LIMIT 250",&[]).await?;
    ok(json!({"items":items}))
}

#[derive(Deserialize)]
struct Resolution {
    reply: String,
    extension_days: i64,
}

pub async fn resolve(mut req: Request, ctx: Ctx) -> Result<Response> {
    let u=guard!(require_admin(&req,&ctx.env).await);
    let id=ctx.param("id").cloned().unwrap_or_default();
    let r=guard!(bounded_json::<Resolution>(&mut req).await);
    let reply=r.reply.trim();
    if !(0..=3650).contains(&r.extension_days) || reply.is_empty() || reply.chars().count()>1200 {
        return err(400,"Periksa jawaban dan jumlah hari");
    }
    let changed=exec(&db(&ctx.env)?, "UPDATE support_requests SET reply=?,resolved_at=?,resolved_by=?,extension_days=? WHERE id=? AND resolved_at IS NULL AND (?=0 OR invitation_id IS NOT NULL)",
        &[s(reply),s(&now_iso()),s(&u.id),n(r.extension_days),s(&id),n(r.extension_days)]).await;
    match changed {
        // D1 includes support_extend's write to invitations in its row count.
        // The id and resolved_at predicate can match at most one open ticket.
        Ok(0) => return err(409,"Pengajuan sudah ditutup atau tidak sesuai"),
        Ok(_) => {},
        Err(e) if e.to_string().contains("invalid_extension") => return err(409,"Undangan tidak dapat diperpanjang. Periksa status dan hak akses."),
        Err(e) => return Err(e),
    }
    audit(&ctx.env,Some(&u.id),"support.resolve",&id,json!({"days":r.extension_days}),&client_ip(&req)).await;
    ok(json!({"ok":true}))
}
