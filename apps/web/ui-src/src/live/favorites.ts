/**
 * 收藏页的数据源：`/api/favorites`（我创建的收藏夹 + 我订阅的合集）与 `/api/follows`（追番追剧）。
 *
 * 两个接口分开请求：收藏夹清单先到就先显示，追番要多一次 wbi 握手，慢一些。
 * 结果缓存在这里（默认 2 分钟），切页面不重复打接口；点了刷新才重取。
 * 每个条目都带后端算好的 `url`——合集与收藏夹的地址形式不一样，别在界面里自己拼。
 */
import { create } from 'zustand';
import { api } from '../api';
import type { CliNode, CliParseReport } from './parse';

export interface FavFolder {
  /** created = 我创建的收藏夹；collected = 我订阅的合集 / 收藏的别人的收藏夹 */
  kind: 'created' | 'collected';
  /** 后端给的原始类型：11 = 列表/新版合集，21 = 合集（ugc season），created 为空 */
  type: string;
  id: string;
  mid: string;
  name: string;
  count: number;
  cover: string;
  /** 交给解析器打开用的地址（不是网页里手点的那个写法） */
  url: string;
}

/** 稍后再看 / 历史记录的条目（引擎解析出来的，和解析页看到的是同一份） */
export interface FavEntry {
  id: string;
  title: string;
  cover: string;
  duration: number;
  /** 打开它用的地址（投稿是 video 链接，番剧条目是 ep 链接） */
  url: string;
}

/** 这两个入口直接用引擎的伪链接解析一次，省得用户再点一遍 */
export type QuickKind = 'later' | 'history';

const QUICK_LINK: Record<QuickKind, string> = {
  later: 'bili23://watch_later',
  history: 'bili23://history',
};

export interface FavFollow {
  season_id: string;
  title: string;
  cover: string;
  progress: string;
}

const TTL = 2 * 60 * 1000;

interface FavState {
  loaded: boolean;
  loading: boolean;
  error: string;
  at: number;
  folders: FavFolder[];
  follows: FavFollow[];
  followsLoading: boolean;
  followsAt: number;
  /** 稍后再看 / 历史记录：进页面就先解析出清单，点条目直接开解析标签 */
  quick: Record<QuickKind, { loading: boolean; error: string; at: number; items: FavEntry[] }>;
  load: (force?: boolean) => Promise<void>;
  loadFollows: (force?: boolean) => Promise<void>;
  loadQuick: (kind: QuickKind, force?: boolean) => Promise<void>;
}

const emptyQuick = () => ({ loading: false, error: '', at: 0, items: [] as FavEntry[] });

/** 引擎的 ParseReport → 一列可点的条目 */
function entriesOf(report: CliParseReport | undefined): FavEntry[] {
  const out: FavEntry[] = [];
  for (const n of report?.items ?? []) {
    const it = n.item as CliNode['item'];
    if (!it) continue;
    const url = it.url || (it.bvid ? `https://www.bilibili.com/video/${it.bvid}` : '');
    if (!url) continue;
    out.push({
      id: n.node_id,
      title: it.title || n.title || '(未命名)',
      cover: it.cover || '',
      duration: it.duration ?? 0,
      url,
    });
  }
  return out;
}

export const useFav = create<FavState>()((set, get) => ({
  loaded: false,
  loading: false,
  error: '',
  at: 0,
  folders: [],
  follows: [],
  followsLoading: false,
  followsAt: 0,
  quick: { later: emptyQuick(), history: emptyQuick() },

  load: async (force = false) => {
    const s = get();
    if (s.loading) return;
    if (!force && s.loaded && Date.now() - s.at < TTL) return;
    set({ loading: true, error: '' });
    try {
      const r = await api.favorites();
      set({
        folders: (r.folders ?? []) as FavFolder[],
        loaded: true,
        at: Date.now(),
        error: r.ok ? '' : r.error === 'no-login' ? '引擎里没有可用的登录凭据' : (r.error ?? '读取失败'),
      });
    } catch (e) {
      set({ error: String((e as Error).message || e) });
    } finally {
      set({ loading: false });
    }
  },

  loadFollows: async (force = false) => {
    const s = get();
    if (s.followsLoading) return;
    if (!force && s.followsAt && Date.now() - s.followsAt < TTL) return;
    set({ followsLoading: true });
    try {
      const r = await api.follows();
      set({ follows: (r.items ?? []) as FavFollow[], followsAt: Date.now() });
    } catch {
      set({ follows: [], followsAt: Date.now() });
    } finally {
      set({ followsLoading: false });
    }
  },

  loadQuick: async (kind, force = false) => {
    const s = get();
    const cur = s.quick[kind];
    if (cur.loading) return;
    if (!force && cur.at && Date.now() - cur.at < TTL) return;
    const patch = (v: Partial<{ loading: boolean; error: string; at: number; items: FavEntry[] }>) =>
      set({ quick: { ...get().quick, [kind]: { ...get().quick[kind], ...v } } });
    patch({ loading: true, error: '' });
    try {
      const r = await api.parse(QUICK_LINK[kind]);
      const report = r.doc?.result as CliParseReport | undefined;
      const err = r.doc?.error?.dev_message || r.stderr || (r.ok ? '' : '解析失败');
      patch({ items: report ? entriesOf(report) : [], error: report ? '' : err, at: Date.now() });
    } catch (e) {
      patch({ items: [], error: String((e as Error).message || e), at: Date.now() });
    } finally {
      patch({ loading: false });
    }
  },
}));