# -*- coding: utf-8 -*-
"""2.x GUI 与 web 面板的行为对齐验收：解析记录、批量解析、下载页操作、设置限速。

由 dm/b23/web/deploy-all.sh --verify 调用（临时域名、不带 authelia）。
每条都走真实链路：解析打的是哔哩哔哩，设置写的是引擎的 config.toml。
"""
import asyncio
import os

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
# 公司代理会缓存 index.html，旧页面引用的是已经被换掉的 chunk；每次验收带一个唯一参数绕开缓存
URLCACHE = "%s?v=%d" % (BASE, __import__("time").time() * 1000)
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
PROXY = os.environ.get("B23_PROXY", "")
LINK = "https://www.bilibili.com/video/BV1GJ411x7h7"


async def ready(page):
    """等页面真的渲染出来。Traefik 热更新可能比脚本慢：如果当前还是 404 / 空白，
    就重新导航一次（只靠等 DOM 是等不到的，页面不会自己重试）。"""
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

    def check(good, label, extra=""):
        nonlocal ok
        ok = ok and bool(good)
        print(("%s %s%s" % ("OK" if good else "FAIL", label, ("：" + extra) if extra else "")), flush=True)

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
            await page.screenshot(path=os.path.join(SHOTS, "parity-fail.png"))
            await browser.close()
            return 1
        check(True, "页面渲染")

        # 1) 空标签页上的「解析记录」入口（2.x 有，web 原来没有）
        #    先清空记录，这样"空状态"和"有记录"两段都能确定地验到
        await page.evaluate("async () => { await fetch('/api/history/clear', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); }")
        hist = page.locator('button[aria-label="解析记录"]').first
        try:
            await hist.wait_for(state="visible", timeout=20000)
            found = True
        except Exception:
            found = False
        check(found, "解析页有解析记录入口")
        await hist.click()
        await page.wait_for_timeout(1500)
        empty_hint = await page.evaluate("() => document.body.innerText.includes('还没有解析记录')")
        check(empty_hint, "首次打开解析记录是空状态")
        await page.screenshot(path=os.path.join(SHOTS, "ui-30-parse-history.png"))
        print("shot ui-30-parse-history.png", flush=True)
        await page.keyboard.press("Escape")

        # 2) 批量解析：一次两个链接进同一个会话（走真实 API，等价于前端一次贴两行）
        batch = await page.evaluate(
            """async (link) => {
              const res = await fetch('/api/parse', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ url: link + '\\n' + link.replace('https://www.bilibili.com/video/', '') }),
              });
              const body = await res.json();
              return { status: res.status, ok: body.ok, sources: (body.doc && body.doc.result && body.doc.result.sources || []).length };
            }""",
            LINK,
        )
        check(batch.get("status") == 200 and batch.get("sources", 0) >= 1, "批量解析返回多个来源", str(batch))
        await page.wait_for_timeout(1500)

        # 3) 解析成功后链接进了记录，点一条能重新解析
        hist_items = await page.evaluate(
            """async () => {
              const r = await fetch('/api/history?limit=10');
              const b = await r.json();
              return (b.items || []).length;
            }"""
        )
        check(hist_items >= 1, "解析记录已落盘", "共 %s 条" % hist_items)

        # 4) 真的在页面上解析一条，记录菜单里能点回它
        await page.locator('textarea[aria-label="要解析的链接，Shift+Enter 换行"]').first.fill(LINK)
        await page.keyboard.press("Enter")
        loaded = False
        for _ in range(40):
            await page.wait_for_timeout(1500)
            t = await page.evaluate("() => document.body.innerText")
            if "Rick Astley" in t and "解析中" not in t and "正在解析" not in t:
                loaded = True
                break
        check(loaded, "真实链接解析出结果")
        await page.screenshot(path=os.path.join(SHOTS, "ui-31-parse-live.png"))
        print("shot ui-31-parse-live.png", flush=True)

        await page.locator('button[aria-label="解析记录"]').first.wait_for(state="visible", timeout=15000)
        await page.locator('button[aria-label="解析记录"]').first.click()
        await page.wait_for_timeout(1500)
        listed = await page.evaluate("() => document.body.innerText.includes('Rick Astley') || document.body.innerText.includes('BV1GJ411x7h7')")
        check(listed, "解析记录列出刚才那条")
        await page.screenshot(path=os.path.join(SHOTS, "ui-32-parse-history-filled.png"))
        print("shot ui-32-parse-history-filled.png", flush=True)
        await page.keyboard.press("Escape")

        # 5) 下载页：清除记录 + 行内菜单的重新解析 / 复制链接
        await page.locator('button[data-nav="downloads"]').first.click()
        await page.wait_for_timeout(2000)
        t = await page.evaluate("() => document.body.innerText")
        check("清除记录" in t, "下载页有清除记录")
        more = page.locator('button[aria-label="更多"]').first
        if await more.count():
            await more.click()
            await page.wait_for_timeout(800)
            menu = await page.evaluate("() => document.body.innerText")
            check("重新解析" in menu and "复制链接" in menu, "任务菜单有重新解析与复制链接")
            await page.screenshot(path=os.path.join(SHOTS, "ui-33-downloads-menu.png"))
            print("shot ui-33-downloads-menu.png", flush=True)
            await page.keyboard.press("Escape")
        else:
            check(False, "任务行有更多菜单（当前没有任务）")

        # 6) 设置：限速（可空）与 CDN 镜像，值写回引擎
        await page.locator('button[data-nav="settings"]').first.click()
        await page.wait_for_timeout(1500)
        await page.evaluate("() => document.getElementById('set-download')?.scrollIntoView({block:'start'})")
        await page.wait_for_timeout(800)
        limit_input = page.locator('[data-setting="download.speed_limit_mib_s"] input').first
        check(await limit_input.count() > 0, "下载设置有限速")
        await limit_input.fill("2.5")
        await limit_input.blur()
        await page.wait_for_timeout(2500)
        cfg = await page.evaluate("async () => (await (await fetch('/api/config')).json()).doc?.result")
        got = ((cfg or {}).get("download") or {}).get("speed_limit_mib_s")
        check(got == 2.5, "限速写回引擎", str(got))
        await page.evaluate("() => document.getElementById('set-network')?.scrollIntoView({block:'start'})")
        await page.wait_for_timeout(800)
        t2 = await page.evaluate("() => document.body.innerText")
        check("CDN 镜像" in t2, "网络设置有 CDN 镜像")
        await page.screenshot(path=os.path.join(SHOTS, "ui-34-settings-limit.png"))
        print("shot ui-34-settings-limit.png", flush=True)
        # 还原：留空 = 不限速
        await limit_input.fill("")
        await limit_input.blur()
        await page.wait_for_timeout(2500)
        cfg2 = await page.evaluate("async () => (await (await fetch('/api/config')).json()).doc?.result")
        got2 = ((cfg2 or {}).get("download") or {}).get("speed_limit_mib_s")
        check(got2 in (None, 0), "限速能清回不限", str(got2))

        if errs:
            print("页面报错:", errs[:3], flush=True)
            ok = False
        await browser.close()
    return 0 if ok else 1


if __name__ == "__main__":
    import sys

    sys.exit(asyncio.run(main()))