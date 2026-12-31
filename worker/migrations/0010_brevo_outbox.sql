CREATE TABLE IF NOT EXISTS brevo_outbox (
 event_key TEXT PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
 next_at INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS brevo_ready ON brevo_outbox(status,next_at,created);
CREATE TRIGGER IF NOT EXISTS brevo_paid AFTER UPDATE OF status ON payments
WHEN NEW.provider='doku' AND NEW.status='success' AND OLD.status IS NOT 'success'
BEGIN
 INSERT INTO brevo_outbox(event_key,user_id,kind)
 SELECT 'paid:'||id,user_id,'paid' FROM orders WHERE id=NEW.order_id
 ON CONFLICT(event_key) DO NOTHING;
END;
CREATE TRIGGER IF NOT EXISTS brevo_welcome AFTER INSERT ON auth_identities WHEN NEW.provider='google'
BEGIN
 INSERT INTO brevo_outbox(event_key,user_id,kind) VALUES('welcome:'||NEW.user_id,NEW.user_id,'welcome') ON CONFLICT(event_key) DO NOTHING;
END;
CREATE TRIGGER IF NOT EXISTS brevo_publish AFTER UPDATE OF status ON invitations
WHEN NEW.status='published' AND OLD.published_at IS NULL
BEGIN
 INSERT INTO brevo_outbox(event_key,user_id,kind) VALUES('published:'||NEW.id,NEW.owner_id,'published') ON CONFLICT(event_key) DO NOTHING;
END;