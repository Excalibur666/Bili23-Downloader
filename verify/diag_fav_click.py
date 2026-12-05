# -*- coding: utf-8 -*-
"""诊断：收藏面板里点「订阅合集」的第一条，看到底发生了什么（报错、标签、页面文本）。"""
import asyncio
import os, os, json

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
PROXY = os.environ.get("B23_PROXY", "")


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await browser.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 1000}, ignore_https_errors=True, locale="zh-CN")
        page = await ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)[:200]))
        reqs = []
        page.on("response", lambda r: reqs.append((r.status, r.url)) if "/api/" in r.url else None)

        await page.goto(BASE, wait_until="commit", timeout=30000)
        await page.wait_for_selector('button[data-nav="parse"]', timeout=45000)
        await page.wait_for_timeout(2000)

        # 面板
        await page.locator('button:has-text("收藏")').first.click()
        await page.wait_for_timeout(1500)
        panel = page.locator('[role="dialog"]')
        txt = await page.evaluate("() => document.body.innerText")
        i = txt.find("订阅合集")
        print("panel 订阅合集 section:", txt[i:i+160].replace("\n", " | "), flush=True)

        # 面板里「订阅合集」下面的第一行：用 xpath 找 section 之后第一个 button
        rows = page.locator('button:has-text("项")')
        n = await rows.count()
        print("rows with 项:", n, flush=True)
        labels = [await rows.nth(k).inner_text() for k in range(min(n, 30))]
        print("row labels:", labels, flush=True)
        # 找【纪伯达宇宙】那条
        target = page.locator('button:has-text("纪伯达宇宙")').first
        print("target count:", await page.locator('button:has-text("纪伯达宇宙")').count(), flush=True)
        await target.click()
        await page.wait_for_timeout(1200)
        print("api calls:", [(s, u.split("?")[0]) for s, u in reqs][-6:], flush=True)

        # 等解析结果
        body = ""
        for _ in range(20):
            await page.wait_for_timeout(1500)
            body = await page.evaluate("() => document.body.innerText")
            if "解析" in body and ("失败" in body or "项" in body or "条目" in body):
                break
        print("after click body head:", body[:600].replace("\n", " | "), flush=True)
        await page.screenshot(path=os.path.join(SHOTS, "diag-fav-collection.png"))
        print("shot diag-fav-collection.png", flush=True)
        if errs:
            print("page errors:", errs[:5], flush=True)
        await browser.close()


asyncio.run(main())