# -*- coding: utf-8 -*-
import asyncio
import os, os, time
from playwright.async_api import async_playwright
BASE = os.environ.get("B23_URL", "https://b23.example.com/")
URL = "%s?v=%d" % (BASE, int(time.time()*1000))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors","--disable-quic","--disable-http2"])
        ctx = await b.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width":1440,"height":1000}, ignore_https_errors=True, locale="zh-CN")
        pg = await ctx.new_page()
        for i in range(1,15):
            try: await pg.goto(URL, wait_until="commit", timeout=20000)
            except Exception: pass
            await pg.wait_for_timeout(2000)
            if await pg.evaluate("() => !!document.querySelector('button[data-nav=parse]')"): break
        await pg.locator('button[title="收藏"], button:has-text("收藏")').first.click()
        for _ in range(30):
            await pg.wait_for_timeout(1000)
            t = await pg.evaluate("() => document.body.innerText")
            if "默认收藏夹" in t and "正在读取" not in t: break
        print("panel has folder:", "默认收藏夹" in t)
        await pg.locator('button:has-text("默认收藏夹")').first.click()
        for _ in range(30):
            await pg.wait_for_timeout(1500)
            t = await pg.evaluate("() => document.body.innerText")
            if "默认收藏夹" in t and ("项" in t or "加载" in t): break
        print("after click, text sample:", " | ".join([x for x in t.splitlines() if x.strip()][:12])[:300])
        await pg.screenshot(path="shots/ui-47-fav-parse.png")
        await b.close()
asyncio.run(main())
