# -*- coding: utf-8 -*-
# 往验收报告里补「收藏面板」的证据（图 15/16）
p = 'report.html'
s = open(p, encoding='utf-8').read()

rows = (
    '<tr><td>15</td><td>收藏面板不再是假的收藏夹清单：只给引擎真支持的入口——稍后再看（<code>bili23://watch_later</code>）、'
    '历史记录（<code>bili23://history</code>）、粘贴收藏夹/合集/空间链接；并明说引擎没有「列出账号收藏夹清单」的接口</td><td>图 15</td></tr>\n'
    '<tr><td>16</td><td>点「历史记录」→ 新标签走真解析：拉到账号真实的 20 条历史（标题、时长、来源都来自接口）</td><td>图 16</td></tr>\n'
)
s = s.replace('</table>\n\n<figure>\n  <img src="shots/ui-13-settings.png"',
              rows + '</table>\n\n<figure>\n  <img src="shots/ui-13-settings.png"')

figs = (
    '<figure>\n'
    '  <img src="shots/ui-15-favorites.png" alt="收藏弹出面板：粘贴收藏夹链接的输入框、稍后再看、历史记录两个快捷入口，'
    '并注明引擎没有列出账号收藏夹清单的接口">\n'
    '  <figcaption>图 15 · 收藏面板（真入口 + 能力边界说明）</figcaption>\n'
    '</figure>\n\n'
    '<figure>\n'
    '  <img src="shots/ui-16-favorites-history.png" alt="点历史记录后新开的解析标签，列出账号真实的 20 条观看历史，'
    '标题与时长均来自 B 站接口">\n'
    '  <figcaption>图 16 · 历史记录走真解析（真实 20 条）</figcaption>\n'
    '</figure>\n\n'
)
s = s.replace('</body>', figs + '</body>')

s = s.replace('<li>设置页外观分组仍是前端本地偏好',
              '<li>收藏面板只覆盖引擎能做的三件事（稍后再看 / 历史记录 / 粘贴收藏夹链接）；「列出我创建的收藏夹清单」要等 CLI 补接口。</li>\n<li>设置页外观分组仍是前端本地偏好')

open(p, 'w', encoding='utf-8').write(s)
print('updated')