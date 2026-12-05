/**
 * 收藏页：导航栏「收藏」的落地页，左侧二级菜单（对齐 2.x 收藏页的五个子菜单）：
 *   收藏夹（我创建的）、订阅合集、追番追剧、稍后再看、历史记录。
 *
 * 数据：收藏夹 / 订阅合集来自后端 `/api/favorites`（用引擎的 Cookie 查官方接口，只读自己的数据），
 * 追番追剧来自 `/api/follows`。每条都带后端算好的地址，点一下就在新标签里走真实解析。
 *
 * 两种「合集」的地址不一样，别在界面里自己拼（2026-12-04 实测）：
 *   type=11 列表 / 新版合集 → `www.bilibili.com/list/ml{id}`
 *   type=21 合集（ugc season）→ `space.bilibili.com/{mid}/lists/{id}?type=season`
 */
import { useEffect, useState } from "react";
import { Button, Input, Text, makeStyles, tokens } from "@fluentui/react-components";
import {
  Clock20Regular,
  Folder20Regular,
  History20Regular,
  Link20Regular,
  MoviesAndTv16Regular,
  Star20Regular,
  ArrowSync20Regular,
} from "@fluentui/react-icons";
import { Cover } from "../../components/Cover";
import { PaneItem, TwoPane } from "../../components/TwoPane";
import { MY_COLLECTIONS, type MyCollection } from "../../mock/parse";
import { isLive, useParse, useUi } from "../../store";
import { useFav, type FavEntry, type FavFolder, type FavFollow, type QuickKind } from "../../live/favorites";

type Section = "folders" | "collected" | "follows" | "later" | "history";

const SECTIONS: { id: Section; label: string; icon: React.ReactElement; hint: string }[] = [
  { id: "folders", label: "收藏夹", icon: <Folder20Regular />, hint: "我创建的收藏夹" },
  { id: "collected", label: "订阅合集", icon: <Star20Regular />, hint: "我订阅的合集与列表" },
  { id: "follows", label: "追番追剧", icon: <MoviesAndTv16Regular />, hint: "看过的番都在这里接着追" },
  { id: "later", label: "稍后再看", icon: <Clock20Regular />, hint: "看不过来的先放这里" },
  { id: "history", label: "历史记录", icon: <History20Regular />, hint: "账号在网页上看过的内容" },
];

const useStyles = makeStyles({
  head: { display: "flex", alignItems: "center", gap: "10px", marginBottom: "14px", flexWrap: "wrap" },
  headTitle: { fontSize: tokens.fontSizeBase400, fontWeight: tokens.fontWeightSemibold },
  muted: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  grow: { flex: 1 },
  count: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3, fontVariantNumeric: "tabular-nums" },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(216px, 1fr))", gap: "16px" },
  card: {
    display: "grid",
    gap: "8px",
    padding: 0,
    border: "none",
    background: "transparent",
    color: "inherit",
    fontFamily: "inherit",
    textAlign: "left",
    cursor: "pointer",
  },
  cover: {
    aspectRatio: "16 / 9",
    borderRadius: "var(--b23-r-l)",
    overflow: "hidden",
    boxShadow: "var(--b23-shadow)",
    position: "relative",
    background: "var(--b23-brand-softer)",
  },
  coverIcon: { position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "var(--b23-brand)" },
  name: {
    fontSize: tokens.fontSizeBase300,
    fontWeight: tokens.fontWeightSemibold,
    lineHeight: 1.35,
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
    wordBreak: "break-word",
  },
  meta: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  empty: {
    display: "grid",
    justifyItems: "center",
    gap: "10px",
    padding: "56px 20px",
    border: "1px dashed var(--b23-stroke)",
    borderRadius: "var(--b23-r-l)",
    color: tokens.colorNeutralForeground2,
    textAlign: "center",
  },
  emptyIcon: { color: "var(--b23-brand)" },
  bigCard: {
    display: "grid",
    gap: "10px",
    justifyItems: "start",
    padding: "18px 20px",
    border: "1px solid var(--b23-stroke)",
    borderRadius: "var(--b23-r-l)",
    background: "var(--b23-card)",
    maxWidth: "560px",
  },
  tip: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3, lineHeight: 1.7 },
});

/** 自建收藏夹的列表接口不带封面，交给后端按 media_id 现查（本人设过的封面，没有就取第一条） */
function folderCover(f: FavFolder): string {
  if (f.cover) return f.cover;
  if (f.kind === "created" && /^\d+$/.test(f.id)) return `/api/favcover?media_id=${encodeURIComponent(f.id)}`;
  return "";
}

function folderCard(f: FavFolder, onOpen: () => void, s: ReturnType<typeof useStyles>) {
  const cover = folderCover(f);
  return (
    <button key={f.kind + f.id + f.mid} className={s.card} onClick={onOpen} title={f.name}>
      <div className={s.cover}>
        {cover ? <Cover src={cover} ratio="video" /> : <span className={s.coverIcon}>{f.kind === "created" ? <Folder20Regular /> : <Star20Regular />}</span>}
      </div>
      <span className={s.name}>{f.name}</span>
      <span className={s.meta}>
        {f.count} 个视频{f.kind === "collected" ? (f.type === "11" ? " · 列表" : f.type === "21" ? " · 合集" : "") : ""}
      </span>
    </button>
  );
}

function fmtDuration(sec: number): string {
  if (!sec) return "";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const t = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(t).padStart(2, "0")}` : `${m}:${String(t).padStart(2, "0")}`;
}

function entryCard(e: FavEntry, onOpen: () => void, s: ReturnType<typeof useStyles>) {
  return (
    <button key={e.id} className={s.card} onClick={onOpen} title={e.title}>
      <div className={s.cover}>{e.cover ? <Cover src={e.cover} ratio="video" /> : <span className={s.coverIcon}><Clock20Regular /></span>}</div>
      <span className={s.name}>{e.title}</span>
      <span className={s.meta}>{fmtDuration(e.duration) || "视频"}</span>
    </button>
  );
}

function followCard(f: FavFollow, onOpen: () => void, s: ReturnType<typeof useStyles>) {
  return (
    <button key={f.season_id} className={s.card} onClick={onOpen} title={f.title}>
      <div className={s.cover}>{f.cover ? <Cover src={f.cover} ratio="video" /> : <span className={s.coverIcon}><MoviesAndTv16Regular /></span>}</div>
      <span className={s.name}>{f.title}</span>
      <span className={s.meta}>{f.progress || "已追"}</span>
    </button>
  );
}

export function FavoritesPage() {
  const s = useStyles();
  const live = isLive();
  const loggedIn = useUi((x) => x.loggedIn);
  const setLoginOpen = useUi((x) => x.setLoginOpen);
  const setPage = useUi((x) => x.setPage);
  const focus = useUi((x) => x.searchFocus);
  const setSearchFocus = useUi((x) => x.setSearchFocus);
  const openUrl = useParse((x) => x.openUrl);
  const openCollections = useParse((x) => x.openCollections);

  const [section, setSection] = useState<Section>("folders");
  const [link, setLink] = useState("");

  const folders = useFav((x) => x.folders);
  const follows = useFav((x) => x.follows);
  const loading = useFav((x) => x.loading);
  const followsLoading = useFav((x) => x.followsLoading);
  const error = useFav((x) => x.error);
  const load = useFav((x) => x.load);
  const loadFollows = useFav((x) => x.loadFollows);
  const loadQuick = useFav((x) => x.loadQuick);
  const laterState = useFav((x) => x.quick.later);
  const historyState = useFav((x) => x.quick.history);

  // 全局搜索点了某个收藏项：落到对应子菜单
  useEffect(() => {
    if (focus?.kind !== "favorites") return;
    setSection((focus.section as Section) || "folders");
    setSearchFocus(null);
  }, [focus, setSearchFocus]);

  useEffect(() => {
    if (!live || !loggedIn) return;
    void load();
    // 追番多一次 wbi 握手，慢一些；先拉一次让侧栏的数量不是 0
    void loadFollows();
  }, [live, loggedIn, load, loadFollows]);

  // 稍后再看 / 历史记录：切到这一栏就开始解析，省得再点一次
  useEffect(() => {
    if (!live || !loggedIn) return;
    if (section === "later" || section === "history") void loadQuick(section as QuickKind);
  }, [live, loggedIn, section, loadQuick]);

  /** 演示模式（没有后端）用模拟数据，点一下走 demo 的"从收藏打开" */
  const demo = MY_COLLECTIONS;
  const created: FavFolder[] = live
    ? folders.filter((f) => f.kind === "created")
    : demo
        .filter((c) => c.kind === "收藏夹")
        .map((c) => ({ kind: "created", type: "", id: c.id, mid: "", name: c.title, count: c.count, cover: "", url: `bili23://my/${c.id}` }));
  const collected: FavFolder[] = live
    ? folders.filter((f) => f.kind === "collected")
    : demo
        .filter((c) => c.kind === "订阅合集")
        .map((c) => ({ kind: "collected", type: "21", id: c.id, mid: "", name: c.title, count: c.count, cover: "", url: `bili23://my/${c.id}` }));

  const mockById = new Map(demo.map((c) => [c.id, c as MyCollection]));

  const openFolder = (f: FavFolder) => {
    if (!f.url) return;
    if (live) openUrl(f.url);
    else {
      const m = mockById.get(f.id);
      if (m) openCollections([m]);
    }
    setPage("parse");
  };

  const openFollow = (f: FavFollow) => {
    openUrl(`https://www.bilibili.com/bangumi/play/ss${f.season_id}`);
    setPage("parse");
  };

  const openEntry = (e: FavEntry) => {
    if (!e.url) return;
    openUrl(e.url);
    setPage("parse");
  };

  const openQuick = (what: "later" | "history") => {
    openUrl(what === "later" ? "bili23://watch_later" : "bili23://history");
    setPage("parse");
  };

  const go = (url: string) => {
    const u = url.trim();
    if (!u) return;
    openUrl(u);
    setPage("parse");
    setLink("");
  };

  const quickOf = (k: Section) => (k === "later" ? laterState : historyState);
  const counts: Record<Section, number | null> = {
    folders: created.length,
    collected: collected.length,
    follows: follows.length,
    later: laterState.items.length || null,
    history: historyState.items.length || null,
  };

  const side = (
    <>
      {SECTIONS.map((x) => (
        <PaneItem key={x.id} active={section === x.id} icon={x.icon} onClick={() => setSection(x.id)}>
          <span className={s.grow}>{x.label}</span>
          {counts[x.id] != null && <span className={s.count}>{counts[x.id]}</span>}
        </PaneItem>
      ))}
    </>
  );

  const current = SECTIONS.find((x) => x.id === section) ?? SECTIONS[0];
  const busy = section === "follows" ? followsLoading : loading;

  const body = (() => {
    if (!loggedIn)
      return (
        <div className={s.empty}>
          <Star20Regular className={s.emptyIcon} />
          <Text weight="semibold">登录后查看你的收藏</Text>
          <Text size={200} className={s.tip}>
            稍后再看、历史记录可以直接打开；收藏夹和合集要登录才能读出来
          </Text>
          <Button appearance="primary" onClick={() => setLoginOpen(true)}>
            扫码登录
          </Button>
        </div>
      );

    if (busy && section !== "later" && section !== "history")
      return (
        <Text className={s.muted}>{section === "follows" ? "正在读取追番…" : "正在读取收藏…"}</Text>
      );

    if (error && section !== "follows" && section !== "later" && section !== "history")
      return <Text className={s.muted}>{error}</Text>;

    if (section === "folders") {
      if (!created.length) return <div className={s.empty}><Folder20Regular className={s.emptyIcon} /><Text>账号下还没有收藏夹</Text></div>;
      return <div className={s.grid}>{created.map((f) => folderCard(f, () => openFolder(f), s))}</div>;
    }

    if (section === "collected") {
      if (!collected.length) return <div className={s.empty}><Star20Regular className={s.emptyIcon} /><Text>还没有订阅别人的合集</Text></div>;
      return <div className={s.grid}>{collected.map((f) => folderCard(f, () => openFolder(f), s))}</div>;
    }

    if (section === "follows") {
      if (!follows.length)
        return (
          <div className={s.empty}>
            <MoviesAndTv16Regular className={s.emptyIcon} />
            <Text>还没有追番</Text>
            <Text size={200} className={s.tip}>
              {error || "追番清单要多一次签名握手，慢一点"}
            </Text>
          </div>
        );
      return <div className={s.grid}>{follows.map((f) => followCard(f, () => openFollow(f), s))}</div>;
    }

    // 稍后再看 / 历史记录：引擎按内部伪链接整份返回，这里只给入口
    // 稍后再看 / 历史记录：直接列出条目，点哪条就在新标签解析哪条
    const q = quickOf(section);
    if (q.loading)
      return <Text className={s.muted}>{section === "later" ? "正在读取稍后再看…" : "正在读取历史记录…"}</Text>;
    if (q.error)
      return (
        <div className={s.bigCard}>
          <Text weight="semibold">{section === "later" ? "稍后再看" : "历史记录"}读取失败</Text>
          <Text className={s.tip}>{q.error}</Text>
          <div style={{ display: "flex", gap: 8 }}>
            <Button appearance="primary" onClick={() => void loadQuick(section as QuickKind, true)}>
              重试
            </Button>
            <Button onClick={() => openQuick(section === "later" ? "later" : "history")}>在新标签里打开</Button>
          </div>
        </div>
      );
    if (!q.items.length)
      return (
        <div className={s.empty}>
          {section === "later" ? <Clock20Regular className={s.emptyIcon} /> : <History20Regular className={s.emptyIcon} />}
          <Text>{section === "later" ? "还没有稍后再看的视频" : "还没有历史记录"}</Text>
        </div>
      );
    return <div className={s.grid}>{q.items.map((e) => entryCard(e, () => openEntry(e), s))}</div>;
  })();

  return (
    <TwoPane title="收藏" sideLabel="收藏分类" side={side} contentClassName={s.grow}>
      <div className={s.head}>
        <span className={s.headTitle}>{current.label}</span>
        <span className={s.muted}>{current.hint}</span>
        {counts[section] != null && <span className={s.count}>共 {counts[section]} 个</span>}
        <span className={s.grow} />
        <Input
          size="small"
          value={link}
          onChange={(_, d) => setLink(d.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") go(link);
          }}
          contentBefore={<Link20Regular />}
          placeholder="粘贴收藏夹 / 合集链接，回车在新标签解析"
          style={{ width: "320px" }}
        />
        {live && loggedIn && (
          <Button
            appearance="subtle"
            icon={<ArrowSync20Regular />}
            onClick={() => {
              void load(true);
              if (section === "follows") void loadFollows(true);
              if (section === "later" || section === "history") void loadQuick(section as QuickKind, true);
            }}
          >
            刷新
          </Button>
        )}
      </div>
      {body}
    </TwoPane>
  );
}