use crate::{auth::{require_admin,require_user},guard,util::*};
use serde_json::{Value,json};
use worker::*;

pub async fn portal(req:Request,ctx:Ctx)->Result<Response>{
    let u=guard!(require_user(&req,&ctx.env).await);
    let d=db(&ctx.env)?;
    let offers=q_all(&d,"SELECT * FROM service_prices WHERE enabled=1",&[]).await?;
    let totals=q_one(&d,"SELECT COALESCE((SELECT balance FROM partner_balance WHERE user_id=?),0) balance, COALESCE((SELECT percent FROM partner_rates WHERE user_id=?),0) percent",&[s(&u.id),s(&u.id)]).await?;
    let history=q_all(&d,"SELECT w.amount,w.status,w.created_at,p.receipt FROM withdrawal_requests w LEFT JOIN payout_receipts p ON p.request_id=w.id WHERE w.user_id=? ORDER BY w.created_at DESC LIMIT 100",&[s(&u.id)]).await?;
    let ledger=q_all(&d,"SELECT entry_type,amount,created_at FROM commission_ledger WHERE user_id=? ORDER BY created_at DESC LIMIT 100",&[s(&u.id)]).await?;
    ok(json!({"offers":offers,"totals":totals,"history":history,"ledger":ledger}))
}
pub async fn withdraw(mut req:Request,ctx:Ctx)->Result<Response>{
    let u=guard!(require_user(&req,&ctx.env).await);
    let b=guard!(bounded_json::<Value>(&mut req).await);
    let bank=vs(&b,"bank");let account=vs(&b,"account");let holder=vs(&b,"holder");
    let amount=vi(&b,"amount");
    if !(1..=100_000_000).contains(&amount)||!(5..=30).contains(&account.len())||!account.bytes().all(|c|c.is_ascii_digit())||[&bank,&holder].iter().any(|v|v.trim().is_empty()||v.len()>120){return err(400,"Periksa nominal dan rekening tujuan")}
    let id=new_id();
    let now=now_iso();
    let dest=json!({"bank":bank,"account":account,"holder":holder});
    let changed=exec(&db(&ctx.env)?,"INSERT INTO withdrawal_requests(id,user_id,amount,bank_json,status,created_at,updated_at) SELECT ?,?,?,?,'requested',?,? WHERE EXISTS(SELECT 1 FROM partner_balance WHERE user_id=? AND balance>=?)",&[s(&id),s(&u.id),n(amount),s(&dest.to_string()),s(&now),s(&now),s(&u.id),n(amount)]).await?;
    if changed==0{return err(409,"Saldo tersedia tidak mencukupi")}
    audit(&ctx.env,Some(&u.id),"withdrawal.request",&id,json!({"amount":amount}),&client_ip(&req)).await;
    ok(json!({"ok":true}))
}
pub async fn console(req:Request,ctx:Ctx)->Result<Response>{
    guard!(require_admin(&req,&ctx.env).await);
    let d=db(&ctx.env)?;
    let cleanup=q_one(&d,"SELECT count(*) n FROM media_cleanup",&[]).await?.unwrap_or(json!({}));
    let rates=q_all(&d,"SELECT u.email,p.percent FROM partner_rates p JOIN users u ON u.id=p.user_id ORDER BY u.email",&[]).await?;
    let offers=q_all(&d,"SELECT * FROM service_prices",&[]).await?;
    let coupons=q_all(&d,"SELECT code,discount_type,discount_value,used,total_limit,active,ends_at FROM coupons ORDER BY created_at DESC LIMIT 200",&[]).await?;
    let mut requests=q_all(&d,"SELECT w.id,u.email,w.amount,w.created_at,w.bank_json FROM withdrawal_requests w JOIN users u ON u.id=w.user_id WHERE w.status='requested' ORDER BY w.created_at LIMIT 100",&[]).await?;
    for r in &mut requests{parse_json_field(r,&["bank_json"])}
    ok(json!({"cleanup":cleanup["n"],"rates":rates,"offers":offers,"coupons":coupons,"requests":requests}))
}
pub async fn configure(mut req:Request,ctx:Ctx)->Result<Response>{
    let u=guard!(require_admin(&req,&ctx.env).await);
    let d=db(&ctx.env)?;
    let b=guard!(bounded_json::<Value>(&mut req).await);
    let action=vs(&b,"action");let key=vs(&b,"key").trim().to_string();
    let value=vi(&b,"value");let qty=vi(&b,"quantity");
    let now=now_iso();
    if action=="cleanup"{
        let queue=q_all(&d,"SELECT key FROM media_cleanup WHERE key LIKE 'media/%' AND NOT EXISTS(SELECT 1 FROM invitation_media WHERE r2_key=media_cleanup.key) LIMIT 10",&[]).await?;
        for item in queue{
            let k=vs(&item,"key");
            ctx.env.bucket("PRIVATE")?.delete(&k).await?;
            ctx.env.bucket("PUBLIC")?.delete(&k).await?;
            exec(&d,"DELETE FROM media_cleanup WHERE key=?",&[s(&k)]).await?;
        }
        audit(&ctx.env,Some(&u.id),"media.cleanup","",json!({}),&client_ip(&req)).await;
        return ok(json!({"ok":true}))
    }
    if key.is_empty()||key.len()>254{return err(400,"Periksa identitas pengaturan")}
    let changed=match action.as_str(){
        "rate" if (0..=100).contains(&value)=>exec(&d,"INSERT INTO partner_rates SELECT id,? FROM users WHERE email=? AND status='active' ON CONFLICT(user_id) DO UPDATE SET percent=excluded.percent",&[n(value),s(&key.to_lowercase())]).await?,
        "offer" if matches!(key.as_str(),"qr"|"renew") && (1..=3650).contains(&qty) && (1..=100_000_000).contains(&value)=>exec(&d,"INSERT INTO service_prices VALUES(?,?,?,1) ON CONFLICT(service) DO UPDATE SET amount=excluded.amount,quantity=excluded.quantity,enabled=1",&[s(&key),n(qty),n(value)]).await?,
        "disable"=>exec(&d,"UPDATE service_prices SET enabled=0 WHERE service=?",&[s(&key)]).await?,
        "coupon" if (3..=32).contains(&key.len()) && key.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'-') && (1..=99).contains(&value) && (1..=100000).contains(&qty)=>exec(&d,"INSERT OR IGNORE INTO coupons(id,code,campaign_name,discount_type,discount_value,total_limit,created_at) VALUES(?,?,?,'percent',?,?,?)",&[s(&new_id()),s(&key.to_uppercase()),s(&key),n(value),n(qty),s(&now)]).await?,
        "pause"=>exec(&d,"UPDATE coupons SET active=0 WHERE code=?",&[s(&key)]).await?,
        "reject"|"paid"=>{
            let receipt=vs(&b,"receipt");
            let state=if action=="paid"{"paid"}else{"rejected"};
            let mut batch=vec![stmt(&d,"UPDATE withdrawal_requests SET status=?,reviewed_by=?,updated_at=? WHERE id=? AND status='requested' AND user_id<>? AND (?='rejected' OR EXISTS(SELECT 1 FROM partner_balance b JOIN users u ON u.id=b.user_id WHERE b.user_id=withdrawal_requests.user_id AND balance>=0 AND u.status='active'))",&[s(state),s(&u.id),s(&now),s(&key),s(&u.id),s(state)])?];
            if state=="paid"{
                if !(4..=100).contains(&receipt.trim().len()){return err(400,"Cantumkan referensi transfer bank")}
                batch.push(stmt(&d,"INSERT INTO payout_receipts SELECT id,? FROM withdrawal_requests WHERE id=? AND status='paid' AND updated_at=? AND reviewed_by=?",&[s(receipt.trim()),s(&key),s(&now),s(&u.id)])?);
            }
            let result=d.batch(batch).await?;
            result[0].meta()?.and_then(|m|m.changes).unwrap_or(0) as usize
        }
        _=>return err(400,"Periksa nilai pengaturan")
    };
    if changed==0{return err(409,"Tidak ada perubahan. Periksa akun, kode atau status pengajuan.")}
    audit(&ctx.env,Some(&u.id),&format!("commerce.{action}"),&key,json!({"value":value,"quantity":qty}),&client_ip(&req)).await;
    ok(json!({"ok":true}))
}
