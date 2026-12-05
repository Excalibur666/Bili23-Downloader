# -*- coding: utf-8 -*-
"""看线上页面：root 里有什么、脚本状态码、报错。"""
import asyncio
import os

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
PROXY = os.environ.get("B23_PROXY", "")


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await b.new_context(proxy=({"server": PROXY} if PROXY else None), ignore_https_errors=True, locale="zh-CN", viewport={"width": 1440, "height": 900})
        page = await ctx.new_page()
        page.on("console", lambda m: print("console", m.type, m.text[:300], flush=True))
        page.on("pageerror", lambda e: print("pageerror", str(e)[:800], flush=True))
        page.on("response", lambda r: print("resp", r.status, r.url[:110], flush=True) if "/assets/" in r.url or r.url.endswith("/") else None)
        await page.goto(BASE, wait_until="load", timeout=60000)
        await page.wait_for_timeout(6000)
        info = await page.evaluate(
            """() => ({
                root: document.getElementById('root') ? document.getElementById('root').innerHTML.length : -1,
                body: document.body.innerText.length,
                scripts: [...document.scripts].map(s => s.src + ' => ' + (s.src || 'inline')),
                perf: performance.getEntriesByType('resource').filter(r => r.name.includes('assets')).map(r => r.name.split('/').pop() + ' ' + r.responseStatus + ' ' + Math.round(r.transferSize)),
            })"""
        )
        print(info, flush=True)
        await page.screenshot(path="../verify/shots/diag-blank.png")
        await b.close()


asyncio.run(main())