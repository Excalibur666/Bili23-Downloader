# -*- coding: utf-8 -*-
import json, os, ssl, time, urllib.request
PROXY = os.environ.get("B23_PROXY", "")
BASE = os.environ.get("B23_URL", "https://b23.example.com/").rstrip("/")

def get(p):
    ctx = ssl._create_unverified_context()
    op = urllib.request.build_opener((urllib.request.ProxyHandler({"http": PROXY, "https": PROXY}) if PROXY else urllib.request.ProxyHandler({})), urllib.request.HTTPSHandler(context=ctx))
    with op.open(BASE + p + ("&" if "?" in p else "?") + "v=%d" % int(time.time()*1000), timeout=60) as r:
        return json.loads(r.read().decode())

d = get("/api/favorites")
print(json.dumps({k: d.get(k) for k in ("ok", "uid", "error", "debug")}, ensure_ascii=False)[:600])
print("folders:", [(f.get("kind"), f.get("name"), f.get("count")) for f in (d.get("folders") or [])][:8])
