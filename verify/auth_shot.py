# -*- coding: utf-8 -*-
"""截 authelia 拦截页：正式域名匿名访问应当被 forward-auth 挡到登录页。"""
import asyncio
import os

from playwright.async_api import async_playwright

URL = "https://b23.example.com/"
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
PROXY = os.environ.get("B23_PROXY", "")


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await browser.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 900}, ignore_https_errors=True, locale="zh-CN")
        page = await ctx.new_page()
        resp = await page.goto(URL, wait_until="commit", timeout=40000)
        await page.wait_for_timeout(6000)
        print("final url:", page.url, flush=True)
        print("title:", await page.title(), flush=True)
        txt = await page.evaluate("() => document.body.innerText")
        print("body:", txt[:300].replace("\n", " | "), flush=True)
        await page.screenshot(path=os.path.join(SHOTS, "ui-07-auth-required.png"))
        print("shot ui-07-auth-required.png", flush=True)
        await browser.close()


asyncio.run(main())