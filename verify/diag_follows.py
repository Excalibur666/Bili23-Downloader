import json, os, ssl, time, urllib.request
PROXY = os.environ.get("B23_PROXY", "")
BASE = os.environ.get("B23_URL", "https://b23.example.com/").rstrip("/")
ctx = ssl._create_unverified_context()
op = urllib.request.build_opener((urllib.request.ProxyHandler({"http": PROXY, "https": PROXY}) if PROXY else urllib.request.ProxyHandler({})), urllib.request.HTTPSHandler(context=ctx))
with op.open(BASE + "/api/follows?v=%d" % int(time.time()*1000), timeout=90) as r:
    d = json.loads(r.read().decode())
print(json.dumps({k: d.get(k) for k in ("ok","code","error","debug")}, ensure_ascii=False)[:500])
print("items:", len(d.get("items") or []))
