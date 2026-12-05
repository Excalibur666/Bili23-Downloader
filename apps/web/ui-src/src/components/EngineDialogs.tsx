/**
 * 设置页里的「复合控件」，与 2.x 的对应物一一对齐：
 *   - DirPickerDialog    ← DownloadPathSettingCard / FFmpegSettingCard 的「选择文件夹 / 浏览…」
 *   - PriorityDialog     ← PriorityDialog（拖动排序，越靠上优先级越高）
 *   - ListEditorDialog   ← CDN 的「配置…」：可增删的列表
 *   - SliderField        ← SettingSlider（线程数、并发、重试次数）
 *   - FormatPicker       ← SettingComboBox（弹幕/字幕/封面格式；引擎侧是多值，这里用多选下拉）
 *
 * 这些控件只负责收集值，写回引擎仍由 EngineSettings 统一走 `config set`。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Input,
  List,
  Option,
  Slider,
  Spinner,
  Text,
  tokens,
} from "@fluentui/react-components";
import {
  ArrowUp16Regular,
  ArrowDown16Regular,
  ArrowLeft16Regular,
  ArrowSync16Regular,
  Delete16Regular,
  FolderOpen16Regular,
} from "@fluentui/react-icons";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

function fmtBytes(n: number | null | undefined): string {
  if (!n || !Number.isFinite(n)) return "未知";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

// ---------------------------------------------------------------------------
// 目录选择：浏览的是容器内的路径（引擎眼里的路径），并显示所在文件系统的可用空间
// ---------------------------------------------------------------------------

interface DirState {
  path: string;
  parent: string;
  dirs: string[];
  free: number | null;
  error: string;
}

export function DirPickerDialog({
  open,
  onOpenChange,
  initial,
  onPick,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initial: string;
  onPick: (path: string) => void;
}) {
  const [st, setSt] = useState<DirState>({ path: initial || "/", parent: "/", dirs: [], free: null, error: "" });
  const [loading, setLoading] = useState(false);
  const [typed, setTyped] = useState(initial || "/");

  const load = useCallback(async (p: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/fs/dirs?path=${encodeURIComponent(p)}`);
      const b = await res.json();
      if (!b.ok) {
        setSt((s) => ({ ...s, path: p, dirs: [], free: null, error: b.error || "读不到这个目录" }));
      } else {
        setSt({ path: b.path, parent: b.parent, dirs: b.dirs || [], free: b.free ?? null, error: "" });
        setTyped(b.path);
      }
    } catch (e) {
      setSt((s) => ({ ...s, error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void load(initial || "/");
  }, [open, initial, load]);

  return (
    <Dialog open={open} onOpenChange={(_, d) => onOpenChange(d.open)}>
      <DialogSurface style={{ maxWidth: 620 }}>
        <DialogBody>
          <DialogTitle>选择文件夹</DialogTitle>
          <DialogContent>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
              <Input
                value={typed}
                onChange={(_, d) => setTyped(d.value)}
                onKeyDown={(e) => e.key === "Enter" && void load(typed)}
                style={{ flex: 1 }}
                contentBefore={<FolderOpen16Regular />}
              />
              <Button onClick={() => void load(typed)}>转到</Button>
              <Button appearance="subtle" icon={<ArrowLeft16Regular />} onClick={() => void load(st.parent)}>
                上一级
              </Button>
              <Button appearance="subtle" icon={<ArrowSync16Regular />} aria-label="刷新" onClick={() => void load(st.path)} />
            </div>
            <div style={{ minHeight: 240, maxHeight: 300, overflowY: "auto", border: `1px solid ${tokens.colorNeutralStroke2}`, borderRadius: 6 }}>
              {loading ? (
                <div style={{ padding: 24, display: "grid", placeItems: "center" }}>
                  <Spinner size="small" />
                </div>
              ) : st.error ? (
                <Text size={200} style={{ padding: 12, display: "block", color: tokens.colorPaletteRedForeground1 }}>
                  {st.error}
                </Text>
              ) : st.dirs.length === 0 ? (
                <Text size={200} style={{ padding: 12, display: "block" }}>
                  这个目录下没有子文件夹
                </Text>
              ) : (
                <List>
                  {st.dirs.map((d) => (
                    <div
                      key={d}
                      role="button"
                      tabIndex={0}
                      onClick={() => void load(st.path.endsWith("/") ? st.path + d : `${st.path}/${d}`)}
                      onKeyDown={(e) => e.key === "Enter" && void load(st.path.endsWith("/") ? st.path + d : `${st.path}/${d}`)}
                      style={{ padding: "7px 12px", cursor: "pointer", display: "flex", gap: 8, alignItems: "center" }}
                    >
                      <FolderOpen16Regular />
                      <span>{d}</span>
                    </div>
                  ))}
                </List>
              )}
            </div>
            <Text size={200} block style={{ marginTop: 8, color: tokens.colorNeutralForeground3 }}>
              当前：{st.path} · 可用空间 {fmtBytes(st.free)}
            </Text>
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button
              appearance="primary"
              onClick={() => {
                onPick(st.path);
                onOpenChange(false);
              }}
            >
              选择此文件夹
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// 优先级：拖动排序 + 上下按钮兜底（对应 2.x 的 PriorityDialog）
// ---------------------------------------------------------------------------

function SortRow({
  id,
  label,
  onUp,
  onDown,
  first,
  last,
}: {
  id: string;
  label: string;
  onUp: () => void;
  onDown: () => void;
  first: boolean;
  last: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.7 : 1,
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "6px 10px",
        border: `1px solid ${tokens.colorNeutralStroke2}`,
        borderRadius: 6,
        background: tokens.colorNeutralBackground1,
        marginBottom: 6,
      }}
    >
      <span {...attributes} {...listeners} style={{ cursor: "grab", color: tokens.colorNeutralForeground3 }} aria-label="拖动排序">
        ⠿
      </span>
      <span style={{ flex: 1 }}>{label}</span>
      <Button size="small" appearance="subtle" icon={<ArrowUp16Regular />} disabled={first} onClick={onUp} aria-label="上移" />
      <Button size="small" appearance="subtle" icon={<ArrowDown16Regular />} disabled={last} onClick={onDown} aria-label="下移" />
    </div>
  );
}

export interface PriorityOption {
  code: string;
  label: string;
}

export function PriorityDialog({
  open,
  onOpenChange,
  title,
  options,
  value,
  onSave,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  options: PriorityOption[];
  value: string[];
  onSave: (next: string[]) => void;
}) {
  const [order, setOrder] = useState<string[]>([]);
  useEffect(() => {
    if (!open) return;
    const known = new Set(options.map((o) => o.code));
    const kept = value.filter((v) => known.has(v));
    const rest = options.map((o) => o.code).filter((c) => !kept.includes(c));
    setOrder([...kept, ...rest]);
  }, [open, value, options]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const labelOf = useMemo(() => Object.fromEntries(options.map((o) => [o.code, o.label])), [options]);
  const move = (i: number, j: number) => {
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    const [x] = next.splice(i, 1);
    next.splice(j, 0, x);
    setOrder(next);
  };
  const onDragEnd = (e: DragEndEvent) => {
    const from = order.indexOf(String(e.active.id));
    const to = order.indexOf(String(e.over?.id ?? ""));
    if (from >= 0 && to >= 0 && from !== to) move(from, to);
  };

  return (
    <Dialog open={open} onOpenChange={(_, d) => onOpenChange(d.open)}>
      <DialogSurface style={{ maxWidth: 460 }}>
        <DialogBody>
          <DialogTitle>{title}</DialogTitle>
          <DialogContent>
            <Text size={200} block style={{ marginBottom: 10, color: tokens.colorNeutralForeground3 }}>
              拖动调整顺序，越靠上优先级越高。
            </Text>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={order} strategy={verticalListSortingStrategy}>
                {order.map((code, i) => (
                  <SortRow
                    key={code}
                    id={code}
                    label={labelOf[code] ?? code}
                    first={i === 0}
                    last={i === order.length - 1}
                    onUp={() => move(i, i - 1)}
                    onDown={() => move(i, i + 1)}
                  />
                ))}
              </SortableContext>
            </DndContext>
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button
              appearance="primary"
              onClick={() => {
                onSave(order);
                onOpenChange(false);
              }}
            >
              保存
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// 列表编辑：CDN 镜像这类「可增删的字符串列表」（对应 2.x 的「配置…」对话框）
// ---------------------------------------------------------------------------

export function ListEditorDialog({
  open,
  onOpenChange,
  title,
  desc,
  placeholder,
  value,
  onSave,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  desc?: string;
  placeholder?: string;
  value: string[];
  onSave: (next: string[]) => void;
}) {
  const [rows, setRows] = useState<string[]>([""]);
  useEffect(() => {
    if (open) setRows(value.length ? [...value] : [""]);
  }, [open, value]);

  const set = (i: number, v: string) => setRows((r) => r.map((x, j) => (j === i ? v : x)));
  const clean = () => rows.map((x) => x.trim()).filter(Boolean);

  return (
    <Dialog open={open} onOpenChange={(_, d) => onOpenChange(d.open)}>
      <DialogSurface style={{ maxWidth: 520 }}>
        <DialogBody>
          <DialogTitle>{title}</DialogTitle>
          <DialogContent>
            {desc && (
              <Text size={200} block style={{ marginBottom: 10, color: tokens.colorNeutralForeground3 }}>
                {desc}
              </Text>
            )}
            <div style={{ display: "grid", gap: 6, maxHeight: 300, overflowY: "auto" }}>
              {rows.map((r, i) => (
                <div key={i} style={{ display: "flex", gap: 6 }}>
                  <Input value={r} placeholder={placeholder} style={{ flex: 1 }} onChange={(_, d) => set(i, d.value)} />
                  <Button
                    appearance="subtle"
                    icon={<Delete16Regular />}
                    aria-label="删除这一项"
                    onClick={() => setRows((x) => (x.length <= 1 ? [""] : x.filter((_, j) => j !== i)))}
                  />
                </div>
              ))}
            </div>
            <Button size="small" appearance="subtle" onClick={() => setRows((r) => [...r, ""])} style={{ marginTop: 8 }}>
              添加一项
            </Button>
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button
              appearance="primary"
              onClick={() => {
                onSave(clean());
                onOpenChange(false);
              }}
            >
              保存
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// 滑杆（对应 2.x 的 SettingSlider）
// ---------------------------------------------------------------------------

export function SliderField({
  value,
  min,
  max,
  step,
  suffix,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (v: number) => void;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, width: 160, flexShrink: 0 }}>
      <Slider
        min={min}
        max={max}
        step={step ?? 1}
        value={v}
        onChange={(_, d) => setV(d.value)}
        onPointerUp={() => v !== value && onChange(v)}
        style={{ flex: "1 1 auto", minWidth: 90 }}
      />
      <Text size={200} style={{ minWidth: 26, textAlign: "right" }}>
        {v}
        {suffix ?? ""}
      </Text>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 多选下拉（格式这类：引擎接受多个，2.x 是单选下拉，这里保留多值但仍是下拉选择器）
// ---------------------------------------------------------------------------

export function FormatPicker({
  options,
  value,
  onChange,
}: {
  options: { code: string; label: string }[];
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const label = (c: string) => options.find((o) => o.code === c)?.label ?? c;
  return (
    <Dropdown
      multiselect
      selectedOptions={value}
      style={{ minWidth: 220 }}
      value={value.length ? value.map(label).join("、") : "不下载"}
      onOptionSelect={(_, d) => onChange(d.selectedOptions)}
    >
      {options.map((o) => (
        <Option key={o.code} value={o.code}>
          {o.label}
        </Option>
      ))}
    </Dropdown>
  );
}