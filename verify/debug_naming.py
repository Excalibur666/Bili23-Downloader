# -*- coding: utf-8 -*-
"""调试：命名页改限定词时，前端到底发了什么、后端回什么。"""
import asyncio
import os

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
PROXY = os.environ.get("B23_PROXY", "")


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await browser.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 900}, ignore_https_errors=True)
        page = await ctx.new_page()

        async def on_req(req):
            if "/api/config" in req.url:
                print("REQ", req.method, req.url[-40:], (req.post_data or "")[:200], flush=True)

        async def on_resp(resp):
            if "/api/config" in resp.url:
                try:
                    body = await resp.text()
                except Exception:
                    body = "<no body>"
                print("RESP", resp.status, resp.url[-40:], body[:220], flush=True)

        page.on("request", lambda r: asyncio.create_task(on_req(r)))
        page.on("response", lambda r: asyncio.create_task(on_resp(r)))

        await page.goto(BASE, wait_until="commit", timeout=30000)
        await page.wait_for_selector('button[data-nav="naming"]', timeout=45000)
        await page.wait_for_timeout(1000)
        await page.locator('button[data-nav="naming"]').first.click()
        await page.wait_for_timeout(6000)

        box = page.locator('div:has(> label:has-text("弹幕文件限定词")) input').first
        print("matched inputs:", await page.locator('div:has(> label:has-text("弹幕文件限定词")) input').count(), flush=True)
        await box.fill("弹幕ZZZ")
        await page.wait_for_timeout(500)
        print("dom value:", await box.input_value(), flush=True)
        await page.locator("text=命名规则").first.click()
        await page.wait_for_timeout(9000)

        state = await page.evaluate("() => fetch('/api/config').then(r=>r.json()).then(j=>j.doc.result.naming)")
        print("server naming after:", state, flush=True)

        # 复原
        await page.evaluate("""(v) => fetch('/api/config',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({key:'naming.qualifiers.danmaku',value:v})})""", "弹幕")
        await page.wait_for_timeout(1500)
        await browser.close()


asyncio.run(main())