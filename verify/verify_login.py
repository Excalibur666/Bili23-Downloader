# -*- coding: utf-8 -*-
"""验收扫码登录弹窗：真浏览器打开临时域名 → 点登录 → 等二维码渲染 → 截图。

同时打印后端 qr/state，确认链路（CLI + script(1) + 矩阵解析）真的通了。
"""
import asyncio
import os

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
PROXY = os.environ.get("B23_PROXY", "")


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"]
        )
        ctx = await browser.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 900}, ignore_https_errors=True, locale="zh-CN")
        page = await ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)[:160]))
        page.on("console", lambda m: errs.append(f"console.{m.type}: {m.text[:160]}") if m.type == "error" else None)

        for _ in range(3):
            try:
                await page.goto(BASE, wait_until="commit", timeout=25000)
                break
            except Exception as e:
                print("goto retry:", str(e)[:80], flush=True)
                await page.wait_for_timeout(2000)
        await page.wait_for_timeout(5000)

        # 点侧栏「登录」
        btn = page.locator('button:has-text("登录")').first
        await btn.click(timeout=10000)
        print("clicked 登录", flush=True)

        # 等二维码 SVG 出现（QrImage 会画几十上百个 rect）
        rects = 0
        for i in range(30):
            await page.wait_for_timeout(1000)
            rects = await page.evaluate("() => document.querySelectorAll('[role=dialog] svg rect').length")
            if rects > 50:
                break
        print("qr rects:", rects, flush=True)

        state = await page.evaluate("() => fetch('/api/login/qr/state').then(r=>r.json())")
        print("server state:", state, flush=True)
        print("dialog text:", (await page.evaluate("() => document.querySelector('[role=dialog]')?.innerText || ''"))[:300].replace("\n", " | "), flush=True)
        await page.screenshot(path=os.path.join(SHOTS, "ui-08-login-qr.png"))
        print("shot ui-08-login-qr.png", flush=True)
        if errs:
            print("errors:", errs[:5], flush=True)

        # 关掉弹窗，确认取消接口被调用、CLI 进程被干掉
        await page.locator('button:has-text("取消")').first.click()
        await page.wait_for_timeout(2500)
        print("after cancel:", await page.evaluate("() => fetch('/api/login/qr/state').then(r=>r.json())"), flush=True)
        print("登录状态:", await page.evaluate("() => fetch('/api/login/status').then(r=>r.json()).then(j=>j.doc&&j.doc.result&&j.doc.result.logged_in)"), flush=True)
        print("侧栏仍显示登录按钮:", await page.locator('button:has-text("登录")').count(), flush=True)
        await browser.close()


asyncio.run(main())