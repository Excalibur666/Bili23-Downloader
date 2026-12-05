# -*- coding: utf-8 -*-
"""部署后的冒烟验收：页面能开、关于页读到引擎版本、检查更新能跑、日志能看。

由 dm/b23/web/deploy-all.sh --verify 调用（临时域名、不带 authelia）。
"""
import asyncio
import os

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
# 公司代理会缓存 index.html，旧页面引用的是已经被换掉的 chunk；每次验收带一个唯一参数绕开缓存
URLCACHE = "%s?v=%d" % (BASE, __import__("time").time() * 1000)
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
PROXY = os.environ.get("B23_PROXY", "")


async def ready(page):
    """Traefik 热更新可能比脚本慢：页面还是 404 / 空白时重新导航一次，别只等 DOM。"""
    for i in range(1, 26):
        await page.wait_for_timeout(1500)
        try:
            n = await page.evaluate("() => document.body.innerText.length")
            nav = await page.evaluate("() => !!document.querySelector('button[data-nav=parse]')")
        except Exception:
            n, nav = 0, False
        if n > 20 and nav:
            return True
        if i % 3 == 0:
            try:
                await page.goto(URLCACHE, wait_until="commit", timeout=20000)
            except Exception:
                pass
    return False


async def main():
    ok = True
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await browser.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 900}, ignore_https_errors=True, locale="zh-CN")
        page = await ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)[:200]))

        for _ in range(3):
            try:
                await page.goto(URLCACHE, wait_until="commit", timeout=25000)
                break
            except Exception as e:
                print("goto retry:", str(e)[:80], flush=True)
                await page.wait_for_timeout(2000)

        if not await ready(page):
            print("FAIL 页面没渲染出来", flush=True)
            await page.screenshot(path=os.path.join(SHOTS, "smoke-fail.png"))
            await browser.close()
            return 1
        print("OK 页面渲染", flush=True)

        # 设置 → 关于
        await page.wait_for_selector('button[data-nav="settings"]', timeout=30000)
        await page.locator('button[data-nav="settings"]').first.click()
        await page.wait_for_timeout(2000)
        await page.wait_for_selector('[data-setting="postprocess.ffmpeg_source"]', timeout=30000)
        text = await page.evaluate("() => document.body.innerText")
        if "引擎版本" not in text:
            print("FAIL 关于页没显示引擎版本", flush=True)
            ok = False
        else:
            print("OK 关于页显示引擎版本", flush=True)

        # 滚到「关于」并截图
        await page.evaluate("() => document.getElementById('set-about')?.scrollIntoView({block:'center'})")
        await page.wait_for_timeout(800)
        await page.screenshot(path=os.path.join(SHOTS, "ui-19-about.png"))
        print("shot ui-19-about.png", flush=True)

        # 检查更新（要联网，最多等 40 秒）
        btn = page.locator('button:has-text("检查更新")').first
        if await btn.count():
            await btn.click()
            got = ""
            for _ in range(20):
                await page.wait_for_timeout(2000)
                got = await page.evaluate("() => document.body.innerText")
                if "已是最新" in got or "发现新版本" in got or "检查失败" in got:
                    break
            hit = any(k in got for k in ("已是最新", "发现新版本", "检查失败"))
            line = next((l for l in got.splitlines() if ("已是最新" in l or "发现新版本" in l or "检查失败" in l)), "")
            print(("OK" if hit else "FAIL") + " 检查更新返回:" + line[:120], flush=True)
            ok = ok and hit
            await page.screenshot(path=os.path.join(SHOTS, "ui-21-update.png"))
            print("shot ui-21-update.png", flush=True)
        else:
            print("FAIL 没找到检查更新按钮", flush=True)
            ok = False

        # 高级 → 诊断 + 日志
        await page.evaluate("() => document.getElementById('set-advanced')?.scrollIntoView({block:'start'})")
        await page.wait_for_timeout(1200)
        text2 = await page.evaluate("() => document.body.innerText")
        has_logs = "日志文件" in text2
        print(("OK" if has_logs else "FAIL") + " 日志区存在", flush=True)
        ok = ok and has_logs

        view = page.locator('button:has-text("查看")').first
        if await view.count():
            await view.click()
            await page.wait_for_timeout(3000)
            tail = await page.evaluate("() => document.body.innerText")
            good = "尾部 200 行" in tail
            print(("OK" if good else "FAIL") + " 日志尾部打开", flush=True)
            ok = ok and good
        else:
            print("WARN 没有日志文件可看（可能是首次启动）", flush=True)

        run = page.locator('button:has-text("运行诊断")').first
        if await run.count():
            await run.click()
            await page.wait_for_timeout(12000)
            t3 = await page.evaluate("() => document.body.innerText")
            good = "共" in t3 and "项检查" in t3
            print(("OK" if good else "FAIL") + " doctor 返回检查项", flush=True)
            ok = ok and good

        await page.screenshot(path=os.path.join(SHOTS, "ui-20-logs.png"))
        print("shot ui-20-logs.png", flush=True)

        if errs:
            print("页面报错:", errs[:3], flush=True)
            ok = False
        await browser.close()
    return 0 if ok else 1


import sys

sys.exit(asyncio.run(main()))