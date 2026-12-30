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

if __name__ == "__main__": unittest.main(verbosity=2)
