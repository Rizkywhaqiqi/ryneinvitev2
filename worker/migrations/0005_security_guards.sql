-- New publications point to a unique, immutable private snapshot.
ALTER TABLE invitations ADD COLUMN snapshot_key TEXT;
-- Backfill only unset limits. Prices and package feature flags are unchanged.
UPDATE packages SET
 gallery_limit=COALESCE(gallery_limit,CASE code WHEN 'essential' THEN 6 WHEN 'alive' THEN 12 ELSE 20 END),
 storage_mb=COALESCE(storage_mb,CASE code WHEN 'essential' THEN 32 WHEN 'alive' THEN 64 ELSE 96 END),
 active_days=COALESCE(active_days,180);
-- Atomic pending order cap (pre-check alone races).
CREATE TRIGGER cap_pending_orders BEFORE INSERT ON orders
WHEN NEW.status='pending' AND (
 SELECT COUNT(*) FROM orders WHERE user_id=NEW.user_id AND status='pending'
 AND expires_at > CAST(strftime('%s','now') AS INTEGER)*1000
) >= 5
BEGIN SELECT RAISE(ABORT,'pending_order_limit'); END;
