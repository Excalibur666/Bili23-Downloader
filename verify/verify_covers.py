# -*- coding: utf-8 -*-
"""收藏夹清单与封面显示验收（2026-12-03 第四处反馈）。"""
import asyncio
import json
import os
import time

from playwright.async_api import async_playwright

BASE = os.environ.get("B23_URL", "https://b23.example.com/")
URLCACHE = "%s?v=%d" % (BASE, int(time.time() * 1000))
SHOTS = os.path.join(os.path.dirname(__file__), "..", "verify", "shots")
PROXY = os.environ.get("B23_PROXY", "")
LINK = "https://www.bilibili.com/video/BV1GJ411x7h7"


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

        # 1) 收藏夹清单接口（用引擎存的 Cookie 调官方 Web 接口）
        fav = await page.evaluate("async () => await (await fetch('/api/favorites')).json()")
        folders = fav.get("folders") or []
        names = [f.get("name") for f in folders]
        check(bool(fav.get("ok")) and len(names) > 0, "收藏夹清单能列出来", "%d 个：%s" % (len(names), "、".join(names[:4])))
        created = [f for f in folders if f.get("kind") == "created"]
        collected = [f for f in folders if f.get("kind") == "collected"]
        check(len(created) > 0 and len(collected) > 0, "收藏夹与订阅合集分开", "我创建的 %d / 订阅的 %d" % (len(created), len(collected)))

        fol = await page.evaluate("async () => await (await fetch('/api/follows')).json()")
        check((fol.get("ok") and len(fol.get("items") or []) > 0) or fol.get("code") == 0, "追番追剧接口可用", "code=%s items=%d %s" % (fol.get("code"), len(fol.get("items") or []), (fol.get("error") or "")[:40]))

        # 2) 封面代理：解析结果里的封面地址，经 /api/cover 取回真图
        parsed = await page.evaluate(
            """async (link) => {
              const r = await fetch('/api/parse', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({url: link})});
              const b = await r.json();
              const items = (b.doc && b.doc.result && b.doc.result.items) || [];
              const it = items.find((x) => x.item && x.item.cover);
              return it ? { cover: it.item.cover, bvid: it.item.bvid } : null;
            }""",
            LINK,
        )
        check(bool(parsed and parsed.get("cover")), "解析结果带封面地址")
        if parsed and parsed.get("cover"):
            got = await page.evaluate(
                """async (u) => {
                  const r = await fetch('/api/cover?u=' + encodeURIComponent(u));
                  return { status: r.status, type: r.headers.get('content-type'), size: (await r.blob()).size };
                }""",
                parsed["cover"],
            )
            check(got.get("status") == 200 and "image" in (got.get("type") or ""), "封面代理返回真图", "%s bytes" % got.get("size"))

        # 3) 来源键反查封面（媒体库走这条）
        bykey = await page.evaluate(
            """async () => {
              const r = await fetch('/api/cover/item?key=' + encodeURIComponent('bili:ugc:80433022:137649199'));
              return { status: r.status, type: r.headers.get('content-type') };
            }"""
        )
        check(bykey.get("status") == 200 and "image" in (bykey.get("type") or ""), "按来源键反查封面可用")

        # 3.5) 订阅合集（别人的收藏夹）点开也能解析出条目 —— 原来用错 mid 会得到空列表
        if collected:
            target = collected[0].get("name")
            await page.locator('button[title="收藏"], button:has-text("收藏")').first.click()
            for _ in range(20):
                await page.wait_for_timeout(1000)
                t = await page.evaluate("() => document.body.innerText")
                if target in t and "正在读取收藏" not in t:
                    break
            if await page.locator('button:has-text("%s")' % target).count():
                await page.locator('button:has-text("%s")' % target).first.click()
                got_items = False
                for _ in range(30):
                    await page.wait_for_timeout(1500)
                    t = await page.evaluate("() => document.body.innerText")
                    if "解析中" not in t and ("项" in t or "加载" in t):
                        got_items = True
                        break
                check(got_items, "订阅合集点开后解析出内容", str(target)[:20])
                await page.screenshot(path=os.path.join(SHOTS, "ui-48-collected-parse.png"))
                print("shot ui-48-collected-parse.png", flush=True)

        # 4) 页面上真的显示出图片
        # 前面可能已经开了标签，这里用标题栏的搜索框（粘贴链接回车即解析）而不是空标签的输入框
        box = page.locator('input[placeholder*="粘贴链接"]').first
        await box.click()
        await box.fill(LINK)
        await page.keyboard.press("Enter")
        shown = False
        for _ in range(40):
            await page.wait_for_timeout(1500)
            shown = await page.evaluate(
                """() => [...document.querySelectorAll('img')].some((i) => i.naturalWidth > 50 && i.src.includes('/api/cover'))"""
            )
            if shown:
                break
        check(shown, "解析页卡片上出现真实封面")
        await page.screenshot(path=os.path.join(SHOTS, "ui-44-parse-covers.png"))
        print("shot ui-44-parse-covers.png", flush=True)

        await page.locator('button[data-nav="library"]').first.click()
        await page.wait_for_timeout(4000)
        lib_imgs = await page.evaluate("() => [...document.querySelectorAll('img')].filter((i) => i.naturalWidth > 50 && i.src.includes('/api/cover')).length")
        check(lib_imgs > 0, "媒体库海报墙上出现真实封面", "%d 张" % lib_imgs)
        await page.screenshot(path=os.path.join(SHOTS, "ui-45-library-covers.png"))
        print("shot ui-45-library-covers.png", flush=True)

        # 5) 收藏面板列出收藏夹名字
        await page.locator('button[title="收藏"], button:has-text("收藏")').first.click()
        body = ""
        for _ in range(40):
            await page.wait_for_timeout(1000)
            body = await page.evaluate("() => document.body.innerText")
            if "正在读取收藏" not in body and sum(1 for n in names if n and n in body) >= 3:
                break
        hit = sum(1 for n in names if n and n in body)
        check(hit > 0, "收藏面板显示我创建的收藏夹", "%d 个名字可见" % hit)
        # 追番要等 wbi 握手，多给几秒
        for _ in range(15):
            if "正在读取追番" not in body:
                break
            await page.wait_for_timeout(1000)
            body = await page.evaluate("() => document.body.innerText")
        sections = [x for x in ("收藏夹", "订阅合集", "追番追剧", "稍后再看", "历史记录") if x in body]
        check("还没有追番" not in body, "追番追剧列出了内容")
        check(len(sections) == 5, "收藏面板五个子菜单齐全", "、".join(sections))
        await page.screenshot(path=os.path.join(SHOTS, "ui-46-favorites-folders.png"))
        print("shot ui-46-favorites-folders.png", flush=True)

        if errs:
            print("页面报错:", errs[:3], flush=True)
            ok = False
        await browser.close()
    return 0 if ok else 1


if __name__ == "__main__":
    import sys

    sys.exit(asyncio.run(main()))