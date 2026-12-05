# verify/ —— Web 面板的验收脚本

真浏览器的验收入口：Playwright 起 Chromium，打开部署好的 Web 面板，按界面走一遍功能并截图。
脚本里不写死任何域名与代理，入口和网络都从环境变量来：

```sh
export B23_URL=https://<你的入口>:9443/     # 必填：面板地址
export B23_PROXY=http://<代理>:8080          # 可选：需要走代理时设
python verify_favorites.py                   # 收藏页：二级菜单、合集/列表打开、稍后再看、历史记录
python verify_smoke.py                       # 冒烟：每个页面能打开、没有控制台报错
python verify_parity.py                      # 与 2.x GUI 的一致性清单（docs/ux/04-gui-web-parity.md 的出处）
```

退出码 0 表示通过；失败时逐条打印 `PASS` / `FAIL`，截图落到 `verify/shots/`（不入库）。

| 文件 | 用途 |
|---|---|
| `verify_*.py` | 各页面的验收（解析、下载、媒体库、命名、设置、登录、收藏、封面、一致性） |
| `diag_*.py`、`probe_*.py` | 排障用的一次性脚本：抓接口、看页面文本、量耗时 |
| `parity.json`、`controls.json`、`report.html`、`*-report.html` | 上一次验收的产物，供文档引用 |

几点约定：

- 这些脚本会**真的**在引擎里建下载任务（冒烟视频固定是 Rick Astley 的官方 MV），跑完请清掉，否则下载页
  会堆出一串你没下过的任务；`task remove` 只删记录，文件要另外删。
- 登录态来自引擎自己的凭据库，脚本不碰 Cookie，也不读任何密钥。
- 截图里有账号的收藏与下载内容，只留在本地。