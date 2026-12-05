/**
 * 引擎设置：直接读写 `bili23 config` 里的真实配置键（ADR：前端不做业务判断，只做表单）。
 *
 * - 值从 `/api/config`（引擎的 `config get`）读；
 * - 改动时调 `/api/config` POST → 引擎 `config set <KEY> <VALUE>`，写入 <data-dir>/config/config.toml；
 * - 只有 `apply`（重启后生效）以外的键需要重启的，引擎会在返回里带 restart_required，这里提示。
 *
 * 控件形态与 2.x 的设置卡片对齐：
 *   目录 → 文件夹选择对话框（含可用空间）· 枚举 → 下拉 · 数值 → 滑杆 · 优先级/镜像 → 「配置…」对话框 · 布尔 → 开关。
 */
import { useCallback, useEffect, useState } from "react";
import { Button, Input, MessageBar, MessageBarBody, Option, Dropdown, SpinButton, Switch, Text, tokens } from "@fluentui/react-components";
import { api } from "../api";
import { isLive } from "../store";
import { DirPickerDialog, FormatPicker, ListEditorDialog, PriorityDialog, SliderField } from "./EngineDialogs";

type Kind = "text" | "number" | "float" | "switch" | "select" | "list" | "dir" | "slider" | "priority" | "formats";

interface Spec {
  key: string;
  label: string;
  desc?: string;
  kind: Kind;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
}

/** 画质 / 音质 / 编码的码表来自引擎（domain/src/quality.rs），界面译名沿用 2.x 的叫法 */
const QUALITY_OPTIONS = [
  { value: "8K", label: "8K 超高清" },
  { value: "DOLBY_VISION", label: "杜比视界" },
  { value: "HDR", label: "HDR 真彩" },
  { value: "4K_SDR", label: "4K SDR 增强" },
  { value: "4K", label: "4K 超高清" },
  { value: "1080P60", label: "1080P 60帧" },
  { value: "1080P+", label: "1080P 高码率" },
  { value: "AI", label: "智能修复" },
  { value: "1080P", label: "1080P 高清" },
  { value: "720P", label: "720P 准高清" },
  { value: "480P", label: "480P 标清" },
  { value: "360P", label: "360P 流畅" },
];

const AUDIO_OPTIONS = [
  { value: "HI_RES", label: "Hi-Res 无损" },
  { value: "DOLBY_ATMOS", label: "杜比全景声" },
  { value: "192K", label: "192K" },
  { value: "132K", label: "132K" },
  { value: "64K", label: "64K" },
];

const CODEC_OPTIONS = [
  { value: "AVC", label: "AVC/H.264" },
  { value: "HEVC", label: "HEVC/H.265" },
  { value: "AV1", label: "AV1" },
];

const SPECS: Record<string, Spec[]> = {
  download: [
    // 2.x：DownloadPathSettingCard —— 点一下选文件夹，卡片上显示路径与可用空间
    { kind: "dir", key: "download.default_dir", label: "默认保存位置", desc: "下载没有指定目录时用这里；点击选择文件夹" },
    // 2.x：DownloadConcurrencySettingCard —— 线程数、并行下载都是滑杆
    { kind: "slider", key: "download.max_concurrent_tasks", label: "同时下载的任务数", desc: "单个任务通常已能跑满带宽", min: 1, max: 10 },
    { kind: "slider", key: "download.connections_per_task", label: "单任务连接数", desc: "每个任务用几条连接", min: 1, max: 16 },
    { kind: "slider", key: "download.auto_retry_max_attempts", label: "失败自动重试次数", desc: "连续失败这么多次后交给人工处理", min: 0, max: 10 },
    {
      kind: "select",
      key: "download.streams",
      label: "下载内容",
      options: [
        { value: "av", label: "音视频（正常下载）" },
        { value: "video-only", label: "只下视频流" },
        { value: "audio-only", label: "只下音频流" },
        { value: "none", label: "只下附加内容（弹幕/字幕/封面）" },
      ],
    },
    { kind: "switch", key: "download.fallback_other_codec", label: "首选编码不可用时用其它编码" },
    // 2.x：PrioritySettingCard —— 三个「自定义…」，拖序列对话
    { kind: "priority", key: "stream.video_quality_priority", label: "画质优先级", desc: "越靠上越优先；只能取当前账号能播放的档位", options: QUALITY_OPTIONS },
    { kind: "priority", key: "stream.audio_quality_priority", label: "音质优先级", desc: "越靠上越优先", options: AUDIO_OPTIONS },
    { kind: "priority", key: "stream.video_codec_priority", label: "编码优先级", desc: "越靠上越优先", options: CODEC_OPTIONS },
    // 2.x：SpeedLimitSettingDialog —— 开关 + 数值
    { kind: "float", key: "download.speed_limit_mib_s", label: "限速（MiB/s）", desc: "留空即不限速；只能填正数" },
  ],
  postprocess: [
    {
      kind: "select",
      key: "postprocess.container",
      label: "容器格式",
      options: [
        { value: "mp4", label: "MP4" },
        { value: "mkv", label: "MKV" },
      ],
    },
    { kind: "switch", key: "postprocess.merge", label: "合并音视频", desc: "关闭后保留分离的音视频文件" },
    { kind: "number", key: "postprocess.max_concurrent_ffmpeg", label: "同时合并数", min: 1, max: 8 },
    { kind: "switch", key: "postprocess.m4a_to_mp3", label: "M4A 转 MP3" },
  ],
  extras: [
    // 2.x：DanmakuSettingCard 用下拉选格式；引擎这一项是多值，所以用多选下拉
    {
      kind: "formats",
      key: "extras.danmaku_formats",
      label: "弹幕格式",
      desc: "可多选；不选即不下载弹幕",
      options: [
        { value: "ass", label: "ass" },
        { value: "xml", label: "xml" },
        { value: "json", label: "json" },
      ],
    },
    { kind: "switch", key: "extras.subtitles", label: "下载字幕" },
    {
      kind: "select",
      key: "extras.subtitle_format",
      label: "字幕格式",
      options: ["srt", "ass", "lrc", "txt", "json"].map((v) => ({ value: v, label: v })),
    },
    { kind: "switch", key: "extras.embed_subtitles", label: "字幕嵌入视频" },
    { kind: "switch", key: "extras.chapters", label: "写入章节信息" },
    { kind: "switch", key: "extras.cover", label: "下载封面" },
    {
      kind: "select",
      key: "extras.cover_format",
      label: "封面格式",
      options: ["jpg", "png", "webp", "avif"].map((v) => ({ value: v, label: v })),
    },
    { kind: "switch", key: "extras.embed_cover", label: "封面嵌入视频" },
    { kind: "switch", key: "extras.nfo", label: "写 NFO（媒体服务器元数据）" },
    { kind: "switch", key: "extras.json_metadata", label: "写 JSON 元数据" },
  ],
  library: [
    {
      kind: "select",
      key: "library.dedup.same_variant",
      label: "库中已有同一版本时",
      options: [
        { value: "skip", label: "跳过" },
        { value: "keep_both", label: "另存一份" },
        { value: "replace", label: "替换" },
        { value: "ask", label: "询问" },
      ],
    },
    {
      kind: "select",
      key: "library.dedup.other_variant",
      label: "库中已有其它版本（画质/编码不同）时",
      options: [
        { value: "skip", label: "跳过" },
        { value: "keep_both", label: "下载为新版本" },
        { value: "replace", label: "替换" },
        { value: "ask", label: "询问" },
      ],
    },
    {
      kind: "select",
      key: "library.dedup.missing",
      label: "文件以前下过、现在不在了时",
      options: [
        { value: "skip", label: "跳过" },
        { value: "proceed", label: "直接重新下载" },
        { value: "ask", label: "询问" },
      ],
    },
    {
      kind: "select",
      key: "library.dedup.unreachable",
      label: "文件在无法访问的位置时",
      options: [
        { value: "skip", label: "跳过" },
        { value: "proceed", label: "直接重新下载" },
        { value: "ask", label: "询问" },
      ],
    },
  ],
  network: [
    {
      kind: "select",
      key: "network.proxy.mode",
      label: "代理",
      options: [
        { value: "system", label: "跟随系统" },
        { value: "disabled", label: "不使用代理" },
        { value: "manual", label: "自定义（填下面的地址）" },
      ],
    },
    { kind: "text", key: "network.proxy.url", label: "代理地址", desc: "例如 http://127.0.0.1:7890；不能带用户名密码" },
    { kind: "switch", key: "network.http2", label: "启用 HTTP/2" },
    { kind: "number", key: "network.api_max_concurrency", label: "API 并发数", min: 1, max: 16 },
    { kind: "text", key: "network.user_agent", label: "User-Agent", desc: "一般不用改" },
    // 2.x：CDNSettingCard 的「配置…」对话框 —— 列表 + 顺序
    { kind: "list", key: "download.cdn_mirrors_cn", label: "国内 CDN 镜像", desc: "自定义镜像主机名，留空即不用镜像" },
    { kind: "list", key: "download.cdn_mirrors_ov", label: "海外 CDN 镜像", desc: "自定义镜像主机名，留空即不用镜像" },
  ],
  parse: [
    { kind: "number", key: "parse.page_interval_ms", label: "翻页间隔（毫秒）", min: 0, max: 10000 },
    { kind: "number", key: "parse.batch_interval_ms", label: "批次间隔（毫秒）", min: 0, max: 10000 },
    { kind: "number", key: "parse.auto_locate_max_pages", label: "自动定位最多翻页", min: 1, max: 200 },
    { kind: "switch", key: "parse.restore_sessions", label: "启动时恢复上次的解析会话" },
    { kind: "switch", key: "parse.background_resolve", label: "后台解析" },
    { kind: "number", key: "parse.dormant_after_minutes", label: "会话休眠时间（分钟）", min: 1, max: 1440 },
  ],
  advanced: [
    {
      kind: "select",
      key: "postprocess.ffmpeg_source",
      label: "FFmpeg",
      options: [
        { value: "bundled", label: "随应用附带" },
        { value: "system", label: "系统 PATH" },
        { value: "custom", label: "自定义目录" },
      ],
    },
    { kind: "dir", key: "postprocess.ffmpeg_dir", label: "FFmpeg 目录", desc: "ffmpeg_source=custom 时使用；点击选择文件夹" },
    { kind: "switch", key: "update.include_prerelease", label: "检查更新时包含预览版" },
  ],
};

function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined), obj);
}

function toDisplay(v: unknown, kind: Kind): string {
  if (v === null || v === undefined) return "";
  if (kind === "list" || kind === "priority" || kind === "formats") return Array.isArray(v) ? v.join(",") : String(v);
  return String(v);
}

function toWire(kind: Kind, raw: string | number | boolean | string[]): string | number | boolean {
  if (kind === "switch") return !!raw;
  if (kind === "number") return Number(raw);
  if (kind === "float") {
    const t = String(raw).trim();
    if (t === "" || t === "null") return "null";
    return String(Number(t));
  }
  if (kind === "list" || kind === "priority" || kind === "formats") {
    const arr = Array.isArray(raw) ? raw : String(raw).split(",").map((x) => x.trim()).filter(Boolean);
    return JSON.stringify(arr);
  }
  return String(raw);
}

function Row({ label, desc, settingKey, children }: { label: string; desc?: string; settingKey?: string; children: React.ReactNode }) {
  return (
    <div
      data-setting={settingKey}
      style={{ display: "flex", alignItems: "flex-start", gap: 16, padding: "10px 0", borderBottom: `1px solid ${tokens.colorNeutralStroke3}` }}
    >
      <div style={{ flex: 1, minWidth: 220 }}>
        <Text weight="semibold">{label}</Text>
        {desc && (
          <Text size={200} block style={{ color: tokens.colorNeutralForeground3 }}>
            {desc}
          </Text>
        )}
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", paddingTop: 2, paddingRight: 10 }}>{children}</div>
    </div>
  );
}

export function EngineSettings({ group }: { group: keyof typeof SPECS }) {
  const specs = SPECS[group];
  const [cfg, setCfg] = useState<Record<string, unknown> | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err" | "info"; text: string }>({ kind: "info", text: "" });
  // 一个组件里同时最多开一个对话框：记录当前打开的是哪个键
  const [dialog, setDialog] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api.config();
      const c = (r.doc?.result ?? null) as Record<string, unknown> | null;
      setCfg(c ?? {});
      const d: Record<string, string> = {};
      for (const sp of specs) d[sp.key] = toDisplay(getPath(c, sp.key), sp.kind);
      setDraft(d);
    } catch (e) {
      setMsg({ kind: "err", text: `读配置失败：${String((e as Error).message || e)}` });
    }
  }, [specs]);

  useEffect(() => {
    if (isLive()) void load();
  }, [load]);

  if (!isLive()) {
    return (
      <MessageBar intent="info">
        <MessageBarBody>未连接引擎（demo 模式），这些设置项不可用。</MessageBarBody>
      </MessageBar>
    );
  }

  const commit = async (sp: Spec, raw: string | number | boolean | string[]) => {
    setBusy(sp.key);
    try {
      const r = await api.setConfig(sp.key, toWire(sp.kind, raw) as string | number | boolean);
      if (!r.ok) throw new Error((r as { stderr?: string }).stderr || "引擎拒绝了这次修改");
      setMsg({ kind: "ok", text: `已保存 ${sp.key}` });
      await load();
    } catch (e) {
      setMsg({ kind: "err", text: `保存失败：${String((e as Error).message || e)}` });
      await load();
    } finally {
      setBusy(null);
    }
  };

  const list = (key: string): string[] => {
    const v = getPath(cfg, key);
    return Array.isArray(v) ? v.map(String) : [];
  };

  return (
    <div style={{ display: "grid", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        {group === "download" && (
          <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>
            以下都是引擎配置（写入 <code>config/config.toml</code>），改完立即对下一次下载生效。
          </Text>
        )}
        <Button size="small" appearance="subtle" onClick={() => void load()} disabled={!!busy}>
          重新读取
        </Button>
        {msg.text && (
          <Text size={200} style={{ color: msg.kind === "err" ? tokens.colorPaletteRedForeground1 : tokens.colorNeutralForeground3 }}>
            {msg.text}
          </Text>
        )}
      </div>
      {specs.map((sp) => {
        const v = draft[sp.key] ?? "";
        const current = getPath(cfg, sp.key);
        switch (sp.kind) {
          case "switch":
            return (
              <Row key={sp.key} label={sp.label} desc={sp.desc} settingKey={sp.key}>
                <Switch checked={!!current} disabled={busy === sp.key} onChange={(_, d) => void commit(sp, d.checked)} />
              </Row>
            );
          case "slider":
            return (
              <Row key={sp.key} label={sp.label} desc={sp.desc} settingKey={sp.key}>
                <SliderField
                  value={Number(current ?? sp.min ?? 0)}
                  min={sp.min ?? 0}
                  max={sp.max ?? 10}
                  step={sp.step ?? 1}
                  suffix={sp.suffix}
                  onChange={(n) => n !== Number(current) && void commit(sp, n)}
                />
              </Row>
            );
          case "number":
            return (
              <Row key={sp.key} label={sp.label} desc={sp.desc} settingKey={sp.key}>
                <SpinButton
                  key={`${sp.key}:${String(current)}`}
                  defaultValue={Number(current ?? sp.min ?? 0)}
                  min={sp.min}
                  max={sp.max}
                  step={sp.step ?? 1}
                  style={{ width: 110 }}
                  onBlur={(ev) => {
                    const n = Number((ev.target as HTMLInputElement).value);
                    if (!Number.isNaN(n) && n !== Number(current)) void commit(sp, n);
                  }}
                />
              </Row>
            );
          case "float": {
            // 对应 2.x 的 SpeedLimitSettingDialog：开关关掉就是不限速（写 null），打开才写数值
            const on = current !== null && current !== undefined && Number(current) > 0;
            return (
              <Row key={sp.key} label={sp.label} desc={sp.desc} settingKey={sp.key}>
                <Switch
                  checked={on}
                  aria-label="启用限速"
                  onChange={(_, d) => void commit(sp, d.checked ? (Number(current) > 0 ? Number(current) : 5) : "null")}
                />
                <SpinButton
                  key={`${sp.key}:${String(current)}`}
                  defaultValue={on ? Number(current) : 5}
                  min={0.1}
                  step={0.5}
                  disabled={!on || busy === sp.key}
                  style={{ width: 120 }}
                  onBlur={(ev) => {
                    const n = Number((ev.target as HTMLInputElement).value);
                    if (on && Number.isFinite(n) && n > 0 && n !== Number(current)) void commit(sp, n);
                  }}
                />
              </Row>
            );
          }
          case "dir":
            return (
              <Row key={sp.key} label={sp.label} desc={sp.desc} settingKey={sp.key}>
                <Button icon={<span aria-hidden>📁</span>} onClick={() => setDialog(sp.key)} style={{ maxWidth: 340, justifyContent: "flex-start" }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{String(current ?? "") || "选择文件夹"}</span>
                </Button>
              </Row>
            );
          case "priority":
            return (
              <Row key={sp.key} label={sp.label} desc={sp.desc} settingKey={sp.key}>
                <Button onClick={() => setDialog(sp.key)}>{list(sp.key).length ? "自定义…" : "选择…"}</Button>
                <Text size={200} style={{ color: tokens.colorNeutralForeground3, maxWidth: 220 }}>
                  {list(sp.key)
                    .slice(0, 3)
                    .map((c) => sp.options?.find((o) => o.value === c)?.label ?? c)
                    .join(" → ")}
                  {list(sp.key).length > 3 ? " …" : ""}
                </Text>
              </Row>
            );
          case "formats":
            return (
              <Row key={sp.key} label={sp.label} desc={sp.desc} settingKey={sp.key}>
                <FormatPicker
                  options={(sp.options ?? []).map((o) => ({ code: o.value, label: o.label }))}
                  value={list(sp.key)}
                  onChange={(next) => void commit(sp, next)}
                />
              </Row>
            );
          case "list":
            return (
              <Row key={sp.key} label={sp.label} desc={sp.desc} settingKey={sp.key}>
                <Button onClick={() => setDialog(sp.key)}>配置…</Button>
                <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>
                  {list(sp.key).length ? `${list(sp.key).length} 项` : "未设置"}
                </Text>
              </Row>
            );
          case "select":
            return (
              <Row key={sp.key} label={sp.label} desc={sp.desc} settingKey={sp.key}>
                <Dropdown
                  value={sp.options?.find((o) => o.value === String(current ?? ""))?.label ?? String(current ?? "")}
                  selectedOptions={[String(current ?? "")]}
                  style={{ minWidth: 220 }}
                  onOptionSelect={(_, d) => {
                    if (d.optionValue && d.optionValue !== String(current ?? "")) void commit(sp, d.optionValue);
                  }}
                >
                  {(sp.options ?? []).map((o) => (
                    <Option key={o.value} value={o.value}>
                      {o.label}
                    </Option>
                  ))}
                </Dropdown>
              </Row>
            );
          default:
            return (
              <Row key={sp.key} label={sp.label} desc={sp.desc} settingKey={sp.key}>
                <Input
                  defaultValue={v}
                  key={`${sp.key}:${v}`}
                  style={{ minWidth: 260 }}
                  onBlur={(ev) => {
                    const nv = (ev.target as HTMLInputElement).value;
                    if (nv !== v) void commit(sp, nv);
                  }}
                />
              </Row>
            );
        }
      })}

      {specs
        .filter((sp) => sp.kind === "dir")
        .map((sp) => (
          <DirPickerDialog
            key={`pick-${sp.key}`}
            open={dialog === sp.key}
            onOpenChange={(v) => setDialog(v ? sp.key : null)}
            initial={String(getPath(cfg, sp.key) ?? "") || "/"}
            onPick={(path) => {
              if (path !== String(getPath(cfg, sp.key) ?? "")) void commit(sp, path);
            }}
          />
        ))}
      {specs
        .filter((sp) => sp.kind === "priority")
        .map((sp) => (
          <PriorityDialog
            key={`pri-${sp.key}`}
            open={dialog === sp.key}
            onOpenChange={(v) => setDialog(v ? sp.key : null)}
            title={sp.label}
            options={sp.options?.map((o) => ({ code: o.value, label: o.label })) ?? []}
            value={list(sp.key)}
            onSave={(next) => void commit(sp, next)}
          />
        ))}
      {specs
        .filter((sp) => sp.kind === "list")
        .map((sp) => (
          <ListEditorDialog
            key={`list-${sp.key}`}
            open={dialog === sp.key}
            onOpenChange={(v) => setDialog(v ? sp.key : null)}
            title={sp.label}
            desc={sp.desc}
            placeholder="例如 upos-sz-mirrorcos.bilivideo.com"
            value={list(sp.key)}
            onSave={(next) => void commit(sp, next)}
          />
        ))}
    </div>
  );
}