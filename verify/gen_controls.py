# -*- coding: utf-8 -*-
"""从 controls.json 生成控件形态对照的 Markdown 与 HTML。"""
import html
import json
import os

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(HERE, "verify", "controls.json")
MD = os.path.join(HERE, "docs", "ux", "05-controls-parity.md")
HTML = os.path.join(HERE, "verify", "controls-report.html")

SHOTS = [
    ("ui-35-settings-controls.png", "设置页：下载目录是按钮、并发/重试是滑杆、限速是开关加数值"),
    ("ui-36-dir-picker.png", "文件夹选择对话框：子目录、上一级、可用空间"),
    ("ui-37-priority.png", "画质优先级对话框：拖动排序"),
    ("ui-38-formats.png", "附加内容：弹幕格式为下拉，字幕/封面格式同为下拉"),
]

LABEL = {"synced": "同类控件", "changed": "本轮改造", "partial": "接近", "diff": "模型不同", "engine": "待引擎", "na": "不适用"}


def main():
    doc = json.load(open(DATA, encoding="utf-8"))
    rows = doc["rows"]
    counts = {}
    for r in rows:
        counts[r["status"]] = counts.get(r["status"], 0) + 1

    pages = []
    seen = {}
    for r in rows:
        seen.setdefault(r["page"], []).append(r)

    md = ["# 控件形态对照：2.x GUI 与 web 面板", "", "> %s" % doc["scope"], "",
          "日期：%s。由 `verify/controls.json` 生成（`python verify/gen_controls.py`）。" % doc["generated"], "",
          "## 结果", "", "| 结论 | 条数 | 含义 |", "|---|---|---|"]
    for k, v in doc["legend"].items():
        md.append("| %s | %d | %s |" % (LABEL[k], counts.get(k, 0), v))
    md += ["", "共 %d 条。" % len(rows), ""]
    for page, items in seen.items():
        md += ["## %s" % page, "", "| 2.x GUI | web 面板 | 结论 |", "|---|---|---|"]
        for r in items:
            md.append("| %s | %s | %s |" % (r["gui"].replace("|", "\\|"), r["web"].replace("|", "\\|"), LABEL[r["status"]]))
        md.append("")
    open(MD, "w", encoding="utf-8").write("\n".join(md))

    def chip(s):
        return '<span class="chip %s">%s</span>' % (s, LABEL[s])

    blocks = []
    for page, items in seen.items():
        trs = "\n".join(
            "<tr><td>%s</td><td>%s</td><td>%s</td></tr>" % (html.escape(r["gui"]), html.escape(r["web"]), chip(r["status"]))
            for r in items
        )
        blocks.append("<h2>%s</h2><table><thead><tr><th>2.x GUI</th><th>web 面板</th><th>结论</th></tr></thead><tbody>%s</tbody></table>" % (page, trs))
    legend = "".join("<li>%s：%s</li>" % (chip(k), html.escape(v)) for k, v in doc["legend"].items())
    summary = " ".join("<b>%s</b> %d" % (LABEL[k], counts.get(k, 0)) for k in doc["legend"])
    checks = "\n".join(
        "<tr><td>%s</td><td><span class='chip synced'>%s</span></td><td class='note'>%s</td></tr>"
        % (html.escape(c["label"]), html.escape(c["result"]), html.escape(c.get("extra", "")))
        for c in (doc.get("checks") or [])
    )
    shots = "\n".join(
        "<figure><img src='shots/%s' alt='%s'><figcaption>%s</figcaption></figure>" % (f, t, t)
        for f, t in SHOTS
        if os.path.exists(os.path.join(HERE, "verify", "shots", f))
    )
    page = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>控件形态对照</title><style>
:root{color-scheme:dark}body{margin:0;padding:40px 32px 80px;background:#0e1116;color:#e6edf3;font:15px/1.65 "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
h1{font-size:26px;margin:0 0 6px}h2{font-size:17px;margin:32px 0 10px;color:#9ecbff}
.sub{color:#8b949e;margin:0 0 16px}ul{color:#8b949e;padding-left:18px}
table{width:100%;border-collapse:collapse;background:#161b22;border:1px solid #30363d;border-radius:10px;overflow:hidden}
th,td{padding:9px 12px;border-bottom:1px solid #21262d;vertical-align:top;text-align:left}
th{background:#1c2430;color:#8b949e;font-size:13px}td{font-size:14px}
.chip{display:inline-block;padding:1px 8px;border-radius:999px;font-size:12px;white-space:nowrap}
.chip.synced{background:#12351f;color:#7ee787;border:1px solid #2ea04366}
.chip.changed{background:#0d2b45;color:#79c0ff;border:1px solid #1f6feb66}
.chip.partial{background:#3a2d10;color:#e3b341;border:1px solid #9e6a0366}
.chip.diff{background:#2b1f45;color:#d2a8ff;border:1px solid #8957e566}
.chip.engine{background:#3a1d24;color:#ff7b72;border:1px solid #da363366}
.chip.na{background:#21262d;color:#8b949e;border:1px solid #30363d}
.gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(380px,1fr));gap:18px;margin-top:12px}
figure{margin:0;background:#161b22;border:1px solid #30363d;border-radius:12px;overflow:hidden}
figure img{width:100%;display:block}
figcaption{padding:8px 12px;color:#8b949e;font-size:13px}
.sum{display:flex;gap:14px;flex-wrap:wrap;margin:14px 0 4px}
</style></head><body>
<h1>控件形态对照：2.x GUI 与 web 面板</h1>
<p class="sub">@@DATE@@ · 共 @@N@@ 条 · 基准是 2.x 的 qfluentwidgets 控件</p>
<div class="sum">@@SUM@@</div><ul>@@LEG@@</ul>
@@BODY@@
<h2>端到端验收</h2>
<p class="sub">入口 @@ENTRY@@ · 脚本 <code>@@SCRIPT@@</code></p>
<table><thead><tr><th>检查项</th><th>结果</th><th>备注</th></tr></thead><tbody>@@CHECKS@@</tbody></table>
<h2>截图</h2>
<div class="gallery">@@SHOTS@@</div>
</body></html>"""
    page = (page.replace("@@DATE@@", html.escape(doc["generated"])).replace("@@N@@", str(len(rows)))
            .replace("@@SUM@@", summary).replace("@@LEG@@", legend).replace("@@BODY@@", "\n".join(blocks))
            .replace("@@ENTRY@@", html.escape(doc.get("entry", ""))).replace("@@SCRIPT@@", html.escape(doc.get("verify_script", "")))
            .replace("@@CHECKS@@", checks).replace("@@SHOTS@@", shots))
    open(HTML, "w", encoding="utf-8").write(page)
    print("wrote", MD)
    print("wrote", HTML)


if __name__ == "__main__":
    main()