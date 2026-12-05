# -*- coding: utf-8 -*-
import json, os, ssl, time, urllib.request
PROXY = os.environ.get("B23_PROXY", "")
BASE = os.environ.get("B23_URL", "https://b23.example.com/").rstrip("/")
def get(p, raw=False, timeout=90):
    ctx = ssl._create_unverified_context()
    op = urllib.request.build_opener((urllib.request.ProxyHandler({"http": PROXY, "https": PROXY}) if PROXY else urllib.request.ProxyHandler({})), urllib.request.HTTPSHandler(context=ctx))
    with op.open(BASE + p + ("&" if "?" in p else "?") + "v=%d" % int(time.time()*1000), timeout=timeout) as r:
        b = r.read()
        return (r.status, r.headers.get("content-type"), len(b)) if raw else json.loads(b.decode())

d = get("/api/library?limit=5&items=0")
items = d.get("items") or []
for it in items[:5]:
    print(it.get("item_id"), "|", it.get("source_key"), "|", (it.get("title") or "")[:20])
for it in items[:3]:
    k = it.get("source_key") or ""
    try:
        print("cover/item", k, get("/api/cover/item?key=" + urllib.parse.quote(k), raw=True))
    except Exception as e:
        print("cover/item", k, "ERR", str(e)[:60])
