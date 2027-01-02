"""Executed acceptance checks against the local Rust Worker (wrangler dev). Run: python3 /app/tests/test_worker_e2e.py"""
import base64, pathlib, concurrent.futures as cf, io, json, os, random, string, sys, zipfile
import httpx

API = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8787"
ADMIN = (os.environ["RYNE_TEST_ADMIN_EMAIL"], os.environ["RYNE_TEST_ADMIN_PASSWORD"])
if not API.startswith(("http://localhost:", "http://127.0.0.1:")):
    raise SystemExit("Run this destructive acceptance suite only on a disposable local database.")
results = []


def check(name, cond, info=""):
    results.append((name, bool(cond), info)); print(("PASS " if cond else "FAIL ") + name + (f"  [{info}]" if not cond else ""))


class S:
    def __init__(self):
        self.c = httpx.Client(base_url=API, timeout=60); self.csrf = ""
    def auth(self, path, body):
        r = self.c.post(path, json=body); self.csrf = r.json().get("csrf", ""); return r
    def req(self, m, path, **kw):
        h = kw.pop("headers", {}); h["x-csrf-token"] = self.csrf
        if self.c.cookies: h["cookie"] = "; ".join(f"{k}={v}" for k,v in self.c.cookies.items())
        return self.c.request(m, path, headers=h, **kw)


def rnd(): return "".join(random.choices(string.ascii_lowercase, k=8))


admin = S(); admin.auth("/api/auth/login", {"email": ADMIN[0], "password": ADMIN[1]})
check("admin login + role", admin.req("GET", "/api/auth/me").json()["user"]["role"] == "superadmin")
cust = S(); email = f"c_{rnd()}@test.local"
check("customer register", cust.auth("/api/auth/register", {"email": email, "password": "Rahasia123", "name": "Pelanggan Uji"}).status_code == 200)
check("customer forbidden from admin API", cust.req("GET", "/api/admin/overview").status_code == 403)
check("CSRF required on mutations", cust.c.post("/api/orders", json={"package_code": "essential"},headers={"cookie":"; ".join(f"{k}={v}" for k,v in cust.c.cookies.items())}).status_code == 403)
check("wrong password rejected", S().auth("/api/auth/login", {"email": email, "password": "salah1234"}).status_code == 401)

check("cross origin login rejected", cust.c.post("/api/auth/login",json={"email":email,"password":"Rahasia123"},headers={"Origin":"https://unrelated.example"}).status_code==403)
check("profile rejects wrong password",cust.req("PUT","/api/auth/profile",json={"name":"Wrong mutation","current_password":"invalid-password","new_password":"valid-new-password"}).status_code==400)
check("profile not partially saved",cust.req("GET","/api/auth/me").json()["user"]["name"]=="Pelanggan Uji")
check("profile persists phone",cust.req("PUT","/api/auth/profile",json={"phone":"+62 812 1234 5678"}).status_code==200 and cust.req("GET","/api/auth/me").json()["user"]["phone"]=="+62 812 1234 5678")
check("expired session can clear cookies",httpx.post(API+"/api/auth/logout",headers={"Cookie":"ri_session=invalid"}).status_code==200)

cat = httpx.get(API + "/api/public/catalog").json()["items"]
check("catalog has 9 published variations", len(cat) == 9, len(cat))
# Music Library uses original shared files, not private invitation media.
library = httpx.get(API + "/api/public/music").json()["items"]
check("four seeded shared tracks", len(library) == 4 and all(x["src"].startswith("/api/pub/themes/preview-music/") for x in library))
music_path = "/api/admin/music?title=Silent+QA&genre=Test&licensed=1"
# Tiny silent MP3 fixture, generated from silence for local acceptance testing.
silent_mp3=base64.b64decode("SUQzBAAAAAAAIlRTU0UAAAAOAAADTGF2ZjYxLjcuMTAzAAAAAAAAAAAAAAD/83DAAAAAAAAAAAAASW5mbwAAAA8AAAAMAAADKQBKSkpKSkpKSlpaWlpaWlpaa2tra2tra2t7e3t7e3t7e3uMjIyMjIyMjJycnJycnJycra2tra2tra2tvb29vb29vb3Ozs7Ozs7Ozt/f39/f39/f3+/v7+/v7+/v//////////8AAAAATGF2YzYxLjE5AAAAAAAAAAAAAAAAJAM3AAAAAAAAAyk5cS8nAAAAAAAAAAAAAAAAAP/zIMQAAAADSAAAAABMQU1FMy4xMDBVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVX/8yLEJwAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVf/zIMRPAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVX/8yDEdgAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVV//MgxJ0AAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVf/zIsTEAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVV//MgxNgAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zIMTYAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/8yDE2AAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//MixNcAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/8yDE2AAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//MgxNgAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVQ==")
check("customer cannot add shared tracks",cust.req("POST",music_path,content=silent_mp3,headers={"content-type":"audio/mpeg"}).status_code==403)
check("invalid MP3 rejected",admin.req("POST",music_path,content=b"not audio",headers={"content-type":"audio/mpeg"}).status_code==415)
music_response=admin.req("POST",music_path,content=silent_mp3,headers={"content-type":"audio/mpeg"})
check("admin adds shared track",music_response.status_code==200,music_response.status_code)
track=music_response.json()
check("shared MP3 served without authentication",httpx.get(API+track["src"]).content==silent_mp3)
story_theme = next(c["slug"] for c in cat if c["collection"] == "story")
ess_theme = next(c["slug"] for c in cat if c["collection"] == "essential")

o = cust.req("POST", "/api/orders", json={"package_code": "essential"}).json()
check("order uses server-side launch price", o.get("total") == 49000 and o.get("promo_applied"), o)
key="checkout-"+rnd()+rnd()
order_payload={"package_code":"essential","checkout_key":key}
with cf.ThreadPoolExecutor(2) as ex:
    same=list(ex.map(lambda _: cust.req("POST","/api/orders",json=order_payload).json(),range(2)))
check("parallel checkout reuses invoice",bool(same[0].get("id")) and same[0].get("id")==same[1].get("id"),same)
check("checkout replay rejects different package",cust.req("POST","/api/orders",json={**order_payload,"package_code":"alive"}).status_code==409)
if same[0].get("id"):
    cancelled=cust.req("POST",f"/api/orders/{same[0]['id']}/cancel")
    check("cancel unsubmitted checkout",cancelled.status_code==200,cancelled.status_code)
    check("cancelled invoice status",any(row["id"]==same[0]["id"] and row["status"]=="cancelled" for row in cust.req("GET","/api/me/orders").json()["items"]))
    check("cancel releases entitlement",not any(e["id"]==same[0]["entitlement_id"] for e in cust.req("GET","/api/me/entitlements").json()["items"]))

self_ref = cust.req("GET", "/api/auth/me").json()["user"]["referral_code"]
check("self-referral rejected", cust.req("POST", "/api/orders", json={"package_code": "alive", "referral_code": self_ref}).status_code == 400)
pay = cust.req("POST", f"/api/orders/{o['id']}/pay")
check("payment honestly reports not configured", pay.status_code == 503 and pay.json().get("code") == "payment_not_configured")

r = cust.req("POST", "/api/invitations", json={"entitlement_id": o["entitlement_id"], "theme_slug": story_theme})
check("restricted template blocked for Essential entitlement", r.status_code == 403)
inv = cust.req("POST", "/api/invitations", json={"entitlement_id": o["entitlement_id"], "theme_slug": ess_theme, "title": "Uji Draf"}).json()
check("draft created from pending entitlement", "id" in inv, inv)
check("Essential can choose shared track",cust.req("PUT",f"/api/invitations/{inv['id']}",json={"data":{"music":{"src":track["src"],"title":track["title"]}}}).status_code==200)
check("forged shared URL rejected",cust.req("PUT",f"/api/invitations/{inv['id']}",json={"data":{"music":{"src":"/api/pub/themes/preview-music/missing.mp3","title":"Fake"}}}).status_code==403)

check("entitlement single use", cust.req("POST", "/api/invitations", json={"entitlement_id": o["entitlement_id"], "theme_slug": ess_theme}).status_code == 409)
check("unpaid invitation cannot publish", cust.req("POST", f"/api/invitations/{inv['id']}/publish").status_code == 402)
check("theme switch to higher collection blocked", cust.req("PUT", f"/api/invitations/{inv['id']}/theme", json={"theme_slug": story_theme}).status_code == 403)

check("admin grants complimentary Story", admin.req("POST", "/api/admin/entitlements/grant", json={"email": email, "package_code": "story", "note": "Uji penerimaan"}).status_code == 200)
theme_id=next(c["id"] for c in cat if c["slug"]==story_theme)
check("unknown default music rejected",admin.req("PUT",f"/api/admin/themes/{theme_id}",json={"music_src":"/api/pub/themes/preview-music/missing.mp3"}).status_code==400)
check("admin sets default music",admin.req("PUT",f"/api/admin/themes/{theme_id}",json={"music_src":track["src"]}).status_code==200)
ent = next(e for e in cust.req("GET", "/api/me/entitlements").json()["items"] if e["package_code"] == "story")
inv2 = cust.req("POST", "/api/invitations", json={"entitlement_id": ent["id"], "theme_slug": story_theme, "title": "Uji Terbit"}).json()
d = cust.req("GET", f"/api/invitations/{inv2['id']}").json()
data = d["invitation"]["data_json"]; data["headline"] = "Bima & Laras"; data["guestpass"]={"enabled":True}
check("new invitation inherits template music",data.get("music",{}).get("src")==track["src"])

check("save invitation data", cust.req("PUT", f"/api/invitations/{inv2['id']}", json={"title": "Uji Terbit", "data": data}).status_code == 200)
other = S(); other.auth("/api/auth/register", {"email": f"o_{rnd()}@test.local", "password": "Rahasia123", "name": "Lain"})
check("ownership enforced", other.req("GET", f"/api/invitations/{inv2['id']}").status_code == 404)
# Fixture: synthetic 1x1 PNG, no personal media.
png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1k0AAAAASUVORK5CYII=")
check("unpaid cannot upload",cust.req("POST",f"/api/invitations/{inv['id']}/media",content=png).status_code==402)
oversize = png + b"\0" * (1024 * 1024)
check("photo limit rejects over 1 MiB",cust.req("POST",f"/api/invitations/{inv2['id']}/media",content=oversize,headers={"content-type":"image/png"}).status_code==413)
check("forged audio type cannot bypass photo limit",cust.req("POST",f"/api/invitations/{inv2['id']}/media",content=oversize,headers={"content-type":"audio/mpeg"}).status_code==413)
media = cust.req("POST",f"/api/invitations/{inv2['id']}/media",content=png).json()
media_url=media["url"]
check("draft media not anonymous",httpx.get(API+media_url).status_code==404)
check("draft media owner only",cust.req("GET",media_url).status_code==200 and other.req("GET",media_url).status_code==404)
check("signed preview media works",httpx.get(API+media_url+"?pt="+d["preview_token"]).status_code==200)
check("foreign media reference rejected",cust.req("PUT",f"/api/invitations/{inv['id']}",json={"data":{"cover":{"photo":media_url}}}).status_code==403)
check("foreign background media reference rejected",cust.req("PUT",f"/api/invitations/{inv['id']}",json={"data":{"background":{"photo":media_url}}}).status_code==403)
check("external background URL rejected",cust.req("PUT",f"/api/invitations/{inv2['id']}",json={"data":{"background":{"photo":"https://example.test/photo.webp"}}}).status_code==403)
data["cover"]={"photo":media_url}; data["private_email"]="do-not-publish@example.test"
check("save strips private keys",cust.req("PUT",f"/api/invitations/{inv2['id']}",json={"data":data}).status_code==200)
pub = cust.req("POST", f"/api/invitations/{inv2['id']}/publish").json()
check("paid/complimentary invitation publishes", pub.get("ok"), pub)
slug = pub["slug"]
share_url = API + f"/u/{slug}?to=test-guest-token&v=1"
card = httpx.get(share_url,headers={"User-Agent":"WhatsApp/2.0","Accept":"*/*"})
check("public share includes app and published title",card.status_code==200 and 'id="root"' in card.text and 'property="og:title"' in card.text and "Bima &amp; Laras" in card.text)
check("share uses public cover and omits guest data",f'property="og:image" content="{API}{media_url}"' in card.text and "test-guest-token" not in card.text and "do-not-publish" not in card.text)
check("single invitation description",card.text.count('name="description"')==1 and "undangan digital premium" not in card.text.lower())
check("share does not replace homepage", "Undangan Digital Premium" in httpx.get(API+"/").text)
html = httpx.get(API + f"/api/render/inv/{slug}")
csp = html.headers.get("content-security-policy", "")
check("published snapshot renders customer data", "Bima &amp; Laras" in html.text or "Bima & Laras" in html.text)
check("runtime CSP sandbox + no network", "sandbox allow-scripts" in csp and "connect-src 'none'" in csp)
check("snapshot excludes private data", email not in html.text and "password" not in html.text and "do-not-publish" not in html.text)
check("only referenced published media accessible",httpx.get(API+media_url).status_code==200)
unused = cust.req("POST",f"/api/invitations/{inv2['id']}/media",content=png).json()["url"]
check("unreferenced upload remains private even for published invitation",httpx.get(API+unused).status_code==404)
g = cust.req("POST", f"/api/invitations/{inv2['id']}/guests", json={"name": "Tamu Satu", "phone": "0812"}).json()
check("guest token unguessable (96-bit)", len(g["token"]) == 24)
pg = httpx.get(API + f"/api/public/inv/{slug}/guest?to={g['token']}").json()
check("guest link resolves name only", pg["guest"] and set(pg["guest"].keys()) == {"name", "pax"}, pg)
for _ in range(2):
    rr = httpx.post(API + f"/api/public/inv/{slug}/rsvp", json={"name": "Tamu Satu", "attendance": "hadir", "pax": 2, "guest_token": g["token"]})
check("repeat RSVP upserts for same guest", rr.status_code == 200 and len([x for x in cust.req("GET", f"/api/invitations/{inv2['id']}/guests").json()["rsvp"] if x["name"] == "Tamu Satu"]) == 1)
check("guest wish accepted", httpx.post(API + f"/api/public/inv/{slug}/wishes", json={"name": "Tamu Satu", "message": "Selamat!"}).status_code == 200)
check("wishes listed publicly without guest list", httpx.get(API + f"/api/public/inv/{slug}/wishes").json()["items"][0]["message"] == "Selamat!")
check("guest list not public", httpx.get(API + f"/api/invitations/{inv2['id']}/guests").status_code == 401)
base=f"/api/invitations/{inv2['id']}"
wish=cust.req("GET",base+"/guests").json()["wishes"][0]
wp=base+"/wishes/"+wish["id"]
check("only owner can hide wish",other.req("PUT",wp,json={"hidden":True}).status_code==404)
check("owner hides wish",cust.req("PUT",wp,json={"hidden":True}).status_code==200 and not httpx.get(API+f"/api/public/inv/{slug}/wishes").json()["items"])
check("owner restores wish",cust.req("PUT",wp,json={"hidden":False}).status_code==200 and len(httpx.get(API+f"/api/public/inv/{slug}/wishes").json()["items"])==1)
qr={"pass":pg.get("pass") or ""}
check("pass delivered for eligible guest",len(qr["pass"])==32)
check("check-in ownership",other.req("POST",base+"/checkin",json=qr).status_code==404)
check("invalid pass",cust.req("POST",base+"/checkin",json={"pass":"a"*32}).status_code==404)
preview=base+"/checkin-preview"
check("unauthorized search",other.req("POST",preview,json={"query":"Tamu"}).status_code==404)
info=cust.req("POST",preview,json=qr).json()
check("preview does not admit",info.get("name")=="Tamu Satu" and not info["checked_at"])
def admit(_):
    return cust.req("POST",base+"/checkin",json=qr).status_code
with cf.ThreadPoolExecutor(2) as pool:
    check("one simultaneous admission",sorted(pool.map(admit,range(2)))==[200,409])
check("used ticket on personal link",httpx.get(API + f"/api/public/inv/{slug}/guest?to={g['token']}").json().get("checked_at"))
check("check-in replay blocked",cust.req("POST",base+"/checkin",json=qr).status_code==409)
# Exercise the real HTTP handlers, using only the disposable local worker.
def manage(actor, action, **fields):
    return actor.req("POST",base+"/manage",json={"action":action, **fields})
staff = other.req("GET","/api/auth/me").json()["user"]
check("only owner can manage staff",manage(other,"grant",email=staff["email"]).status_code==404)
check("owner can delegate",manage(cust,"grant",email=staff["email"]).status_code==200)
check("delegation scoped to scanner",other.req("GET",base+"/guests").status_code==404)
check("assigned events",any(t["id"]==inv2["id"] for t in other.req("GET","/api/me/assignments").json()["items"]))
scanned=next(row for row in cust.req("GET",base+"/guests").json()["items"] if row["id"]==g["id"])
check("correction requires exact receipt",manage(cust,"undo",id=g["id"],receipt="stale").status_code==409)
check("correct admission",manage(cust,"undo",id=g["id"],receipt=scanned["receipt"]).status_code==200)
matches=other.req("POST",preview,json={"query":"tamu"}).json()["items"]
check("minimal staff search",matches and set(matches[0])=={"id","name","pax","group_name","checked_at"})
manual={"guest_id":g["id"],"name":info["name"],"pax":info["pax"]}
check("manual mismatch",other.req("POST",base+"/checkin",json={**manual,"name":"wrong"}).status_code==409)
check("delegated manual admission",other.req("POST",base+"/checkin",json=manual).status_code==200)
check("revoke scanner",manage(cust,"revoke",id=staff["id"]).status_code==200 and other.req("POST",base+"/checkin",json=qr).status_code==404)
batch=[{"name":"Batch guest","pax":2}]
check("batch valid",manage(cust,"import",rows=batch).status_code==200)
check("batch replay rejected",manage(cust,"import",rows=batch).status_code==409)
guest_row=next(row for row in cust.req("GET",base+"/guests").json()["items"] if row["name"]=="Batch guest")
check("edit guest",manage(cust,"edit",id=guest_row["id"],name="Edited",pax=3).status_code==200)
check("no overdraw",cust.req("POST","/api/me/withdraw",json={"amount":100,"account":"123456","bank":"Example","holder":"Demo"}).status_code==409)
check("no access to partner controls",cust.req("GET","/api/admin/commerce").status_code==403)
check("admin creates coupon",admin.req("POST","/api/admin/commerce",json={"action":"coupon","key":"OPS90","value":90,"quantity":1}).status_code==200)
check("empty catalog selection rejected",cust.req("POST","/api/orders",json={"package_code":"essential","theme_slug":"not-a-real-theme"}).status_code==409)
discounted=other.req("POST","/api/orders",json={"package_code":"essential","coupon_code":"OPS90"}).json()
check("coupon price verified",discounted.get("total",0)>0 and discounted["total"]*10==discounted["normal_price"])
if discounted.get("id"):
    check("release reservation",other.req("POST","/api/orders/"+discounted["id"]+"/cancel").status_code==200)
check("mail queue is admin only",cust.req("GET","/api/admin/emails").status_code==403 and admin.req("GET","/api/admin/emails").status_code==200)
ticket=cust.req("POST","/api/me/support",json={"message":"Pertanyaan uji"}).json()
check("support ticket created",bool(ticket.get("id")))
check("support inbox is admin only",cust.req("GET","/api/admin/support").status_code==403)
check("other account has no access to ticket",not other.req("GET","/api/me/support").json()["items"])
check("duplicate support request prevented",cust.req("POST","/api/me/support",json={"message":"Ulang"}).status_code==409)
check("renewal requires ownership",other.req("POST","/api/me/support",json={"message":"Uji","invitation_id":inv2["id"]}).status_code==404)
check("active invitation cannot request expired renewal",cust.req("POST","/api/me/support",json={"message":"Uji","invitation_id":inv2["id"]}).status_code==409)
resolve="/api/admin/support/"+ticket["id"]
check("support cannot extend a regular ticket",admin.req("PUT",resolve,json={"reply":"test","extension_days":1}).status_code==409)
check("support reply",admin.req("PUT",resolve,json={"reply":"Selesai","extension_days":0}).status_code==200 and cust.req("GET","/api/me/support").json()["items"][0]["reply"]=="Selesai")
check("closed ticket cannot be resolved twice",admin.req("PUT",resolve,json={"reply":"test","extension_days":0}).status_code==409)
check("referral statistics",cust.req("GET","/api/me/referrals").status_code==200)
check("unpublish removes snapshot", cust.req("POST", f"/api/invitations/{inv2['id']}/unpublish").status_code == 200 and "tidak tersedia" in httpx.get(API + f"/api/render/inv/{slug}").text)

revoked_card = httpx.get(share_url).text
check("unpublish hides share metadata", "og:image" not in revoked_card and "Bima &amp; Laras" not in revoked_card)
check("unpublish revokes public media",httpx.get(API+media_url).status_code==404)
check("unpublish revokes public wishes",httpx.get(API+f"/api/public/inv/{slug}/wishes").json()["items"]==[])

# Exercise the actual D1 metadata returned when support_extend writes a second row.
state = os.environ.get("RYNE_LOCAL_FIXTURE_STATE")
if state:
    import re, subprocess
    iid = inv2["id"]
    assert re.fullmatch(r"[0-9a-f]{24}",iid)
    subprocess.run(["npx","--no-install","wrangler","d1","execute","DB","--local",
                    "--persist-to",state,"--command",f"UPDATE invitations SET active_until=1 WHERE id='{iid}'"],
                   cwd=pathlib.Path(__file__).resolve().parents[1]/"worker",check=True)
    req=cust.req("POST","/api/me/support",json={"message":"Uji masa aktif","invitation_id":iid}).json()
    resolution="/api/admin/support/"+req["id"]
    body={"reply":"Disetujui","extension_days":7}
    check("renewal succeeds including D1 trigger writes",admin.req("PUT",resolution,json=body).status_code==200)
    check("renewal can only be applied once",admin.req("PUT",resolution,json=body).status_code==409)
    renewed=cust.req("GET",base).json()["invitation"]
    check("extension requires owner republication",renewed["status"]=="unpublished" and renewed["active_until"]>1 and "tidak tersedia" in httpx.get(API+f"/api/render/inv/{slug}").text)
    check("owner can publish after renewal",cust.req("POST",base+"/publish").status_code==200)
    cust.req("POST",base+"/unpublish")

# Serat uses the existing customer upload authorization, snapshot and revocation.
check("grant Essential for Serat background", admin.req("POST", "/api/admin/entitlements/grant", json={"email":email,"package_code":"essential","note":"Uji latar foto"}).status_code==200)
e = next(e for e in cust.req("GET","/api/me/entitlements").json()["items"] if e["package_code"]=="essential" and e["status"]=="active" and not e.get("invitation_id"))
serat = cust.req("POST","/api/invitations",json={"entitlement_id":e["id"],"theme_slug":ess_theme,"title":"Latar foto"}).json()
sid=serat["id"]
sd=cust.req("GET",f"/api/invitations/{sid}").json()
check("Serat background enabled on Essential",sd["theme"]["background_photo"] is True)
bg=cust.req("POST",f"/api/invitations/{sid}/media",content=png).json()["url"]
sdata=sd["invitation"]["data_json"];sdata["background"]={"photo":bg}
check("save own photo background",cust.req("PUT",f"/api/invitations/{sid}",json={"data":sdata}).status_code==200)
check("background remains private until publication",httpx.get(API+bg).status_code==404)
sr=cust.req("POST",f"/api/invitations/{sid}/publish").json()
check("Serat background snapshot publishes",sr.get("ok") and bg in httpx.get(API+f"/api/render/inv/{sr['slug']}").text and httpx.get(API+bg).status_code==200)
sdata["background"]={"photo":""}
check("remove background without changing cover",cust.req("PUT",f"/api/invitations/{sid}",json={"data":sdata}).status_code==200)
check("republish plain background",cust.req("POST",f"/api/invitations/{sid}/publish").json().get("ok"))
check("old background private after re-publication",httpx.get(API+bg).status_code==404)
# Essential used to stop at six photos. Keep the original background unreferenced.
photos = [cust.req("POST",f"/api/invitations/{sid}/media",content=png) for _ in range(7)]
check("photo count is independent of package", all(r.status_code == 200 for r in photos))
sdata["gallery"] = [{"src":r.json()["url"]} for r in photos]
check("save beyond old gallery quota",cust.req("PUT",f"/api/invitations/{sid}",json={"data":sdata}).status_code==200)
check("publish beyond old gallery quota",cust.req("POST",f"/api/invitations/{sid}/publish").json().get("ok"))
if state:
    assert re.fullmatch(r"[0-9a-f]{24}",sid)
    # Leave room for exactly one more PNG without uploading 32 MiB.
    subprocess.run(["npx","--no-install","wrangler","d1","execute","DB","--local",
                    "--persist-to",state,"--command",f"UPDATE invitation_media SET bytes=32*1048576-8*{len(png)} WHERE id=(SELECT id FROM invitation_media WHERE invitation_id='{sid}' LIMIT 1)"],
                   cwd=pathlib.Path(__file__).resolve().parents[1]/"worker",check=True)
    check("exact byte budget accepts final photo",cust.req("POST",f"/api/invitations/{sid}/media",content=png).status_code==200)
    check("full byte budget still blocks photos",cust.req("POST",f"/api/invitations/{sid}/media",content=png).status_code==403)


def zip_bytes(files):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", compression=zipfile.ZIP_DEFLATED) as z:
        for n, c in files.items(): z.writestr(n, c)
    return b.getvalue()
imp = lambda content: admin.req("POST", "/api/admin/templates/import", content=content, headers={"content-type": "application/zip"})
check("ZIP slip rejected", imp(zip_bytes({"../evil.js": "x", "manifest.json": "{}"})).status_code == 422)
check("external dependency rejected", "eksternal" in imp(zip_bytes({"manifest.json": "{}", "index.html": "<head><script src='https://evil.example/x.js'></script></head>"})).text)
check("unsafe SVG rejected", "SVG" in imp(zip_bytes({"manifest.json": "{}", "assets/a.svg": "<svg onload=alert(1)><script>1</script></svg>"})).text)
check("fake image rejected", "tidak sesuai" in imp(zip_bytes({"assets/a.webp": "not an image"})).text)
check("ZIP bomb ratio rejected", imp(zip_bytes({"big.txt": "A" * 5_000_000})).status_code == 422)
check("non-zip rejected", imp(b"hello").status_code == 422)

cfg = admin.req("GET", "/api/admin/config").json(); promo = cfg["promotion"]; st = cfg["promotion_state"]
quota_test = st["paid"] + st["reserved"] + 3
admin.req("PUT", "/api/admin/config", json={"promotion": {**promo, "quota": quota_test}})
buyers = []
for i in range(10):
    b = S(); b.auth("/api/auth/register", {"email": f"b{i}_{rnd()}@test.local", "password": "Rahasia123", "name": f"B{i}"}); buyers.append(b)
with cf.ThreadPoolExecutor(10) as ex:
    outs = list(ex.map(lambda b: b.req("POST", "/api/orders", json={"package_code": "alive"}).json(), buyers))
applied = sum(1 for x in outs if x.get("promo_applied"))
check("concurrent promo reservations never exceed quota", applied == 3, f"applied={applied}")
check("normal price after allocation exhausted", all(x["total"] == 149000 for x in outs if not x.get("promo_applied")))
check("public remaining reflects reservations", httpx.get(API + "/api/public/config").json()["promotion"]["remaining"] == 0)
admin.req("PUT", "/api/admin/config", json={"promotion": {**promo, "quota": 100}})

ok = sum(1 for r in results if r[1]); print(f"\n{ok}/{len(results)} passed")
report=pathlib.Path(os.environ.get("RYNE_TEST_REPORT","test_reports/worker_e2e.json")); report.parent.mkdir(parents=True,exist_ok=True)
report.write_text(json.dumps([{"test": n, "passed": p, "info": str(i)} for n, p, i in results],indent=2))
raise SystemExit(0 if ok == len(results) else 1)
