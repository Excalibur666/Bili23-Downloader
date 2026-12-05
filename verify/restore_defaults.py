# -*- coding: utf-8 -*-
"""把验收时动过的配置恢复成引擎默认值（优先级数组）。"""
import json
import os
import time
import ssl
import urllib.request

BASE = os.environ.get("B23_URL", "https://b23.example.com/").rstrip("/")
CACHE = "?v=%d" % int(time.time() * 1000)

QUALITY = ["8K", "DOLBY_VISION", "HDR", "4K_SDR", "4K", "1080P60", "1080P+", "AI", "1080P", "720P", "480P", "360P"]


PROXY = os.environ.get("B23_PROXY", "")


def opener():
    ctx = ssl._create_unverified_context()
    return urllib.request.build_opener(
        (urllib.request.ProxyHandler({"http": PROXY, "https": PROXY}) if PROXY else urllib.request.ProxyHandler({})),
        urllib.request.HTTPSHandler(context=ctx),
    )


def post(path, payload):
    req = urllib.request.Request(
        BASE + "/" + path.lstrip("/") + CACHE,
        data=json.dumps(payload).encode(),
        headers={"content-type": "application/json"},
        method="POST",
    )
    with opener().open(req, timeout=30) as r:
        return json.loads(r.read().decode())


def main():
    r = post("/api/config", {"key": "stream.video_quality_priority", "value": json.dumps(QUALITY)})
    print("set:", r.get("ok"), (r.get("stderr") or "")[:80])
    with opener().open(BASE + "/api/config" + CACHE, timeout=30) as r:
        cfg = json.loads(r.read().decode())
    got = ((cfg.get("doc") or {}).get("result") or {}).get("stream", {}).get("video_quality_priority")
    print("now:", got)
    return 0 if got == QUALITY else 1


if __name__ == "__main__":
    raise SystemExit(main())
