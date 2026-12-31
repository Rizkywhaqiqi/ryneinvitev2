-- Freeze package rules when the entitlement is granted or reserved.
-- Existing entitlements have no historic snapshot; preserve current rules at migration.
ALTER TABLE invitation_entitlements ADD COLUMN package_snapshot TEXT;
UPDATE invitation_entitlements SET package_snapshot = (
 SELECT json_object('rank',rank,'name',name,'guest_limit',guest_limit,'qr_enabled',qr_enabled,
 'qr_limit',qr_limit,'gallery_limit',gallery_limit,'storage_mb',storage_mb,
 'music_upload',music_upload,'active_days',active_days)
 FROM packages WHERE code=invitation_entitlements.package_code);
CREATE TRIGGER entitlement_snapshot_insert AFTER INSERT ON invitation_entitlements
BEGIN
 UPDATE invitation_entitlements SET package_snapshot = (
 SELECT json_object('rank',rank,'name',name,'guest_limit',guest_limit,'qr_enabled',qr_enabled,
 'qr_limit',qr_limit,'gallery_limit',gallery_limit,'storage_mb',storage_mb,
 'music_upload',music_upload,'active_days',active_days)
 FROM packages WHERE code=NEW.package_code) WHERE id=NEW.id;
END;
ALTER TABLE orders ADD COLUMN checkout_key TEXT;
CREATE UNIQUE INDEX idx_order_checkout_key ON orders(user_id,checkout_key) WHERE checkout_key IS NOT NULL;
-- Cancellation is safe only before any provider attempt. Release reservation atomically.
CREATE TRIGGER cancel_unsubmitted_order AFTER UPDATE OF status ON orders
WHEN OLD.status='pending' AND NEW.status='cancelled'
BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM payments WHERE order_id=NEW.id)
 THEN RAISE(ABORT,'provider_attempt_exists') END;
 UPDATE invitation_entitlements SET status='revoked' WHERE status='pending'
 AND order_item_id IN (SELECT id FROM order_items WHERE order_id=NEW.id);
 UPDATE promotion_reservations SET status='released' WHERE status='reserved'
 AND order_item_id IN (SELECT id FROM order_items WHERE order_id=NEW.id);
END;
-- Don't strand already reserved invoices by reducing the campaign quota.
CREATE TRIGGER promo_quota_protect BEFORE UPDATE OF quota ON promotions
WHEN NEW.quota < OLD.used + (SELECT COUNT(*) FROM promotion_reservations
 WHERE promotion_id=OLD.id AND status='reserved' AND expires_at > CAST(strftime('%s','now') AS INTEGER)*1000)
BEGIN SELECT RAISE(ABORT,'promo_quota_committed'); END;
