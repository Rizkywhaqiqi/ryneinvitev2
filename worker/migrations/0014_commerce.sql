-- No prices, promotions, or commission rates are enabled by this migration.
CREATE TABLE partner_rates(user_id TEXT PRIMARY KEY REFERENCES users(id), percent INTEGER NOT NULL CHECK(percent BETWEEN 0 AND 100));
CREATE TABLE service_prices(service TEXT PRIMARY KEY CHECK(service IN ('renew','qr')), quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 3650), amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 100000000), enabled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE service_sales(
 order_id TEXT PRIMARY KEY REFERENCES orders(id), invitation_id TEXT NOT NULL REFERENCES invitations(id),
 service TEXT NOT NULL, quantity INTEGER NOT NULL, applied_at TEXT
);
CREATE INDEX sales_event ON service_sales(invitation_id);
CREATE INDEX coupon_usage ON coupon_redemptions(coupon_id,status,user_id);
CREATE TABLE payout_receipts(request_id TEXT PRIMARY KEY REFERENCES withdrawal_requests(id), receipt TEXT NOT NULL UNIQUE);
-- Guard against two simultaneous reservations of the last coupon.
CREATE TRIGGER coupon_hold AFTER INSERT ON orders WHEN NEW.coupon_code IS NOT NULL
BEGIN
 INSERT INTO coupon_redemptions(id,coupon_id,user_id,order_id,amount,status,created_at)
 SELECT NEW.id,c.id,NEW.user_id,NEW.id,NEW.discount_total,'reserved',NEW.created_at
 FROM coupons c WHERE c.code=NEW.coupon_code AND active=1
 AND (starts_at IS NULL OR starts_at<=unixepoch()*1000)
 AND (ends_at IS NULL OR ends_at>unixepoch()*1000)
 AND NEW.total>0 AND NEW.subtotal>=min_transaction
 AND NEW.discount_total=CASE discount_type WHEN 'nominal' THEN discount_value ELSE NEW.subtotal*discount_value/100 END
 AND (total_limit IS NULL OR used+(SELECT count(*) FROM coupon_redemptions WHERE coupon_id=c.id AND status='reserved')<total_limit)
 AND (SELECT count(*) FROM coupon_redemptions WHERE coupon_id=c.id AND user_id=NEW.user_id AND status IN ('reserved','redeemed'))<per_account_limit;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'coupon_unavailable') END;
END;
CREATE TRIGGER coupon_release AFTER UPDATE OF status ON orders WHEN NEW.status IN ('cancelled','expired')
BEGIN
 UPDATE coupon_redemptions SET status='released' WHERE order_id=NEW.id AND status='reserved';
END;
CREATE TRIGGER settle_partner AFTER UPDATE OF status ON orders WHEN OLD.status='pending' AND NEW.status='paid'
BEGIN
 UPDATE coupons SET used=used+1 WHERE id IN (SELECT coupon_id FROM coupon_redemptions WHERE order_id=NEW.id AND status='reserved');
 UPDATE coupon_redemptions SET status='redeemed' WHERE order_id=NEW.id AND status='reserved';
 INSERT INTO commission_ledger(id,user_id,order_id,entry_type,amount,created_at)
 SELECT NEW.id,r.user_id,NEW.id,'commission_available',NEW.total*json_extract(NEW.commission_rule_json,'$.percent')/100,NEW.paid_at
 FROM referral_codes r WHERE r.code=NEW.referral_code AND r.user_id<>NEW.user_id AND r.user_id=json_extract(NEW.commission_rule_json,'$.partner')
 AND NEW.total*json_extract(NEW.commission_rule_json,'$.percent')/100>0;
END;
CREATE TRIGGER void_partner AFTER UPDATE OF status ON orders WHEN NEW.status='refunded' AND OLD.status='paid'
BEGIN
 INSERT INTO commission_ledger(id,user_id,order_id,entry_type,amount,created_at)
 SELECT 'void:'||order_id,user_id,order_id,'commission_void',-amount,datetime('now') FROM commission_ledger WHERE order_id=NEW.id AND entry_type='commission_available';
END;
CREATE VIEW partner_balance AS SELECT user_id,sum(amount) balance FROM commission_ledger WHERE entry_type<>'commission_pending' GROUP BY user_id;
CREATE TRIGGER hold_withdrawal AFTER INSERT ON withdrawal_requests
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM partner_balance WHERE user_id=NEW.user_id AND balance>=NEW.amount) THEN RAISE(ABORT,'insufficient_balance') END;
 INSERT INTO commission_ledger(id,user_id,withdrawal_id,entry_type,amount,created_at)
 VALUES(NEW.id,NEW.user_id,NEW.id,'withdrawal',-NEW.amount,NEW.created_at);
END;
CREATE TRIGGER reject_withdrawal AFTER UPDATE OF status ON withdrawal_requests WHEN OLD.status='requested' AND NEW.status='rejected'
BEGIN
 INSERT INTO commission_ledger(id,user_id,withdrawal_id,entry_type,amount,created_at)
 VALUES('return:'||NEW.id,NEW.user_id,NEW.id,'withdrawal_reversal',NEW.amount,NEW.updated_at);
END;
-- Reuse the verified payment path. An upgrade never grants a new invitation.
CREATE TRIGGER apply_service AFTER UPDATE OF status ON invitation_entitlements
WHEN OLD.status='pending' AND NEW.status='active' AND EXISTS(
 SELECT 1 FROM order_items oi JOIN service_sales x ON x.order_id=oi.order_id JOIN orders o ON o.id=x.order_id
 WHERE oi.id=NEW.order_item_id AND o.status='paid' AND x.applied_at IS NULL)
BEGIN
 UPDATE invitation_entitlements SET package_snapshot=json_set(package_snapshot,'$.qr_limit',
 COALESCE(json_extract(package_snapshot,'$.qr_limit'),10000)+(SELECT quantity FROM service_sales WHERE order_id=(SELECT order_id FROM order_items WHERE id=NEW.order_item_id)))
 WHERE invitation_id=(SELECT invitation_id FROM service_sales WHERE service='qr' AND order_id=(SELECT order_id FROM order_items WHERE id=NEW.order_item_id)) AND user_id=NEW.user_id AND status='active';
 UPDATE invitations SET active_until=max(active_until,unixepoch()*1000)+86400000*(SELECT quantity FROM service_sales WHERE order_id=(SELECT order_id FROM order_items WHERE id=NEW.order_item_id)),
 status='unpublished',published_revision=published_revision+1,updated_at=NEW.activated_at
 WHERE id=(SELECT invitation_id FROM service_sales WHERE service='renew' AND order_id=(SELECT order_id FROM order_items WHERE id=NEW.order_item_id)) AND owner_id=NEW.user_id;
 UPDATE service_sales SET applied_at=NEW.activated_at WHERE order_id=(SELECT order_id FROM order_items WHERE id=NEW.order_item_id);
 UPDATE invitation_entitlements SET status='revoked' WHERE id=NEW.id;
END;
CREATE TRIGGER protect_event_sale BEFORE UPDATE OF deleted_at ON invitations
WHEN NEW.deleted_at IS NOT NULL AND EXISTS(SELECT 1 FROM service_sales x JOIN orders o ON o.id=x.order_id WHERE x.invitation_id=NEW.id AND o.status='pending')
BEGIN SELECT RAISE(ABORT,'pending_service'); END;
CREATE TRIGGER validate_service BEFORE INSERT ON service_sales
BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM service_sales x JOIN orders o ON o.id=x.order_id WHERE x.invitation_id=NEW.invitation_id AND x.service=NEW.service AND o.status='pending')
 OR NOT EXISTS(SELECT 1 FROM orders o JOIN invitations i ON i.id=o.upgrade_invitation_id AND i.owner_id=o.user_id
 JOIN service_prices p ON p.service=NEW.service AND p.quantity=NEW.quantity AND p.enabled=1 AND p.amount=o.total
 WHERE o.id=NEW.order_id AND i.id=NEW.invitation_id AND i.deleted_at IS NULL AND (p.service<>'renew' OR i.active_until<=unixepoch()*1000))
 THEN RAISE(ABORT,'service_unavailable') END;
END;
CREATE TRIGGER service_no_second_invitation BEFORE UPDATE OF invitation_id ON invitation_entitlements
WHEN NEW.invitation_id IS NOT NULL AND EXISTS(SELECT 1 FROM order_items i JOIN service_sales x ON x.order_id=i.order_id WHERE i.id=NEW.order_item_id)
BEGIN SELECT RAISE(ABORT,'service_not_invitation'); END;
CREATE TRIGGER avoid_double_renewal BEFORE UPDATE OF resolved_at ON support_requests
WHEN NEW.extension_days>0 AND EXISTS(SELECT 1 FROM service_sales x JOIN orders o ON o.id=x.order_id WHERE x.invitation_id=NEW.invitation_id AND x.service='renew' AND o.status='pending')
BEGIN SELECT RAISE(ABORT,'invalid_extension'); END;
