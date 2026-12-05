# apps/web —— 3.x 的 Web 面板

两层，互不依赖 npm 之外的东西：

| 目录 | 是什么 | 技术栈 |
|---|---|---|
| `ui-src/` | 前端（解析、收藏、下载、媒体库、命名规则、设置六个页面） | Vite + React 19 + Fluent UI v9 + zustand |
| `server/` | 薄后端：把 `bili23` CLI 的 `--json` / `--jsonl` 契约包成 REST + SSE | 单文件 Node（零依赖），node ≥ 22 |

后端不保存任何状态：任务、配置、凭据都在引擎（CLI）自己的数据目录里；本仓库这一层只做转发与聚合
（收藏夹清单、追番、封面代理这类 CLI 没有的命令，才由它直接调 B 站 Web 接口）。

## 本地跑

```sh
# 前端（只连 mock 数据，也可以指向本机后端）
cd apps/web/ui-src && pnpm install && pnpm dev      # http://127.0.0.1:5823
pnpm build                                          # 产物在 ui-src/dist

# 后端（需要一份 bili23 可执行文件）
cd apps/web/server && BILI=/path/to/bili23 DATA_DIR=/tmp/bili23-data PORT=6081 \
  UI_DIR=../ui-src/dist node index.mjs
```

后端环境变量：`PORT`（默认 6081）、`BILI`（引擎路径，默认 `/app/bin/bili23`）、`DATA_DIR`（传给 CLI 的
`--data-dir`，默认 `/data`）、`UI_DIR`（静态目录，有就一起伺服）、`FFMPEG_DIR`（可选）、`AUTH_TOKEN`（可选，
设了就要求 `Authorization: Bearer <token>`）。

容器/无桌面的 Linux 上系统凭据库不可用，引擎需要 `BILI23_SECRET_STORE=file`（可选 `BILI23_SECRET_FILE`
指定路径）；后端读的就是这个文件里的 Cookie，**不会把它回给前端**。

## 部署

线上跑在容器里：镜像内 `bili23` + 这份后端 + `ui-src/dist`，外面套 Traefik 与 Authelia。发布流程与本机路径
绑定（NAS 目录、`fnos-cli`、带鉴权的验收域名），没有入库；要重建的话读一遍后端文件头部的环境变量说明即可。

验收脚本在仓库根的 [`verify/`](../../verify/README.md)，用 Playwright 开真浏览器跑；
入口地址与代理通过 `B23_URL` / `B23_PROXY` 传入，脚本里没有写死任何域名。