/**
 * 后端 API 客户端。
 *
 * 约定：所有请求都走同源 `/api/*`（生产环境由 apps/web/server 一起伺服，
 * 开发时可用 vite 的 proxy 指到 http://<NAS>:6081）。
 * 事件流用 SSE（`/api/events`），不依赖 WebSocket——只放行普通 HTTPS 的网络也能用。
 */

export interface HealthInfo {
  ok: boolean;
  engine: string;
  dataDir: string;
  version: unknown;
  engineOk: boolean;
}

/** CLI 的错误对象（`--json` 失败时的 `error` 字段） */
export interface CliError {
  code: string;
  category?: string;
  retryable?: boolean;
  dev_message?: string;
}

/** CLI 的 `--json` 统一信封 */
export interface CliDoc<T = unknown> {
  schema_version?: number;
  result?: T;
  error?: CliError;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers || {}) },
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  if (!res.ok) {
    const err = (body as { error?: unknown })?.error;
    throw new Error(typeof err === 'string' ? err : `HTTP ${res.status}`);
  }
  return body as T;
}

export const api = {
  health: () => req<HealthInfo>('/api/health'),

  loginStatus: () => req<{ ok: boolean; doc?: CliDoc }>('/api/login/status'),
  loginCookie: (cookie: string) =>
    req<{ ok: boolean; doc?: CliDoc }>('/api/login/cookie', {
      method: 'POST',
      body: JSON.stringify({ cookie }),
    }),
  logout: () => req<{ ok: boolean }>('/api/login/logout', { method: 'POST', body: '{}' }),

  /** 扫码登录：后端起 CLI 的 login qr，回二维码矩阵；state 轮询等扫码确认 */
  loginQr: () =>
    req<{ ok: boolean; qr: { rows: number; cols: number; modules: number[][] } | null; state: string; error?: string }>(
      '/api/login/qr',
      { method: 'POST', body: '{}' },
    ),
  loginQrState: () =>
    req<{ ok: boolean; state: string; message: string; running: boolean }>('/api/login/qr/state'),
  loginQrCancel: () => req<{ ok: boolean }>('/api/login/qr/cancel', { method: 'POST', body: '{}' }),

  parse: (url: string, opts?: { loadAll?: boolean; streams?: boolean }) =>
    req<{ ok: boolean; doc?: CliDoc; stderr?: string }>('/api/parse', {
      method: 'POST',
      body: JSON.stringify({ url, loadAll: opts?.loadAll, streams: opts?.streams }),
    }),

  download: (url: string | string[], args?: string[]) =>
    req<{ id: string; status: string }>('/api/download', {
      method: 'POST',
      // 批量走 urls：一个进程吃下全部链接，由引擎按 download.max_concurrent_tasks 并发调度
      body: JSON.stringify({ urls: Array.isArray(url) ? url : [url], args }),
    }),

  tasks: (limit = 100) => req<{ ok: boolean; doc?: CliDoc }>(`/api/tasks?limit=${limit}`),

  /** 媒体库：一次拿到条目列表（分页）+ 前若干条的变体详情 + 根目录 */
  library: (limit = 50, items = 12) => req<import('./live/library').CliLibraryResponse>(`/api/library?limit=${limit}&items=${items}`),
  task: (id: string, action: 'get' | 'pause' | 'resume' | 'retry' | 'cancel' | 'remove') =>
    req<{ ok: boolean; doc?: CliDoc }>(`/api/tasks/${encodeURIComponent(id)}/${action}`, {
      method: action === 'get' ? 'GET' : 'POST',
      body: action === 'get' ? undefined : '{}',
    }),

  /** 运行库里全部排队的任务（引擎在前台跑到结束，后端 202 后走 SSE 推进度） */
  tasksRun: (jobs?: number) =>
    req<{ ok?: boolean; id?: string; status?: string }>('/api/tasks/run', {
      method: 'POST',
      body: JSON.stringify({ jobs }),
    }),

  /** 接管目录里已有的文件（只读扫描，合同 2.x 与别的工具下载的内容） */
  adopt: (dir: string) =>
    req<{ ok: boolean; doc?: CliDoc; stderr?: string }>('/api/library/adopt', {
      method: 'POST',
      body: JSON.stringify({ dir }),
    }),

  config: () => req<{ ok: boolean; doc?: CliDoc }>('/api/config'),
  setConfig: (key: string, value: string | number | boolean) =>
    req<{ ok: boolean; doc?: CliDoc; stderr?: string }>('/api/config', {
      method: 'POST',
      body: JSON.stringify({ key, value }),
    }),

  doctor: () => req<{ ok: boolean; doc?: CliDoc; stderr?: string }>('/api/doctor'),
  versionCheck: () => req<{ ok: boolean; doc?: CliDoc; stderr?: string }>('/api/version/check', { method: 'POST', body: '{}' }),
  logs: () => req<{ ok: boolean; dir: string; files: { name: string; size: number; mtime: number }[] }>('/api/logs'),
  logFile: (name: string, tail = 200) =>
    req<{ ok: boolean; name: string; size: number; tail: string }>(
      `/api/logs/file?name=${encodeURIComponent(name)}&tail=${tail}`,
    ),

  /** 收藏夹清单：后端用引擎存的 Cookie 调官方 Web 接口（3.x CLI 本身没有这个命令） */
  favorites: () =>
    req<{
      ok: boolean;
      uid?: string;
      total?: number;
      error?: string;
      folders: {
        kind: string;
        /** collected 的原始类型：11 列表/新版合集，21 合集（ugc season）；created 为空 */
        type?: string;
        id: string;
        mid: string;
        name: string;
        count: number;
        cover: string;
        /** 后端算好的可解析地址；两种合集形式不同，界面不要自己拼 */
        url?: string;
      }[];
    }>('/api/favorites?t=' + Date.now()),

  /** 追番追剧（bangumi follow list，需要 wbi 签名，后端代签） */
  follows: () =>
    req<{
      ok: boolean;
      code?: number;
      error?: string;
      items: { season_id: string; title: string; cover: string; progress: string }[];
    }>('/api/follows?t=' + Date.now()),

  /** 解析记录：后端自己落盘（引擎没有历史接口），点一条就重新解析 */
  history: (limit = 20) => req<{ ok: boolean; items: HistoryEntry[] }>(`/api/history?limit=${limit}`),
  clearHistory: () => req<{ ok: boolean }>('/api/history/clear', { method: 'POST', body: '{}' }),
};

export interface HistoryEntry {
  url: string;
  title: string;
  category: string;
  ts: number;
}

export interface JobEvent {
  type: string;
  data: {
    id?: string;
    label?: string;
    event?: { kind?: string; payload?: unknown };
    line?: string;
    exitCode?: number;
    status?: string;
  };
}

/** 订阅后端事件流；返回取消函数。SSE 自动重连由浏览器负责。 */
export function subscribeEvents(onEvent: (e: JobEvent) => void): () => void {
  const es = new EventSource('/api/events');
  const wrap = (type: string) => (ev: MessageEvent) => {
    try {
      onEvent({ type, data: JSON.parse(ev.data) });
    } catch {
      onEvent({ type, data: { raw: ev.data } as never });
    }
  };
  const types = ['hello', 'job/started', 'job/event', 'job/log', 'job/closing', 'job/closed', 'job/error'];
  for (const t of types) es.addEventListener(t, wrap(t) as EventListener);
  return () => es.close();
}
