# -*- coding: utf-8 -*-
"""控件形态验收：下载目录是文件夹选择器、并发是滑杆、优先级是拖动对话框、弹幕格式是下拉。

由 dm/b23/web/with-tmp-router.sh 调用（临时域名、不带 authelia）。
"""
import asyncio
import json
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
        ctx = await browser.new_context(proxy=({"server": PROXY} if PROXY else None), viewport={"width": 1440, "height": 1000}, ignore_https_errors=True, locale="zh-CN")
        page = await ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)[:200]))

        await page.goto(URLCACHE, wait_until="commit", timeout=25000)
        if not await ready(page):
            print("FAIL 页面没渲染出来", flush=True)
            await browser.close()
            return 1

        # 目录浏览接口本身
        fs = await page.evaluate("async () => await (await fetch('/api/fs/dirs?path=%2F')).json()")
        check(fs.get("ok") and isinstance(fs.get("dirs"), list), "目录浏览接口可用", "子目录 %s 个，可用 %s" % (len(fs.get("dirs") or []), fs.get("free")))

        await page.locator('button[data-nav="settings"]').first.click()
        await page.wait_for_timeout(1500)
        await page.evaluate("() => document.getElementById('set-download')?.scrollIntoView({block:'start'})")
        await page.wait_for_timeout(800)

        # 并发是滑杆
        slider = page.locator('[data-setting="download.max_concurrent_tasks"] [role="slider"], [data-setting="download.max_concurrent_tasks"] input[type="range"]')
        check(await slider.count() > 0, "同时下载的任务数是滑杆")
        await page.screenshot(path=os.path.join(SHOTS, "ui-35-settings-controls.png"))
        print("shot ui-35-settings-controls.png", flush=True)

        # 下载目录点开是文件夹选择器
        dir_btn = page.locator('[data-setting="download.default_dir"] button').first
        check(await dir_btn.count() > 0, "下载目录是按钮（不是文本框）")
        await dir_btn.click()
        await page.wait_for_timeout(2500)
        body = await page.evaluate("() => document.body.innerText")
        check("选择此文件夹" in body and "可用空间" in body, "文件夹选择对话框带可用空间")
        await page.screenshot(path=os.path.join(SHOTS, "ui-36-dir-picker.png"))
        print("shot ui-36-dir-picker.png", flush=True)
        await page.keyboard.press("Escape")
        await page.wait_for_timeout(500)

        # 画质优先级是「自定义…」拖动对话框，保存后顺序写回引擎
        before = (await page.evaluate("async () => (await (await fetch('/api/config')).json()).doc?.result?.stream?.video_quality_priority")) or []
        pri_btn = page.locator('[data-setting="stream.video_quality_priority"] button').first
        check(await pri_btn.count() > 0, "画质优先级是「自定义…」对话框")
        await pri_btn.click()
        await page.wait_for_timeout(1200)
        body = await page.evaluate("() => document.body.innerText")
        check("拖动调整顺序" in body and "8K 超高清" in body, "优先级对话框列出可排序的档位")
        await page.screenshot(path=os.path.join(SHOTS, "ui-37-priority.png"))
        print("shot ui-37-priority.png", flush=True)
        # 把第一项下移，保存
        await page.locator('button[aria-label="下移"]').first.click()
        await page.wait_for_timeout(300)
        await page.locator('button:has-text("保存")').last.click()
        await page.wait_for_timeout(2500)
        after = (await page.evaluate("async () => (await (await fetch('/api/config')).json()).doc?.result?.stream?.video_quality_priority")) or []
        check(after and after[0] == before[1] and after[1] == before[0] and after[2:] == before[2:], "优先级顺序写回引擎", "%s → %s" % (before[:3], after[:3]))

        # 附加内容：弹幕格式是下拉多选
        await page.evaluate("() => document.getElementById('set-extras')?.scrollIntoView({block:'start'})")
        await page.wait_for_timeout(800)
        fmt = page.locator('[data-setting="extras.danmaku_formats"] [role="combobox"]').first
        check(await fmt.count() > 0, "弹幕格式是下拉选择器")
        await page.screenshot(path=os.path.join(SHOTS, "ui-38-formats.png"))
        print("shot ui-38-formats.png", flush=True)

        # 网络：CDN 是「配置…」对话框
        await page.evaluate("() => document.getElementById('set-network')?.scrollIntoView({block:'start'})")
        await page.wait_for_timeout(600)
        cdn = page.locator('[data-setting="download.cdn_mirrors_cn"] button').first
        check(await cdn.count() > 0, "CDN 镜像是「配置…」对话框")
        await cdn.click()
        await page.wait_for_timeout(1000)
        body = await page.evaluate("() => document.body.innerText")
        check("添加一项" in body, "CDN 对话框可增删")
        await page.keyboard.press("Escape")

        # 还原优先级：直接按验收前读到的数组写回
        await page.evaluate(
            """async (arr) => {
              await fetch('/api/config', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ key: 'stream.video_quality_priority', value: JSON.stringify(arr) }),
              });
            }""",
            before,
        )
        await page.wait_for_timeout(2500)
        restored = (await page.evaluate("async () => (await (await fetch('/api/config')).json()).doc?.result?.stream?.video_quality_priority")) or []
        check(restored == before, "优先级已还原", str(restored[:3]))

        if errs:
            print("页面报错:", errs[:3], flush=True)
            ok = False
        await browser.close()
    return 0 if ok else 1


if __name__ == "__main__":
    import sys

    sys.exit(asyncio.run(main()))