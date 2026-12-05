# -*- coding: utf-8 -*-
"""诊断：收藏页里点收藏夹卡片、点「列表」卡片后，解析页到底显示什么（成功还是报错文本）。"""
import asyncio
import os

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
PROXY = os.environ.get("B23_PROXY", "")


async def dump(page, tag):
    body = await page.evaluate("() => document.body.innerText")
    print(f"--- {tag} ---", flush=True)
    print(body[:900].replace("\n", " | "), flush=True)
    await page.screenshot(path=os.path.join(os.path.dirname(__file__), "shots", f"diag-{tag}.png"))


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await b.new_context(proxy=({"server": PROXY} if PROXY else None), ignore_https_errors=True, locale="zh-CN", viewport={"width": 1440, "height": 1000})
        page = await ctx.new_page()
        page.on("console", lambda m: print("console", m.type, m.text[:200], flush=True) if m.type == "error" else None)
        await page.goto(BASE, wait_until="commit", timeout=40000)
        await page.wait_for_selector('button[data-nav="favorites"]', timeout=60000)
        await page.wait_for_timeout(1200)

        # 收藏夹
        await page.locator('button[data-nav="favorites"]').first.click()
        await page.wait_for_timeout(2500)
        cards = page.locator('button:has-text("个视频")')
        for _ in range(20):
            await page.wait_for_timeout(800)
            if await cards.count():
                break
        await cards.first.click()
        await page.wait_for_timeout(9000)
        await dump(page, "folder")

        # 列表
        await page.locator('button[data-nav="favorites"]').first.click()
        await page.wait_for_timeout(1500)
        await page.locator('button:has-text("订阅合集")').first.click()
        await page.wait_for_timeout(1500)
        ml = page.locator('button:has-text("个视频 · 列表")').first
        print("列表卡片数量:", await page.locator('button:has-text("个视频 · 列表")').count(), flush=True)
        if await ml.count():
            print("列表卡片:", (await ml.inner_text()).splitlines()[0], flush=True)
            await ml.click()
            await page.wait_for_timeout(12000)
            await dump(page, "list")
        else:
            print("没有 type=11 列表卡片", flush=True)
        await b.close()


asyncio.run(main())