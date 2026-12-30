-- Legacy registration assigned admin from an unverified email. Require operator review.
UPDATE sessions SET revoked_at = CAST(strftime('%s','now') AS INTEGER) * 1000
 WHERE revoked_at IS NULL AND user_id IN (SELECT id FROM users WHERE role = 'superadmin');
UPDATE users SET role = 'customer' WHERE role = 'superadmin';

CREATE TABLE auth_identities (
  provider TEXT NOT NULL CHECK (provider = 'google'),
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (provider, subject),
  UNIQUE (provider, user_id)
);
CREATE TABLE oauth_states (
  state_hash TEXT PRIMARY KEY,
  nonce TEXT NOT NULL,
  code_verifier TEXT NOT NULL,
  next_path TEXT NOT NULL,
  referral_code TEXT,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_oauth_expiry ON oauth_states (expires_at);
