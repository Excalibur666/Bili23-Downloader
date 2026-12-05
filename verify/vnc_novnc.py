# -*- coding: utf-8 -*-
"""用 noVNC 的网页端连上 VNC，截图并点击左侧导航，抓 2.x GUI 每个页面。"""
import asyncio
import os

from playwright.async_api import async_playwright

URL = "https://b23.example.com/vnc.html?autoconnect=1&resize=scale&reconnect=1&show_dot=1"
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
PROXY = os.environ.get("B23_PROXY", "")


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await browser.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1500, "height": 940}, ignore_https_errors=True, locale="zh-CN")
        page = await ctx.new_page()
        logs = []
        page.on("console", lambda m: logs.append(f"{m.type}: {m.text[:120]}") if m.type in ("error", "warning") else None)

        await page.goto(URL, wait_until="commit", timeout=30000)
        await page.wait_for_timeout(12000)

        state = await page.evaluate(
            """() => {
              const c = document.querySelector('canvas');
              const st = document.getElementById('noVNC_status');
              return { canvas: !!c, w: c && c.width, h: c && c.height, status: st && st.textContent };
            }"""
        )
        print("noVNC:", state, flush=True)
        await page.screenshot(path=os.path.join(SHOTS, "ui-23-vnc-novnc.png"))
        print("shot ui-23-vnc-novnc.png", flush=True)
        if logs:
            print("console:", logs[:4], flush=True)
        await browser.close()


asyncio.run(main())