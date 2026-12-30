-- No paid status from a browser redirect. Only a verified server event changes payment.
CREATE UNIQUE INDEX idx_payment_single_checkout ON payments(order_id) WHERE provider = 'doku';
CREATE TRIGGER doku_payment_success_validate
BEFORE UPDATE OF status ON payments
WHEN NEW.provider = 'doku' AND NEW.status = 'success' AND OLD.status <> 'success'
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM orders WHERE id = NEW.order_id AND status = 'pending' AND total = NEW.amount)
    THEN RAISE(ABORT, 'payment_order_mismatch') END;
  SELECT CASE WHEN (SELECT COUNT(*) FROM invitation_entitlements e JOIN order_items i ON i.id = e.order_item_id
    WHERE i.order_id = NEW.order_id AND e.status = 'pending') <> 1
    THEN RAISE(ABORT, 'payment_entitlement_mismatch') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = NEW.order_id AND i.promo_applied = 1)
    AND NOT EXISTS (SELECT 1 FROM promotion_reservations r JOIN order_items i ON i.id = r.order_item_id
      JOIN promotions p ON p.id = r.promotion_id
      WHERE i.order_id = NEW.order_id AND r.status = 'reserved' AND p.used < p.quota)
    THEN RAISE(ABORT, 'promotion_reservation_mismatch') END;
END;
CREATE TRIGGER doku_payment_success_apply
AFTER UPDATE OF status ON payments
WHEN NEW.provider = 'doku' AND NEW.status = 'success' AND OLD.status <> 'success'
BEGIN
  UPDATE orders SET status = 'paid', paid_at = NEW.updated_at WHERE id = NEW.order_id;
  UPDATE invitation_entitlements SET status = 'active', activated_at = NEW.updated_at
    WHERE status = 'pending' AND order_item_id IN (SELECT id FROM order_items WHERE order_id = NEW.order_id);
  UPDATE promotions SET used = used + 1, updated_at = NEW.updated_at
    WHERE id IN (SELECT r.promotion_id FROM promotion_reservations r JOIN order_items i ON i.id = r.order_item_id
      WHERE i.order_id = NEW.order_id AND r.status = 'reserved');
  UPDATE promotion_reservations SET status = 'consumed'
    WHERE status = 'reserved' AND order_item_id IN (SELECT id FROM order_items WHERE order_id = NEW.order_id);
END;
