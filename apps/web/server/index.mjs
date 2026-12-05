#!/usr/bin/env node
/**
 * Bili23 Web —— 薄后端（零依赖）
 *
 * 职责：把 3.x CLI（bili23）的 --json / --jsonl 契约包装成 REST + SSE，
 *       供前端（prototypes/ui-demo 改造版）调用。
 *
 * 设计要点：
 *   - 不引入任何 npm 依赖，只用 node:http / node:child_process，镜像里直接跑
 *   - 每个请求都 spawn 一次 CLI（CLI 自身带任务库，状态落盘在 --data-dir）
 *   - 长时间任务（download / task run）用 --jsonl 流式读取，事件转 SSE 广播
 *   - 不依赖 WebSocket，公司网关只放行普通 HTTPS 也能用
 *
 * 环境变量：
 *   PORT         监听端口，默认 6081
 *   BILI         引擎可执行文件路径，默认 /app/bin/bili23
 *   DATA_DIR     数据目录（传给 CLI 的 --data-dir），默认 /data
 *   UI_DIR       前端静态目录（有就一起伺服），默认 /app/ui
 *   FFMPEG_DIR   可选，传给 CLI 的 BILI23_FFMPEG_DIR
 *   AUTH_TOKEN   可选；设了就要求 Authorization: Bearer <token>
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, statfsSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const PORT = Number(process.env.PORT || 6081);
const BILI = process.env.BILI || '/app/bin/bili23';
const DATA_DIR = process.env.DATA_DIR || '/data';
const UI_DIR = process.env.UI_DIR || '/app/ui';
const FFMPEG_DIR = process.env.FFMPEG_DIR || '';
const AUTH_TOKEN = process.env.AUTH_TOKEN || '';

/** 运行中的作业：id -> {id, cmd, status, startedAt, exitCode, lines[]} */
const jobs = new Map();
/** SSE 客户端 */
const sseClients = new Set();

// ---------------------------------------------------------------------------
// 封面 / 头像：浏览器直接访问 hdslb 会被挡（热点保护 + 公司代理），统一由容器代取并落盘缓存。
// `/api/cover?u=<原图地址>` 和 `/api/cover/item?key=<来源键>` 两种入口。
// ---------------------------------------------------------------------------
const COVER_DIR = join(DATA_DIR, 'covers');
const COVER_HOSTS = ['hdslb.com', 'bilibili.com', 'bilivideo.com', 'biliimg.com'];
const UA = process.env.B23_UA || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';

/** 只列出凭据文件里的账号键（不含任何密钥内容），用于诊断"读不到 Cookie"。 */
function engineRawKeys() {
  const file = process.env.BILI23_SECRET_FILE || join(DATA_DIR, 'credentials.json');
  try {
    return JSON.parse(readFileSync(file, 'utf8')) || {};
  } catch {
    return {};
  }
}

/** 引擎自己存着的 Cookie（容器里是文件凭据库）。只在服务端内部用，绝不回给前端。 */
function engineAccount() {
  const file = process.env.BILI23_SECRET_FILE || join(DATA_DIR, 'credentials.json');
  let raw = '';
  let uid = '';
  try {
    const map = JSON.parse(readFileSync(file, 'utf8')) || {};
    const key = Object.keys(map).find((k) => /^account:/i.test(k)) || Object.keys(map).find((k) => /cookie/i.test(k)) || '';
    raw = key ? String(map[key]) : '';
    uid = (/^account:(\d+)/i.exec(key) || [])[1] || '';
  } catch {
    return { cookie: '', uid: '' };
  }
  // 两种存法都认：整串 `a=b; c=d`，或 JSON `{"SESSDATA":"…","DedeUserID":"123"}`
  if (raw.trim().startsWith('{')) {
    try {
      const o = JSON.parse(raw);
      // 引擎的凭据文件里是 snake_case 的键（sessdata / dede_user_id …），
      // 而接口只认 Cookie 的规范名（SESSDATA / DedeUserID …），必须逐项改名，否则等于没登录。
      const CANON = {
        sessdata: 'SESSDATA',
        bili_jct: 'bili_jct',
        dedeuserid: 'DedeUserID',
        dede_user_id: 'DedeUserID',
        dedeuserid_ckmd5: 'DedeUserID__ckMd5',
        dede_user_id_ckmd5: 'DedeUserID__ckMd5',
        buvid3: 'buvid3',
        buvid4: 'buvid4',
        sid: 'sid',
      };
      const cookie = Object.entries(o)
        .map(([k, v]) => `${CANON[String(k).toLowerCase()] || k}=${v}`)
        .join('; ');
      return { cookie, uid: uid || (/(?:^|;\s*)DedeUserID=(\d+)/.exec(cookie) || [])[1] || '' };
    } catch {}
  }
  return { cookie: raw, uid: uid || (/(?:^|;\s*)DedeUserID=(\d+)/.exec(raw) || [])[1] || '' };
}


// ---------------------------------------------------------------------------
// wbi 签名：b 站部分接口要求 w_rid/wts。mixin 表是固定的 64 位置换，key 每次从 nav 取。
// ---------------------------------------------------------------------------
const MIXIN_TAB = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];
let wbiCache = { mixin: '', at: 0 };

function mixinOf(imgKey, subKey) {
  const raw = imgKey + subKey;
  return MIXIN_TAB.map((i) => raw[i] || '').join('').slice(0, 32);
}

async function wbiMixin(cookie) {
  if (wbiCache.mixin && Date.now() - wbiCache.at < 6 * 3600 * 1000) return wbiCache.mixin;
  const j = await fetch('https://api.bilibili.com/x/web-interface/nav', {
    headers: { cookie, referer: 'https://www.bilibili.com/', 'user-agent': UA },
  }).then((r) => r.json());
  const img = String(j?.data?.wbi_img?.img_url || '');
  const sub = String(j?.data?.wbi_img?.sub_url || '');
  const base = (u) => u.split('/').pop().split('.')[0];
  const mixin = mixinOf(base(img), base(sub));
  if (mixin) wbiCache = { mixin, at: Date.now() };
  return mixin;
}

function wbiSign(params, mixin) {
  const all = { ...params, wts: String(Math.floor(Date.now() / 1000)) };
  const sorted = Object.keys(all).sort();
  const query = sorted
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(all[k]).replace(/[!'()*]/g, ''))}`)
    .join('&');
  const w_rid = createHash('md5').update(query + mixin).digest('hex');
  return `${query}&w_rid=${w_rid}`;
}

const coverQueue = [];
let coverBusy = false;

function hostAllowed(u) {
  try {
    const h = new URL(u).hostname.toLowerCase();
    return COVER_HOSTS.some((x) => h === x || h.endsWith('.' + x));
  } catch {
    return false;
  }
}

function cacheName(s) {
  const h = createHash('sha1').update(s).digest('hex');
  return join(COVER_DIR, h.slice(0, 2), h);
}

/** 取一张图：先看磁盘缓存，没有再按 Referer 去拿；返回 {buf, type} */
async function fetchImage(url) {
  const f = cacheName(url);
  try {
    const buf = readFileSync(f);
    return { buf, type: typeOf(buf) };
  } catch {}
  // archive.biliimg.com 从 NAS 这条线常常要几秒（同名文件在 hdslb 上只要两三百毫秒），
  // 先走 hdslb 镜像，失败再回原地址。缓存键仍按原地址算，换镜像不影响命中。
  // 另外图床偶尔会卡住一条连接：不设超时会把整个封面队列拖死（收藏页一次要上百张）。
  const mirrored = url.replace(/^(https?:\/\/)archive\.biliimg\.com\//, '$1i0.hdslb.com/');
  const heads = { referer: 'https://www.bilibili.com/', 'user-agent': UA };
  let res;
  for (const target of mirrored === url ? [url] : [mirrored, url]) {
    try {
      res = await fetch(target, { headers: heads, signal: AbortSignal.timeout(8000) });
      if (res.ok) break;
    } catch (e) {
      if (target === url) throw e;
    }
  }
  if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : 'fetch failed'}`);
  const buf = Buffer.from(await res.arrayBuffer());
  try {
    mkdirSync(join(f, '..'), { recursive: true });
  } catch {}
  try {
    writeFileSync(f, buf);
  } catch {}
  return { buf, type: res.headers.get('content-type') || typeOf(buf) };
}

function typeOf(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.length > 8 && buf.slice(1, 4).toString() === 'PNG') return 'image/png';
  if (buf.length > 12 && buf.slice(0, 4).toString() === 'RIFF') return 'image/webp';
  if (buf.slice(0, 3).toString() === 'GIF') return 'image/gif';
  return 'application/octet-stream';
}

// 图片请求排队，避免一次开 46 个卡片就同时打 46 个请求到图床。
// 同一个地址同时在排队 / 正在取的时候共用一个 promise：收藏页会先预热一遍、
// 浏览器随后又请求同一批，不去重就变成同一张图抓两遍。
const coverInflight = new Map();

function enqueueCover(url) {
  const running = coverInflight.get(url);
  if (running) return running;
  const p = new Promise((resolve) => {
    coverQueue.push({ url, resolve });
    pumpCovers();
  }).finally(() => coverInflight.delete(url));
  coverInflight.set(url, p);
  return p;
}

async function pumpCovers() {
  if (coverBusy || !coverQueue.length) return;
  coverBusy = true;
  try {
    // 6 张一组：收藏页一次要 130 多张、海报墙几十张，串成一条太慢；全放出去又容易触发图床限流
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        while (coverQueue.length) {
          const it = coverQueue.shift();
          try {
            it.resolve(await fetchImage(it.url));
          } catch (e) {
            it.resolve({ error: String(e?.message || e) });
          }
        }
      }),
    );
  } finally {
    coverBusy = false;
  }
}

/** 来源键 → 封面地址（哔哩哔哩的 view / 剧集接口），结果也落盘缓存 */
const coverKeyFile = join(COVER_DIR, 'keys.json');
let coverKeys = null;
function loadCoverKeys() {
  if (coverKeys) return coverKeys;
  try {
    coverKeys = JSON.parse(readFileSync(coverKeyFile, 'utf8')) || {};
  } catch {
    coverKeys = {};
  }
  return coverKeys;
}

function saveCoverKeys() {
  try {
    mkdirSync(COVER_DIR, { recursive: true });
  } catch {}
  try {
    writeFileSync(coverKeyFile, JSON.stringify(loadCoverKeys()));
  } catch {}
}

async function resolveCoverByKey(key) {
  const cache = loadCoverKeys();
  if (cache[key]) return cache[key];
  const ugc = /^bili:ugc:(\d+)(?::\d+)?$/.exec(key);
  const ep = /^bili:pgc:ep:(\d+)$/.exec(key);
  const ss = /^bili:pgc:ss:(\d+)$/.exec(key);
  let url = '';
  if (ugc) {
    const r = await fetch(`https://api.bilibili.com/x/web-interface/view?aid=${ugc[1]}`, {
      headers: { referer: 'https://www.bilibili.com/', 'user-agent': UA },
    });
    const j = await r.json();
    url = j?.data?.pic || '';
  } else if (ep) {
    const r = await fetch(`https://api.bilibili.com/pgc/view/web/season?ep_id=${ep[1]}`, {
      headers: { referer: 'https://www.bilibili.com/', 'user-agent': UA },
    });
    const j = await r.json();
    url = j?.result?.cover || j?.result?.episodes?.[0]?.cover || '';
  } else if (ss) {
    const r = await fetch(`https://api.bilibili.com/pgc/view/web/season?season_id=${ss[1]}`, {
      headers: { referer: 'https://www.bilibili.com/', 'user-agent': UA },
    });
    const j = await r.json();
    url = j?.result?.cover || '';
  }
  if (url) {
    // 统一转 https，省掉混合内容问题
    url = url.replace(/^http:/, 'https:');
    cache[key] = url;
    saveCoverKeys();
  }
  return url;
}

// 自己创建的收藏夹的封面：先问 folder/info（本人设过的封面），
// 没有再取第一件投稿的封面（2.x `cover/query_worker.py` 同思路）。
const favCoverCache = new Map();
const favCoverInflight = new Map();

async function rememberFavCover(mediaId) {
  const p = resolveFavCover(mediaId)
    .then((url) => {
      favCoverCache.set(mediaId, { url, at: Date.now() });
      return url;
    })
    .finally(() => favCoverInflight.delete(mediaId));
  favCoverInflight.set(mediaId, p);
  return p;
}

async function resolveFavCover(mediaId) {
  const acc = engineAccount();
  const hdr = { cookie: acc.cookie, referer: 'https://www.bilibili.com/', 'user-agent': UA };
  const pick = (u) => (u ? String(u).replace(/^http:/, 'https:') : '');
  try {
    const j = await fetch(`https://api.bilibili.com/x/v3/fav/folder/info?media_id=${mediaId}`, { headers: hdr })
      .then((r) => r.json())
      .catch(() => null);
    const cover = pick(j?.data?.cover);
    if (cover) return cover;
  } catch {}
  try {
    const j = await fetch(
      `https://api.bilibili.com/x/v3/fav/resource/list?media_id=${mediaId}&pn=1&ps=1&keyword=&order=mtime&type=0&tid=0&platform=web&web_location=333.1387`,
      { headers: hdr },
    )
      .then((r) => r.json())
      .catch(() => null);
    return pick(j?.data?.info?.cover) || pick(j?.data?.medias?.[0]?.cover);
  } catch {
    return '';
  }
}

// ---- 解析记录（对应 2.x 的「解析记录」对话框）----
// 引擎本身不记解析历史，这份记录由 web 后端自己落盘：只存链接、标题与时间，
// 点一条就重新解析，不依赖会话快照，重启后仍然可用。
const HISTORY_FILE = join(DATA_DIR, 'web-parse-history.json');
const HISTORY_MAX = 100;

function loadHistory() {
  try {
    const raw = JSON.parse(readFileSync(HISTORY_FILE, 'utf8'));
    return Array.isArray(raw) ? raw.filter((x) => x && x.url) : [];
  } catch {
    return [];
  }
}

function saveHistory(items) {
  try {
    writeFileSync(HISTORY_FILE, JSON.stringify(items.slice(0, HISTORY_MAX), null, 2));
  } catch {
    // 数据目录不可写时不记历史，不影响解析本身
  }
}

/** 解析成功后记一条；同一链接只保留最近一次，重复解析会挪到最前。 */
function recordHistory(inputs, doc) {
  // 程序内部的伪链接（bili23://watch_later、bili23://history）不进解析记录：
  // 收藏页每次进去都会用它们解析一次，记进去只会把真正的解析记录顶下去
  const keep = inputs.filter((u) => !/^bili23:\/\//i.test(String(u)));
  if (!keep.length) return;
  const sources = Array.isArray(doc?.result?.sources) ? doc.result.sources : [];
  const at = Date.now();
  const items = loadHistory().filter((x) => !keep.includes(x.url));
  for (const url of keep) {
    const src = sources.find((s) => s && (s.input === url || s.url === url));
    items.unshift({
      url,
      title: String(src?.title || '').slice(0, 200),
      category: String(src?.category || ''),
      ts: at,
    });
  }
  saveHistory(items);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function baseEnv() {
  const env = { ...process.env, NO_COLOR: '1', BILI23_DATA_DIR: DATA_DIR };
  if (FFMPEG_DIR) env.BILI23_FFMPEG_DIR = FFMPEG_DIR;
  return env;
}

/** 跑一次 CLI，收集完整 stdout（--json） */
function runCliJson(args, { timeoutMs = 120000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(BILI, ['--data-dir', DATA_DIR, '--non-interactive', '--json', ...args], {
      env: baseEnv(),
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d) => (out += d.toString('utf8')));
    child.stderr.on('data', (d) => (err += d.toString('utf8')));
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ ok: false, exitCode: -1, error: String(e), stdout: out, stderr: err });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let doc = null;
      try {
        doc = JSON.parse(out.trim() || 'null');
      } catch {
        doc = null;
      }
      const failed = doc && doc.error ? doc.error : null;
      resolve({ ok: code === 0 && !failed, exitCode: code, doc, stdout: out, stderr: err });
    });
  });
}

/** 跑一次 CLI，逐行解析 --jsonl 事件并广播；返回的 done 在进程结束时 resolve */
function runCliStream(args, label) {
  const id = randomUUID();
  const job = { id, label, cmd: ['bili23', ...args].join(' '), status: 'running', startedAt: Date.now(), exitCode: null, tail: [] };
  jobs.set(id, job);
  broadcast('job/started', { id, label, cmd: job.cmd });
  let settle;
  job.done = new Promise((res) => (settle = res));

  const child = spawn(BILI, ['--data-dir', DATA_DIR, '--non-interactive', '--jsonl', ...args], {
    env: baseEnv(),
  });

  const handle = (buf) => {
    for (const line of buf.toString('utf8').split('\n')) {
      const text = line.trim();
      if (!text) continue;
      let evt;
      try {
        evt = JSON.parse(text);
      } catch {
        evt = { kind: 'raw', payload: { text } };
      }
      job.tail.push(evt);
      if (job.tail.length > 200) job.tail.shift();
      broadcast('job/event', { id, label, event: evt });
    }
  };

  let bufOut = '';
  let bufErr = '';
  child.stdout.on('data', (d) => {
    bufOut += d.toString('utf8');
    const idx = bufOut.lastIndexOf('\n');
    if (idx >= 0) {
      handle(bufOut.slice(0, idx + 1));
      bufOut = bufOut.slice(idx + 1);
    }
  });
  child.stderr.on('data', (d) => {
    bufErr += d.toString('utf8');
    const lines = bufErr.split('\n');
    bufErr = lines.pop() || '';
    for (const l of lines) {
      if (l.trim()) broadcast('job/log', { id, label, line: l });
    }
  });
  child.on('error', (e) => {
    job.status = 'error';
    job.exitCode = -1;
    broadcast('job/error', { id, label, error: String(e) });
    settle();
  });
  child.on('close', (code) => {
    if (bufOut.trim()) handle(bufOut);
    job.status = code === 0 ? 'completed' : 'failed';
    job.exitCode = code;
    job.endedAt = Date.now();
    broadcast('job/closed', { id, label, exitCode: code, status: job.status });
    settle();
  });

  return { id, status: job.status, done: job.done };
}

// ---------------------------------------------------------------------------
// 下载排队：引擎对同一个数据目录一次只允许一个进程跑任务（data/engine.lock），
// 而「下载」是用一个前台进程跑到结束的。UI 上一次勾多条时会连发多个 /api/download，
// 这里排队串行执行，避免后面的请求全部撞成 IO_ENGINE_BUSY。
// ---------------------------------------------------------------------------
const dlQueue = [];
let dlBusy = false;

// 引擎的 `task resume/retry` 会前台跑到结束，不能用一个请求等它（前端会 60 秒超时），
// 所以跟下载一样进串行队列，立刻返回 202，进展通过 SSE 推给前端。
const taskQueue = [];
let taskBusy = false;

function enqueueTaskCommand(args, label) {
  const item = { args, label, jobId: null, queuedAt: Date.now() };
  taskQueue.push(item);
  pumpTaskCommands();
  return item;
}

async function pumpTaskCommands() {
  if (taskBusy) return;
  taskBusy = true;
  try {
    while (taskQueue.length) {
      const it = taskQueue.shift();
      const h = runCliStream(it.args, it.label);
      it.jobId = h.id;
      await h.done;
    }
  } catch (e) {
    broadcast('job/error', { id: null, label: 'task queue', error: String(e) });
  } finally {
    taskBusy = false;
  }
}

function enqueueDownload(urls, extra) {
  const item = { urls, extra: extra || [], jobId: null, queuedAt: Date.now() };
  dlQueue.push(item);
  pumpDownloads();
  return item;
}

async function pumpDownloads() {
  if (dlBusy) return;
  dlBusy = true;
  try {
    while (dlQueue.length) {
      const it = dlQueue.shift();
      // 一个进程吃下全部链接：引擎按 download.max_concurrent_tasks 让这些任务并发，
      // 而不是每个链接各起一个进程被 dlQueue 串行掉（那样设置看起来就不生效了）
      const label = it.urls.length > 1 ? `download ${it.urls[0]} 等 ${it.urls.length} 个` : `download ${it.urls[0]}`;
      const h = runCliStream(['download', ...it.urls, ...it.extra], label);
      it.jobId = h.id;
      await h.done;
    }
  } catch (e) {
    broadcast('job/error', { id: null, label: 'download queue', error: String(e) });
  } finally {
    dlBusy = false;
  }
}

// ---------------------------------------------------------------------------
// 扫码登录：`bili23 login qr` 只认交互式终端，所以用 script(1) 包一层拿到 pty；
// 它把二维码以 Unicode 半块（▀▄█ 与空格）打到 stderr，这里还原成 0/1 矩阵给前端。
// ---------------------------------------------------------------------------
const QR_BLOCKS = new Set([' ', '\u2580', '\u2584', '\u2588']);
let qrJob = null; // { child, state, message, qr, tail, startedAt }

function stripAnsi(s) {
  return s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/\r/g, '');
}

/** 从含二维码的文本里挑出最长的「方块行」块，折成 0/1 矩阵（每个字符 = 上下两个模块） */
function parseQrMatrix(text) {
  const lines = stripAnsi(text).split('\n');
  let best = [];
  let cur = [];
  const flush = () => {
    if (cur.length > best.length) best = cur;
    cur = [];
  };
  for (const line of lines) {
    const chars = [...line];
    const isBlock = chars.length >= 15 && chars.every((c) => QR_BLOCKS.has(c));
    if (isBlock) cur.push(chars);
    else flush();
  }
  flush();
  if (!best.length) return null;
  const cols = Math.max(...best.map((r) => r.length));
  const modules = [];
  for (const line of best) {
    const top = [];
    const bottom = [];
    for (let x = 0; x < cols; x += 1) {
      const ch = line[x] ?? ' ';
      top.push(ch === '\u2580' || ch === '\u2588' ? 1 : 0);
      bottom.push(ch === '\u2584' || ch === '\u2588' ? 1 : 0);
    }
    modules.push(top, bottom);
  }
  return { rows: modules.length, cols, modules };
}

function stopQrLogin() {
  if (qrJob && qrJob.child.exitCode === null) {
    try {
      qrJob.child.kill('SIGTERM');
    } catch {}
    qrJob.state = 'cancelled';
    qrJob.message = '已取消';
  }
}

function startQrLogin() {
  stopQrLogin();
  // 已在登录状态就不必再扫
  const child = spawn('script', ['-qec', `${BILI} --data-dir ${DATA_DIR} login qr`, '/dev/null'], {
    env: baseEnv(),
  });
  const job = { child, state: 'waiting', message: '请用哔哩哔哩手机客户端扫码', qr: null, tail: '', startedAt: Date.now() };
  qrJob = job;

  let out = '';
  const feed = (chunk) => {
    out += chunk.toString('utf8');
    if (!job.qr) {
      const m = parseQrMatrix(out);
      if (m) job.qr = m;
    }
    const clean = stripAnsi(out);
    if (clean.includes('已扫码')) {
      job.state = 'scanned';
      job.message = '已扫码，请在手机上确认';
    }
    job.tail = clean.slice(-400);
  };
  child.stdout.on('data', feed);
  child.stderr.on('data', feed);

  // 最多等 30 秒拿到二维码（正常几百毫秒）
  return new Promise((resolve) => {
    const t0 = Date.now();
    const tick = () => {
      if (job.qr) {
        resolve({ ok: true, qr: job.qr });
        return;
      }
      if (job.child.exitCode !== null) {
        resolve({ ok: false, error: `二维码没生成出来：${job.tail.slice(-200)}` });
        return;
      }
      if (Date.now() - t0 > 30000) {
        stopQrLogin();
        resolve({ ok: false, error: '生成二维码超时' });
        return;
      }
      setTimeout(tick, 200);
    };
    tick();
  }).then((r) => {
    if (r.ok) {
      child.on('close', (code) => {
        // script(1) 被 kill 时也可能以 0 退出，取消必须以这里的标记为准
        if (job.state === 'cancelled') {
          job.message = '已取消';
          return;
        }
        if (code === 0) {
          job.state = 'ok';
          job.message = '登录成功';
          broadcast('login/ok', {});
        } else {
          job.state = 'error';
          job.message = `登录失败：${job.tail.slice(-200)}`;
        }
      });
    }
    return r;
  });
}

function broadcast(type, data) {
  const payload = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function json(res, code, body) {
  const text = JSON.stringify(body);
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  });
  res.end(text);
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('invalid json body'));
      }
    });
    req.on('error', reject);
  });
}

function authorized(req) {
  if (!AUTH_TOKEN) return true;
  const h = req.headers.authorization || '';
  return h === `Bearer ${AUTH_TOKEN}`;
}

async function serveStatic(req, res, pathname) {
  if (!existsSync(UI_DIR)) return json(res, 404, { error: 'ui not bundled' });
  let rel = pathname === '/' ? '/index.html' : pathname;
  let file = normalize(join(UI_DIR, rel));
  if (!file.startsWith(normalize(UI_DIR))) return json(res, 403, { error: 'forbidden' });
  if (!existsSync(file) || statSync(file).isDirectory()) {
    // SPA 回退
    file = join(UI_DIR, 'index.html');
    if (!existsSync(file)) return json(res, 404, { error: 'not found' });
  }
  res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
  createReadStream(file).pipe(res);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const p = url.pathname;
  const method = req.method || 'GET';

  try {
    if (!p.startsWith('/api/')) return serveStatic(req, res, p);

    if (!authorized(req)) return json(res, 401, { error: 'unauthorized' });

    // ---- 基础 ----
    if (p === '/api/health') {
      const v = await runCliJson(['version'], { timeoutMs: 15000 });
      return json(res, 200, {
        ok: true,
        engine: BILI,
        dataDir: DATA_DIR,
        version: v.doc?.result ?? null,
        engineOk: v.ok,
      });
    }

    if (p === '/api/doctor') {
      const r = await runCliJson(['doctor', '--offline'], { timeoutMs: 30000 });
      return json(res, 200, { ok: r.ok, exitCode: r.exitCode, doc: r.doc, stderr: r.stderr.slice(-2000) });
    }

    // ---- 版本 ----
    // `/api/health` 已经给出引擎版本；这里单独给一个"检查更新"（要联网，慢一些）
    if (p === '/api/version/check' && method === 'POST') {
      const r = await runCliJson(['version', '--check'], { timeoutMs: 60000 });
      return json(res, 200, { ok: r.ok, exitCode: r.exitCode, doc: r.doc, stderr: String(r.stderr || '').slice(-1000) });
    }

    // ---- 日志 ----
    // 只读 <data>/logs 下的文件；文件名必须在列出来的清单里，避免路径穿越
    if (p === '/api/logs') {
      const dir = join(DATA_DIR, 'logs');
      let entries = [];
      if (existsSync(dir)) {
        entries = readdirSync(dir)
          .filter((f) => !statSync(join(dir, f)).isDirectory())
          .map((f) => {
            const st = statSync(join(dir, f));
            return { name: f, size: st.size, mtime: st.mtimeMs };
          })
          .sort((a, b) => b.mtime - a.mtime);
      }
      return json(res, 200, { ok: true, dir, files: entries.slice(0, 200) });
    }
    if (p === '/api/logs/file') {
      const name = url.searchParams.get('name') || '';
      const tail = Math.min(2000, Number(url.searchParams.get('tail') || 200));
      const dir = join(DATA_DIR, 'logs');
      const safe = existsSync(dir)
        ? readdirSync(dir).filter((f) => !statSync(join(dir, f)).isDirectory())
        : [];
      if (!safe.includes(name)) return json(res, 400, { ok: false, error: 'unknown log file' });
      const text = readFileSync(join(dir, name), 'utf8');
      const lines = text.split('\n');
      const slice = lines.slice(Math.max(0, lines.length - tail - 1)).join('\n');
      return json(res, 200, { ok: true, name, size: text.length, tail: slice });
    }

    // ---- 登录 ----
    if (p === '/api/login/status') {
      const r = await runCliJson(['login', 'status'], { timeoutMs: 30000 });
      return json(res, 200, { ok: r.ok, doc: r.doc, stderr: r.stderr.slice(-1000) });
    }
    if (p === '/api/login/cookie' && method === 'POST') {
      const body = await readBody(req);
      if (!body.cookie) return json(res, 400, { error: 'cookie required' });
      const child = spawn(BILI, ['--data-dir', DATA_DIR, '--non-interactive', '--json', 'login', 'cookie', '-'], {
        env: baseEnv(),
      });
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.stdin.end(String(body.cookie));
      child.on('close', (code) => {
        let doc = null;
        try {
          doc = JSON.parse(out.trim());
        } catch {}
        json(res, code === 0 ? 200 : 400, { ok: code === 0, doc, stderr: err.slice(-1000) });
      });
      return;
    }
    // ---- 扫码登录 ----
    // CLI 的 `login qr` 要求交互式终端，容器里没有 TTY，用 script(1) 造一个；
    // QR 码本身由 CLI 以 Unicode 半块字符打到 stderr，这里解析成 01 矩阵交给前端画 SVG。
    if (p === '/api/login/qr' && method === 'POST') {
      const r = await startQrLogin();
      if (!r.ok) return json(res, 500, { ok: false, error: r.error });
      return json(res, 200, { ok: true, qr: r.qr, state: qrJob.state });
    }
    if (p === '/api/login/qr/state') {
      return json(res, 200, {
        ok: true,
        state: qrJob ? qrJob.state : 'idle',
        message: qrJob ? qrJob.message : '',
        running: !!qrJob && qrJob.child.exitCode === null,
      });
    }
    if (p === '/api/login/qr/cancel' && method === 'POST') {
      stopQrLogin();
      return json(res, 200, { ok: true });
    }

    if (p === '/api/login/logout' && method === 'POST') {
      const r = await runCliJson(['logout'], { timeoutMs: 30000 });
      return json(res, 200, { ok: r.ok, doc: r.doc });
    }

    // ---- 解析 / 下载 ----
    if (p === '/api/parse' && method === 'POST') {
      const body = await readBody(req);
      if (!body.url) return json(res, 400, { error: 'url required' });
      // 2.x 的「批量解析」：前端可能一次贴多行，这里拆成多个参数交给 `parse <链接…>`，
      // CLI 自己会在同一个会话里给出多个来源。超过 20 条只取前面 20 条，避免一次拉太久。
      const urls = [...new Set(String(body.url).split(/\r?\n|\s{2,}/).map((x) => x.trim()).filter(Boolean))].slice(0, 20);
      if (!urls.length) return json(res, 400, { error: 'url required' });
      const args = ['parse', ...urls];
      if (body.loadAll) args.push('--load-all');
      if (body.streams) args.push('--streams');
      const r = await runCliJson(args, { timeoutMs: 180000 });
      if (r.ok) recordHistory(urls, r.doc);
      return json(res, 200, { ok: r.ok, doc: r.doc, stderr: r.stderr.slice(-2000) });
    }
    if (p === '/api/download' && method === 'POST') {
      const body = await readBody(req);
      // 兼容单链接（url）与批量（urls）：批量时一个进程吃下全部链接，任务由引擎并发调度
      const urls = Array.isArray(body.urls)
        ? body.urls.map(String).filter(Boolean)
        : String(body.url || '').trim() ? [String(body.url)] : [];
      if (!urls.length) return json(res, 400, { error: 'url required' });
      // 排队（见 enqueueDownload）：立即返回，任务在后台按提交顺序逐个跑
      const it = enqueueDownload(urls, body.args);
      return json(res, 202, { ok: true, status: 'queued', id: it.jobId, queueDepth: dlQueue.length });
    }
    if (p === '/api/jobs') {
      return json(res, 200, {
        jobs: [...jobs.values()].map(({ tail, ...rest }) => ({ ...rest, lastEvents: tail.slice(-5) })),
      });
    }

    // ---- 封面代理 ----
    if (p === '/api/cover' && method === 'GET') {
      const u = String(url.searchParams.get('u') || '');
      if (!u || !hostAllowed(u)) return json(res, 400, { error: 'bad url' });
      const got = await enqueueCover(u);
      if (got.error || !got.buf) return json(res, 502, { error: got.error || 'no image' });
      res.writeHead(200, { 'content-type': got.type, 'cache-control': 'public, max-age=604800' });
      return res.end(got.buf);
    }
    if (p === '/api/cover/item' && method === 'GET') {
      const key = String(url.searchParams.get('key') || '');
      try {
        const u = await resolveCoverByKey(key);
        if (!u) return json(res, 404, { error: 'no cover' });
        const got = await enqueueCover(u);
        if (got.error || !got.buf) return json(res, 502, { error: got.error || 'no image' });
        res.writeHead(200, { 'content-type': got.type, 'cache-control': 'public, max-age=604800' });
        return res.end(got.buf);
      } catch (e) {
        return json(res, 502, { error: String(e?.message || e) });
      }
    }
    // 自己创建的收藏夹没有现成封面：`created/list-all` 不带 cover 字段，
    // 要先问 `fav/folder/info`（本人设过封面才有），没有再退到第一件投稿的封面。
    // 结果按 media_id 记一小时，避免每次翻页都打接口。
    if (p === '/api/favcover' && method === 'GET') {
      const mediaId = String(url.searchParams.get('media_id') || '').trim();
      if (!/^\d+$/.test(mediaId)) return json(res, 400, { error: 'bad media_id' });
      try {
        const hit = favCoverCache.get(mediaId);
        let coverUrl = hit && Date.now() - hit.at < 3600 * 1000 ? hit.url : '';
        if (!coverUrl) {
          // 同一张封面可能被重复请求（刷新、两个标签页），在查的时候共用一个 promise
          coverUrl = await favCoverInflight.get(mediaId) || (await rememberFavCover(mediaId));
        }
        if (!coverUrl) return json(res, 404, { error: 'no cover' });
        const got = await enqueueCover(coverUrl);
        if (got.error || !got.buf) return json(res, 502, { error: got.error || 'no image' });
        res.writeHead(200, { 'content-type': got.type, 'cache-control': 'public, max-age=604800' });
        return res.end(got.buf);
      } catch (e) {
        return json(res, 502, { error: String(e?.message || e) });
      }
    }

    // ---- 收藏夹清单（我创建的 / 我订阅的合集）----
    // 2.x 的 GUI 直接调 `x/v3/fav/folder/*`，3.x 的 CLI 只暴露了「解析某个收藏夹链接」，
    // 所以这一层由 web 后端补：用引擎自己存的 Cookie 去调官方 Web 接口，只读、只取自己的数据。
    //
    // collected/list 里混着两种东西，2026-12-04 实测确认：
    //   type=11 —— 列表 / 新版合集，id 是 media_id，用 `www.bilibili.com/list/ml{id}` 打开；
    //   type=21 —— 合集（ugc season），id 是 season_id，用 `space.bilibili.com/{mid}/lists/{id}?type=season` 打开。
    // 以前一律拼 `favlist?fid={id}`：type=21 的会被解析成别人的「默认收藏夹」、0 条目，点了等于打不开。
    // 另外只取第一页（ps=20）会把真正的合集挡在后面几页，所以这里翻页取全（上限 8 页）。
    if (p === '/api/favorites' && method === 'GET') {
      const acc = engineAccount();
      const ck = acc.cookie;
      const keys = Object.keys(engineRawKeys());
      if (!ck) return json(res, 200, { ok: false, error: 'no-cookie', folders: [], debug: { keys, file: process.env.BILI23_SECRET_FILE || join(DATA_DIR, 'credentials.json') } });
      const uid = acc.uid;
      if (!uid) return json(res, 200, { ok: false, error: 'no-uid', folders: [], debug: { keys, cookieKeys: ck.split(';').map((x) => x.split('=')[0].trim()).slice(0, 8) } });
      try {
        const hdr = { cookie: ck, referer: 'https://www.bilibili.com/', 'user-agent': UA, origin: 'https://www.bilibili.com' };
        // 收藏夹清单接口换过几版参数，逐个试，取第一个真的返回了列表的
        const createdUrls = [
          `https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=${uid}&platform=web&web_location=333.1387&jsonp=jsonp`,
          `https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=${uid}`,
          `https://api.bilibili.com/x/v2/fav/folder/created/list-all?up_mid=${uid}`,
        ];
        const dbg = { keys, tries: [], types: {}, cookieKeys: ck.split(';').map((x) => x.split('=')[0].trim()).slice(0, 8) };
        try {
          const nav = await fetch('https://api.bilibili.com/x/web-interface/nav', { headers: hdr }).then((r) => r.json());
          dbg.nav = { code: nav?.code, isLogin: nav?.data?.isLogin, mid: nav?.data?.mid, uname: String(nav?.data?.uname || '').slice(0, 20) };
        } catch (e) {
          dbg.nav = { error: String(e).slice(0, 60) };
        }
        // 打开某个收藏夹 / 合集用的地址：解析器认得的写法，不是网页里点一下的写法
        // （`favlist?fid=` 走 P10、`list/ml` 走 P10、`lists/{id}?type=season` 走 P18，三种都能被引擎解析）
        function favUrl({ kind, type, id, mid }) {
          if (!id) return '';
          if (kind === 'created') return `https://space.bilibili.com/${mid || uid}/favlist?fid=${id}`;
          if (type === '11') return `https://www.bilibili.com/list/ml${id}`;
          if (type === '21') return `https://space.bilibili.com/${mid}/lists/${id}?type=season`;
          return `https://space.bilibili.com/${mid}/favlist?fid=${id}`;
        }
        const folderOf = (f, kind) => {
          const id = String(f.id ?? f.media_id ?? '');
          const mid = String(f.mid ?? f.upper?.mid ?? uid);
          const type = f.type == null ? '' : String(f.type);
          const one = { kind, type, id, mid };
          return {
            ...one,
            name: String(f.title ?? f.name ?? ''),
            count: Number(f.media_count ?? f.cnt ?? 0),
            cover: String(f.cover ?? ''),
            private: Number(f.attr ?? 0) > 0,
            url: favUrl(one),
          };
        };
        const folders = [];
        for (const u of createdUrls) {
          const j = await fetch(u, { headers: hdr }).then((r) => r.json()).catch((e) => ({ error: String(e) }));
          const list = Array.isArray(j?.data?.list) ? j.data.list : Array.isArray(j?.data) ? j.data : [];
          list.forEach((f) => folders.push(folderOf(f, 'created')));
          dbg.tries.push({ kind: 'created', n: list.length, code: j?.code, msg: String(j?.message || j?.error || '').slice(0, 40) });
          if (list.length > 0) break;
        }
        // 我订阅的合集 / 别人公开的收藏夹：翻页取全（每页 20，上限 8 页）
        const PS = 20;
        let collectedTotal = 0;
        for (let pn = 1; pn <= 8; pn++) {
          const u = `https://api.bilibili.com/x/v3/fav/folder/collected/list?up_mid=${uid}&ps=${PS}&pn=${pn}&platform=web&web_location=333.1387`;
          const j = await fetch(u, { headers: hdr }).then((r) => r.json()).catch((e) => ({ error: String(e) }));
          const list = Array.isArray(j?.data?.list) ? j.data.list : [];
          if (pn === 1) {
            collectedTotal = Number(j?.data?.count ?? 0);
            dbg.tries.push({ kind: 'collected', n: list.length, code: j?.code, msg: String(j?.message || j?.error || '').slice(0, 40), count: collectedTotal });
          }
          if (!list.length) break;
          for (const f of list) {
            const one = folderOf(f, 'collected');
            if (one.type) dbg.types[one.type] = (dbg.types[one.type] || 0) + 1;
            folders.push(one);
          }
          if (list.length < PS) break;
        }
        dbg.collectedTotal = collectedTotal;
        // 收藏页一次要摆一百多张封面，浏览器只看得见最上面十几张；
        // 这里先把它们排进封面队列预热，滚下去时多半已经有缓存了（不阻塞本次响应）
        for (const f of folders.filter((x) => x.cover).slice(0, 16)) {
          enqueueCover(f.cover).catch(() => {});
        }
        // 封面不在这里逐个查（50 个收藏夹要打 50 次接口，页面会等几十秒）；
        // created 的列表接口本来就不带封面，前端用图标占位；collected 的列表接口自带封面，直接用。
        res.setHeader('cache-control', 'no-store');
        return json(res, 200, { ok: true, uid, total: collectedTotal, folders, debug: dbg });
      } catch (e) {
        return json(res, 200, { ok: false, error: String(e?.message || e), folders: [], debug: { keys: Object.keys(engineRawKeys()) } });
      }
    }

    // ---- 追番追剧（2.x 的收藏页有这个子菜单）----
    // `x/space/bangumi/follow/list` 需要 wbi 签名：用 nav 接口给的 img/sub key 拼 mixin 表再 md5。
    if (p === '/api/follows' && method === 'GET') {
      const acc = engineAccount();
      if (!acc.cookie) return json(res, 200, { ok: false, error: 'no-login', items: [] });
      try {
        const hdr = { cookie: acc.cookie, referer: 'https://www.bilibili.com/', 'user-agent': UA };
        const mixin = await wbiMixin(acc.cookie);
        const variants = [
          { name: 'wbi+platform', params: { vmid: acc.uid, type: '1', follow_status: '0', pn: '1', ps: '24', platform: 'web', web_location: '333.1387' } },
          { name: 'wbi', params: { vmid: acc.uid, type: '1', follow_status: '0', pn: '1', ps: '24' } },
          { name: 'plain', params: { vmid: acc.uid, type: '1', follow_status: '0', pn: '1', ps: '24' }, unsigned: true },
        ];
        const dbg = { mixinLen: mixin.length, tries: [] };
        let items = [];
        for (const v of variants) {
          const q = v.unsigned
            ? Object.keys(v.params).map((k) => `${k}=${encodeURIComponent(v.params[k])}`).join('&')
            : wbiSign(v.params, mixin);
          const j = await fetch(`https://api.bilibili.com/x/space/bangumi/follow/list?${q}`, { headers: hdr }).then((r) => r.json()).catch((e) => ({ error: String(e) }));
          const list = Array.isArray(j?.data?.list) ? j.data.list : [];
          dbg.tries.push({ v: v.name, code: j?.code, n: list.length, msg: String(j?.message || j?.error || '').slice(0, 30) });
          if (list.length) {
            items = list.map((x) => ({
              season_id: String(x.season_id ?? ''),
              title: String(x.title ?? ''),
              cover: String(x.cover ?? ''),
              progress: String(x.new_ep?.index_show ?? ''),
            }));
            break;
          }
        }
        res.setHeader('cache-control', 'no-store');
        return json(res, 200, { ok: items.length > 0, code: dbg.tries[0]?.code, error: items.length ? '' : String(dbg.tries[0]?.msg || ''), items, debug: dbg });
      } catch (e) {
        return json(res, 200, { ok: false, error: String(e?.message || e), items: [] });
      }
    }

    // ---- 目录浏览（设置里的「选择文件夹」用）----
    // 浏览的是**容器内**的路径，也就是引擎眼里的路径；顺带给出该目录所在文件系统的可用空间，
    // 对应 2.x 下载目录卡片里那句「{path}（可用 {free}）」。
    if (p === '/api/fs/dirs' && method === 'GET') {
      const dir = String(url.searchParams.get('path') || '').trim() || '/';
      try {
        const st = statSync(dir);
        if (!st.isDirectory()) return json(res, 200, { ok: false, path: dir, error: 'not a directory' });
        const dirs = readdirSync(dir, { withFileTypes: true })
          .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
          .map((e) => e.name)
          .sort((a, b) => a.localeCompare(b, 'en'));
        let free = null;
        try {
          const fsStat = statfsSync(dir);
          free = Number(fsStat.bavail) * Number(fsStat.bsize);
        } catch {}
        return json(res, 200, { ok: true, path: dir, parent: dirname(dir), dirs, free });
      } catch (e) {
        return json(res, 200, { ok: false, path: dir, error: String(e?.message || e) });
      }
    }

    // ---- 解析记录 ----
    if (p === '/api/history' && method === 'GET') {
      const limit = Math.min(100, Number(url.searchParams.get('limit') || 20));
      return json(res, 200, { ok: true, items: loadHistory().slice(0, limit) });
    }
    if (p === '/api/history/clear' && method === 'POST') {
      saveHistory([]);
      return json(res, 200, { ok: true });
    }

    // ---- 媒体库 ----
    // 一次给前端：list（分页）+ 前若干条的详情（含变体与文件）+ 根目录。
    // 详情是 N 次 `library item`，只读查询不受引擎锁限制，并发跑。
    if (p === '/api/library') {
      const limit = Math.min(200, Number(url.searchParams.get('limit') || 50));
      const detailCount = Math.min(24, Number(url.searchParams.get('items') || 12));
      const listP = runCliJson(['library', 'list', '--limit', String(limit)], { timeoutMs: 60000 });
      const rootsP = runCliJson(['library', 'roots'], { timeoutMs: 60000 });
      const list = await listP;
      const all = (list.doc?.result?.items ?? []).filter(Boolean);
      const picked = all.slice(0, detailCount);
      const details = await Promise.all(
        picked.map((it) =>
          runCliJson(['library', 'item', String(it.item_id)], { timeoutMs: 60000 })
            .then((r) => [String(it.item_id), r.doc?.result ?? null])
            .catch(() => [String(it.item_id), null]),
        ),
      );
      const byId = new Map(details);
      const rootsRes = await rootsP;
      const rootsRaw = rootsRes.doc?.result ?? null;
      const roots = Array.isArray(rootsRaw) ? rootsRaw : (rootsRaw?.roots ?? []);
      return json(res, 200, {
        ok: list.ok,
        items: all.map((it) => ({ ...it, detail: byId.get(String(it.item_id)) ?? null })),
        roots,
        truncated: all.length > picked.length,
        stderr: list.ok ? '' : String(list.stderr || '').slice(-1000),
      });
    }

    // ---- 媒体库：接管目录里已有的文件（合同 2.x 的数据目录）----
    // 3.x 的库只登记它自己下载过的东西；用户从 2.x 或别的工具存下来的文件要主动扫描。
    // `library adopt` 是只读扫描，不改动文件；识别不了的只计数，不会写库。
    if (p === '/api/library/adopt' && method === 'POST') {
      const body = await readBody(req);
      if (!body.dir) return json(res, 400, { error: 'dir required' });
      const r = await runCliJson(['library', 'adopt', String(body.dir)], { timeoutMs: 600000 });
      return json(res, 200, { ok: r.ok, doc: r.doc, stderr: r.stderr.slice(-1500) });
    }

    // ---- 任务 ----
    if (p === '/api/tasks') {
      const r = await runCliJson(['task', 'list', '--limit', String(url.searchParams.get('limit') || 100)], {
        timeoutMs: 30000,
      });
      return json(res, 200, { ok: r.ok, doc: r.doc });
    }
    const mTask = p.match(/^\/api\/tasks\/([^/]+)\/(pause|resume|retry|cancel|remove|get)$/);
    if (mTask && (method === 'POST' || method === 'GET')) {
      const [, id, action] = mTask;
      // resume / retry 是"跑起来"的命令：进队列后台执行，请求立刻返回
      if (action === 'resume' || action === 'retry') {
        const it = enqueueTaskCommand(['task', action, id], `task ${action} ${id}`);
        return json(res, 202, { ok: true, status: 'queued', id: it.jobId, queueDepth: taskQueue.length });
      }
      const args = action === 'get' ? ['task', 'get', id] : ['task', action, id];
      const r = await runCliJson(args, { timeoutMs: 60000 });
      return json(res, 200, { ok: r.ok, doc: r.doc, stderr: r.stderr.slice(-1000) });
    }
    if (p === '/api/tasks/run' && method === 'POST') {
      const body = await readBody(req);
      const args = ['task', 'run'];
      if (body.jobs) args.push('-j', String(body.jobs));
      return json(res, 202, runCliStream(args, 'task run'));
    }

    // ---- 配置 ----
    if (p === '/api/config' && method === 'GET') {
      // `config export` 给的是 TOML 文本（{toml: "..."}），前端要的是结构化配置，
      // 所以这里用 `config get`（不给 KEY）拿整份配置的 JSON。
      // 注意必须判 method：否则下面的 POST 写入分支永远走不到（之前就是这样把「保存」吞掉的）。
      const r = await runCliJson(['config', 'get'], { timeoutMs: 20000 });
      return json(res, 200, { ok: r.ok, doc: r.doc, stderr: String(r.stderr || '').slice(-800) });
    }
    if (p === '/api/config' && method === 'POST') {
      const body = await readBody(req);
      if (!body.key) return json(res, 400, { error: 'key required' });
      // CLI 的用法是 `config set <KEY> <VALUE>`（两个参数）；值由 CLI 按 JSON 解析，
      // true/false、数字直接生效，其余当字符串。
      const raw = typeof body.value === 'string' ? body.value : JSON.stringify(body.value);
      const r = await runCliJson(['config', 'set', body.key, String(raw ?? '')], { timeoutMs: 20000 });
      return json(res, 200, { ok: r.ok, doc: r.doc, stderr: String(r.stderr || '').slice(-800) });
    }

    // ---- SSE ----
    if (p === '/api/events') {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      res.write(`event: hello\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
      sseClients.add(res);
      const ping = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {}
      }, 15000);
      req.on('close', () => {
        clearInterval(ping);
        sseClients.delete(res);
      });
      return;
    }

    return json(res, 404, { error: `no route ${method} ${p}` });
  } catch (e) {
    return json(res, 500, { error: String(e?.message || e) });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[bili23-web] listening on :${PORT}`);
  console.log(`[bili23-web] engine=${BILI} data=${DATA_DIR} ui=${UI_DIR}`);
});
