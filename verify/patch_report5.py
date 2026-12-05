# -*- coding: utf-8 -*-
# 验收报告补：版本/检查更新、诊断+日志、（工具）一条命令部署
p = 'report.html'
s = open(p, encoding='utf-8').read()

rows = (
    '<tr><td>19</td><td>关于页读真引擎信息：版本 <code>3.0.0-alpha.0</code>、平台 <code>linux x86_64</code>、'
    '引擎路径 <code>/app/bin/bili23</code>、数据目录 <code>/data</code></td><td>图 19</td></tr>\n'
    '<tr><td>20</td><td>「检查更新」调 <code>bili23 version --check</code>，返回「已是最新：当前 3.0.0-alpha.0，官方最新 2.21.0」</td><td>图 20</td></tr>\n'
    '<tr><td>21</td><td>高级页的「运行诊断」跑 <code>doctor --offline</code>：12 项检查（ffmpeg/ffprobe/目录/凭据锁等正常，network、update 跳过）；'
    '日志区列出 <code>/data/logs</code> 下真实文件并可查看尾部 200 行</td><td>图 21</td></tr>\n'
)
s = s.replace('</table>\n\n<figure>\n  <img src="shots/ui-17-search-library.png"',
              rows + '</table>\n\n<figure>\n  <img src="shots/ui-17-search-library.png"')

figs = (
    '<figure>\n'
    '  <img src="shots/ui-19-about.png" alt="设置页关于分组：引擎版本 3.0.0-alpha.0、平台 linux x86_64、'
    '引擎路径 /app/bin/bili23、数据目录 /data，下方有检查更新按钮">\n'
    '  <figcaption>图 19 · 关于页读到真引擎信息</figcaption>\n'
    '</figure>\n\n'
    '<figure>\n'
    '  <img src="shots/ui-21-update.png" alt="点击检查更新后出现提示：已是最新，当前 3.0.0-alpha.0，官方最新 2.21.0">\n'
    '  <figcaption>图 20 · 检查更新返回真实结果</figcaption>\n'
    '</figure>\n\n'
    '<figure>\n'
    '  <img src="shots/ui-20-logs.png" alt="高级页：运行诊断列出 12 项检查结果（ffmpeg/ffprobe/目录/锁均正常，network/update 跳过），'
    '下方针列出 /data/logs 的真实日志文件并展开尾部 200 行">\n'
    '  <figcaption>图 21 · 诊断结果与真实日志尾部</figcaption>\n'
    '</figure>\n\n'
)
s = s.replace('</body>', figs + '</body>')

# 工具章节
tool = (
    '<h2>配套工具：一条命令部署 + 验收</h2>\n'
    '<p><code>dm/b23/web/deploy-all.sh</code> 把「pnpm 构建 → 拆片上传（带重试与代理回退）→ 容器内拼片换 index.html → '
    '（可选）换服务端并 commit → （可选）起临时域名跑浏览器验收 → 复原 Traefik」串成一条命令：</p>\n'
    '<pre>bash dm/b23/web/deploy-all.sh                 # 只部署前端\n'
    'bash dm/b23/web/deploy-all.sh --server        # 顺便把 server/index.mjs 换进容器并 commit\n'
    'bash dm/b23/web/deploy-all.sh --verify        # 部署后起临时域名跑 b23ui/verify/verify_smoke.py 并复原</pre>\n'
    '<p>本轮的三张新截图就是它跑 <code>--verify</code> 时自动产出的（退出码 0）。'
    '脚本对分片总大小做校验，拼片前先算数，大小不符直接中止、不动线上 bundle；搜索面板这类动态 chunk 也会一起上传并清理旧的。</p>\n'
)
s = s.replace('<h2>另两项（测量数据，非截图）</h2>', tool + '<h2>另两项（测量数据，非截图）</h2>')

open(p, 'w', encoding='utf-8').write(s)
print('updated')