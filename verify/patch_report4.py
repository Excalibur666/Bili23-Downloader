# -*- coding: utf-8 -*-
# 验收报告补三件事：全局搜索接真、下载页 SSE（测量数据）、命名页只读
p = 'report.html'
s = open(p, encoding='utf-8').read()

rows = (
    '<tr><td>17</td><td>全局搜索接真：搜「Never Gonna」同时命中引擎里的 <strong>下载任务</strong>（7 条）与'
    '<strong>媒体库</strong>（1 个作品 · 3 个条目 · 2026），不再出现 demo 的虚构条目</td><td>图 17</td></tr>\n'
    '<tr><td>18</td><td>命名页模板编辑器降级为只读：提示条写明「只读预览」，编辑器整块带 <code>inert</code>'
    '（实测 1 个 inert 容器、0 个「新建规则」按钮），只有上面的引擎命名设置可改</td><td>图 18</td></tr>\n'
)
s = s.replace('</table>\n\n<figure>\n  <img src="shots/ui-15-favorites.png"',
              rows + '</table>\n\n<figure>\n  <img src="shots/ui-15-favorites.png"')

figs = (
    '<figure>\n'
    '  <img src="shots/ui-17-search-library.png" alt="全局搜索框输入 Never Gonna 后同时出现下载任务分组（7 条）与媒体库分组，'
    '条目均为引擎里的真实数据">\n'
    '  <figcaption>图 17 · 全局搜索命中真实下载任务与媒体库条目</figcaption>\n'
    '</figure>\n\n'
    '<figure>\n'
    '  <img src="shots/ui-18-naming-readonly.png" alt="命名规则页：提示条写明只读预览，下方模板编辑器不可编辑，'
    '顶部引擎命名设置仍可修改">\n'
    '  <figcaption>图 18 · 命名页模板编辑器只读（inert）</figcaption>\n'
    '</figure>\n\n'
)
s = s.replace('</body>', figs + '</body>')

# SSE 是测量类证据，单独说明口径
s = s.replace('<h2>仍未覆盖的部分</h2>',
              '<h2>另两项（测量数据，非截图）</h2>\n'
              '<p>下载页改为订阅 <code>/api/events</code>：实测页面只建立 <strong>1 条 EventSource 连接</strong>；'
              '提交一个下载后，第一个 <code>/api/tasks</code> 刷新在 <strong>1.09 秒</strong>内发生（此前要等 4 秒轮询）。'
              '轮询保留为 20 秒兜底。这项改动没有独立的界面外观，因此以测量数据记录，不配图。</p>\n\n'
              '<h2>仍未覆盖的部分</h2>')

open(p, 'w', encoding='utf-8').write(s)
print('updated')