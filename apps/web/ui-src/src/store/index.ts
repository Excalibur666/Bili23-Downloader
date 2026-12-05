/**
 * 前端状态（Zustand）。按 ADR-008，前端只持有视图状态、选中状态、表单草稿和动画状态；
 * demo 里的"业务结果"（解析、建任务、查重、命名渲染）全是模拟，P5 中改为调用 core。
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { CardStyle, ColorMode, DirectionId } from "../theme/directions";
import { initialSessions, morePages, sessionFromCollections, sessionFromUrl, suggestedSelection, type MyCollection, type ParseSession } from "../mock/parse";
import { makeTasks, type Task } from "../mock/downloads";
import { initialRules, type NamingRule } from "../mock/naming";
import { api } from "../api";
import { pendingSession, sessionFromCli, type CliParseReport } from "../live/parse";
import { tasksFromCli, type CliTaskPage } from "../live/tasks";
import { rootsFromCli, worksFromCli, type CliLibraryResponse } from "../live/library";
import type { LibraryWork } from "../mock/library";

/** 后端是否可达（决定解析/下载走真实 API 还是 demo 模拟数据） */
let live = false;
/** 页面按运行形态分叉时用（例如解析页：只对真实 bvid 投真任务） */
export const isLive = () => live;

/** 把引擎（CLI）的任务库同步到下载页；live 时它是任务的唯一事实来源 */
export function syncTasks() {
  if (!live) return;
  api
    .tasks(200)
    .then((r) => {
      const page = (r.doc?.result ?? null) as CliTaskPage | null;
      if (page && Array.isArray(page.items)) {
        useDownloads.setState({ tasks: tasksFromCli(page) });
      }
    })
    .catch(() => {
      /* 后端不可达：保持现状 */
    });
}

/**
 * 对引擎里的任务执行操作（暂停 / 继续 / 重试 / 取消 / 删除）。
 * 2.x 里这些按钮直接改本地下载器状态；这里必须落到引擎，否则下一次 syncTasks 会把界面改回来。
 */
export function engineTask(ids: string[], action: "pause" | "resume" | "retry" | "cancel" | "remove") {
  if (!live || !ids.length) return;
  Promise.allSettled(ids.map((id) => api.task(id, action))).then(() => syncTasks());
}

api
  .health()
  .then((h) => {
    live = !!h.ok;
    // 接到真实后端时先清掉 demo 的模拟任务与模拟解析会话，避免假数据和真数据混在一个界面里
    if (live) {
      useDownloads.setState({ tasks: [] });
      useParse.setState({ sessions: [], activeId: "", view: {}, selection: {} });
    }
    syncTasks();
    if (live) {
      void syncLibrary();
      connectEvents();
    }
  })
  .catch(() => {
    live = false;
  });


// ---- 媒体库（live 时读引擎的库；否则页面用 demo 数据） ----
interface LibraryState {
  works: LibraryWork[];
  roots: { path: string; online: boolean; label: string }[];
  loading: boolean;
  loaded: boolean;
  error: string;
}

export const useLibrary = create<LibraryState>(() => ({
  works: [],
  roots: [],
  loading: false,
  loaded: false,
  error: "",
}));

/** 拉一次媒体库（列表 + 前若干条详情 + 根目录） */
export async function syncLibrary(): Promise<void> {
  if (!live) return;
  useLibrary.setState({ loading: true });
  try {
    const res: CliLibraryResponse = await api.library(200, 24);
    useLibrary.setState({
      works: worksFromCli(res, res.roots),
      roots: rootsFromCli(res.roots, res.items),
      loading: false,
      loaded: true,
      error: res.ok ? "" : res.stderr || "读取媒体库失败",
    });
  } catch (e) {
    useLibrary.setState({ loading: false, error: String((e as Error).message || e) });
  }
}


export type Page = "parse" | "favorites" | "downloads" | "library" | "naming" | "settings";
export type ViewMode = "cards" | "tree";
export type MotionPref = "system" | "reduce" | "full";
/** 全局搜索选中某一项后，目标页面要定位的对象（页面挂载后读取并清空） */
export type SearchFocus =
  | { kind: "setting"; section: string; label: string }
  | { kind: "library"; id: string }
  | { kind: "task"; title: string }
  | { kind: "parseItem"; sessionId: string; itemId: string }
  /** 跳到收藏页的某个子菜单：folders / collected / follows / later / history */
  | { kind: "favorites"; section: string };
/** auto = 跟随主题风格（晴空展开、放映厅窄栏） */
export type NavStyle = "auto" | "rail" | "expanded";
/** 标题栏窗口按钮：auto = 按系统（macOS 红绿灯，其他系统用 Windows 式按钮）；demo 可在控制台强制切换 */
export type WindowControls = "auto" | "windows" | "mac";

interface UiState {
  page: Page;
  direction: DirectionId;
  mode: ColorMode | "system";
  motion: MotionPref;
  /** 自定义强调色（#RRGGBB）；null 表示用主题风格的默认色 */
  accent: string | null;
  /** auto = 跟随主题风格 */
  cardStyle: CardStyle | "auto";
  navStyle: NavStyle;
  windowControls: WindowControls;
  /** 解析结果的默认视图（设置 → 解析）；新开的标签用它，页面上临时切换不影响默认值 */
  defaultView: ViewMode;
  loggedIn: boolean;
  /** 引擎报回的账号信息（未登录时为 null） */
  profile: { uname?: string; face?: string; vip?: boolean } | null;
  loginOpen: boolean;
  firstRunOpen: boolean;
  demoPanelOpen: boolean;
  /** 下载按钮的"飞入"提示计数（每次建任务 +1，导航上的下载入口会弹跳一下） */
  downloadPulse: number;
  searchFocus: SearchFocus | null;
  setSearchFocus: (f: SearchFocus | null) => void;
  setPage: (p: Page) => void;
  setDirection: (d: DirectionId) => void;
  setMode: (m: ColorMode | "system") => void;
  setMotion: (m: MotionPref) => void;
  setAccent: (a: string | null) => void;
  setCardStyle: (c: CardStyle | "auto") => void;
  setNavStyle: (n: NavStyle) => void;
  setWindowControls: (w: WindowControls) => void;
  setDefaultView: (v: ViewMode) => void;
  setLoginOpen: (v: boolean) => void;
  setLoggedIn: (v: boolean) => void;
  setProfile: (p: UiState["profile"]) => void;
  setFirstRunOpen: (v: boolean) => void;
  setDemoPanelOpen: (v: boolean) => void;
  pulseDownload: () => void;
}

const params = new URLSearchParams(location.search);

/**
 * 纯界面偏好（主题风格、明暗、强调色、卡片样式、导航栏样式、动效）持久化到本地。
 * demo 用 localStorage；P5 按 ADR-008 写入数据目录下 GUI 专用的 `ui.json`（Tauri store 插件），不进 core 配置。
 */
export const useUi = create<UiState>()(
  persist(
    (set) => ({
      page: "parse",
      direction: "cinema",
      mode: "system",
      motion: "system",
      accent: null,
      cardStyle: "auto",
      navStyle: "auto",
      windowControls: "auto",
      defaultView: "cards",
      loggedIn: true,
      profile: null,
      loginOpen: false,
      firstRunOpen: false,
      demoPanelOpen: false,
      downloadPulse: 0,
      searchFocus: null,
      setSearchFocus: (searchFocus) => set({ searchFocus }),
      setPage: (page) => set({ page }),
      setDirection: (direction) => set({ direction }),
      setMode: (mode) => set({ mode }),
      setMotion: (motion) => set({ motion }),
      setAccent: (accent) => set({ accent }),
      setCardStyle: (cardStyle) => set({ cardStyle }),
      setNavStyle: (navStyle) => set({ navStyle }),
      setWindowControls: (windowControls) => set({ windowControls }),
      setDefaultView: (defaultView) => set({ defaultView }),
      setLoginOpen: (loginOpen) => set({ loginOpen }),
      setLoggedIn: (loggedIn) => set({ loggedIn }),
      setProfile: (profile) => set({ profile }),
      setFirstRunOpen: (firstRunOpen) => set({ firstRunOpen }),
      setDemoPanelOpen: (demoPanelOpen) => set({ demoPanelOpen }),
      pulseDownload: () => set((s) => ({ downloadPulse: s.downloadPulse + 1 })),
    }),
    {
      name: "b23-ui-demo",
      version: 5,
      partialize: (s) => ({ direction: s.direction, mode: s.mode, motion: s.motion, accent: s.accent, cardStyle: s.cardStyle, navStyle: s.navStyle, defaultView: s.defaultView, windowControls: s.windowControls }),
      // 旧版本的偏好（含已淘汰的"樱桃汽水"、没有"跟随主题风格"的导航栏）直接丢弃
      migrate: () => ({}),
    },
  ),
);

// 链接参数优先（用于截图与分享特定界面），例如 ?dir=fluent&mode=dark&page=library&card=below
{
  const p = Object.fromEntries(params.entries());
  const patch: Partial<UiState> = {};
  if (p.page) patch.page = p.page as Page;
  if (p.dir === "fluent" || p.dir === "cinema" || p.dir === "minimal") patch.direction = p.dir;
  if (p.mode === "light" || p.mode === "dark" || p.mode === "system") patch.mode = p.mode;
  if (p.card === "auto" || p.card === "overlay" || p.card === "below") patch.cardStyle = p.card;
  if (p.nav === "auto" || p.nav === "rail" || p.nav === "expanded") patch.navStyle = p.nav;
  if (p.os === "auto" || p.os === "windows" || p.os === "mac") patch.windowControls = p.os;
  if (p.accent) patch.accent = `#${p.accent.replace(/^#/, "")}`;
  if (p.login === "0") patch.loggedIn = false;
  if (p.dialog === "login") patch.loginOpen = true;
  if (p.dialog === "firstrun") patch.firstRunOpen = true;
  useUi.setState(patch);
}

interface ParseState {
  sessions: ParseSession[];
  activeId: string;
  view: Record<string, ViewMode>;
  selection: Record<string, Set<string>>;
  /** 正在"解析中"的新标签（演示骨架屏） */
  loadingIds: Set<string>;
  setActive: (id: string) => void;
  close: (id: string) => void;
  /** 一次关闭多个标签（关闭其他 / 右侧 / 全部）；当前标签被关掉时切到剩下的最近一个 */
  closeTabs: (ids: string[]) => void;
  /** 拖动标签调整顺序：把 id 移到 toId 所在的位置 */
  moveTab: (id: string, toId: string) => void;
  setView: (id: string, v: ViewMode) => void;
  setSelection: (id: string, sel: Set<string>) => void;
  toggle: (id: string, itemIds: string[], on: boolean) => void;
  openUrl: (url: string) => void;
  openCollections: (list: MyCollection[]) => void;
  /** 分页来源再加载 n 页（demo：约 0.8 秒后追加模拟数据） */
  loadPages: (sessionId: string, sourceId: string, n: number) => void;
  /** 把条目标记为"排队中"（点下载、加入下载队列后） */
  queueItems: (sessionId: string, itemIds: string[]) => void;
  /** 模拟下载推进：正在下载的条目进度增加，完成后变为已下载；每个标签同时最多 PER_TAB 个在下载，排队的依次补上 */
  tickItems: () => void;
}

/** 每个解析标签同时"正在下载"的条目数（demo 取 1，便于看到排队状态） */
const PER_TAB = 1;

type Item = ParseSession["sources"][number]["groups"][number]["items"][number];

/** 只替换有变化的条目（其余对象保持不变，卡片的 memo 不会无谓重绘） */
function mapItems(sess: ParseSession, fn: (it: Item) => Item): ParseSession {
  let changed = false;
  const sources = sess.sources.map((src) => {
    let sc = false;
    const groups = src.groups.map((g) => {
      let gc = false;
      const items = g.items.map((it) => {
        let next = fn(it);
        if (it.parts) {
          let pc = false;
          const parts = it.parts.map((p) => {
            const q = fn(p);
            if (q !== p) pc = true;
            return q;
          });
          if (pc) next = { ...next, parts };
        }
        if (next !== it) gc = true;
        return next;
      });
      if (!gc) return g;
      sc = true;
      return { ...g, items };
    });
    if (!sc) return src;
    changed = true;
    return { ...src, groups };
  });
  return changed ? { ...sess, sources } : sess;
}

const firstSessions = initialSessions();

export const useParse = create<ParseState>((set, get) => ({
  sessions: firstSessions,
  activeId: params.get("tab") ?? firstSessions[0].id,
  view: Object.fromEntries(firstSessions.map((s) => [s.id, (params.get("view") as ViewMode) ?? useUi.getState().defaultView])),
  selection: Object.fromEntries(firstSessions.map((s) => [s.id, suggestedSelection(s)])),
  loadingIds: new Set(),
  setActive: (activeId) => set({ activeId }),
  close: (id) =>
    set((s) => {
      const i = s.sessions.findIndex((x) => x.id === id);
      const sessions = s.sessions.filter((x) => x.id !== id);
      const activeId =
        s.activeId === id ? (sessions[Math.min(i, sessions.length - 1)]?.id ?? "") : s.activeId;
      return { sessions, activeId };
    }),
  moveTab: (id, toId) =>
    set((s) => {
      const from = s.sessions.findIndex((x) => x.id === id);
      const to = s.sessions.findIndex((x) => x.id === toId);
      if (from < 0 || to < 0 || from === to) return {};
      const sessions = [...s.sessions];
      const [x] = sessions.splice(from, 1);
      sessions.splice(to, 0, x);
      return { sessions };
    }),
  closeTabs: (ids) =>
    set((s) => {
      const gone = new Set(ids);
      const sessions = s.sessions.filter((x) => !gone.has(x.id));
      let activeId = s.activeId;
      if (gone.has(activeId)) {
        const i = s.sessions.findIndex((x) => x.id === activeId);
        const before = s.sessions.slice(0, i).reverse().find((x) => !gone.has(x.id));
        activeId = (before ?? sessions[0])?.id ?? "";
      }
      return { sessions, activeId };
    }),
  setView: (id, v) => set((s) => ({ view: { ...s.view, [id]: v } })),
  setSelection: (id, sel) => set((s) => ({ selection: { ...s.selection, [id]: sel } })),
  toggle: (id, itemIds, on) =>
    set((s) => {
      const next = new Set(s.selection[id]);
      itemIds.forEach((x) => (on ? next.add(x) : next.delete(x)));
      return { selection: { ...s.selection, [id]: next } };
    }),
  loadPages: (sessionId, sourceId, n) => {
    const patch = (fn: (src: ParseSession["sources"][number]) => ParseSession["sources"][number]) =>
      set((s) => ({
        sessions: s.sessions.map((x) => (x.id !== sessionId ? x : { ...x, sources: x.sources.map((src) => (src.id === sourceId ? fn(src) : src)) })),
      }));
    patch((src) => ({ ...src, state: "loading" }));
    setTimeout(
      () =>
        patch((src) => {
          const left = (src.pagesTotal ?? 0) - (src.pagesLoaded ?? 0);
          const k = Math.max(0, Math.min(n, left));
          const loaded = (src.pagesLoaded ?? 0) + k;
          return { ...src, groups: [...src.groups, ...morePages(src, k)], pagesLoaded: loaded, state: loaded >= (src.pagesTotal ?? 0) ? "loaded" : "partial" };
        }),
      800,
    );
  },
  queueItems: (sessionId, itemIds) => {
    const ids = new Set(itemIds);
    set((s) => ({
      sessions: s.sessions.map((x) =>
        x.id !== sessionId ? x : mapItems(x, (it) => (ids.has(it.id) && it.lib !== "downloading" ? { ...it, lib: "queued", progress: undefined, libNote: undefined } : it)),
      ),
    }));
  },
  tickItems: () =>
    set((s) => {
      const sessions = s.sessions.map((sess) => {
        let active = 0;
        // 先推进正在下载的
        let next = mapItems(sess, (it) => {
          if (it.lib !== "downloading") return it;
          const p = Math.min(1, (it.progress ?? 0) + 0.01 + Math.random() * 0.025);
          if (p >= 1) return { ...it, lib: "complete", libNote: "已下载", quality: "1080P", progress: undefined };
          active++;
          return { ...it, progress: p };
        });
        // 再让排队的依次开始
        if (active < PER_TAB) {
          let slots = PER_TAB - active;
          next = mapItems(next, (it) => (slots > 0 && it.lib === "queued" ? (slots--, { ...it, lib: "downloading", progress: 0 }) : it));
        }
        return next;
      });
      // 没有任何变化时不更新状态，避免整页每隔 0.6 秒重绘
      return sessions.every((x, i) => x === s.sessions[i]) ? {} : { sessions };
    }),
  openCollections: (list) => {
    if (!list.length) return;
    const sess = sessionFromCollections(list);
    set((s) => ({
      sessions: [...s.sessions, sess],
      activeId: sess.id,
      view: { ...s.view, [sess.id]: useUi.getState().defaultView },
      selection: { ...s.selection, [sess.id]: suggestedSelection(sess) },
    }));
  },
  openUrl: (url) => {
    // 后端可用时走真实解析；否则退回 demo 的模拟数据
    if (live) {
      const id = `live-${Date.now().toString(36)}`;
      const sess = pendingSession(url, id);
      set((s) => ({
        sessions: [...s.sessions, sess],
        activeId: id,
        view: { ...s.view, [id]: useUi.getState().defaultView },
        selection: { ...s.selection, [id]: new Set<string>() },
        loadingIds: new Set([...s.loadingIds, id]),
      }));
      api
        .parse(url)
        .then((r) => {
          const doc = r.doc;
          if (!r.ok || !doc || !doc.result) {
            const msg = doc?.error?.dev_message || r.stderr || '解析失败';
            throw new Error(msg);
          }
          const full = sessionFromCli(doc.result as CliParseReport, id);
          set((s) => ({
            sessions: s.sessions.map((x) => (x.id === id ? full : x)),
            selection: { ...s.selection, [id]: suggestedSelection(full) },
          }));
        })
        .catch((e: unknown) => {
          const msg = e instanceof Error ? e.message : String(e);
          set((s) => ({
            sessions: s.sessions.map((x) =>
              x.id !== id
                ? x
                : {
                    ...x,
                    sources: x.sources.map((src) => ({ ...src, state: 'failed' as const, error: msg })),
                  },
            ),
          }));
        })
        .finally(() => {
          set((s) => {
            const loadingIds = new Set(s.loadingIds);
            loadingIds.delete(id);
            return { loadingIds };
          });
        });
      return;
    }
    const n = get().sessions.length;
    const sess = sessionFromUrl(url, n);
    set((s) => ({
      sessions: [...s.sessions, sess],
      activeId: sess.id,
      view: { ...s.view, [sess.id]: useUi.getState().defaultView },
      selection: { ...s.selection, [sess.id]: suggestedSelection(sess) },
      loadingIds: new Set([...s.loadingIds, sess.id]),
    }));
    // 模拟解析耗时
    setTimeout(() => {
      set((s) => {
        const loadingIds = new Set(s.loadingIds);
        loadingIds.delete(sess.id);
        return { loadingIds };
      });
    }, 1100);
  },
}));

interface DownloadState {
  tasks: Task[];
  add: (titles: { title: string; sub: string; kind: string; coverSeed: number }[]) => void;
  setStatus: (ids: string[], status: Task["status"]) => void;
  remove: (ids: string[]) => void;
  tick: () => void;
}

export const useDownloads = create<DownloadState>((set) => ({
  // demo 用 1200 条模拟数据；接上后端后由 refreshTasks 覆盖成真实任务
  tasks: makeTasks(),
  add: (items) =>
    set((s) => ({
      tasks: [
        ...items.map((it, i) => ({
          id: `new${Date.now()}-${i}`,
          title: it.title,
          sub: it.sub,
          kind: it.kind,
          quality: "1080P 高码率 · AVC",
          size: (200 + i * 37) * 1024 * 1024,
          progress: 0,
          speed: 0,
          status: "queued" as const,
          coverSeed: it.coverSeed,
          createdAt: Date.now(),
        })),
        ...s.tasks,
      ],
    })),
  setStatus: (ids, status) =>
    set((s) => {
      const idSet = new Set(ids);
      return { tasks: s.tasks.map((t) => (idSet.has(t.id) ? { ...t, status, speed: 0 } : t)) };
    }),
  remove: (ids) =>
    set((s) => {
      const idSet = new Set(ids);
      return { tasks: s.tasks.filter((t) => !idSet.has(t.id)) };
    }),
  /** 模拟进度推进：同时最多 4 个下载中，完成后自动从排队中补位（排队约 150 个，够 demo 长时间演示） */
  tick: () =>
    set((s) => {
      let active = 0;
      const tasks = s.tasks.map((t) => {
        if (t.status === "downloading") {
          // 每个任务约 2～4 分钟下完，demo 能长时间保持有任务在下载
          const p = Math.min(1, t.progress + (0.002 + Math.random() * 0.006));
          active++;
          if (p >= 1) return { ...t, progress: 1, status: "merging" as const, speed: 0, stage: "合并音视频" };
          return { ...t, progress: p, speed: (4 + Math.random() * 12) * 1024 * 1024 };
        }
        if (t.status === "merging" && Math.random() < 0.08) return { ...t, status: "completed" as const, stage: undefined };
        return t;
      });
      if (active < 4) {
        const q = tasks.findIndex((t) => t.status === "queued");
        if (q >= 0) tasks[q] = { ...tasks[q], status: "downloading", stage: "视频流" };
      }
      return { tasks };
    }),
}));

interface NamingState {
  rules: NamingRule[];
  activeId: string;
  setActive: (id: string) => void;
  update: (rule: NamingRule) => void;
}

export const useNaming = create<NamingState>((set) => {
  const rules = initialRules();
  return {
    rules,
    activeId: rules[0].id,
    setActive: (activeId) => set({ activeId }),
    update: (rule) => set((s) => ({ rules: s.rules.map((r) => (r.id === rule.id ? rule : r)) })),
  };
});

/**
 * 从引擎读登录状态。扫码登录是在另一个进程里完成的，页面开着的时候状态会变，
 * 所以不只启动时读一次：窗口获得焦点、以及每 60 秒都再确认一次。
 */
export async function syncLoginStatus(): Promise<boolean> {
  try {
    const r = await api.loginStatus();
    const res = (r.doc?.result ?? null) as null | { logged_in?: boolean; loggedIn?: boolean; uname?: string; face?: string; vip?: boolean };
    const ok = !!res && (Boolean(res.logged_in ?? res.loggedIn) || !!res.uname);
    useUi.setState({
      loggedIn: ok,
      profile: ok ? { uname: res?.uname, face: res?.face, vip: !!res?.vip } : null,
    });
    return ok;
  } catch {
    /* 后端不可达：保持现状，不假装已登录 */
    return false;
  }
}

if (typeof window !== 'undefined') {
  void syncLoginStatus();
  window.addEventListener('focus', () => void syncLoginStatus());
  window.setInterval(() => void syncLoginStatus(), 60000);
}

// 接上后端时：订阅 `/api/events`，任务有动静就立刻同步（CLI 的任务库仍是唯一事实来源）。
// 轮询退化成兜底（20 秒），用于事件流被网关掐断的情况。
let eventSource: EventSource | null = null;
let refreshTimer: number | null = null;

function scheduleTaskRefresh() {
  if (typeof window === 'undefined' || refreshTimer !== null) return;
  refreshTimer = window.setTimeout(() => {
    refreshTimer = null;
    syncTasks();
  }, 700);
}

function connectEvents() {
  if (!live || typeof window === 'undefined' || typeof EventSource === 'undefined') return;
  if (eventSource) return;
  try {
    const es = new EventSource('/api/events');
    eventSource = es;
    // 下载任务的进展、结束、日志都会落到这三个事件上
    es.addEventListener('job/event', scheduleTaskRefresh);
    es.addEventListener('job/closed', scheduleTaskRefresh);
    es.addEventListener('job/started', scheduleTaskRefresh);
    es.onerror = () => {
      // 浏览器会自己重连；连接被彻底关掉时允许下次重试
      if (es.readyState === EventSource.CLOSED) eventSource = null;
    };
  } catch {
    eventSource = null;
  }
}

if (typeof window !== 'undefined') {
  setInterval(() => {
    syncTasks();
    connectEvents();
  }, 20000);
}
