# -*- coding: utf-8 -*-
# 往验收报告里补「设置页」的证据（图 13/14）
p = 'report.html'
s = open(p, encoding='utf-8').read()

rows = (
    '<tr><td>13</td><td>设置页读的是引擎配置：默认保存位置 <code>/downloads</code>、同时下载数 1、单任务连接数 4、'
    '重试 5 次、下载内容 <code>av</code>、画质/编码优先级都按引擎里的值显示</td><td>图 13</td></tr>\n'
    '<tr><td>14</td><td>把「单任务连接数」从 4 改成 6 → 失焦写回引擎，<code>config get</code> 读到 6；'
    '验完已复原为 4</td><td>图 14</td></tr>\n'
)
s = s.replace('</table>\n\n<figure>\n  <img src="shots/ui-11-naming.png"',
              rows + '</table>\n\n<figure>\n  <img src="shots/ui-11-naming.png"')

figs = (
    '<figure>\n'
    '  <img src="shots/ui-13-settings.png" alt="设置页的下载分组：默认保存位置 /downloads、同时下载数 1、'
    '单任务连接数 4、重试 5 次、下载内容音视频、画质与编码优先级，值都来自引擎配置">\n'
    '  <figcaption>图 13 · 设置页的引擎配置（真值）</figcaption>\n'
    '</figure>\n\n'
    '<figure>\n'
    '  <img src="shots/ui-14-settings-saved.png" alt="把单任务连接数改为 6 后出现“已保存 download.connections_per_task”，'
    '配置已写回引擎">\n'
    '  <figcaption>图 14 · 改单任务连接数后写回引擎</figcaption>\n'
    '</figure>\n\n'
)
s = s.replace('</body>', figs + '</body>')

s = s.replace('<li>命名规则页的<strong>引擎配置</strong>',
              '<li>设置页外观分组仍是前端本地偏好（那部分本来就只作用于界面）；引擎配置分组已全部接真。</li>\n<li>命名规则页的<strong>引擎配置</strong>')

open(p, 'w', encoding='utf-8').write(s)
print('updated')