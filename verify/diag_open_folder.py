# -*- coding: utf-8 -*-
"""在真浏览器打开「别人公开收藏夹」页面，抓出它实际调的接口，确定订阅合集该怎么打开。"""
import asyncio
import os

from playwright.async_api import async_playwright

PROXY = os.environ.get("B23_PROXY", "")
URLS = [
    "https://space.bilibili.com/1045163630/favlist?fid=8912812",
    "https://space.bilibili.com/379640093/lists/3622593893?type=season",
    "https://www.bilibili.com/list/ml3622593893",
]


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await b.new_context(proxy=({"server": PROXY} if PROXY else None), ignore_https_errors=True, locale="zh-CN",
                                  viewport={"width": 1440, "height": 900})
        page = await ctx.new_page()
        for url in URLS:
            hits = []

            def on_req(r):
                u = r.url
                if "api.bilibili.com" in u and ("fav" in u or "media" in u or "season" in u or "archive" in u or "list" in u):
                    hits.append((r.method, u))

            page.on("request", on_req)
            try:
                await page.goto(url, wait_until="domcontentloaded", timeout=40000)
            except Exception as e:
                print("goto fail", url, str(e)[:80])
            await page.wait_for_timeout(6000)
            try:
                title = await page.title()
                txt = (await page.evaluate("() => document.body.innerText"))[:400].replace("\n", " | ")
            except Exception as e:
                title, txt = f"(evaluate failed {str(e)[:40]})", ""
            print("=" * 20)
            print("URL", url)
            print("title", title)
            print("text", txt)
            for m, u in hits[:12]:
                print("  req", m, u[:180])
            page.remove_listener("request", on_req)
        await b.close()


asyncio.run(main())