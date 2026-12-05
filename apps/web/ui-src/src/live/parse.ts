/**
 * CLI（bili23 3.x）的 `parse --json` 结果 → UI 的 ParseSession 模型。
 *
 * 数据形状来自 `apps/cli/src/cmd/parse.rs` 的 `ParseReport`：
 *   { session_id, sources: SourceSummary[], items: NodeView[], streams? }
 * 条目是平铺的节点树（NodeView 带 parent_id / depth / kind），这里按 parent 重新组装成
 * UI 需要的「来源 → 分组 → 条目」结构。UI 里 demo 专用的字段（封面种子、库内状态等）给默认值。
 */
import type { Access, LibStatus, ParseGroup, ParseItem, ParseSession, ParseSource } from '../mock/parse';

export interface CliSource {
  source_id: string;
  input: string;
  url: string;
  title: string;
  category?: string;
  state?: string;
  error?: { code?: string; dev_message?: string };
  loaded_pages?: number[];
  page_size?: number | null;
  total_items?: number | null;
  exhausted?: boolean;
}

export interface CliNode {
  node_id: string;
  parent_id?: string | null;
  source_id: string;
  depth?: number;
  kind?: string;
  title: string;
  item_count?: number;
  item?: {
    order?: number;
    title?: string;
    duration?: number;
    cover?: string;
    badge?: string;
    availability?: string;
    bvid?: string;
    url?: string;
    pubtime?: number;
    source_key?: string;
  } | null;
}

export interface CliParseReport {
  session_id: string;
  sources: CliSource[];
  items: CliNode[];
}

/** 字符串 → 稳定的正整数（给封面占位图用，不引用外部图片） */
function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h % 99991) + 1;
}

function accessOf(availability?: string): Access {
  switch (availability) {
    case 'vip_only':
    case 'paid_only':
    case 'charge_only':
      return 'vip';
    case 'expired':
    case 'region_locked':
    case 'needs_login':
      return 'invalid';
    default:
      return 'ok';
  }
}

function itemOf(node: CliNode, order: number): ParseItem {
  const it = node.item ?? {};
  return {
    id: node.node_id,
    order: it.order ?? order,
    title: node.title || it.title || '(未命名)',
    duration: it.duration ?? 0,
    coverSeed: seedOf(it.cover || node.title || node.node_id),
    access: accessOf(it.availability),
    flags: it.badge ? [it.badge] : [],
    lib: 'none' as LibStatus,
    bvid: it.bvid || undefined,
    // 条目地址与封面地址来自引擎的 ParsedItem：番剧、课堂、合集条目的 url 不是 bvid 形式，
    // 建任务和"在浏览器中打开"都要用它
    url: it.url || undefined,
    coverUrl: it.cover || undefined,
    pubtime: it.pubtime || undefined,
  };
}

export function sessionFromCli(report: CliParseReport, sessionId?: string): ParseSession {
  const sources: ParseSource[] = (report.sources ?? []).map((src) => {
    const nodes = (report.items ?? []).filter((n) => n.source_id === src.source_id);
    const groupNodes = nodes.filter((n) => !n.item);
    const itemNodes = nodes.filter((n) => !!n.item);
    const groups: ParseGroup[] = [];

    // 1) 先按分组节点建组（保持后端顺序）
    const byId = new Map<string, ParseGroup>();
    for (const g of groupNodes) {
      const group: ParseGroup = {
        id: g.node_id,
        title: g.title || '全部',
        kind: 'section',
        items: [],
      };
      byId.set(g.node_id, group);
      groups.push(group);
    }

    // 2) 条目挂到自己的父分组；没有父分组的进默认组
    let fallback: ParseGroup | null = null;
    let order = 0;
    for (const n of itemNodes) {
      order += 1;
      const parent = n.parent_id ? byId.get(n.parent_id) : undefined;
      let target = parent;
      if (!target) {
        if (!fallback) {
          fallback = { id: `${src.source_id}-all`, title: src.title || '全部', kind: 'section', items: [] };
          groups.unshift(fallback);
        }
        target = fallback;
      }
      target.items.push(itemOf(n, order));
    }

    const state = src.state === 'failed' ? 'failed' : src.state === 'partial' ? 'partial' : 'loaded';
    return {
      id: src.source_id,
      url: src.url || src.input,
      title: src.title || src.input,
      kindLabel: src.category ?? '',
      upName: '',
      coverSeed: seedOf(src.url || src.title || src.source_id),
      state,
      error: src.error?.dev_message,
      pagesLoaded: src.loaded_pages?.length ?? 0,
      pagesTotal: src.page_size && src.total_items ? Math.ceil(src.total_items / src.page_size) : undefined,
      groups,
    } satisfies ParseSource;
  });

  const title = sources[0]?.title ?? '解析结果';
  return {
    id: sessionId ?? report.session_id,
    title,
    sources,
  };
}

/** 新建一个"解析中"的占位会话，拿到真实数据后再替换 */
export function pendingSession(url: string, id: string): ParseSession {
  return {
    id,
    title: url,
    sources: [
      {
        id: `${id}-src`,
        url,
        title: url,
        kindLabel: '',
        upName: '',
        coverSeed: seedOf(url),
        state: 'loading',
        groups: [],
      },
    ],
  };
}
