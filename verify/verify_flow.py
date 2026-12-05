# -*- coding: utf-8 -*-
"""Bili23 Web 面板端到端验收：真浏览器 + 公网 Traefik 入口。

流程：粘贴真实链接解析 → 选条目 → 点下载 → 下载页看真任务 → 等完成。
每步截图到 verify/shots/。
"""
import asyncio
import os
import sys

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
TARGET = os.environ.get("B23_TARGET", "https://www.bilibili.com/video/BV1GJ411x7h7")
PROXY = os.environ.get("B23_PROXY", "")
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
SEARCH = 'input[placeholder*="搜索功能"]'


def shot_path(name):
    return os.path.join(SHOTS, name)


async def snap(page, name):
    os.makedirs(SHOTS, exist_ok=True)
    await page.screenshot(path=shot_path(name))
    print("shot", name)


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors"])
        ctx = await browser.new_context(
            proxy=({"server": PROXY} if PROXY else None),
            viewport={"width": 1440, "height": 900},
            ignore_https_errors=True,
            locale="zh-CN",
        )
        page = await ctx.new_page()
        page.on("pageerror", lambda e: print("[pageerror]", str(e)[:200]))
        page.on("console", lambda m: print("[console]", m.type, m.text[:160]) if m.type in ("error", "warning") else None)

        await page.goto(BASE, wait_until="domcontentloaded", timeout=60000)
        await page.wait_for_selector(SEARCH, timeout=30000)
        print("live-mode 探测:", await page.evaluate("fetch('/api/health').then(r=>r.status)"))

        # 1) 真解析：标题栏粘贴链接回车
        await page.fill(SEARCH, TARGET)
        await page.press(SEARCH, "Enter")
        print("已提交解析，等待真实标题…")
        real = False
        for _ in range(40):
            await page.wait_for_timeout(1500)
            tabs = await page.evaluate(
                "() => [...document.querySelectorAll('header')].map(h=>h.innerText).join(' ')"
            )
            body = await page.evaluate("() => document.body.innerText")
            if "Never Gonna" in body or "Rick Astley" in body:
                real = True
                break
        print("真实解析:", real)
        await page.wait_for_timeout(1500)
        await snap(page, "01-parse-live.png")

        # 2) 选第一个条目并点下载
        await page.evaluate(
            """() => {
              const boxes = [...document.querySelectorAll('input[type=checkbox]')];
              if (boxes[0]) { boxes[0].click(); return 'clicked-first-checkbox'; }
              return 'no-checkbox';
            }"""
        )
        await page.wait_for_timeout(800)
        print("sel:", await page.evaluate("() => document.body.innerText.slice(-300)"))

        # 下载按钮：文案形如「下载 N 项」
        btn = page.locator("button", has_text="下载").last
        await btn.click()
        await page.wait_for_timeout(1500)
        await snap(page, "02-download-dialog.png")
        txt = await page.evaluate("() => document.body.innerText")
        print("after-click:", txt[-400:].replace("\n", " | "))

        # 3) 对话框里确认（若出现「开始下载」/「立即下载」）
        for label in ("开始下载", "立即下载", "确认下载", "确定"):
            loc = page.locator("button", has_text=label)
            if await loc.count():
                await loc.first.click()
                print("confirmed with", label)
                break
        await page.wait_for_timeout(2500)
        await snap(page, "03-after-confirm.png")

        # 4) 打开下载页
        await page.locator("button", has_text="下载").first.click()
        await page.wait_for_timeout(2500)
        await snap(page, "04-downloads.png")
        print("downloads text:", (await page.evaluate("() => document.body.innerText"))[:600].replace("\n", " | "))

        await browser.close()


asyncio.run(main())