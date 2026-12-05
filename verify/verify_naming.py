# -*- coding: utf-8 -*-
"""验收命名规则页：真浏览器打开 → 引擎命名设置读到真配置 → 改一个限定词写回引擎 → 复原。"""
import asyncio
import json
import os

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
PROXY = os.environ.get("B23_PROXY", "")

READ_CFG = "() => fetch('/api/config').then(r=>r.json()).then(j=>(j.doc&&j.doc.result)||null)"
SET_CFG = """(args) => fetch('/api/config', {method:'POST', headers:{'content-type':'application/json'},
             body: JSON.stringify({key: args.k, value: args.v})}).then(r=>r.json())"""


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
        await page.wait_for_selector('button[data-nav="naming"]', timeout=45000)
        await page.wait_for_timeout(1200)
        await page.locator('button[data-nav="naming"]').first.click()
        print("clicked 命名规则", flush=True)

        # 等「引擎命名设置」出现（说明 /api/config 读到了）
        got = False
        for _ in range(20):
            await page.wait_for_timeout(1000)
            txt = await page.evaluate("() => document.body.innerText")
            if "引擎命名设置" in txt and "时间变量时区" in txt:
                got = True
                break
        print("settings rendered:", got, flush=True)

        cfg0 = await page.evaluate(READ_CFG)
        print("naming before:", json.dumps((cfg0 or {}).get("naming"), ensure_ascii=False), flush=True)
        await page.screenshot(path=os.path.join(SHOTS, "ui-11-naming.png"))
        print("shot ui-11-naming.png", flush=True)

        old = ((cfg0 or {}).get("naming") or {}).get("qualifiers", {}).get("danmaku", "")
        test = "弹幕WEB测试"
        # 改「弹幕文件限定词」→ 失焦触发保存
        inputs = page.locator('div:has(> label:has-text("弹幕文件限定词")) input')
        try:
            target = inputs.first
            await target.fill(test, timeout=8000)
        except Exception:
            # 退路：按顺序取「引擎命名设置」块里的输入框（时区、弹幕、字幕、元数据）
            boxes = page.locator('div:has-text("引擎命名设置") input[type=text], div:has-text("引擎命名设置") input:not([type])')
            await boxes.nth(1).fill(test, timeout=8000)
        await page.locator("text=命名规则").first.click()  # 失焦
        # config set 走 CLI 进程，写盘 + 前端重新读取要几秒
        await page.wait_for_timeout(8000)

        cfg1 = await page.evaluate(READ_CFG)
        now = ((cfg1 or {}).get("naming") or {}).get("qualifiers", {}).get("danmaku", "")
        print("danmaku after write:", now, "expected:", test, flush=True)
        await page.screenshot(path=os.path.join(SHOTS, "ui-12-naming-saved.png"))
        print("shot ui-12-naming-saved.png", flush=True)

        # 复原
        r = await page.evaluate(SET_CFG, {"k": "naming.qualifiers.danmaku", "v": old})
        print("revert:", r.get("ok"), flush=True)
        await page.wait_for_timeout(2000)
        cfg2 = await page.evaluate(READ_CFG)
        print("danmaku after revert:", ((cfg2 or {}).get("naming") or {}).get("qualifiers", {}).get("danmaku", ""), flush=True)

        if errs:
            print("page errors:", errs[:5], flush=True)
        await browser.close()


asyncio.run(main())