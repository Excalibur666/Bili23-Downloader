# -*- coding: utf-8 -*-
"""几何探针：设置行与滑杆的实际位置，确认数值为什么被裁掉。"""
import asyncio
import os
import time

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
URL = "%s?v=%d" % (BASE, int(time.time() * 1000))
PROXY = os.environ.get("B23_PROXY", "")


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await b.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 1000}, ignore_https_errors=True, locale="zh-CN")
        pg = await ctx.new_page()
        for i in range(1, 20):
            try:
                await pg.goto(URL, wait_until="commit", timeout=20000)
            except Exception:
                pass
            await pg.wait_for_timeout(2000)
            if await pg.evaluate("() => !!document.querySelector('button[data-nav=settings]')"):
                break
        scripts = await pg.evaluate("() => [...document.scripts].map(s => s.src.split('/').pop())")
        print("script:", scripts)
        await pg.locator('button[data-nav="settings"]').first.click()
        await pg.wait_for_timeout(1500)
        await pg.evaluate("() => document.getElementById('set-download')?.scrollIntoView({block:'start'})")
        await pg.wait_for_timeout(800)
        info = await pg.evaluate(
            """() => {
              const row = document.querySelector('[data-setting="download.max_concurrent_tasks"]');
              if (!row) return { err: 'no row' };
              const r = row.getBoundingClientRect();
              const ctl = row.lastElementChild?.getBoundingClientRect();
              const s = row.querySelector('[role="slider"], input[type=range]');
              const sr = s?.getBoundingClientRect();
              const card = row.closest('section')?.querySelector('div')?.getBoundingClientRect();
              return { win: innerWidth, row: [r.left, r.right, r.width], ctl: ctl && [ctl.left, ctl.right, ctl.width],
                       slider: sr && [sr.left, sr.right, sr.width], card: card && [card.left, card.right, card.width],
                       scrollW: document.documentElement.scrollWidth };
            }"""
        )
        print(info)
        await b.close()


asyncio.run(main())