# -*- coding: utf-8 -*-
"""一次验收三件事：全局搜索接真、下载页走 SSE、命名页模板编辑器只读。"""
import asyncio
import os
import time

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
PROXY = os.environ.get("B23_PROXY", "")
SEARCH = 'input[placeholder*="搜索功能"]'


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await browser.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 900}, ignore_https_errors=True, locale="zh-CN")
        page = await ctx.new_page()

        events_req = []
        tasks_req = []
        page.on("request", lambda r: events_req.append(r.url) if "/api/events" in r.url else None)
        page.on("request", lambda r: tasks_req.append((time.time(), r.url)) if "/api/tasks" in r.url else None)

        for _ in range(3):
            try:
                await page.goto(BASE, wait_until="commit", timeout=25000)
                break
            except Exception as e:
                print("goto retry:", str(e)[:80], flush=True)
                await page.wait_for_timeout(2000)
        # 等应用真正渲染出来（大 bundle 经代理可能先给骨架，不能只看选择器）
        for _ in range(20):
            await page.wait_for_timeout(1500)
            try:
                n = await page.evaluate("() => document.body.innerText.length")
            except Exception:
                n = 0
            has_nav = await page.evaluate("() => !!document.querySelector('button[data-nav=parse]')")
            if n > 200 and has_nav:
                break
        await page.wait_for_timeout(3000)

        # ---------- 1. 全局搜索：媒体库（真作品） ----------
        box = page.locator(SEARCH)
        await box.click()
        await box.fill("")
        await box.press_sequentially("Never Gonna", delay=30)
        await page.wait_for_timeout(2500)
        txt = await page.evaluate("() => document.body.innerText")
        print("search(library) 有 'Never Gonna':", "Never Gonna" in txt, "| 出现 媒体库 分组:", "媒体库" in txt, flush=True)
        print("搜索结果片段:", txt[:400].replace("\n", " | "), flush=True)
        await page.screenshot(path=os.path.join(SHOTS, "ui-17-search-library.png"))
        print("shot ui-17-search-library.png", flush=True)

        # ---------- 2. 全局搜索：收藏（live 只给真入口） ----------
        await box.fill("")
        await box.press_sequentially("历史记录", delay=30)
        await page.wait_for_timeout(2000)
        t2 = await page.evaluate("() => document.body.innerText")
        print("search(fav) 含 稍后再看:", "稍后再看" in t2, "| 含 历史记录:", "历史记录" in t2, flush=True)

        # ---------- 3. SSE：/api/events 是否连上 ----------
        print("SSE 连接请求数:", len(events_req), events_req[:2], flush=True)

        # 触发一个真实下载，看是否很快（而不是 20 秒后）刷新 /api/tasks
        await page.keyboard.press("Escape")
        await page.wait_for_timeout(500)
        t0 = time.time()
        before = len(tasks_req)
        await page.evaluate(
            """() => fetch('/api/download', {method:'POST', headers:{'content-type':'application/json'},
                body: JSON.stringify({url:'https://www.bilibili.com/video/BV1GJ411x7h7'})}).then(r=>r.status)"""
        )
        await page.wait_for_timeout(6000)
        after = tasks_req[before:]
        lag = (after[0][0] - t0) if after else None
        print(f"提交下载后首个 /api/tasks 刷新延迟: {lag}s (0=没有)", flush=True)

        # ---------- 4. 命名页只读 ----------
        await page.locator('button[data-nav="naming"]').first.click()
        await page.wait_for_timeout(3000)
        t3 = await page.evaluate("() => document.body.innerText")
        inert = await page.evaluate("() => document.querySelectorAll('[inert]').length")
        newbtn = await page.evaluate("() => [...document.querySelectorAll('button')].filter(b=>b.innerText.includes('新建规则')).length")
        print("只读预览提示:", "只读预览" in t3, "| inert 容器:", inert, "| 新建规则按钮:", newbtn, flush=True)
        await page.screenshot(path=os.path.join(SHOTS, "ui-18-naming-readonly.png"))
        print("shot ui-18-naming-readonly.png", flush=True)

        await browser.close()


asyncio.run(main())