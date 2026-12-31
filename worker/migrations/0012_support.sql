CREATE TABLE IF NOT EXISTS support_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  invitation_id TEXT REFERENCES invitations(id),
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  reply TEXT,
  resolved_by TEXT REFERENCES users(id),
  resolved_at TEXT,
  extension_days INTEGER NOT NULL DEFAULT 0 CHECK(extension_days BETWEEN 0 AND 3650)
);
CREATE INDEX IF NOT EXISTS support_by_owner ON support_requests(user_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_request
 ON support_requests(user_id,COALESCE(invitation_id,'')) WHERE resolved_at IS NULL;

-- An extension is an explicit, one-time admin action for an expired invitation.
-- Its old public snapshot stays inaccessible until the owner republishes.
CREATE TRIGGER IF NOT EXISTS support_extend
AFTER UPDATE OF resolved_at ON support_requests
WHEN OLD.resolved_at IS NULL AND NEW.resolved_at IS NOT NULL AND NEW.extension_days > 0
BEGIN
  UPDATE invitations SET status='unpublished', published_revision=published_revision+1,
    active_until=(unixepoch()+NEW.extension_days*86400)*1000, updated_at=NEW.resolved_at
    WHERE id=NEW.invitation_id AND owner_id=NEW.user_id AND deleted_at IS NULL
      AND active_until <= unixepoch()*1000
      AND EXISTS (SELECT 1 FROM invitation_entitlements WHERE invitation_id=NEW.invitation_id AND status='active')
      AND EXISTS (SELECT 1 FROM users WHERE id=NEW.resolved_by AND role='superadmin' AND status='active');
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT, 'invalid_extension') END;
END;
