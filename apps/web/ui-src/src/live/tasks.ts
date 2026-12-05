/**
 * CLI（bili23 3.x）的 `task list --json` 结果 → 下载页的 Task 模型。
 *
 * TaskSummary 形状（crates/domain/src/task.rs）：
 *   { id, state, title, content_kind, source_key, created_at_ms,
 *     completed_at_ms?, total_bytes?, done_bytes, final_path?, outcome? }
 */
import type { Task, TaskStatus } from '../mock/downloads';

export interface CliTaskSummary {
  id: string;
  state: string;
  title: string;
  content_kind?: string;
  source_key?: string;
  created_at_ms?: number;
  completed_at_ms?: number | null;
  total_bytes?: number | null;
  done_bytes?: number;
  final_path?: string | null;
  outcome?: unknown;
}

export interface CliTaskPage {
  items: CliTaskSummary[];
  next?: string | null;
}

function statusOf(state: string): TaskStatus {
  switch (state) {
    case 'queued':
      return 'queued';
    case 'downloading':
      return 'downloading';
    case 'merging':
    case 'integrating':
    case 'post_processing':
      return 'merging';
    case 'paused':
      return 'paused';
    case 'completed':
    case 'completed_with_warnings':
      return 'completed';
    case 'skipped':
      return 'skipped';
    case 'awaiting_decision':
      return 'queued';
    default:
      // failed / cancelled 等
      return 'failed';
  }
}

const KIND_LABEL: Record<string, string> = {
  ugc: '单个视频',
  bangumi: '番剧',
  course: '课程',
  music: '音乐',
  fav: '收藏夹',
  space: 'UP主空间',
  history: '历史记录',
  watch_later: '稍后再看',
  popular: '每周必看',
  interactive: '互动视频',
  movie: '电影',
};

/** 来源键 → 条目地址。任务库里只存来源键，2.x 的「重新解析」「在浏览器中打开」
 *  需要地址；按来源键的类型还原成 bilibili 的常规链接。 */
export function urlOfSourceKey(key?: string): string | undefined {
  if (!key) return undefined;
  let m = /^bili:ugc:(\d+):(\d+)$/.exec(key);
  if (m) return `https://www.bilibili.com/video/av${m[1]}`;
  m = /^bili:pgc:ep:(\d+)$/.exec(key);
  if (m) return `https://www.bilibili.com/bangumi/play/ep${m[1]}`;
  m = /^bili:pgc:ss:(\d+)$/.exec(key);
  if (m) return `https://www.bilibili.com/bangumi/play/ss${m[1]}`;
  m = /^bili:music:(\d+)$/.exec(key);
  if (m) return `https://www.bilibili.com/audio/au${m[1]}`;
  return undefined;
}

export function tasksFromCli(page: CliTaskPage | null | undefined): Task[] {
  const items = page?.items ?? [];
  return items.map((t, i) => {
    const total = t.total_bytes ?? 0;
    const done = t.done_bytes ?? 0;
    const state = String(t.state ?? '');
    const outcome = (t.outcome ?? null) as { message?: string; error?: { dev_message?: string } } | null;
    return {
      id: t.id,
      title: t.title || t.source_key || t.id,
      sub: t.content_kind ? (KIND_LABEL[t.content_kind] ?? t.content_kind) : '',
      kind: t.content_kind ? (KIND_LABEL[t.content_kind] ?? t.content_kind) : '单个视频',
      quality: '',
      size: total,
      progress: total > 0 ? Math.min(1, done / total) : 0,
      speed: 0,
      status: statusOf(state),
      coverSeed: (i % 9991) + 1,
      error: state === 'failed' ? outcome?.error?.dev_message ?? outcome?.message : undefined,
      stage: state === 'downloading' ? '下载中' : undefined,
      createdAt: t.created_at_ms ?? Date.now(),
      sourceKey: t.source_key,
      url: urlOfSourceKey(t.source_key),
      path: t.final_path ?? undefined,
    } satisfies Task;
  });
}
