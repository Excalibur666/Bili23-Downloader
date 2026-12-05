# -*- coding: utf-8 -*-
"""验收收藏页：
1) 导航「收藏」进页面（不是弹窗），二级菜单五项齐全；
2) 收藏夹卡片能打开、解析出条目；
3) 订阅合集卡片：type=21 合集（lists/{id}?type=season）与 type=11 列表（list/ml{id}）都能打开；
4) 追番追剧有内容；合集封面取到真图。
"""
import asyncio
import os

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
PROXY = os.environ.get("B23_PROXY", "")

fails = []


def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg, flush=True)
    if not cond:
        fails.append(msg)


async def body_of(page):
    return await page.evaluate("() => document.body.innerText")


async def goto_fav(page):
    await page.locator('button[data-nav="favorites"]').first.click()
    await page.wait_for_timeout(1800)


async def wait_parse(page, seconds=25):
    """等解析页出现条目（已选 N 项）或明确报错"""
    body = ""
    for _ in range(seconds):
        await page.wait_for_timeout(1200)
        body = await body_of(page)
        if "已选" in body or "解析失败" in body:
            break
    return body


async def click_card(page, needle: str):
    """点内容区里文字含 needle 的第一张卡片，返回它的标题与副标题"""
    return await page.evaluate(
        """(needle) => {
            const b = [...document.querySelectorAll('main button')].find(x => new RegExp(needle).test(x.innerText));
            if (!b) return null;
            const lines = b.innerText.split('\\n').filter(Boolean);
            const title = lines[lines.length - 2] || lines[0];
            b.click();
            return { title, lines };
        }""",
        needle,
    )


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--ignore-certificate-errors", "--disable-quic", "--disable-http2"])
        ctx = await browser.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 1000}, ignore_https_errors=True, locale="zh-CN")
        page = await ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)[:200]))

        await page.goto(BASE, wait_until="commit", timeout=40000)
        await page.wait_for_selector('button[data-nav="favorites"]', timeout=60000)
        await page.wait_for_timeout(1500)

        await goto_fav(page)
        t = await body_of(page)
        check(await page.locator('[role="dialog"]').count() == 0, "点收藏后没有弹窗浮层")
        for label in ("收藏夹", "订阅合集", "追番追剧", "稍后再看", "历史记录"):
            check(label in t, f"二级菜单有「{label}」")

        # ---- 收藏夹：卡片 + 打开
        cards = page.locator("main button:has-text('个视频')")
        for _ in range(25):
            await page.wait_for_timeout(800)
            if await cards.count():
                break
        n = await cards.count()
        check(n > 0, f"收藏夹有卡片（{n} 张）")
        await page.screenshot(path=os.path.join(SHOTS, "fav-10-folders.png"))
        cover = None
        for _ in range(30):
            cover = await page.evaluate(
                """() => {
                    const img = document.querySelector('main button img');
                    return img ? { w: img.naturalWidth, src: (img.getAttribute('src') || '').slice(0, 50) } : null;
                }"""
            )
            if cover and cover["w"] > 0:
                break
            await page.wait_for_timeout(1000)
        check(bool(cover and cover["w"] > 0), f"收藏夹缩略图取到真图 {cover}")

        hit = await click_card(page, "个视频")
        body = await wait_parse(page)
        check(hit is not None and "已选" in body, f"收藏夹卡片能打开（{hit and hit['title']}）")
        check("解析失败" not in body, "收藏夹卡片没有解析失败")
        await page.screenshot(path=os.path.join(SHOTS, "fav-11-folder-parse.png"))

        # ---- 订阅合集
        await goto_fav(page)
        await page.locator("nav button:has-text('订阅合集')").first.click()
        for _ in range(25):
            await page.wait_for_timeout(800)
            if await page.locator("main button:has-text('个视频')").count():
                break
        n = await page.locator("main button:has-text('个视频')").count()
        check(n > 100, f"订阅合集卡片有 {n} 张（翻页取全）")
        img_ok = None
        for _ in range(40):
            img_ok = await page.evaluate(
                """() => {
                    const b = [...document.querySelectorAll('main button')].find(x => /个视频/.test(x.innerText));
                    const img = b && b.querySelector('img');
                    return img ? { w: img.naturalWidth, src: (img.getAttribute('src') || '').slice(0, 50) } : null;
                }"""
            )
            if img_ok and img_ok["w"] > 0:
                break
            await page.wait_for_timeout(1000)
        check(bool(img_ok and img_ok["w"] > 0), f"合集封面取到真图 {img_ok}")
        await page.screenshot(path=os.path.join(SHOTS, "fav-12-collected.png"))

        # type=21 合集
        hit = await click_card(page, "个视频 · 合集")
        body = await wait_parse(page)
        check(hit is not None and "已选" in body, f"合集（type=21）能打开（{hit and hit['title']}）")
        check(hit is not None and hit["title"] in body, "合集标题在解析页对上")
        check("解析失败" not in body, "合集没有解析失败")
        await page.screenshot(path=os.path.join(SHOTS, "fav-13-ugc-parse.png"))

        # type=11 列表
        await goto_fav(page)
        await page.locator("nav button:has-text('订阅合集')").first.click()
        await page.wait_for_timeout(1200)
        hit = await click_card(page, "个视频 · 列表")
        if hit:
            body = await wait_parse(page)
            check("已选" in body and "解析失败" not in body, f"列表（type=11）能打开（{hit['title']}）")
            await page.screenshot(path=os.path.join(SHOTS, "fav-14-ml-parse.png"))
        else:
            print("跳过：账号里没有 type=11 的列表", flush=True)

        # ---- 追番追剧
        await goto_fav(page)
        await page.locator("nav button:has-text('追番追剧')").first.click()
        body = ""
        for _ in range(20):
            await page.wait_for_timeout(1000)
            body = await body_of(page)
            if "还没有追番" in body or "已追" in body or "更新至" in body or "全" in body:
                break
        check("还没有追番" not in body and "个视频" in body or "更新" in body, "追番追剧有内容")
        await page.screenshot(path=os.path.join(SHOTS, "fav-15-follows.png"))

        # ---- 稍后再看 / 历史记录：进页面就出清单，不需要再点一次
        for label, shot in (("稍后再看", "fav-16-later.png"), ("历史记录", "fav-17-history.png")):
            await goto_fav(page)
            await page.locator(f"nav button:has-text('{label}')").first.click()
            cards = page.locator("main button:has-text(':' )")
            body = ""
            for _ in range(35):
                await page.wait_for_timeout(1200)
                body = await body_of(page)
                if "读取失败" in body or "正在读取" not in body and "还没有" not in body:
                    break
            n = await page.locator("main button").count()
            check("读取失败" not in body, f"{label}没有读取失败")
            check(n >= 5, f"{label}直接列出条目（{n} 张卡片）")
            await page.screenshot(path=os.path.join(SHOTS, shot))

        if errs:
            print("page errors:", errs[:5], flush=True)
            fails.append("页面报错")
        await browser.close()

    print("RESULT", "PASS" if not fails else f"FAIL {fails}", flush=True)
    raise SystemExit(0 if not fails else 1)


asyncio.run(main())