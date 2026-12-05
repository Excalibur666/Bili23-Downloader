# -*- coding: utf-8 -*-
"""Bili23 Web 面板端到端验收 v2：粘贴链接 → 真解析 → 选条目 → 下载 → 下载页看真任务。"""
import asyncio
import os
import sys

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
            args=[
                "--ignore-certificate-errors",
                "--ignore-certificate-errors-spki-list",
                "--disable-quic",
                "--disable-http2",
                "--no-sandbox",
            ],
        )
        ctx = await browser.new_context(
            proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 900}, ignore_https_errors=True, locale="zh-CN"
        )
        page = await ctx.new_page()
        page.on("pageerror", lambda e: print("[pageerror]", str(e)[:200], flush=True))
        page.on("console", lambda m: print("[console]", m.type, m.text[:160], flush=True) if m.type == "error" else None)

        for attempt in range(1, 4):
            try:
                await page.goto(BASE, wait_until="commit", timeout=25000)
                break
            except Exception as e:
                print(f"goto attempt {attempt} failed: {str(e)[:120]}", flush=True)
                await page.wait_for_timeout(3000)
        await page.wait_for_selector(SEARCH, timeout=30000)
        print("health:", await page.evaluate("fetch('/api/health').then(r=>r.status)"), flush=True)

        await page.fill(SEARCH, TARGET)
        await page.wait_for_timeout(600)
        # 回车打开建议项；不行就点建议行
        await page.press(SEARCH, "Enter")
        await page.wait_for_timeout(2500)
        txt = await body(page)
        if "Never Gonna" not in txt:
            row = page.locator("div,li", has_text="在新标签页中解析").last
            try:
                await row.click(timeout=5000)
                print("clicked suggestion row", flush=True)
            except Exception as e:
                print("suggestion click failed:", str(e)[:120], flush=True)
        ok = False
        for i in range(30):
            await page.wait_for_timeout(1500)
            t = await body(page)
            if "Never Gonna" in t or "Rick Astley" in t:
                ok = True
                break
            if "解析失败" in t or "错误" in t:
                print("可能失败:", t[-300:].replace("\n", " | "), flush=True)
        print("real parse:", ok, flush=True)
        await snap(page, "01-parse-live.png")
        print("body head:", (await body(page))[:300].replace("\n", " | "), flush=True)

        if not ok:
            await browser.close()
            return

        # 只选第一条（真视频只有一条）
        await page.evaluate(
            """() => {
              const cb = [...document.querySelectorAll('input[type=checkbox]')];
              const item = cb.find(b => b.closest('[class*=card],[class*=item]'));
              (item || cb[cb.length-1] || cb[0]).click();
            }"""
        )
        await page.wait_for_timeout(800)
        tail = (await body(page))
        print("selected tail:", tail[-200:].replace("\n", " | "), flush=True)

        await page.locator('button:has-text("下载")').last.click()
        await page.wait_for_timeout(2000)
        await snap(page, "02-download-dialog.png")

        started = False
        for label in ("开始下载", "立即下载", "确认下载", "确定", "开始"):
            loc = page.locator(f'button:has-text("{label}")')
            if await loc.count():
                try:
                    await loc.last.click(timeout=8000)
                    print("confirmed:", label, flush=True)
                    started = True
                    break
                except Exception as e:
                    print("confirm fail", label, str(e)[:100], flush=True)
        await page.wait_for_timeout(3000)
        await snap(page, "03-after-confirm.png")
        print("after confirm:", (await body(page))[-400:].replace("\n", " | "), flush=True)

        # 切到下载页（左侧导航 data-nav=downloads）
        await page.locator('button[data-nav="downloads"]').first.click()
        await page.wait_for_timeout(3000)
        await snap(page, "04-downloads.png")
        print("downloads:", (await body(page))[:500].replace("\n", " | "), flush=True)

        # 等任务推进（最多 90 秒）
        for i in range(12):
            await page.wait_for_timeout(5000)
            t = await body(page)
            if "已下载" in t or "完成" in t or "%" in t:
                print(f"tick {i}:", t[:300].replace("\n", " | "), flush=True)
            if "已下载" in t and "下载中" not in t:
                break
        await snap(page, "05-downloads-progress.png")
        print("downloads after:", (await body(page))[:600].replace("\n", " | "), flush=True)

        await browser.close()


asyncio.run(main())