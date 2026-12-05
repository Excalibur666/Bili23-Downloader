# -*- coding: utf-8 -*-
"""收藏夹解析为什么是空的：按两种链接形式各解析一次，打印来源状态与条目数。"""
import json
import os
import ssl
import time
import urllib.parse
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


def probe(url):
    r = post("/api/parse", {"url": url})
    res = (r.get("doc") or {}).get("result") or {}
    srcs = res.get("sources") or []
    items = res.get("items") or []
    s = srcs[0] if srcs else {}
    print("  %-70s ok=%s state=%s items=%d err=%s" % (url, r.get("ok"), s.get("state"), len(items), json.dumps(s.get("error"), ensure_ascii=False)[:80]))
    return res


fav = get("/api/favorites")
folders = fav.get("folders") or []
print("folders:", len(folders), "uid:", fav.get("uid"))
for f in folders[:2]:
    print(f.get("kind"), f.get("name"), f.get("id"), f.get("count"))
    if f.get("kind") == "created":
        probe("https://space.bilibili.com/%s/favlist?fid=%s" % (fav.get("uid"), f.get("id")))
        probe("https://www.bilibili.com/list/ml%s" % f.get("id"))
# 稍后再看作为对照
probe("bili23://watch_later")