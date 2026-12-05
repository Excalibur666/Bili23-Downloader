# -*- coding: utf-8 -*-
"""抓收藏面板的请求与响应，确认是请求没发、还是响应为空。"""
import asyncio
import json
import os
import time

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
URL = "%s?v=%d" % (BASE, int(time.time() * 1000))
PROXY = os.environ.get("B23_PROXY", "")


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await b.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 1000}, ignore_https_errors=True, locale="zh-CN")
        pg = await ctx.new_page()
        events = []
        pg.on("request", lambda r: events.append(("req", r.url)) if "/api/favorites" in r.url else None)
        pg.on("response", lambda r: events.append(("res", r.status, r.url)) if "/api/favorites" in r.url else None)
        pg.on("pageerror", lambda e: events.append(("err", str(e)[:120])))
        pg.on("console", lambda m: events.append(("console", m.type, m.text[:120])) if m.type in ("error", "warning") else None)

        for i in range(1, 15):
            try:
                await pg.goto(URL, wait_until="commit", timeout=20000)
            except Exception:
                pass
            await pg.wait_for_timeout(2000)
            if await pg.evaluate("() => !!document.querySelector('button[data-nav=parse]')"):
                break

        await pg.locator('button[title="收藏"], button:has-text("收藏")').first.click()
        await pg.wait_for_timeout(6000)
        body = await pg.evaluate("() => document.body.innerText")
        print("panel text:", " / ".join(x for x in body.splitlines() if "收藏" in x or "读取" in x)[:200])
        print("events:", events[:10])
        await b.close()


asyncio.run(main())