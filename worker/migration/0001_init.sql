PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  phone TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','superadmin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  referred_by TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE packages (
  code TEXT PRIMARY KEY CHECK (code IN ('essential','alive','story')),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  rank INTEGER NOT NULL UNIQUE,
  normal_price INTEGER NOT NULL CHECK (normal_price >= 0),
  launch_price INTEGER NOT NULL CHECK (launch_price >= 0),
  guest_limit INTEGER,
  qr_enabled INTEGER NOT NULL DEFAULT 0,
  qr_limit INTEGER,
  gallery_limit INTEGER,
  storage_mb INTEGER,
  music_upload INTEGER NOT NULL DEFAULT 0,
  active_days INTEGER,
  features_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);

CREATE TABLE event_categories (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  labels_json TEXT NOT NULL DEFAULT '{}',
  fields_json TEXT NOT NULL DEFAULT '[]',
  sample_json TEXT NOT NULL DEFAULT '{}',
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE templates (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  current_version_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE template_versions (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL REFERENCES templates(id),
  version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'quarantined' CHECK (status IN ('quarantined','approved','rejected')),
  manifest_json TEXT NOT NULL,
  assets_json TEXT NOT NULL,
  files_json TEXT NOT NULL,
  review_json TEXT NOT NULL DEFAULT '[]',
  total_bytes INTEGER NOT NULL,
  zip_key TEXT NOT NULL,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  approved_by TEXT REFERENCES users(id),
  approved_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (template_id, version)
);
CREATE INDEX idx_tv_template ON template_versions(template_id);

CREATE TABLE themes (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  template_id TEXT NOT NULL REFERENCES templates(id),
  template_version_id TEXT NOT NULL REFERENCES template_versions(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category_code TEXT NOT NULL REFERENCES event_categories(code),
  collection TEXT NOT NULL REFERENCES packages(code),
  style_tags TEXT NOT NULL DEFAULT '[]',
  thumbnail_url TEXT,
  overrides_json TEXT NOT NULL DEFAULT '{}',
  demo_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','unpublished')),
  featured INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_themes_status ON themes(status, category_code, collection);

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL DEFAULT 'new' CHECK (kind IN ('new','upgrade')),
  upgrade_invitation_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','expired','cancelled','refunded')),
  subtotal INTEGER NOT NULL,
  discount_total INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL CHECK (total >= 0),
  currency TEXT NOT NULL DEFAULT 'IDR',
  coupon_code TEXT,
  referral_code TEXT,
  commission_rule_json TEXT,
  expires_at INTEGER NOT NULL,
  paid_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_orders_user ON orders(user_id, created_at);
CREATE INDEX idx_orders_status ON orders(status);

CREATE TABLE order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  package_code TEXT NOT NULL REFERENCES packages(code),
  normal_price INTEGER NOT NULL,
  unit_price INTEGER NOT NULL,
  promo_applied INTEGER NOT NULL DEFAULT 0,
  discount INTEGER NOT NULL DEFAULT 0,
  final_price INTEGER NOT NULL
);
CREATE INDEX idx_oi_order ON order_items(order_id);

CREATE TABLE invitations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category_code TEXT NOT NULL REFERENCES event_categories(code),
  theme_id TEXT NOT NULL REFERENCES themes(id),
  data_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','unpublished','expired')),
  published_template_version_id TEXT,
  published_revision INTEGER NOT NULL DEFAULT 0,
  published_at TEXT,
  active_until INTEGER,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_inv_owner ON invitations(owner_id, deleted_at);

CREATE TABLE invitation_entitlements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  invitation_id TEXT UNIQUE REFERENCES invitations(id),
  order_item_id TEXT UNIQUE REFERENCES order_items(id),
  package_code TEXT NOT NULL REFERENCES packages(code),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','revoked')),
  source TEXT NOT NULL CHECK (source IN ('order','complimentary')),
  granted_by TEXT REFERENCES users(id),
  note TEXT,
  activated_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_ent_user ON invitation_entitlements(user_id);

CREATE TABLE invitation_media (
  id TEXT PRIMARY KEY,
  invitation_id TEXT NOT NULL REFERENCES invitations(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  r2_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('image','audio')),
  content_type TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_media_inv ON invitation_media(invitation_id);

CREATE TABLE guests (
  id TEXT PRIMARY KEY,
  invitation_id TEXT NOT NULL REFERENCES invitations(id),
  name TEXT NOT NULL,
  phone TEXT,
  group_name TEXT,
  pax INTEGER NOT NULL DEFAULT 1,
  token TEXT NOT NULL UNIQUE,
  pass_code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_guests_inv ON guests(invitation_id);

CREATE TABLE rsvp (
  id TEXT PRIMARY KEY,
  invitation_id TEXT NOT NULL REFERENCES invitations(id),
  guest_id TEXT UNIQUE REFERENCES guests(id),
  name TEXT NOT NULL,
  attendance TEXT NOT NULL CHECK (attendance IN ('hadir','tidak','ragu')),
  pax INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_rsvp_inv ON rsvp(invitation_id);

CREATE TABLE guest_wishes (
  id TEXT PRIMARY KEY,
  invitation_id TEXT NOT NULL REFERENCES invitations(id),
  guest_id TEXT REFERENCES guests(id),
  name TEXT NOT NULL,
  message TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_wishes_inv ON guest_wishes(invitation_id, created_at);

CREATE TABLE checkins (
  id TEXT PRIMARY KEY,
  invitation_id TEXT NOT NULL REFERENCES invitations(id),
  guest_id TEXT NOT NULL UNIQUE REFERENCES guests(id),
  checked_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  provider TEXT NOT NULL DEFAULT 'doku',
  request_id TEXT NOT NULL UNIQUE,
  payment_url TEXT,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','pending','success','failed','expired','refunded')),
  raw_response TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE payment_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'doku',
  event_key TEXT NOT NULL UNIQUE,
  order_id TEXT REFERENCES orders(id),
  signature_valid INTEGER NOT NULL,
  payload TEXT NOT NULL,
  outcome TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE promotions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  quota INTEGER NOT NULL CHECK (quota >= 0),
  used INTEGER NOT NULL DEFAULT 0 CHECK (used >= 0),
  active INTEGER NOT NULL DEFAULT 1,
  reservation_minutes INTEGER NOT NULL DEFAULT 60,
  updated_at TEXT NOT NULL
);

CREATE TABLE promotion_reservations (
  id TEXT PRIMARY KEY,
  promotion_id TEXT NOT NULL REFERENCES promotions(id),
  order_item_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('reserved','consumed','released')),
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_pr_active ON promotion_reservations(promotion_id, status, expires_at);

CREATE TABLE coupons (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  campaign_name TEXT NOT NULL,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('nominal','percent')),
  discount_value INTEGER NOT NULL,
  eligible_packages TEXT NOT NULL DEFAULT '["essential","alive","story"]',
  starts_at INTEGER,
  ends_at INTEGER,
  total_limit INTEGER,
  per_account_limit INTEGER NOT NULL DEFAULT 1,
  min_transaction INTEGER NOT NULL DEFAULT 0,
  stackable_with_promo INTEGER NOT NULL DEFAULT 0,
  stackable_with_referral INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE coupon_redemptions (
  id TEXT PRIMARY KEY,
  coupon_id TEXT NOT NULL REFERENCES coupons(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  amount INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('reserved','redeemed','released')),
  created_at TEXT NOT NULL
);

CREATE TABLE referral_codes (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE referral_campaigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  commission_increase INTEGER NOT NULL DEFAULT 0,
  buyer_discount INTEGER NOT NULL DEFAULT 0,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  budget INTEGER,
  spent INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE referral_attributions (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  referrer_id TEXT NOT NULL REFERENCES users(id),
  buyer_id TEXT NOT NULL REFERENCES users(id),
  commission_amount INTEGER NOT NULL,
  campaign_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending','validated','void')),
  created_at TEXT NOT NULL,
  CHECK (referrer_id <> buyer_id)
);

CREATE TABLE commission_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  order_id TEXT REFERENCES orders(id),
  withdrawal_id TEXT,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('commission_pending','commission_available','commission_void','withdrawal','withdrawal_reversal')),
  amount INTEGER NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (order_id, entry_type),
  UNIQUE (withdrawal_id, entry_type)
);
CREATE INDEX idx_ledger_user ON commission_ledger(user_id);

CREATE TABLE withdrawal_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  bank_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('requested','approved','rejected','paid')),
  reviewed_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_time ON audit_logs(created_at);
CREATE INDEX idx_audit_action ON audit_logs(action, target, created_at);

CREATE TABLE application_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
