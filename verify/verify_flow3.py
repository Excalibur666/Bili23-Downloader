# -*- coding: utf-8 -*-
"""Bili23 Web 面板端到端验收 v3：解析 → 下载 → 下载页真任务与进度。"""
import asyncio
import os
import re

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
TARGET = os.environ.get("B23_TARGET", "https://www.bilibili.com/video/BV1GJ411x7h7")
PROXY = os.environ.get("B23_PROXY", "")
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
SEARCH = 'input[placeholder*="搜索功能"]'


async def snap(page, name):
    os.makedirs(SHOTS, exist_ok=True)
    await page.screenshot(path=os.path.join(SHOTS, name))
    print("shot", name, flush=True)


async def body(page):
    return await page.evaluate("() => document.body.innerText")


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=True,
            args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2", "--no-sandbox"],
        )
        ctx = await browser.new_context(
            proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 900}, ignore_https_errors=True, locale="zh-CN"
        )
        page = await ctx.new_page()
        for attempt in range(1, 4):
            try:
                await page.goto(BASE, wait_until="commit", timeout=25000)
                break
            except Exception as e:
                print(f"goto {attempt}: {str(e)[:100]}", flush=True)
                await page.wait_for_timeout(2000)
        await page.wait_for_selector(SEARCH, timeout=30000)
        await page.wait_for_timeout(3000)

        # 解析（等前端 hydrate 完，用逐字输入让 React 拿到 onChange，再回车）
        ok = False
        for attempt in range(1, 4):
            box = page.locator(SEARCH)
            await box.click()
            await box.fill("")
            await box.press_sequentially(TARGET, delay=20)
            await page.wait_for_timeout(600)
            await page.press(SEARCH, "Enter")
            for _ in range(20):
                await page.wait_for_timeout(1200)
                if "Never Gonna" in await body(page):
                    ok = True
                    break
            print(f"attempt {attempt} parse ok: {ok}", flush=True)
            if ok:
                break
        if not ok:
            print("body:", (await body(page))[-400:], flush=True)
            await snap(page, "00-parse-failed.png")
            await browser.close()
            return
        await snap(page, "01-parse-live.png")

        # 确认已选 1 项（不点复选框，避免取消选中）
        t = await body(page)
        print("selected:", re.findall(r"已选[^\n]{0,20}", t)[:2], flush=True)

        # 点底栏「下载 N 项」
        btn = page.locator("button").filter(has_text=re.compile(r"下载\s*\d*\s*项|^下载$")).last
        await btn.click(timeout=10000)
        await page.wait_for_timeout(1800)
        await snap(page, "02-download-dialog.png")

        # 弹窗确认「开始下载 N 项」
        for label in ("开始下载", "立即下载", "确认下载"):
            loc = page.locator(f'button:has-text("{label}")')
            if await loc.count():
                await loc.last.click(timeout=8000)
                print("confirmed:", label, flush=True)
                break
        await page.wait_for_timeout(2500)
        await snap(page, "03-after-confirm.png")
        print("toast:", (await body(page))[-260:].replace("\n", " | "), flush=True)

        # 下载页
        await page.locator('button[data-nav="downloads"]').first.click()
        await page.wait_for_timeout(2500)
        await snap(page, "04-downloads.png")
        first = await body(page)
        print("downloads:", first[:400].replace("\n", " | "), flush=True)
        if "进行中 1" in first or "下载中" in first or "合并中" in first:
            await snap(page, "05-downloads-progress.png")

        # 观察 60 秒，抓进度（首次看到「下载中」立刻截图，之后等完成）
        captured = False
        for i in range(30):
            await page.wait_for_timeout(2000)
            t = await body(page)
            flag = [w for w in ("下载中", "合并中", "已下载", "排队中", "失败", "%") if w in t]
            print(f"t{i*2}s:", flag, t[:200].replace("\n", " | "), flush=True)
            if not captured and ("下载中" in t or "合并中" in t):
                await snap(page, "05-downloads-progress.png")
                captured = True
            if ("进行中 0" in t or "已下载" in t) and "合并中" not in t and "下载中" not in t:
                break
        await snap(page, "06-downloads-after.png")
        print("final:", (await body(page))[:500].replace("\n", " | "), flush=True)

        await browser.close()


asyncio.run(main())