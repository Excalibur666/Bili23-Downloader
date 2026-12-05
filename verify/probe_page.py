# -*- coding: utf-8 -*-
"""用真浏览器（Playwright/Chromium）走 Traefik 公网入口验收 Bili23 Web 面板。

第一阶段只做「打开页面 + 打印可交互元素」，用来确定后续点哪个。
"""
import asyncio
import json
import os
import sys

from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "https://b23.example.com/"
PROXY = os.environ.get("B23_PROXY", "")
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")


async def main():
    os.makedirs(SHOTS, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors"])
        ctx = await browser.new_context(
            proxy=({"server": PROXY} if PROXY else None),
            viewport={"width": 1440, "height": 900},
            ignore_https_errors=True,
            locale="zh-CN",
        )
        page = await ctx.new_page()
        page.on("console", lambda m: print("[console]", m.type, m.text[:200]))
        page.on("pageerror", lambda e: print("[pageerror]", str(e)[:300]))
        resp = await page.goto(URL, wait_until="domcontentloaded", timeout=60000)
        print("status", resp.status if resp else None, "url", page.url)
        await page.wait_for_timeout(4000)
        print("title", await page.title())
        info = await page.evaluate(
            """() => {
              const btns = [...document.querySelectorAll('button,[role=button],a')]
                .map(b => (b.innerText || b.getAttribute('aria-label') || b.getAttribute('title') || '').trim())
                .filter(Boolean);
              const inputs = [...document.querySelectorAll('input,textarea')]
                .map(i => i.getAttribute('placeholder') || i.getAttribute('aria-label') || i.type || '');
              return {
                buttons: [...new Set(btns)].slice(0, 40),
                inputs: [...new Set(inputs)].slice(0, 20),
                bodyLen: document.body.innerText.length,
                head: document.body.innerText.slice(0, 400),
              };
            }"""
        )
        print(json.dumps(info, ensure_ascii=False, indent=1)[:2500])
        await page.screenshot(path=os.path.join(SHOTS, "00-probe.png"), full_page=False)
        print("shot 00-probe.png")
        await browser.close()


asyncio.run(main())