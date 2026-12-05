/**
 * 设置页的两块真数据：版本（/api/health + 检查更新）与诊断（doctor + 日志文件）。
 *
 * 都由引擎回答：版本来自 `bili23 version`，检查更新来自 `bili23 version --check`，
 * 诊断来自 `bili23 doctor --offline`，日志是 <data-dir>/logs 下的真实文件。
 */
import { useCallback, useEffect, useState } from "react";
import { Button, MessageBar, MessageBarBody, Text, tokens } from "@fluentui/react-components";
import { api } from "../api";
import { isLive } from "../store";

interface HealthInfo {
  ok: boolean;
  engine: string;
  dataDir: string;
  version: { version?: string; os?: string; arch?: string } | null;
  engineOk: boolean;
}

interface DoctorCheck {
  id?: string;
  status?: string;
  detail?: unknown;
  error?: { code?: string; dev_message?: string } | null;
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ display: "flex", gap: 12, padding: "6px 0", borderBottom: `1px solid ${tokens.colorNeutralStroke3}` }}>
      <Text size={200} weight="semibold" style={{ minWidth: 120 }}>
        {label}
      </Text>
      <Text size={200} style={{ wordBreak: "break-all" }}>
        {value}
      </Text>
    </div>
  );
}

export function EngineAbout() {
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [check, setCheck] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setHealth((await api.health()) as unknown as HealthInfo);
    } catch {
      setHealth(null);
    }
  }, []);

  useEffect(() => {
    if (isLive()) void load();
  }, [load]);

  if (!isLive()) return null;

  const version = health?.version?.version ?? "未知";
  const platform = health?.version ? `${health.version.os ?? ""} ${health.version.arch ?? ""}`.trim() : "";

  return (
    <div style={{ display: "grid", gap: 4 }}>
      <Row label="引擎版本" value={<code>{version}</code>} />
      <Row label="平台" value={platform || "—"} />
      <Row label="引擎路径" value={<code>{health?.engine ?? "—"}</code>} />
      <Row label="数据目录" value={<code>{health?.dataDir ?? "—"}</code>} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, paddingTop: 8 }}>
        <Button
          size="small"
          appearance="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setCheck("正在检查更新（要联网，可能要十几秒）…");
            try {
              const r = await api.versionCheck();
              // 引擎返回：{should_update, required, current_version, version, title, url?}
              const res = r.doc?.result as
                | { should_update?: boolean; required?: boolean; current_version?: string; version?: string; title?: string; url?: string }
                | null;
              if (!r.ok) setCheck(r.stderr || "检查失败");
              else if (res && typeof res.should_update === "boolean") {
                const from = res.current_version ?? "";
                const to = res.version ?? "";
                setCheck(
                  res.should_update
                    ? `发现新版本 ${to}${res.title ? `（${res.title}）` : ""}${res.required ? " · 必须更新" : ""}`
                    : `已是最新：当前 ${from}，官方最新 ${to}`,
                );
              } else setCheck(`检查完成：${JSON.stringify(res ?? {}).slice(0, 200)}`);
            } catch (e) {
              setCheck(`检查失败：${String((e as Error).message || e)}`);
            } finally {
              setBusy(false);
            }
          }}
        >
          检查更新
        </Button>
        <Button size="small" appearance="subtle" onClick={() => void load()}>
          刷新版本
        </Button>
      </div>
      {check && (
        <MessageBar intent={check.includes("失败") ? "error" : "info"}>
          <MessageBarBody>{check}</MessageBarBody>
        </MessageBar>
      )}
    </div>
  );
}

export function EngineDiagnostics() {
  const [checks, setChecks] = useState<DoctorCheck[] | null>(null);
  const [doctorMsg, setDoctorMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<{ name: string; size: number; mtime: number }[]>([]);
  const [logDir, setLogDir] = useState("");
  const [openLog, setOpenLog] = useState<string>("");
  const [logText, setLogText] = useState("");

  const loadLogs = useCallback(async () => {
    try {
      const r = await api.logs();
      setFiles(r.files ?? []);
      setLogDir(r.dir ?? "");
    } catch {
      setFiles([]);
    }
  }, []);

  useEffect(() => {
    if (isLive()) void loadLogs();
  }, [loadLogs]);

  if (!isLive()) return null;

  const runDoctor = async () => {
    setBusy(true);
    setDoctorMsg("正在运行 doctor --offline…");
    try {
      const r = await api.doctor();
      const list = ((r.doc?.result as { checks?: DoctorCheck[] } | null)?.checks ?? []) as DoctorCheck[];
      setChecks(list);
      setDoctorMsg(list.length ? `共 ${list.length} 项检查` : r.stderr || "没有返回检查项");
    } catch (e) {
      setDoctorMsg(`诊断失败：${String((e as Error).message || e)}`);
    } finally {
      setBusy(false);
    }
  };

  const showLog = async (name: string) => {
    setOpenLog(name);
    setLogText("读取中…");
    try {
      const r = await api.logFile(name, 200);
      setLogText(r.tail || "（空文件）");
    } catch (e) {
      setLogText(`读取失败：${String((e as Error).message || e)}`);
    }
  };

  const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Button size="small" appearance="primary" disabled={busy} onClick={() => void runDoctor()}>
          运行诊断
        </Button>
        <Button size="small" appearance="subtle" onClick={() => void loadLogs()}>
          刷新日志列表
        </Button>
        {doctorMsg && (
          <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>
            {doctorMsg}
          </Text>
        )}
      </div>

      {checks && checks.length > 0 && (
        <div style={{ display: "grid", gap: 2 }}>
          {checks.map((c) => {
            const ok = c.status === "ok";
            const skipped = c.status === "skipped";
            return (
              <div key={c.id} style={{ display: "flex", gap: 8, alignItems: "baseline", padding: "3px 0" }}>
                <Text size={200} style={{ minWidth: 18, color: ok ? tokens.colorPaletteGreenForeground1 : skipped ? tokens.colorNeutralForeground3 : tokens.colorPaletteRedForeground1 }}>
                  {ok ? "✓" : skipped ? "–" : "✗"}
                </Text>
                <Text size={200} style={{ minWidth: 180 }}>
                  {c.id}
                </Text>
                <Text size={200} style={{ color: tokens.colorNeutralForeground3, wordBreak: "break-all" }}>
                  {skipped ? "跳过" : ok ? "正常" : (c.error?.dev_message ?? c.error?.code ?? "失败")}
                </Text>
              </div>
            );
          })}
        </div>
      )}

      <div style={{ display: "grid", gap: 4 }}>
        <Text size={200} weight="semibold">
          日志文件（{logDir || "<data-dir>/logs"}）
        </Text>
        {files.length === 0 && (
          <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>
            还没有日志文件
          </Text>
        )}
        {files.slice(0, 8).map((f) => (
          <div key={f.name} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Button size="small" appearance="subtle" onClick={() => void showLog(f.name)}>
              查看
            </Button>
            <Text size={200} style={{ flex: 1, wordBreak: "break-all" }}>
              {f.name}
            </Text>
            <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>
              {fmtSize(f.size)}
            </Text>
          </div>
        ))}
      </div>

      {openLog && (
        <div style={{ display: "grid", gap: 4 }}>
          <Text size={200} weight="semibold">
            尾部 200 行 · {openLog}
          </Text>
          <pre style={{ maxHeight: 220, overflow: "auto", margin: 0, padding: 10, background: tokens.colorNeutralBackground3, borderRadius: 6, fontSize: 12, lineHeight: 1.5 }}>
            {logText}
          </pre>
        </div>
      )}
    </div>
  );
}