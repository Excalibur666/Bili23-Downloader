# -*- coding: utf-8 -*-
"""验收设置页：真浏览器打开 → 设置里读引擎配置 → 改「单任务连接数」写回引擎 → 复原。"""
import asyncio
import os

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
PROXY = os.environ.get("B23_PROXY", "")

READ = "() => fetch('/api/config').then(r=>r.json()).then(j=>j.doc.result)"
SET = """(a) => fetch('/api/config',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({key:a.k,value:a.v})}).then(r=>r.json())"""


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await browser.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 900}, ignore_https_errors=True, locale="zh-CN")
        page = await ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)[:160]))

        for _ in range(3):
            try:
                await page.goto(BASE, wait_until="commit", timeout=25000)
                break
            except Exception as e:
                print("goto retry:", str(e)[:80], flush=True)
                await page.wait_for_timeout(2000)
        await page.wait_for_selector('button[data-nav="settings"]', timeout=45000)
        await page.wait_for_timeout(1200)
        await page.locator('button[data-nav="settings"]').first.click()
        print("clicked 设置", flush=True)

        await page.wait_for_selector('[data-setting="download.max_concurrent_tasks"]', timeout=30000)
        print("engine settings rendered", flush=True)

        cfg0 = await page.evaluate(READ)
        print("download before:", cfg0["download"]["connections_per_task"], cfg0["download"]["max_concurrent_tasks"], cfg0["extras"]["subtitles"], flush=True)

        await page.evaluate("() => document.getElementById('set-download')?.scrollIntoView({block:'start'})")
        await page.wait_for_timeout(800)
        await page.screenshot(path=os.path.join(SHOTS, "ui-13-settings.png"))
        print("shot ui-13-settings.png", flush=True)

        box = page.locator('[data-setting="download.connections_per_task"] input').first
        old = cfg0["download"]["connections_per_task"]
        await box.fill("6")
        await page.wait_for_timeout(400)
        await page.evaluate("() => document.activeElement && document.activeElement.blur()")
        await page.wait_for_timeout(6000)

        cfg1 = await page.evaluate(READ)
        print("connections after write:", cfg1["download"]["connections_per_task"], "(expected 6, was", old, ")", flush=True)
        await page.screenshot(path=os.path.join(SHOTS, "ui-14-settings-saved.png"))
        print("shot ui-14-settings-saved.png", flush=True)

        r = await page.evaluate(SET, {"k": "download.connections_per_task", "v": old})
        print("revert:", r.get("ok"), flush=True)
        await page.wait_for_timeout(2000)
        cfg2 = await page.evaluate(READ)
        print("connections after revert:", cfg2["download"]["connections_per_task"], flush=True)

        if errs:
            print("page errors:", errs[:5], flush=True)
        await browser.close()


asyncio.run(main())