/**
 * 登录（真实现）：扫 CLI 生成的二维码。
 *
 * 链路：POST /api/login/qr 起一次 `bili23 login qr`（服务端用 script(1) 造 TTY），
 * 后端把 CLI 打到 stderr 的 Unicode 半块二维码解析成 0/1 矩阵回给前端，前端画 SVG；
 * 扫码确认后 CLI 进程以 0 退出，后端把状态置 ok，前端关弹窗并把 loggedIn 置真。
 *
 * 不做 Cookie 粘贴入口（沿用原型约定：不引导用户手动处理凭据）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Spinner,
  Text,
  tokens,
} from "@fluentui/react-components";
import { ArrowClockwise24Regular, CheckmarkCircle48Filled } from "@fluentui/react-icons";
import { api } from "../api";
import { syncLoginStatus, useUi } from "../store";

type QrState = "loading" | "waiting" | "scanned" | "ok" | "error";

/** 把后端给的 0/1 矩阵画成 SVG（保留 4 格静区，浅色底） */
function QrImage({ rows, cols, modules }: { rows: number; cols: number; modules: number[][] }) {
  const quiet = 4;
  const size = 196;
  const cell = size / (Math.max(rows, cols) + quiet * 2);
  const rects: React.ReactElement[] = [];
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (modules[y]?.[x]) {
        rects.push(
          <rect key={`${x}-${y}`} x={(x + quiet) * cell} y={(y + quiet) * cell} width={cell} height={cell} fill="#111" />,
        );
      }
    }
  }
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ background: "#fff", borderRadius: 12 }}>
      <rect width={size} height={size} fill="#fff" />
      {rects}
    </svg>
  );
}

export function LoginDialog() {
  const open = useUi((s) => s.loginOpen);
  const setOpen = useUi((s) => s.setLoginOpen);
  const setLoggedIn = useUi((s) => s.setLoggedIn);
  const [state, setState] = useState<QrState>("loading");
  const [message, setMessage] = useState("");
  const [qr, setQr] = useState<{ rows: number; cols: number; modules: number[][] } | null>(null);
  const pollRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const start = useCallback(async () => {
    stopPolling();
    setState("loading");
    setMessage("");
    setQr(null);
    try {
      const r = await api.loginQr();
      if (!r.ok || !r.qr) throw new Error("后端没有返回二维码");
      setQr(r.qr);
      setState("waiting");
      setMessage("请用哔哩哔哩手机客户端扫码");
      pollRef.current = window.setInterval(async () => {
        try {
          const s = await api.loginQrState();
          if (s.state === "scanned") {
            setState("scanned");
            setMessage(s.message || "已扫码，请在手机上确认");
          } else if (s.state === "ok") {
            stopPolling();
            // 以引擎的登录状态为准：扫码流程"结束"不等于真的登录上了
            try {
              const res = await api.loginStatus();
              const doc = res.doc?.result as { logged_in?: boolean; uname?: string | null } | null;
              if (doc?.logged_in) {
                setState("ok");
                setMessage(doc.uname ? `登录成功：${doc.uname}` : "登录成功");
                setLoggedIn(true);
                // 头像、昵称、大会员标记都从引擎的状态接口拿，别用占位名
                void syncLoginStatus();
                window.setTimeout(() => setOpen(false), 1500);
              } else {
                setState("error");
                setMessage("扫码流程结束了，但账号仍未登录，请重试");
              }
            } catch {
              setState("error");
              setMessage("无法确认登录状态，请重试");
            }
          } else if (s.state === "error") {
            stopPolling();
            setState("error");
            setMessage(s.message || "登录失败");
          }
        } catch {
          /* 网络抖动：继续轮询 */
        }
      }, 1500);
    } catch (e) {
      setState("error");
      setMessage(String((e as Error).message || e).slice(0, 200));
    }
  }, [setLoggedIn, setOpen]);

  useEffect(() => {
    if (open) {
      start();
    } else {
      stopPolling();
      api.loginQrCancel().catch(() => {});
    }
    return stopPolling;
  }, [open, start]);

  return (
    <Dialog open={open} onOpenChange={(_, d) => setOpen(d.open)}>
      <DialogSurface style={{ maxWidth: 420 }}>
        <DialogBody>
          <DialogTitle>登录</DialogTitle>
          <DialogContent>
            <div style={{ display: "grid", justifyItems: "center", gap: 14, padding: "8px 0 4px" }}>
              <div style={{ position: "relative", width: 196, height: 196 }}>
                {qr && (state === "waiting" || state === "scanned") && <QrImage {...qr} />}
                {(state === "loading" || state === "scanned") && (
                  <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "rgba(255,255,255,0.6)" }}>
                    <Spinner size="large" />
                  </div>
                )}
                {state === "ok" && (
                  <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
                    <CheckmarkCircle48Filled color={tokens.colorPaletteGreenForeground1} />
                  </div>
                )}
              </div>
              <Text weight="semibold" style={{ textAlign: "center" }}>
                {state === "loading" ? "正在生成二维码…" : message || "请用哔哩哔哩手机客户端扫码登录"}
              </Text>
              {state === "error" && (
                <Text size={200} style={{ color: tokens.colorPaletteRedForeground1, textAlign: "center", wordBreak: "break-all" }}>
                  {message}
                </Text>
              )}
              <Text size={200} style={{ color: tokens.colorNeutralForeground3, textAlign: "center" }}>
                扫码后可在「设置」里看到登录态；登录后下载才能拿到 1080P 以上画质。
              </Text>
            </div>
          </DialogContent>
          <DialogActions>
            {state === "error" && (
              <Button appearance="primary" icon={<ArrowClockwise24Regular />} onClick={start}>
                重试
              </Button>
            )}
            <Button appearance="secondary" onClick={() => setOpen(false)}>
              取消
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}