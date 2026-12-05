# -*- coding: utf-8 -*-
"""诊断：收藏/历史解析是否可用，媒体库接管（adopt）能不能用。"""
import json, os, ssl, time, urllib.request

PROXY = os.environ.get("B23_PROXY", "")
BASE = os.environ.get("B23_URL", "https://b23.example.com/").rstrip("/")


def opener():
    ctx = ssl._create_unverified_context()
    return urllib.request.build_opener((urllib.request.ProxyHandler({"http": PROXY, "https": PROXY}) if PROXY else urllib.request.ProxyHandler({})), urllib.request.HTTPSHandler(context=ctx))


def get(p):
    with opener().open(BASE + p + ("&" if "?" in p else "?") + "v=%d" % int(time.time()*1000), timeout=90) as r:
        return json.loads(r.read().decode())


def post(p, body):
    req = urllib.request.Request(BASE + p, data=json.dumps(body).encode(), headers={"content-type": "application/json"}, method="POST")
    with opener().open(req, timeout=180) as r:
        return json.loads(r.read().decode())


def brief_parse(label, url):
    try:
        r = post("/api/parse", {"url": url})
        res = (r.get("doc") or {}).get("result") or {}
        srcs = res.get("sources") or []
        items = res.get("items") or []
        s = srcs[0] if srcs else {}
        print("%s: ok=%s state=%s title=%s items=%d err=%s" % (label, r.get("ok"), s.get("state"), (s.get("title") or "")[:40], len(items), json.dumps(s.get("error"), ensure_ascii=False)[:120]))
    except Exception as e:
        print("%s: EXC %s" % (label, str(e)[:160]))


brief_parse("watch_later", "bili23://watch_later")
brief_parse("history", "bili23://history")
r = get("/api/library?limit=3&items=0")
print("library items:", len(r.get("items") or []), "roots:", json.dumps(r.get("roots"), ensure_ascii=False)[:160])
