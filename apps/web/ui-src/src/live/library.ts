/**
 * CLI（bili23 3.x）的 `library list` + `library item` 结果 → 媒体库页的 Work 模型。
 *
 * 形状（crates/domain/src/library.rs）：
 *   LibraryListItem { item_id, source_key, content_kind, title, first_added_at_ms, status, variant_count }
 *   ItemDetail      { item_id, source_key, content_kind, title, status, variants: VariantView[] }
 *   VariantView     { variant_id, profile{kind,video_quality,video_codec,audio_quality,container}, status, files: FileView[] }
 *   FileView        { file_id, root_id, rel_path, path, role, size, state }
 */
import type { FileState, LibraryEntry, LibraryWork, Variant } from '../mock/library';

export interface CliFileView {
  file_id: number;
  root_id: number;
  rel_path: string;
  path: string;
  role?: string;
  size?: number;
  state: string;
}

export interface CliVariantProfile {
  kind?: string;
  video_quality?: string | null;
  video_codec?: string | null;
  audio_quality?: string | null;
  container?: string | null;
}

export interface CliVariantView {
  variant_id: number;
  profile?: CliVariantProfile | null;
  status?: string;
  files?: CliFileView[];
}

export interface CliItemDetail {
  item_id: string;
  source_key?: string;
  content_kind?: string;
  title?: string;
  status?: string;
  variants?: CliVariantView[];
}

export interface CliListItem {
  item_id: string;
  source_key?: string;
  content_kind?: string;
  title?: string;
  first_added_at_ms?: number;
  status?: string;
  variant_count?: number;
  detail?: CliItemDetail | null;
}

export interface CliRootView {
  root_id: number;
  path: string;
  label?: string | null;
  last_reachable_at_ms?: number | null;
  file_count?: number;
}

export interface CliLibraryResponse {
  ok: boolean;
  items: CliListItem[];
  roots: CliRootView[];
  truncated?: boolean;
  stderr?: string;
}

/** CLI 的文件状态 → 页面用的四态 */
function fileStateOf(state: string | undefined): FileState {
  switch (state) {
    case 'present':
      return 'present';
    case 'missing':
      return 'missing';
    case 'unreachable':
      return 'unreachable';
    default:
      return 'unknown';
  }
}

/** 内容类型 → 页面里那四个中文分类 */
function kindOf(kind: string | undefined): LibraryWork['kind'] {
  switch (kind) {
    case 'bangumi':
      return '番剧';
    case 'course':
    case 'music':
    case 'fav':
    case 'space':
    case 'history':
    case 'watch_later':
    case 'popular':
    case 'collection':
      return '合集';
    case 'ugc': {
      return '单个视频';
    }
    default:
      return '单个视频';
  }
}

function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h % 99991) + 1;
}

/** 变体的 profile → "1080P · AVC" 这样的标签 */
function profileLabel(p: CliVariantProfile | null | undefined): string {
  if (!p) return '未知版本';
  const bits: string[] = [];
  if (p.video_quality) bits.push(p.video_quality);
  if (p.video_codec) bits.push(String(p.video_codec).toUpperCase());
  if (!bits.length && p.audio_quality) bits.push(`音频 ${p.audio_quality}`);
  if (p.container) bits.push(String(p.container).toLowerCase());
  return bits.join(' · ') || '音频';
}

/** 一个变体 → 页面的 Variant（体积取该变体主文件之和，路径取第一个主文件） */
function variantOf(v: CliVariantView): { v: Variant; anyState: FileState } {
  const files = v.files ?? [];
  const main = files.filter((f) => (f.role ?? 'main') === 'main');
  const use = main.length ? main : files;
  const size = use.reduce((n, f) => n + (f.size ?? 0), 0);
  const states = use.map((f) => fileStateOf(f.state));
  const state: FileState = states.includes('unreachable')
    ? 'unreachable'
    : states.includes('missing')
      ? 'missing'
      : states.length && states.every((s) => s === 'present')
        ? 'present'
        : 'unknown';
  return {
    v: { label: profileLabel(v.profile), size, state, path: use[0]?.path ?? '' },
    anyState: state,
  };
}

export function worksFromCli(res: CliLibraryResponse | null | undefined, roots?: CliRootView[]): LibraryWork[] {
  const items = res?.items ?? [];
  const rootById = new Map((roots ?? res?.roots ?? []).map((r) => [String(r.root_id), r.path]));
  return items.map((it) => {
    const detail = it.detail;
    const variants = detail?.variants ?? [];
    const entries: LibraryEntry[] = variants.map((v) => {
      const { v: variant } = variantOf(v);
      return { id: `var-${v.variant_id}`, title: variant.label, variants: [variant] };
    });
    // 没拿到详情时，退化成一条占位条目，体积未知
    if (!entries.length) {
      entries.push({
        id: `item-${it.item_id}`,
        title: `变体 ${it.variant_count ?? 0} 个`,
        variants: [{ label: '详情未加载', size: 0, state: 'unknown', path: '' }],
      });
    }
    const firstFile = variants[0]?.files?.[0];
    const rootPath = firstFile ? (rootById.get(String(firstFile.root_id)) ?? '') : '';
    return {
      id: String(it.item_id),
      key: it.source_key || undefined,
      title: it.title || detail?.title || it.source_key || String(it.item_id),
      kind: kindOf(it.content_kind ?? detail?.content_kind),
      up: '',
      coverSeed: seedOf(it.source_key || it.title || String(it.item_id)),
      year: new Date(it.first_added_at_ms ?? Date.now()).getFullYear(),
      entries,
      root: rootPath,
      addedAt: it.first_added_at_ms ?? Date.now(),
    } satisfies LibraryWork;
  });
}

/**
 * 根目录 → 页面上的 ROOTS 形状（标签、是否在线）。
 *
 * 「在线」不能拿 last_reachable_at_ms 判断：刚登记的根目录还没做过检查，它是 null，
 * 但文件状态是 present。真正可靠的信号是文件状态——只有当这个根目录下有文件被判
 * unreachable 时才算不可达。
 */
export function rootsFromCli(
  roots: CliRootView[] | undefined,
  items: CliListItem[] = [],
): { path: string; online: boolean; label: string }[] {
  const unreachable = new Set<string>();
  for (const it of items) {
    for (const v of it.detail?.variants ?? []) {
      for (const f of v.files ?? []) {
        if (f.state === 'unreachable') unreachable.add(String(f.root_id));
      }
    }
  }
  return (roots ?? []).map((r) => ({
    path: r.path,
    online: !unreachable.has(String(r.root_id)),
    label: r.label || r.path,
  }));
}