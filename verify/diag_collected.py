# -*- coding: utf-8 -*-
"""逐个解析订阅合集，看哪些打不开、原因是什么。"""
import json
import os
import ssl
import time
import urllib.request

PROXY = os.environ.get("B23_PROXY", "")
BASE = os.environ.get("B23_URL", "https://b23.example.com/").rstrip("/")


def _open(req):
    ctx = ssl._create_unverified_context()
    op = urllib.request.build_opener((urllib.request.ProxyHandler({"http": PROXY, "https": PROXY}) if PROXY else urllib.request.ProxyHandler({})), urllib.request.HTTPSHandler(context=ctx))
    return op.open(req, timeout=180)


def get(p):
    with _open(BASE + p + ("&" if "?" in p else "?") + "v=%d" % int(time.time() * 1000)) as r:
        return json.loads(r.read().decode())


def post(p, body):
    req = urllib.request.Request(BASE + p, data=json.dumps(body).encode(), headers={"content-type": "application/json"}, method="POST")
    with _open(req) as r:
        return json.loads(r.read().decode())


fav = get("/api/favorites")
uid = fav.get("uid")
collecteds = [f for f in (fav.get("folders") or []) if f.get("kind") == "collected"]
print("collected:", len(collecteds))
for f in collecteds[:6]:
    url = "https://space.bilibili.com/%s/favlist?fid=%s" % (f.get("mid") or uid, f.get("id"))
    r = post("/api/parse", {"url": url})
    res = (r.get("doc") or {}).get("result") or {}
    src = (res.get("sources") or [{}])[0]
    print("%-32s url=%s ok=%s state=%s items=%d err=%s" % (f.get("name")[:30], url, r.get("ok"), src.get("state"), len(res.get("items") or []), json.dumps(src.get("error"), ensure_ascii=False)[:70]))