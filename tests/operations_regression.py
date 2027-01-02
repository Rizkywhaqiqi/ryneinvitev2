"""Run from the repository root. Only uses an in-memory test database."""
import sqlite3, json, pathlib, sys, re
db = sqlite3.connect(':memory:',isolation_level=None)
db.execute('PRAGMA foreign_keys=ON')
q=db.execute
def val(sql,*args):
    return q(sql,args).fetchone()[0]
def fail(sql,*args):
    try:q(sql,args)
    except sqlite3.IntegrityError:return
    raise AssertionError(sql)
migrations=sorted(pathlib.Path('worker/migrations').glob('*.sql'))
if len(sys.argv)>1:
    db.executescript(pathlib.Path(sys.argv[1]).read_text())
    migrations=[m for m in migrations if m.name>='0013']
for m in migrations: db.executescript(m.read_text())
for u in ['test-a','test-b']:
    q("INSERT INTO users(id,email,name,password_hash,created_at) VALUES(?,?,?,'test',datetime('now'))",(u,u+'@example.invalid',u))
q("INSERT OR IGNORE INTO packages(code,rank,name,description,normal_price,launch_price,updated_at) VALUES('alive',2,'Alive','test',10000,10000,'test')")
q("UPDATE packages SET qr_limit=50,qr_enabled=1 WHERE code='alive'")
q("INSERT OR IGNORE INTO event_categories(code,name) VALUES('wedding','Wedding')")
q("INSERT INTO templates(id,name,slug,created_at) VALUES('tt','test','test-ops','x')")
q("INSERT INTO template_versions(id,template_id,version,status,manifest_json,assets_json,files_json,total_bytes,zip_key,uploaded_by,created_at) VALUES('tv','tt','1','approved','{}','{}','{}',10,'test','test-a','x')")
q("INSERT INTO themes(id,slug,template_id,template_version_id,name,category_code,collection,status,created_at,updated_at) VALUES('th','test-ops','tt','tv','name','wedding','alive','published','x','x')")
q("INSERT INTO invitations(id,owner_id,slug,title,category_code,theme_id,active_until,created_at,updated_at) VALUES('ev','test-a','test-ops','test','wedding','th',1,'x','x')")
q("INSERT INTO invitation_entitlements(id,user_id,invitation_id,package_code,status,source,created_at) VALUES('main','test-a','ev','alive','active','complimentary','x')")
q("INSERT INTO referral_codes VALUES('test-b','TEST-OPS','x')")
q("INSERT INTO coupons(id,code,campaign_name,discount_type,discount_value,total_limit,created_at) VALUES('cp','TEST10','ops','percent',10,1,'x')")
q("INSERT INTO service_prices VALUES('qr',25,10000,1),('renew',30,10000,1)")
def sql(file,fragment):
    return fragment+pathlib.Path('worker/src/'+file+'.rs').read_text().split(chr(34)+fragment,1)[1].split(chr(34),1)[0]
def order(k,service='',coupon=None,partner=False):
    unit=9000 if coupon else 10000
    q(sql('orders','INSERT INTO orders ('),(k,k,'test-a',10000,10000,'TEST-OPS' if partner else None,'{"percent":10,"partner":"test-b"}',4102444800000,'x',k,coupon,'upgrade' if service else 'new','ev' if service else None,k,10000,unit))
    q(sql('orders','INSERT INTO order_items ('),(k,'alive',k,k))
    q(sql('orders','INSERT INTO invitation_entitlements ('),(k,'test-a',k,'alive','x'))
    if service:q("INSERT INTO service_sales(order_id,invitation_id,service,quantity) VALUES(?,'ev',?,?)",(k,service,25 if service=='qr' else 30))
def pay(k):
    amount=val('SELECT total FROM orders WHERE id=?',k)
    q("INSERT INTO payments(id,order_id,request_id,amount,created_at,updated_at) VALUES(?,?,?,?,'x','x')",(k,k,k,amount))
    update="UPDATE payments SET status='success' WHERE id=?"
    fail(update,k)
    q("INSERT INTO payment_events(id,event_key,order_id,signature_valid,payload,outcome,created_at) VALUES(?,?,?,1,?,'success','x')",(k,k,k,json.dumps(dict(original_request_id=k,status='SUCCESS',amount=amount))))
    q(update,(k,));q(update,(k,))
    assert val("SELECT status FROM orders WHERE id=?",k)=='paid'
order('first',coupon='TEST10')
try:order('bad',coupon='TEST10')
except sqlite3.IntegrityError as e:assert 'coupon_unavailable' in str(e)
else:raise AssertionError('coupon reused')
q("UPDATE orders SET status='cancelled' WHERE id='first'")
order('second',coupon='TEST10');pay('second')
assert val("SELECT used FROM coupons WHERE id='cp'")==1
order('ref',partner=True);pay('ref')
balance="SELECT balance FROM partner_balance WHERE user_id='test-b'"
assert val(balance)==1000
withdraw="INSERT INTO withdrawal_requests(id,user_id,amount,bank_json,status,created_at,updated_at) VALUES(?,'test-b',700,'{}','requested','x','x')"
q(withdraw,('w1',));fail(withdraw,'w2')
assert val(balance)==300
q("UPDATE withdrawal_requests SET status='rejected' WHERE id='w1'")
assert val(balance)==1000
q("UPDATE orders SET status='refunded' WHERE id='ref'")
assert val(balance)==0
order('renew','renew');pay('renew')
assert val("SELECT active_until>unixepoch()*1000 FROM invitations WHERE id='ev'")
order('add','qr');pay('add')
assert val("SELECT json_extract(package_snapshot,'$.qr_limit') FROM invitation_entitlements WHERE id='main'")==75
assert val("SELECT count(*) FROM invitation_entitlements WHERE id IN ('renew','add') AND status='revoked'")==2
q("UPDATE invitations SET status='published' WHERE id='ev'")
q(sql('invitations','INSERT INTO guests(id,invitation_id,name,phone,group_name,pax,token,pass_code,created_at) SELECT value'),('ev','x',json.dumps([['g','Name',None,None,2,'tok','pass']])))
scan=sql('invitations','INSERT INTO checkins(')
args=('entry','test-b','x','ev','test-b','test-b',1,1,'g','pass','Name',2)
assert q(scan,args).rowcount==0
q("INSERT INTO event_staff VALUES('ev','test-b','x')")
assert q(scan,args).rowcount==1
assert q(scan,args).rowcount==0
assert q(sql('invitations','DELETE FROM checkins WHERE invitation_id='),('ev','g','wrong')).rowcount==0
assert q(sql('invitations','DELETE FROM checkins WHERE invitation_id='),('ev','g','entry')).rowcount==1
q("DELETE FROM event_staff")
assert q(scan,args).rowcount==0
print('PASS: coupons, payment verification, replay, commission, balance, reversal, renewal, QR add-on, import, delegated scan, correction, revocation')
