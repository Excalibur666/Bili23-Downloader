# -*- coding: utf-8 -*-
"""从 parity.json 生成两份产物：docs/ux/04-gui-web-parity.md 与 verify/parity-report.html。

对照表只维护 JSON 一份，避免文档和报告各写一遍对不上。
"""
import html
import json
import os

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(HERE, "verify", "parity.json")
MD = os.path.join(HERE, "docs", "ux", "04-gui-web-parity.md")
HTML = os.path.join(HERE, "verify", "parity-report.html")

LABEL = {
    "synced": "一致",
    "added": "本轮补齐",
    "partial": "部分",
    "engine": "待引擎",
    "na": "不适用",
}

SHOTS = [
    ("ui-30-parse-history.png", "解析记录入口（空状态）"),
    ("ui-31-parse-live.png", "真实链接解析结果"),
    ("ui-32-parse-history-filled.png", "解析记录列出刚解析的那条"),
    ("ui-33-downloads-menu.png", "任务菜单：复制链接 / 重新解析 / 删除"),
    ("ui-34-settings-limit.png", "下载设置里的限速与 CDN 镜像"),
    ("ui-23-vnc-novnc.png", "2.x GUI 通过 noVNC 打开（对照基准）"),
    ("ui-24-gui-parse.png", "2.x GUI 的解析页（合集 29 项、逐项勾选）"),
]


def load():
    with open(DATA, encoding="utf-8") as f:
        return json.load(f)


def counts(rows):
    out = {}
    for r in rows:
        out[r["status"]] = out.get(r["status"], 0) + 1
    return out


def domains(rows):
    order = []
    seen = {}
    for r in rows:
        if r["domain"] not in seen:
            seen[r["domain"]] = []
            order.append(r["domain"])
        seen[r["domain"]].append(r)
    return [(d, seen[d]) for d in order]


def gen_md(doc):
    rows = doc["rows"]
    c = counts(rows)
    lines = [
        "# 2.x GUI 与 web 面板：交互与能力对照",
        "",
        "> 口径：2.x 只读仓库的界面模块（`src/gui/interface`、`src/gui/dialog`、`src/gui/component`，"
        "以及 `src/res/i18n/bili23.zh_CN.ts` 里的 129 个界面模块）逐项对照 `apps/web/ui-src` 的实现。"
        "“一致”指入口和结果都对得上，不要求像素一样。",
        "",
        "日期：%s。表由 `verify/parity.json` 生成（`python verify/gen_parity.py`），"
        "不要直接改这份 Markdown。" % doc["generated"],
        "",
        "## 结果",
        "",
        "| 结论 | 条数 | 含义 |",
        "|---|---|---|",
    ]
    for k, desc in doc["legend"].items():
        lines.append("| %s | %d | %s |" % (LABEL[k], c.get(k, 0), desc))
    lines += ["", "共 %d 条。" % len(rows), ""]

    for d, items in domains(rows):
        lines += ["## %s" % d, "", "| 2.x GUI | web 面板 | 结论 | 说明 |", "|---|---|---|---|"]
        for r in items:
            cells = [r["gui"], r["web"], LABEL[r["status"]], r.get("note", "")]
            lines.append("| " + " | ".join(x.replace("|", "\\|") for x in cells) + " |")
        lines.append("")

    checks = doc.get("checks") or []
    if checks:
        lines += ["## 端到端验收", "", "入口：%s。脚本：`%s`。" % (doc.get("entry", ""), doc.get("verify_script", "")), "",
                  "| 检查项 | 结果 | 备注 |", "|---|---|---|"]
        for c in checks:
            lines.append("| %s | %s | %s |" % (c["label"], c["result"], c.get("extra", "")))
        lines.append("")
    return "\n".join(lines)


def chip(status):
    return '<span class="chip %s">%s</span>' % (status, LABEL[status])


def gen_html(doc):
    rows = doc["rows"]
    c = counts(rows)
    blocks = []
    for d, items in domains(rows):
        trs = "\n".join(
            "<tr><td>%s</td><td>%s</td><td>%s</td><td class='note'>%s</td></tr>"
            % (html.escape(r["gui"]), html.escape(r["web"]), chip(r["status"]), html.escape(r.get("note", "")))
            for r in items
        )
        blocks.append("<h2>%s</h2><table><thead><tr><th>2.x GUI</th><th>web 面板</th><th>结论</th><th>说明</th></tr></thead><tbody>%s</tbody></table>" % (html.escape(d), trs))
    checks = "\n".join(
        "<tr><td>%s</td><td><span class='chip synced'>%s</span></td><td class='note'>%s</td></tr>"
        % (html.escape(c["label"]), html.escape(c["result"]), html.escape(c.get("extra", "")))
        for c in (doc.get("checks") or [])
    )
    shots = "\n".join(
        "<figure><img src='shots/%s' alt='%s'><figcaption>%s</figcaption></figure>" % (f, html.escape(t), html.escape(t))
        for f, t in SHOTS
        if os.path.exists(os.path.join(HERE, "verify", "shots", f))
    )
    legend = "".join("<li>%s：%s</li>" % (chip(k), html.escape(v)) for k, v in doc["legend"].items())
    summary = " ".join("<b>%s</b> %d" % (LABEL[k], c.get(k, 0)) for k in doc["legend"])
    return """<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>Bili23 web 面板 vs 2.x GUI：对照</title>
<style>
:root{color-scheme:dark}
body{margin:0;padding:40px 32px 80px;background:#0e1116;color:#e6edf3;font:15px/1.65 "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
h1{font-size:26px;margin:0 0 6px}
h2{font-size:17px;margin:34px 0 10px;color:#9ecbff}
.sub{color:#8b949e;margin:0 0 18px}
ul{color:#8b949e;padding-left:18px}
table{width:100%;border-collapse:collapse;background:#161b22;border:1px solid #30363d;border-radius:10px;overflow:hidden}
th,td{padding:9px 12px;border-bottom:1px solid #21262d;vertical-align:top;text-align:left}
th{background:#1c2430;color:#8b949e;font-weight:600;font-size:13px}
td{font-size:14px}
td.note{color:#8b949e;font-size:13px}
tr:last-child td{border-bottom:0}
.chip{display:inline-block;padding:1px 8px;border-radius:999px;font-size:12px;white-space:nowrap}
.chip.synced{background:#12351f;color:#7ee787;border:1px solid #2ea04366}
.chip.added{background:#0d2b45;color:#79c0ff;border:1px solid #1f6feb66}
.chip.partial{background:#3a2d10;color:#e3b341;border:1px solid #9e6a0366}
.chip.engine{background:#3a1d24;color:#ff7b72;border:1px solid #da363366}
.chip.na{background:#21262d;color:#8b949e;border:1px solid #30363d}
.sum{display:flex;gap:14px;flex-wrap:wrap;margin:14px 0 4px;color:#c9d1d9}
.gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(380px,1fr));gap:18px;margin-top:12px}
figure{margin:0;background:#161b22;border:1px solid #30363d;border-radius:12px;overflow:hidden}
figure img{width:100%;display:block}
figcaption{padding:8px 12px;color:#8b949e;font-size:13px}
code{background:#21262d;padding:1px 5px;border-radius:4px;font-size:13px}
</style></head><body>
<h1>Bili23 web 面板 与 2.x GUI 的交互 / 能力对照</h1>
<p class="sub">@@DATE@@ · 共 @@N@@ 条 · 基准为 2.x 只读仓库的界面模块与其 129 个翻译上下文</p>
<div class="sum">@@SUM@@</div>
<ul>@@LEG@@</ul>
@@BODY@@
<h2>端到端验收</h2>
<p class="sub">入口 @@ENTRY@@ · 脚本 <code>@@SCRIPT@@</code></p>
<table><thead><tr><th>检查项</th><th>结果</th><th>备注</th></tr></thead><tbody>@@CHECKS@@</tbody></table>
<h2>截图</h2>
<div class="gallery">@@SHOTS@@</div>
</body></html>""".replace("@@DATE@@", html.escape(doc["generated"])).replace("@@N@@", str(len(rows))).replace("@@SUM@@", summary).replace("@@LEG@@", legend).replace("@@BODY@@", "\n".join(blocks)).replace("@@SHOTS@@", shots).replace("@@CHECKS@@", checks).replace("@@ENTRY@@", html.escape(doc.get("entry", ""))).replace("@@SCRIPT@@", html.escape(doc.get("verify_script", "")))


if __name__ == "__main__":
    doc = load()
    with open(MD, "w", encoding="utf-8") as f:
        f.write(gen_md(doc))
    with open(HTML, "w", encoding="utf-8") as f:
        f.write(gen_html(doc))
    print("wrote", MD)
    print("wrote", HTML)