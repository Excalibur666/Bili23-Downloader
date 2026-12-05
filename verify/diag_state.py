# -*- coding: utf-8 -*-
"""线上状态诊断：登录态、媒体库、数据目录，一次打印关键字段（不打印凭据）。"""
import json
import os
import ssl
import time
import urllib.request

PROXY = os.environ.get("B23_PROXY", "")
BASE = os.environ.get("B23_URL", "https://b23.example.com/").rstrip("/")


def _opener():
    ctx = ssl._create_unverified_context()
    return urllib.request.build_opener(
        (urllib.request.ProxyHandler({"http": PROXY, "https": PROXY}) if PROXY else urllib.request.ProxyHandler({})),
        urllib.request.HTTPSHandler(context=ctx),
    )


def get(path):
    with _opener().open(BASE + path + ("&" if "?" in path else "?") + "v=%d" % int(time.time() * 1000), timeout=60) as r:
        return json.loads(r.read().decode())


def short(o, n=400):
    s = json.dumps(o, ensure_ascii=False)
    return s[:n]


def main():
    h = get("/api/health")
    print("health:", short({k: h.get(k) for k in ("ok", "engine", "dataDir", "engineOk")}))
    ls = get("/api/login/status")
    doc = (ls.get("doc") or {}).get("result")
    print("login/status:", short(doc or ls))
    lib = get("/api/library?limit=5&items=1")
    items = lib.get("items") or []
    print("library: ok=%s items=%d roots=%s truncated=%s" % (lib.get("ok"), len(items), short(lib.get("roots"), 200), lib.get("truncated")))
    if items:
        print("  first:", short({k: items[0].get(k) for k in ("item_id", "title", "status", "first_seen")}), )
    print("  stderr:", (lib.get("stderr") or "")[:200])
    cfg = get("/api/config")
    c = (cfg.get("doc") or {}).get("result") or {}
    print("config.download.default_dir:", ((c.get("download") or {}).get("default_dir")))
    task = get("/api/tasks?limit=5")
    t = ((task.get("doc") or {}).get("result") or {}).get("items") or []
    print("tasks:", len(t))
    for x in t[:3]:
        print("  -", x.get("state"), x.get("title"), x.get("source_key"))
    dirs = get("/api/fs/dirs?path=%2Fdownloads")
    print("fs /downloads:", short({k: dirs.get(k) for k in ("ok", "path", "free")}, 200), "dirs:", (dirs.get("dirs") or [])[:8])


if __name__ == "__main__":
    main()