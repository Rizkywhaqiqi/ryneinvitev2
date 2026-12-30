# Iteration 2: PNG cover upload via API + cleanup of TEST invitation created during UI retest
import io, os, sys, requests
from PIL import Image

BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
EMAIL, PW, INV = sys.argv[1], sys.argv[2], sys.argv[3]
s = requests.Session()
r = s.post(f"{BASE}/api/auth/login", json={"email": EMAIL, "password": PW})
print("login", r.status_code)
csrf = r.json().get("csrf") or s.cookies.get("ri_csrf")
h = {"x-csrf-token": csrf}
b = io.BytesIO(); Image.new("RGBA", (80, 80), (40, 120, 90, 255)).save(b, "PNG")
r = s.post(f"{BASE}/api/invitations/{INV}/media", data=b.getvalue(), headers={**h, "content-type": "image/png"})
print("png upload", r.status_code, r.text[:200])
if r.ok:
    m = s.get(BASE + r.json()["url"]); print("png fetch", m.status_code, m.headers.get("content-type"))
r = s.delete(f"{BASE}/api/invitations/{INV}", headers=h)
print("delete invitation", r.status_code, r.text[:200])
print("after delete get", s.get(f"{BASE}/api/invitations/{INV}").status_code)
