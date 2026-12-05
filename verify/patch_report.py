# -*- coding: utf-8 -*-
# 往验收报告里补「命名规则页」的证据（图 11/12）与说明
p = 'report.html'
s = open(p, encoding='utf-8').read()

rows = (
    '<tr><td>11</td><td>命名规则页读的是引擎的真实配置：时区 <code>local</code>、兼容 260 路径开、'
    '弹幕限定词 <code>弹幕</code>、字幕空、元数据 <code>info</code></td><td>图 11</td></tr>\n'
    '<tr><td>12</td><td>改「弹幕文件限定词」→ 失焦后写回引擎：<code>/api/config</code> 返回 <code>ok</code>，'
    '随后 <code>config get</code> 读到的值变成 <code>弹幕WEB测试</code>；验完已复原为 <code>弹幕</code></td><td>图 12</td></tr>\n'
)
s = s.replace('</table>\n\n<figure>\n  <img src="shots/ui-09-library.png"',
              rows + '</table>\n\n<figure>\n  <img src="shots/ui-09-library.png"')

figs = (
    '<figure>\n'
    '  <img src="shots/ui-11-naming.png" alt="命名规则页顶部的引擎命名设置：时区 local、兼容 260 路径开关、'
    '弹幕/字幕/元数据限定词，均为引擎真实配置值">\n'
    '  <figcaption>图 11 · 命名规则页：引擎命名设置（真实配置）+ 模板编辑器的说明</figcaption>\n'
    '</figure>\n\n'
    '<figure>\n'
    '  <img src="shots/ui-12-naming-saved.png" alt="把弹幕文件限定词改成弹幕WEB测试后出现绿色“已保存 '
    'naming.qualifiers.danmaku”，配置已写回引擎">\n'
    '  <figcaption>图 12 · 改限定词后写回引擎（已保存 naming.qualifiers.danmaku）</figcaption>\n'
    '</figure>\n\n'
)
s = s.replace('</body>', figs + '</body>')

s = s.replace(
    '<li>命名规则页仍是 mock（媒体库页这一轮已接真）。</li>',
    '<li>命名规则页的<strong>引擎配置</strong>（时区 / 260 兼容 / 附加文件限定词）已接真并写回引擎；'
    '但下面的可视化模板编辑器仍是设计稿演示——引擎只执行内置规则，自定义模板还不支持落盘与执行。</li>',
)

open(p, 'w', encoding='utf-8').write(s)
print('updated:', s.count('ui-11-naming.png'), s.count('ui-12-naming-saved.png'))