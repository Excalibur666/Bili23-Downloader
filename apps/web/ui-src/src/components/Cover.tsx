/**
 * 封面：有真实封面地址时显示图片，否则显示占位图（浅灰底 + 线条图标，明暗主题各一套灰度）。
 *
 * 图片不直接连 hdslb：图床有热点保护、公司网络也会挡，统一走同源 `/api/cover` 让容器代取并缓存。
 * - `src`：原始封面地址（解析结果里就有）；以 `/` 开头时当作同源路径直接用
 *   （自己创建的收藏夹没有现成地址，封面由后端 `/api/favcover` 现查）；
 * - `key`：来源键（`bili:ugc:<aid>:<cid>` 等），后端按来源键反查封面，媒体库用这个。
 */
import { memo, useState } from "react";

interface Props {
  /** 保留参数：占位图不再按 seed 着色 */
  seed?: number;
  /** 原始封面地址 */
  src?: string | null;
  /** 来源键，交给后端反查封面（不能叫 key：那是 React 的保留属性） */
  coverKey?: string | null;
  /** 16:9（视频）或 3:4（海报） */
  ratio?: "video" | "poster" | "square" | "avatar";
  label?: string;
  className?: string;
  style?: React.CSSProperties;
  dim?: boolean;
}

export const Cover = memo(function Cover({ ratio = "video", className, style, dim, src, coverKey }: Props) {
  const [failed, setFailed] = useState(false);
  const w = ratio === "video" ? 320 : ratio === "poster" ? 240 : ratio === "avatar" ? 64 : 200;
  const h = ratio === "video" ? 180 : ratio === "poster" ? 320 : ratio === "avatar" ? 64 : 200;
  // 图标按短边的 28% 绘制，居中
  const s = Math.min(w, h) * 0.28;
  const x = (w - s * 1.25) / 2;
  const y = (h - s) / 2;
  const proxied = src
    ? src.startsWith("/")
      ? src
      : `/api/cover?u=${encodeURIComponent(src)}`
    : coverKey
      ? `/api/cover/item?key=${encodeURIComponent(coverKey)}`
      : "";
  const show = proxied && !failed;
  return (
    <div
      className={className}
      style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden", opacity: dim ? 0.55 : 1, ...style }}
    >
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid slice" style={{ display: "block", width: "100%", height: "100%" }} aria-hidden>
        <rect width={w} height={h} fill="var(--b23-ph-bg)" />
        <g fill="none" stroke="var(--b23-ph-fg)" strokeWidth={Math.max(3, s * 0.07)} strokeLinecap="round" strokeLinejoin="round">
          <rect x={x} y={y} width={s * 1.25} height={s} rx={s * 0.18} />
          <path d={`M${x + s * 0.52} ${y + s * 0.32} L${x + s * 0.82} ${y + s * 0.5} L${x + s * 0.52} ${y + s * 0.68} Z`} />
        </g>
      </svg>
      {show && (
        <img
          src={proxied}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      )}
    </div>
  );
});