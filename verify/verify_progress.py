# -*- coding: utf-8 -*-
"""补一个「下载中」的进度截图：用同一个 /api/download 建任务（--on-exists keep_both），
然后进下载页抓进行中的状态。"""
import asyncio
import os

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
PROXY = os.environ.get("B23_PROXY", "")


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await browser.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 900}, ignore_https_errors=True, locale="zh-CN")
        page = await ctx.new_page()
        await page.goto(BASE, wait_until="commit", timeout=30000)
        await page.wait_for_timeout(5000)
        status = await page.evaluate(
            """() => fetch('/api/download', {method:'POST', headers:{'content-type':'application/json'},
                body: JSON.stringify({url:'https://www.bilibili.com/video/BV1GJ411x7h7', args:['--on-exists','keep_both']})})
                .then(r => r.status + ' ' + r.text())"""
        )
        print("submit:", str(status)[:120], flush=True)
        await page.wait_for_timeout(1500)
        await page.locator('button[data-nav="downloads"]').first.click()
        await page.wait_for_timeout(1200)
        captured = 0
        for i in range(25):
            await page.wait_for_timeout(1500)
            txt = await page.evaluate("() => document.body.innerText")
            stage = [w for w in ("下载中", "合并中", "已下载", "进行中", "%") if w in txt]
            print(f"t{i}:", stage, txt[:160].replace("\n", " | "), flush=True)
            if any(s in txt for s in ("下载中", "合并中", "%")):
                if captured < 2:
                    name = "05-downloads-progress.png" if captured == 0 else "05b-downloads-merge.png"
                    await page.screenshot(path=os.path.join(SHOTS, name))
                    print("shot", name, flush=True)
                    captured += 1
            if "已下载" in txt and captured:
                break
        await page.screenshot(path=os.path.join(SHOTS, "06-downloads-after.png"))
        print("final:", (await page.evaluate("() => document.body.innerText"))[:300].replace("\n", " | "), flush=True)
        await browser.close()


asyncio.run(main())