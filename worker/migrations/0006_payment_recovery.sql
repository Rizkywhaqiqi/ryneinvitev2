-- Record exact non-sensitive outbound checkout request and throttle status queries.
ALTER TABLE payments ADD COLUMN checkout_request_json TEXT;
ALTER TABLE payments ADD COLUMN last_status_check_at TEXT;
-- Defense in depth: an authenticated, matching server event is required before finalization.
CREATE TRIGGER doku_payment_verified_event_required
BEFORE UPDATE OF status ON payments
WHEN NEW.provider='doku' AND NEW.status IN ('success','expired') AND OLD.status<>NEW.status
BEGIN
  SELECT CASE WHEN OLD.status NOT IN ('created','pending')
    OR NOT EXISTS (
      SELECT 1 FROM payment_events e
      WHERE e.provider='doku' AND e.order_id=NEW.order_id AND e.signature_valid=1
        AND e.outcome=NEW.status AND json_valid(e.payload)
        AND json_extract(e.payload,'$.original_request_id')=NEW.request_id
        AND json_extract(e.payload,'$.amount')=NEW.amount
        AND json_extract(e.payload,'$.status')=upper(NEW.status)
    )
    THEN RAISE(ABORT,'payment_verified_event_required') END;
END;
CREATE TRIGGER doku_payment_expiry_validate
BEFORE UPDATE OF status ON payments
WHEN NEW.provider='doku' AND NEW.status='expired' AND OLD.status<>NEW.status
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM orders WHERE id=NEW.order_id AND status='pending'
      AND total=NEW.amount AND expires_at <= CAST(strftime('%s','now') AS INTEGER)*1000)
    THEN RAISE(ABORT,'payment_expiry_mismatch') END;
END;
CREATE TRIGGER doku_payment_expiry_apply
AFTER UPDATE OF status ON payments
WHEN NEW.provider='doku' AND NEW.status='expired' AND OLD.status<>NEW.status
BEGIN
  UPDATE orders SET status='expired' WHERE id=NEW.order_id AND status='pending';
  UPDATE invitation_entitlements SET status='revoked'
    WHERE status='pending' AND order_item_id IN (SELECT id FROM order_items WHERE order_id=NEW.order_id);
  UPDATE promotion_reservations SET status='released'
    WHERE status='reserved' AND order_item_id IN (SELECT id FROM order_items WHERE order_id=NEW.order_id);
END;
