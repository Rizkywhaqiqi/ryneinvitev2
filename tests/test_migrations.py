"""Offline SQLite regression tests; no Cloudflare or merchant secrets needed."""
import pathlib
import sqlite3
import unittest

MIGRATIONS = pathlib.Path(__file__).resolve().parents[1] / "worker" / "migrations"

def db():
    c = sqlite3.connect(":memory:")
    for p in sorted(MIGRATIONS.glob("000[12]*.sql")):
        c.executescript(p.read_text())
    return c

def user(c, uid, role="customer"):
    c.execute("INSERT INTO users (id,email,name,password_hash,role,created_at) VALUES (?,?,?,?,?,?)",
              (uid, uid+"@example.test", uid, "google-only", role, "now"))

def paid_fixture(c, oid="o", promo=True):
    c.execute("INSERT INTO orders (id,invoice_number,user_id,status,subtotal,discount_total,total,expires_at,created_at) VALUES (?,?,?,'pending',79000,?,?,100,'now')", (oid,oid,"buyer",30000 if promo else 0,49000 if promo else 79000))
    c.execute("INSERT INTO order_items VALUES (?,?, 'essential',79000,?,?,?,?)",(oid+"i",oid,49000 if promo else 79000,int(promo),30000 if promo else 0,49000 if promo else 79000))
    c.execute("INSERT INTO invitation_entitlements(id,user_id,order_item_id,package_code,status,source,created_at) VALUES (?,?,?,'essential','pending','order','now')",(oid+"e","buyer",oid+"i"))
    if promo:
        c.execute("INSERT INTO promotion_reservations VALUES (?, 'launch', ?, 'reserved',100,'now')",(oid+"r",oid+"i"))
    c.execute("INSERT INTO payments(id,order_id,request_id,amount,status,created_at,updated_at) VALUES (?,?,?,?,'created','now','now')",(oid+"p",oid,oid+"req",49000 if promo else 79000))

class MigrationTests(unittest.TestCase):
    def test_support_renewal_requires_expiry_and_admin(self):
        c=sqlite3.connect(":memory:")
        for path in sorted(MIGRATIONS.glob("*.sql")):
            c.executescript(path.read_text())
        user(c,"owner")
        user(c,"staff","superadmin")
        c.execute("INSERT INTO templates(id,slug,name,created_at) VALUES('t','t','Test','now')")
        c.execute("INSERT INTO template_versions(id,template_id,version,manifest_json,assets_json,files_json,total_bytes,zip_key,uploaded_by,created_at) VALUES('v','t','1','{}','{}','{}',1,'k','staff','now')")
        c.execute("INSERT INTO themes(id,slug,template_id,template_version_id,name,category_code,collection,created_at,updated_at) VALUES('th','th','t','v','Demo','wedding','essential','now','now')")
        c.execute("INSERT INTO invitations(id,owner_id,slug,title,category_code,theme_id,status,active_until,created_at,updated_at) VALUES('i','owner','i','Demo','wedding','th','published',1,'now','now')")
        c.execute("INSERT INTO invitation_entitlements(id,user_id,invitation_id,package_code,status,source,granted_by,created_at) VALUES('e','owner','i','essential','active','complimentary','staff','now')")
        c.execute("INSERT INTO support_requests(id,user_id,invitation_id,message,created_at) VALUES('r','owner','i','Test','now')")
        resolve="UPDATE support_requests SET extension_days=7,resolved_at='now',resolved_by=? WHERE id='r' AND resolved_at IS NULL"
        with self.assertRaisesRegex(sqlite3.IntegrityError,"invalid_extension"):
            c.execute(resolve,("owner",))
        self.assertEqual(c.execute(resolve,("staff",)).rowcount,1)
        self.assertEqual(c.execute(resolve,("staff",)).rowcount,0)
        self.assertEqual(c.execute("SELECT status,published_revision,active_until>unixepoch()*1000 FROM invitations").fetchone(),("unpublished",1,1))
        c.execute("INSERT INTO support_requests(id,user_id,invitation_id,message,created_at) VALUES('r2','owner','i','Test','now')")
        with self.assertRaisesRegex(sqlite3.IntegrityError,"invalid_extension"):
            c.execute(resolve.replace("'r'","'r2'"),("staff",))

    def test_admin_reverification_and_identity_uniqueness(self):
        c=db(); user(c,"legacy","superadmin"); user(c,"buyer")
        c.execute("INSERT INTO sessions(id,user_id,csrf,expires_at,created_at) VALUES ('s','legacy','token',1000,'now')")
        c.executescript((MIGRATIONS/"0003_auth_hardening.sql").read_text())
        self.assertEqual(c.execute("SELECT role FROM users WHERE id='legacy'").fetchone()[0],"customer")
        self.assertIsNotNone(c.execute("SELECT revoked_at FROM sessions WHERE id='s'").fetchone()[0])
        c.execute("INSERT INTO auth_identities VALUES ('google','sub','buyer','now')")
        with self.assertRaises(sqlite3.IntegrityError):
            c.execute("INSERT INTO auth_identities VALUES ('google','sub','legacy','now')")

    def setup_pay(self):
        c=db(); user(c,"buyer")
        for p in sorted(MIGRATIONS.glob("000[34]*.sql")): c.executescript(p.read_text())
        return c

    def test_security_guards_limits_and_atomic_pending_cap(self):
        c=self.setup_pay()
        c.executescript((MIGRATIONS/"0005_security_guards.sql").read_text())
        self.assertEqual(c.execute("SELECT gallery_limit,storage_mb,active_days FROM packages WHERE code='essential'").fetchone(),(6,32,180))
        self.assertIn("snapshot_key",[x[1] for x in c.execute("PRAGMA table_info(invitations)")])
        for i in range(5):
            c.execute("INSERT INTO orders(id,invoice_number,user_id,status,subtotal,discount_total,total,expires_at,created_at) VALUES(?,?, 'buyer','pending',79000,0,79000,9999999999999,'now')",(str(i),str(i)))
        with self.assertRaisesRegex(sqlite3.IntegrityError,"pending_order_limit"):
            c.execute("INSERT INTO orders(id,invoice_number,user_id,status,subtotal,discount_total,total,expires_at,created_at) VALUES('six','six','buyer','pending',79000,0,79000,9999999999999,'now')")
        c.execute("UPDATE orders SET expires_at=1 WHERE id='0'")
        c.execute("INSERT INTO orders(id,invoice_number,user_id,status,subtotal,discount_total,total,expires_at,created_at) VALUES('six','six','buyer','pending',79000,0,79000,9999999999999,'now')")

    def test_purchase_snapshot_idempotency_and_safe_cancel(self):
        c=self.setup_pay()
        for p in sorted(MIGRATIONS.glob("000[5678]*.sql")): c.executescript(p.read_text())
        paid_fixture(c, "submitted")
        old=c.execute("SELECT package_snapshot FROM invitation_entitlements WHERE id='submittede'").fetchone()[0]
        c.execute("UPDATE packages SET gallery_limit=20 WHERE code='essential'")
        self.assertEqual(c.execute("SELECT package_snapshot FROM invitation_entitlements WHERE id='submittede'").fetchone()[0],old)
        with self.assertRaisesRegex(sqlite3.IntegrityError,"provider_attempt_exists"):
            c.execute("UPDATE orders SET status='cancelled' WHERE id='submitted'")
        self.assertEqual(c.execute("SELECT status FROM orders WHERE id='submitted'").fetchone()[0],"pending")
        c.execute("INSERT INTO orders(id,invoice_number,user_id,status,subtotal,discount_total,total,expires_at,created_at,checkout_key) VALUES('new','new','buyer','pending',79000,30000,49000,9999999999999,'now','checkout-test')")
        c.execute("INSERT INTO order_items VALUES('newi','new','essential',79000,49000,1,30000,49000)")
        c.execute("INSERT INTO invitation_entitlements(id,user_id,order_item_id,package_code,status,source,created_at) VALUES('newe','buyer','newi','essential','pending','order','now')")
        c.execute("INSERT INTO promotion_reservations VALUES('newr','launch','newi','reserved',9999999999999,'now')")
        self.assertEqual(c.execute("SELECT json_extract(package_snapshot,'$.gallery_limit') FROM invitation_entitlements WHERE id='newe'").fetchone()[0],20)
        with self.assertRaises(sqlite3.IntegrityError):
            c.execute("INSERT INTO orders(id,invoice_number,user_id,status,subtotal,discount_total,total,expires_at,created_at,checkout_key) VALUES('duplicate','duplicate','buyer','pending',79000,0,79000,9999999999999,'now','checkout-test')")
        with self.assertRaisesRegex(sqlite3.IntegrityError,"promo_quota_committed"):
            c.execute("UPDATE promotions SET quota=0 WHERE id='launch'")
        c.execute("UPDATE orders SET status='cancelled' WHERE id='new'")
        self.assertEqual(c.execute("SELECT status FROM invitation_entitlements WHERE id='newe'").fetchone()[0],"revoked")
        self.assertEqual(c.execute("SELECT status FROM promotion_reservations WHERE id='newr'").fetchone()[0],"released")

    def test_success_once_and_entitlement(self):
        c=self.setup_pay(); paid_fixture(c)
        c.execute("UPDATE payments SET status='success' WHERE id='op'")
        c.execute("UPDATE payments SET status='success' WHERE id='op'")
        self.assertEqual(c.execute("SELECT used FROM promotions").fetchone()[0],1)
        self.assertEqual(c.execute("SELECT status FROM orders").fetchone()[0],"paid")
        self.assertEqual(c.execute("SELECT status FROM invitation_entitlements").fetchone()[0],"active")
        self.assertEqual(c.execute("SELECT status FROM promotion_reservations").fetchone()[0],"consumed")

    def test_unreserved_and_mismatched_payment_rejected(self):
        c=self.setup_pay(); paid_fixture(c)
        c.execute("UPDATE promotion_reservations SET status='released'")
        with self.assertRaises(sqlite3.IntegrityError): c.execute("UPDATE payments SET status='success'")
        self.assertEqual(c.execute("SELECT status FROM orders").fetchone()[0],"pending")
        c.execute("UPDATE promotion_reservations SET status='reserved'")
        c.execute("UPDATE payments SET amount=1")
        with self.assertRaises(sqlite3.IntegrityError): c.execute("UPDATE payments SET status='success'")
        self.assertEqual(c.execute("SELECT status FROM invitation_entitlements").fetchone()[0],"pending")

    def test_normal_price_does_not_consume_promo_and_checkout_unique(self):
        c=self.setup_pay(); paid_fixture(c,promo=False)
        with self.assertRaises(sqlite3.IntegrityError):
            c.execute("INSERT INTO payments(id,order_id,request_id,amount,created_at,updated_at) VALUES ('dup','o','dup',79000,'now','now')")
        c.execute("UPDATE payments SET status='success'")
        self.assertEqual(c.execute("SELECT used FROM promotions").fetchone()[0],0)

    def test_recovery_finalization_requires_verified_matching_event(self):
        c=self.setup_pay(); paid_fixture(c)
        c.executescript((MIGRATIONS/"0006_payment_recovery.sql").read_text())
        c.execute("UPDATE payments SET checkout_request_json=? WHERE id='op'", ('{"order":{"amount":49000}}',))
        self.assertIsNotNone(c.execute("SELECT checkout_request_json FROM payments").fetchone()[0])
        with self.assertRaisesRegex(sqlite3.IntegrityError,"payment_verified_event_required"):
            c.execute("UPDATE payments SET status='success' WHERE id='op'")
        c.execute("INSERT INTO payment_events(id,event_key,order_id,signature_valid,payload,outcome,created_at) VALUES('bad','bad','o',0,?,'success','now')", ('{"status":"SUCCESS","amount":49000,"original_request_id":"oreq"}',))
        with self.assertRaisesRegex(sqlite3.IntegrityError,"payment_verified_event_required"):
            c.execute("UPDATE payments SET status='success' WHERE id='op'")
        c.execute("INSERT INTO payment_events(id,event_key,order_id,signature_valid,payload,outcome,created_at) VALUES('wrong','wrong','o',1,?,'success','now')", ('{"status":"SUCCESS","amount":1,"original_request_id":"oreq"}',))
        with self.assertRaisesRegex(sqlite3.IntegrityError,"payment_verified_event_required"):
            c.execute("UPDATE payments SET status='success' WHERE id='op'")
        c.execute("INSERT INTO payment_events(id,event_key,order_id,signature_valid,payload,outcome,created_at) VALUES('good','good','o',1,?,'success','now')", ('{"status":"SUCCESS","amount":49000,"original_request_id":"oreq"}',))
        c.execute("UPDATE payments SET status='success' WHERE id='op'")
        c.execute("UPDATE payments SET status='success' WHERE id='op'")
        self.assertEqual(c.execute("SELECT status FROM orders").fetchone()[0],"paid")
        self.assertEqual(c.execute("SELECT status FROM invitation_entitlements").fetchone()[0],"active")
        self.assertEqual(c.execute("SELECT used FROM promotions").fetchone()[0],1)

    def test_expiry_requires_verified_final_event_and_local_deadline(self):
        c=self.setup_pay(); paid_fixture(c)
        c.executescript((MIGRATIONS/"0006_payment_recovery.sql").read_text())
        with self.assertRaisesRegex(sqlite3.IntegrityError,"payment_verified_event_required"):
            c.execute("UPDATE payments SET status='expired'")
        c.execute("INSERT INTO payment_events(id,event_key,order_id,signature_valid,payload,outcome,created_at) VALUES('exp','exp','o',1,?,'expired','now')", ('{"status":"EXPIRED","amount":49000,"original_request_id":"oreq"}',))
        c.execute("UPDATE orders SET expires_at=9999999999999")
        with self.assertRaisesRegex(sqlite3.IntegrityError,"payment_expiry_mismatch"):
            c.execute("UPDATE payments SET status='expired'")
        c.execute("UPDATE orders SET expires_at=100")
        c.execute("UPDATE payments SET status='expired'")
        self.assertEqual(c.execute("SELECT status FROM orders").fetchone()[0],"expired")
        self.assertEqual(c.execute("SELECT status FROM promotion_reservations").fetchone()[0],"released")
        self.assertEqual(c.execute("SELECT status FROM invitation_entitlements").fetchone()[0],"revoked")
        self.assertEqual(c.execute("SELECT used FROM promotions").fetchone()[0],0)

    def test_music_library_seed_and_exact_shared_asset(self):
        c=db()
        for p in sorted(MIGRATIONS.glob("000[3-7]*.sql")): c.executescript(p.read_text())
        self.assertEqual(c.execute("SELECT COUNT(*) FROM music_library").fetchone()[0],4)
        self.assertEqual(c.execute("SELECT SUM(bytes) FROM music_library").fetchone()[0],1122184)
        src="themes/preview-music/serat-v1.mp3"
        self.assertEqual(c.execute("SELECT title FROM music_library WHERE r2_key=?",(src,)).fetchone()[0],"Serat — First Light")
        self.assertIsNone(c.execute("SELECT id FROM music_library WHERE r2_key=?",(src+"?pt=forged",)).fetchone())
        with self.assertRaises(sqlite3.IntegrityError):
            c.execute("INSERT INTO music_library VALUES ('bad','test','test','media/private.mp3',1024,'now')")
        with self.assertRaises(sqlite3.IntegrityError):
            c.execute("INSERT INTO music_library VALUES ('huge','test','test','themes/preview-music/huge.mp3',8388609,'now')")
        with self.assertRaises(sqlite3.IntegrityError):
            c.execute("INSERT INTO music_library VALUES ('dup','test','test',?,1024,'now')",(src,))

if __name__ == "__main__": unittest.main(verbosity=2)


