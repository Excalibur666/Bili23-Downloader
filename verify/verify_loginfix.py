# -*- coding: utf-8 -*-
"""登录态、收藏入口、媒体库接管的验收（对应 2026-12-03 的三处反馈）。"""
import asyncio
import os
import time

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
URLCACHE = "%s?v=%d" % (BASE, int(time.time() * 1000))
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
PROXY = os.environ.get("B23_PROXY", "")


async def ready(page):
    for i in range(1, 26):
        await page.wait_for_timeout(1500)
        try:
            nav = await page.evaluate("() => !!document.querySelector('button[data-nav=parse]')")
        except Exception:
            nav = False
        if nav:
            return True
        if i % 3 == 0:
            try:
                await page.goto(URLCACHE, wait_until="commit", timeout=20000)
            except Exception:
                pass
    return False


async def main():
    ok = True

    def check(good, label, extra=""):
        nonlocal ok
        ok = ok and bool(good)
        print(("%s %s%s" % ("OK" if good else "FAIL", label, ("：" + extra) if extra else "")), flush=True)

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await browser.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 1000}, ignore_https_errors=True, locale="zh-CN")
        page = await ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)[:200]))

        await page.goto(URLCACHE, wait_until="commit", timeout=25000)
        if not await ready(page):
            print("FAIL 页面没渲染出来", flush=True)
            await browser.close()
            return 1

        # 1) 登录态：账号入口显示账号而不是「登录」
        for _ in range(10):
            txt = await page.evaluate("() => document.body.innerText")
            if "账号" in txt or "大会员" in txt:
                break
            await page.wait_for_timeout(1000)
        navtitle = await page.evaluate("() => document.querySelector('button[title*=\"账号\"],button[title*=\"未登录\"]')?.getAttribute('title') || ''")
        check("账号" in navtitle and "未登录" not in navtitle, "账号入口显示为已登录", navtitle)

        acct = page.locator('button[title*="账号"]').first
        if await acct.count():
            await acct.click()
            await page.wait_for_timeout(800)
            body = await page.evaluate("() => document.body.innerText")
            check("退出登录" in body and "请用哔哩哔哩手机客户端扫码" not in body, "点账号打开的是账号卡（不是扫码）")
            check("大会员" in body or "普通账号" in body, "账号卡带会员状态")
            check("引擎凭据库" in body or "账号设置" in body, "账号卡显示引擎里的昵称")
            await page.screenshot(path=os.path.join(SHOTS, "ui-40-account.png"))
            print("shot ui-40-account.png", flush=True)
            await page.keyboard.press("Escape")
        else:
            check(False, "找不到账号入口")

        # 2) 收藏：面板里有入口，点历史记录走真解析
        fav = page.locator('button[title="收藏"], button:has-text("收藏")').first
        await fav.click()
        await page.wait_for_timeout(800)
        body = await page.evaluate("() => document.body.innerText")
        check("稍后再看" in body and "历史记录" in body, "收藏面板列出入库的三个入口")
        await page.locator('button:has-text("历史记录")').last.click()
        loaded = False
        for _ in range(40):
            await page.wait_for_timeout(1500)
            t = await page.evaluate("() => document.body.innerText")
            if "History" in t or "历史记录" in t and ("项" in t or "条" in t):
                loaded = "项" in t or "条" in t
                if loaded:
                    break
        check(loaded, "历史记录解析出条目")
        await page.screenshot(path=os.path.join(SHOTS, "ui-41-favorites-history.png"))
        print("shot ui-41-favorites-history.png", flush=True)

        # 3) 媒体库：接管目录把已有文件扫描进来
        before = await page.evaluate("async () => (await (await fetch('/api/library?limit=100&items=0')).json()).items?.length || 0")
        await page.locator('button[data-nav="library"]').first.click()
        await page.wait_for_timeout(2500)
        adopt_btn = page.locator('button:has-text("接管目录")').first
        check(await adopt_btn.count() > 0, "媒体库有「接管目录」入口")
        await adopt_btn.click()
        await page.wait_for_timeout(2500)
        body = await page.evaluate("() => document.body.innerText")
        check("选择此文件夹" in body, "接管目录打开文件夹选择器")
        await page.screenshot(path=os.path.join(SHOTS, "ui-42-adopt-pick.png"))
        print("shot ui-42-adopt-pick.png", flush=True)
        await page.locator('button:has-text("选择此文件夹")').last.click()
        done = ""
        for _ in range(60):
            await page.wait_for_timeout(2000)
            done = await page.evaluate("() => document.body.innerText")
            if "已扫描" in done or "接管失败" in done:
                break
        line = next((x for x in done.splitlines() if "已扫描" in x or "接管失败" in x), "")
        check("已扫描" in line, "接管执行完成", line[:80])
        await page.wait_for_timeout(3000)
        after = await page.evaluate("async () => (await (await fetch('/api/library?limit=100&items=0')).json()).items?.length || 0")
        check(after >= before, "媒体库条目数没有倒退（%d → %d）" % (before, after))
        await page.screenshot(path=os.path.join(SHOTS, "ui-43-adopt-done.png"))
        print("shot ui-43-adopt-done.png", flush=True)

        if errs:
            print("页面报错:", errs[:3], flush=True)
            ok = False
        await browser.close()
    return 0 if ok else 1


if __name__ == "__main__":
    import sys

    sys.exit(asyncio.run(main()))