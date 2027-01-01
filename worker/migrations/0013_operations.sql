CREATE TABLE event_staff (
 invitation_id TEXT NOT NULL REFERENCES invitations(id),
 user_id TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL,
 PRIMARY KEY(invitation_id,user_id)
);
CREATE INDEX staff_user ON event_staff(user_id);
CREATE TABLE guest_imports(
 invitation_id TEXT NOT NULL REFERENCES invitations(id), batch_hash TEXT NOT NULL,
 PRIMARY KEY(invitation_id,batch_hash)
);
CREATE TABLE media_cleanup(key TEXT PRIMARY KEY, created_at TEXT NOT NULL);
CREATE TRIGGER queue_unused_media AFTER DELETE ON invitation_media
BEGIN
 INSERT OR IGNORE INTO media_cleanup VALUES(OLD.r2_key,datetime('now'));
END;
