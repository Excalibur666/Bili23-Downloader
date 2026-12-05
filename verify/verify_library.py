# -*- coding: utf-8 -*-
"""验收媒体库页：真浏览器打开 → 进媒体库 → 截图列表与详情（数据来自引擎的库）。"""
import asyncio
import os

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
PROXY = os.environ.get("B23_PROXY", "")


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await browser.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 900}, ignore_https_errors=True, locale="zh-CN")
        page = await ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)[:160]))
        page.on("console", lambda m: errs.append(f"{m.type}: {m.text[:160]}") if m.type == "error" else None)

        for _ in range(3):
            try:
                await page.goto(BASE, wait_until="commit", timeout=25000)
                break
            except Exception as e:
                print("goto retry:", str(e)[:80], flush=True)
                await page.wait_for_timeout(2000)
        await page.wait_for_selector('button[data-nav="library"]', timeout=45000)
        await page.wait_for_timeout(1500)
        await page.locator('button[data-nav="library"]').first.click()
        print("clicked 媒体库", flush=True)

        text = ""
        for _ in range(20):
            await page.wait_for_timeout(1500)
            text = await page.evaluate("() => document.body.innerText")
            if "个作品" in text and "正在读取" not in text:
                break
        print("head:", text[:260].replace("\n", " | "), flush=True)
        await page.screenshot(path=os.path.join(SHOTS, "ui-09-library.png"))
        print("shot ui-09-library.png", flush=True)

        # 打开第一个作品详情
        try:
            await page.locator('button:has-text("Never Gonna")').first.click(timeout=8000)
            await page.wait_for_timeout(2000)
            await page.screenshot(path=os.path.join(SHOTS, "ui-10-library-detail.png"))
            print("shot ui-10-library-detail.png", flush=True)
            print("detail:", (await page.evaluate("() => document.body.innerText"))[:400].replace("\n", " | "), flush=True)
        except Exception as e:
            print("open detail failed:", str(e)[:140], flush=True)

        if errs:
            print("errors:", errs[:5], flush=True)
        await browser.close()


asyncio.run(main())