/**
 * 主框架：自绘标题栏（全局搜索框）+ 左侧导航 + 内容区。
 * - 搜索框放在标题栏中央：搜索媒体库、下载、收藏、设置和功能；粘贴链接回车即解析（新开标签，不覆盖旧结果）；
 * - 导航：默认跟随主题风格——晴空用带文字的展开式（取自"樱桃汽水"初稿），放映厅用"图标在上、文字在下"的窄栏
 *   （延续 2.x 的 MSFluentWindow 习惯）；可在设置中固定为其中一种；
 *   窗口窄于 1100px 时一律收成窄栏（借鉴竞品 B）。
 */
import { useEffect, useState } from "react";
import {
  Avatar,
  Button,
  CounterBadge,
  Toaster,
  Popover,
  PopoverSurface,
  PopoverTrigger,
  Tooltip,
  makeStyles,
  mergeClasses,
  tokens,
} from "@fluentui/react-components";
import {
  ArrowDownload24Filled,
  ArrowDownload24Regular,
  Library24Filled,
  Library24Regular,
  Rename24Filled,
  Rename24Regular,
  Search24Filled,
  Search24Regular,
  Star24Filled,
  Star24Regular,
  Settings24Filled,
  Settings24Regular,
  Color20Regular,
  Desktop20Regular,
  WeatherMoon20Regular,
  WeatherSunny20Regular,
} from "@fluentui/react-icons";
import { AnimatePresence, motion } from "motion/react";
import { isLive, syncLoginStatus, useDownloads, useParse, useUi, type Page } from "../store";
import { GlobalSearch } from "../search/GlobalSearch";
import { api } from "../api";
import { TrafficLights, WindowsButtons, usePlatform } from "./WindowControls";
import { pageVariants } from "../theme/motion";
import { ParsePage } from "../pages/parse/ParsePage";
import { FavoritesPage } from "../pages/favorites/FavoritesPage";
import { DownloadsPage } from "../pages/downloads/DownloadsPage";
import { LibraryPage } from "../pages/library/LibraryPage";
import { NamingPage } from "../pages/naming/NamingPage";
import { SettingsPage } from "../pages/settings/SettingsPage";
import { DemoPanel } from "./DemoPanel";
import { LoginDialog } from "../dialogs/LoginDialog";
import { FirstRunDialog } from "../dialogs/FirstRunDialog";
import { AppMark } from "../components/AppMark";
import { TOASTER_ID } from "../components/toaster";
import { getDirection } from "../theme/directions";
import { useEffective } from "../theme/context";

const useStyles = makeStyles({
  root: {
    height: "100%",
    display: "grid",
    gridTemplateRows: "44px 1fr",
    gridTemplateColumns: "auto 1fr",
    gridTemplateAreas: `"title title" "nav main"`,
    color: tokens.colorNeutralForeground1,
    fontFamily: tokens.fontFamilyBase,
  },
  title: {
    gridArea: "title",
    display: "grid",
    gridTemplateColumns: "1fr minmax(280px, 560px) 1fr",
    alignItems: "center",
    paddingLeft: "14px",
    gap: "12px",
    userSelect: "none",
  },
  brand: { display: "flex", alignItems: "center", gap: "10px", fontSize: tokens.fontSizeBase300, fontWeight: tokens.fontWeightSemibold, whiteSpace: "nowrap", minWidth: 0, overflow: "hidden" },
  titleRight: { display: "flex", justifyContent: "flex-end", alignItems: "center", gap: "2px", height: "100%" },
  lightsGap: { marginRight: "8px" },
  nav: {
    gridArea: "nav",
    display: "flex",
    flexDirection: "column",
    padding: "4px 6px 10px",
    gap: "4px",
  },
  navRail: { width: "76px", alignItems: "stretch" },
  navPill: { width: "196px" },
  navItem: {
    position: "relative",
    border: "none",
    background: "transparent",
    color: tokens.colorNeutralForeground2,
    cursor: "pointer",
    borderRadius: "var(--b23-r-m)",
    fontFamily: "inherit",
    ":hover": { background: tokens.colorSubtleBackgroundHover, color: tokens.colorNeutralForeground1 },
  },
  navItemRail: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "2px",
    padding: "8px 0 6px",
    fontSize: tokens.fontSizeBase100,
  },
  navItemPill: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    padding: "9px 12px",
    fontSize: tokens.fontSizeBase300,
  },
  navItemActive: { color: tokens.colorNeutralForeground1, fontWeight: tokens.fontWeightSemibold },
  navIndicator: {
    position: "absolute",
    background: "var(--b23-brand)",
    borderRadius: "3px",
  },
  navActiveBg: {
    position: "absolute",
    inset: 0,
    borderRadius: "var(--b23-r-m)",
    background: tokens.colorSubtleBackgroundSelected,
    zIndex: 0,
  },
  navInner: { position: "relative", zIndex: 1, display: "contents" },
  spacer: { flex: 1 },
  main: {
    gridArea: "main",
    background: "var(--b23-canvas)",
    borderTopLeftRadius: "var(--b23-r-xl)",
    borderTop: "1px solid var(--b23-stroke)",
    borderLeft: "1px solid var(--b23-stroke)",
    overflow: "hidden",
    position: "relative",
  },
  page: { position: "absolute", inset: 0, display: "flex", flexDirection: "column" },
  // ---- 手机（<768px）：导航收到底部标签栏，标题栏只留标志与搜索 ----
  rootPhone: { gridTemplateRows: "44px 1fr 58px", gridTemplateAreas: `"title title" "main main" "nav nav"` },
  navPhone: {
    flexDirection: "row",
    overflowX: "auto",
    padding: "6px 8px",
    gap: "4px",
    borderTop: "1px solid var(--b23-stroke)",
    background: "var(--b23-app)",
  },
  navItemPhone: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: "6px",
    padding: "8px 12px",
    fontSize: tokens.fontSizeBase200,
    flexShrink: 0,
    whiteSpace: "nowrap",
  },
  titlePhone: { gridTemplateColumns: "auto minmax(0, 1fr) auto", paddingLeft: "10px", gap: "8px" },
  brandPhone: { fontSize: tokens.fontSizeBase200 },
  // ---- 侧栏贯通布局（简约，macOS 风格）----
  rootSidebar: { gridTemplateRows: "52px 1fr", gridTemplateAreas: `"nav title" "nav main"` },
  navSidebar: { background: "var(--b23-app)", borderRight: "1px solid var(--b23-stroke)", padding: "0 10px 10px", gap: "2px" },
  sideBrand: { height: "52px", display: "flex", alignItems: "center", gap: "10px", padding: "0 6px", fontSize: tokens.fontSizeBase300, fontWeight: tokens.fontWeightSemibold, flexShrink: 0 },
  sideLink: { marginBottom: "10px" },
  sideLabel: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3, padding: "4px 10px 4px", fontWeight: tokens.fontWeightSemibold },
  titleSidebar: {
    gridTemplateColumns: "minmax(0,1fr) auto",
    background: "var(--b23-canvas)",
    borderBottom: "1px solid var(--b23-stroke)",
    paddingLeft: "20px",
  },
  pageTitle: { fontSize: tokens.fontSizeBase400, fontWeight: tokens.fontWeightSemibold, display: "flex", alignItems: "center", gap: "16px", minWidth: 0 },
  mainSidebar: { borderTopLeftRadius: 0, borderTop: "none", borderLeft: "none" },
  navItemNeutral: { ":hover": { background: "rgba(127,127,127,.12)" } },
});

const PAGE_TITLE: Record<Page, string> = { parse: "解析", favorites: "收藏", downloads: "下载", library: "媒体库", naming: "命名规则", settings: "设置" };

const NAV: { id: Page; label: string; icon: React.ReactElement; iconOn: React.ReactElement }[] = [
  { id: "parse", label: "解析", icon: <Search24Regular />, iconOn: <Search24Filled /> },
  { id: "downloads", label: "下载", icon: <ArrowDownload24Regular />, iconOn: <ArrowDownload24Filled /> },
  { id: "library", label: "媒体库", icon: <Library24Regular />, iconOn: <Library24Filled /> },
  { id: "naming", label: "命名规则", icon: <Rename24Regular />, iconOn: <Rename24Filled /> },
];

function useViewport() {
  const [vp, setVp] = useState(() => ({ wide: innerWidth >= 1100, phone: innerWidth < 768 }));
  useEffect(() => {
    const on = () => setVp({ wide: innerWidth >= 1100, phone: innerWidth < 768 });
    addEventListener("resize", on);
    return () => removeEventListener("resize", on);
  }, []);
  return vp;
}

export function AppShell() {
  const s = useStyles();
  const page = useUi((x) => x.page);
  const setPage = useUi((x) => x.setPage);
  const navStyle = useUi((x) => x.navStyle);
  const dir = getDirection(useUi((x) => x.direction));
  const mode = useUi((x) => x.mode);
  const setMode = useUi((x) => x.setMode);
  const loggedIn = useUi((x) => x.loggedIn);
  const profile = useUi((x) => x.profile);
  const setLoginOpen = useUi((x) => x.setLoginOpen);
  const setDemoPanelOpen = useUi((x) => x.setDemoPanelOpen);
  const pulse = useUi((x) => x.downloadPulse);
  // 徽标只数"正在下载 / 合并中"的任务，排队的不算，避免长期显示 99+
  const active = useDownloads((x) => x.tasks.filter((t) => t.status === "downloading" || t.status === "merging").length);
  const tick = useDownloads((x) => x.tick);
  // 宽（≥1100）才展开带文字的导航；手机（<768）导航收到底部标签栏；中间是平板窄栏
  const { wide, phone } = useViewport();
  // 展开式导航只在窗口足够宽时生效，窄窗口一律收成窄栏（借鉴竞品 B）
  const pill = (navStyle === "auto" ? dir.nav === "expanded" : navStyle === "expanded") && wide;
  const sidebar = dir.layout === "sidebar";
  const mac = usePlatform() === "mac";

  // 模拟下载进度推进（接上真实后端后进度由任务库驱动，这里停掉 demo 的推进）
  useEffect(() => {
    const t = setInterval(() => {
      if (!isLive()) {
        tick();
        // 解析页里条目的下载状态与进度同步推进（demo 模拟；P5 订阅 core 的任务事件）
        useParse.getState().tickItems();
      }
    }, 600);
    return () => clearInterval(t);
  }, [tick]);

  const isDark = useEffective().mode === "dark";

  const navButton = (n: (typeof NAV)[number] | { id: Page; label: string; icon: React.ReactElement; iconOn: React.ReactElement }) => {
    const on = page === n.id;
    return (
      <button
        key={n.id}
        className={mergeClasses(s.navItem, pill ? s.navItemPill : s.navItemRail, phone && s.navItemPhone, on && s.navItemActive, !dir.navIndicator && s.navItemNeutral)}
        onClick={() => setPage(n.id)}
        data-nav={n.id}
        aria-current={on ? "page" : undefined}
      >
        {on && (
          <motion.span layoutId="nav-active" className={s.navActiveBg} transition={{ type: "spring", stiffness: 500, damping: 40 }}>
            {dir.navIndicator && (
              <span
                className={s.navIndicator}
                style={pill ? { left: 0, top: "25%", bottom: "25%", width: 3 } : { left: 0, top: "30%", bottom: "30%", width: 3 }}
              />
            )}
          </motion.span>
        )}
        <span style={{ position: "relative", zIndex: 1, display: "flex", flexDirection: pill ? "row" : "column", alignItems: "center", gap: pill ? 12 : 2 }}>
          <motion.span
            key={n.id === "downloads" ? pulse : 0}
            initial={n.id === "downloads" && pulse ? { scale: 1.35, y: -3 } : false}
            animate={{ scale: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 14 }}
            style={{ display: "grid", position: "relative" }}
          >
            {on ? n.iconOn : n.icon}
            {n.id === "downloads" && active > 0 && (
              <CounterBadge
                count={active}
                overflowCount={99}
                size="small"
                color="brand"
                style={{ position: "absolute", top: -6, right: pill ? -10 : -14 }}
              />
            )}
          </motion.span>
          <span>{n.label}</span>
        </span>
      </button>
    );
  };

  // "收藏"是导航上的一个页面（二级菜单在页面里），不再是弹窗：弹窗里还要再选一次，点两下才到内容
  const favButton = navButton({ id: "favorites", label: "收藏", icon: <Star24Regular />, iconOn: <Star24Filled /> });

  const linkInput = <GlobalSearch className={mergeClasses(sidebar && pill && s.sideLink)} compact={sidebar && pill} />;

  const controls = (
    <div className={s.titleRight}>
      <Tooltip content="外观：主题风格、强调色、卡片样式（Demo 控制台）" relationship="label">
        <Button appearance="subtle" icon={<Color20Regular />} onClick={() => setDemoPanelOpen(true)} />
      </Tooltip>
      {/* 明暗：点一下在 跟随系统（默认，电脑图标）→ 浅色 → 深色 之间轮换；图标显示当前选择 */}
      <Tooltip
        content={`明暗：${mode === "system" ? `跟随系统（当前${isDark ? "深色" : "浅色"}）` : mode === "dark" ? "深色" : "浅色"}，点击切换为${mode === "system" ? "浅色" : mode === "light" ? "深色" : "跟随系统"}`}
        relationship="label"
      >
        <Button
          appearance="subtle"
          icon={mode === "system" ? <Desktop20Regular /> : mode === "dark" ? <WeatherMoon20Regular /> : <WeatherSunny20Regular />}
          onClick={() => setMode(mode === "system" ? "light" : mode === "light" ? "dark" : "system")}
        />
      </Tooltip>
      {/* 窗口按钮跟随平台而不是主题：Windows 在右上角，macOS 是左上角的红绿灯 */}
      {mac ? <span style={{ width: 10 }} /> : (
        <>
          <span style={{ width: 8 }} />
          <WindowsButtons />
        </>
      )}
    </div>
  );

  return (
    <div className={mergeClasses(s.root, sidebar && s.rootSidebar, phone && s.rootPhone)}>
      {sidebar ? (
        <header className={mergeClasses(s.title, s.titleSidebar, phone && s.titlePhone)}>
          <div className={s.pageTitle}>
            {PAGE_TITLE[page]}
            {!pill && <div style={{ width: "min(520px, 100%)", fontWeight: 400 }}>{linkInput}</div>}
          </div>
          {controls}
        </header>
      ) : (
        <header className={mergeClasses(s.title, phone && s.titlePhone)}>
          <div className={mergeClasses(s.brand, phone && s.brandPhone)}>
            {mac && <TrafficLights className={s.lightsGap} />}
            <AppMark size={22} />
            Bili23 Downloader
          </div>
          {linkInput}
          {controls}
        </header>
      )}

      <nav className={mergeClasses(s.nav, pill ? s.navPill : s.navRail, sidebar && s.navSidebar, phone && s.navPhone)} aria-label="主导航">
        {sidebar && !phone && (
          <div className={s.sideBrand} style={pill ? undefined : { justifyContent: "center", padding: 0 }}>
            {/* macOS：红绿灯占据侧栏左上角；窄栏放不下标志，只留红绿灯 */}
            {mac && <TrafficLights className={pill ? s.lightsGap : undefined} />}
            {(pill || !mac) && <AppMark size={22} />}
            {pill && "Bili23 Downloader"}
          </div>
        )}
        {sidebar && pill && !phone && linkInput}
        {sidebar && pill && !phone && <div className={s.sideLabel}>下载器</div>}
        {navButton(NAV[0])}
        {favButton}
        {NAV.slice(1).map(navButton)}
        {!phone && <div className={s.spacer} />}
        {/* 账号：已登录时是账号卡（头像来自引擎、可退出），未登录时点开扫码 */}
        {loggedIn ? (
          <Popover positioning="above-start">
            <PopoverTrigger disableButtonEnhancement>
              <button className={mergeClasses(s.navItem, pill ? s.navItemPill : s.navItemRail, phone && s.navItemPhone)} title={profile?.uname ? `账号：${profile.uname}` : "账号"}>
                <Avatar
                  size={pill ? 28 : 32}
                  name={profile?.uname || "账号"}
                  image={profile?.face ? { src: `/api/cover?u=${encodeURIComponent(profile.face)}` } : undefined}
                  color="colorful"
                  badge={{ status: "available" }}
                />
                {pill ? <span>{profile?.uname || "账号"}</span> : <span>账号</span>}
              </button>
            </PopoverTrigger>
            <PopoverSurface style={{ padding: 12, minWidth: 240 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <Avatar size={40} name={profile?.uname || "账号"} image={profile?.face ? { src: `/api/cover?u=${encodeURIComponent(profile.face)}` } : undefined} color="colorful" />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{profile?.uname || "已登录"}</div>
                  <div style={{ fontSize: 12, color: tokens.colorNeutralForeground3 }}>{profile?.vip ? "大会员" : "普通账号"} · 引擎凭据库</div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <Button size="small" appearance="subtle" onClick={() => setPage("settings")}>
                  账号设置
                </Button>
                <Button
                  size="small"
                  appearance="subtle"
                  onClick={async () => {
                    try {
                      await api.logout();
                    } catch {
                      /* 引擎不可达时也不假装退出了 */
                    }
                    await syncLoginStatus();
                  }}
                >
                  退出登录
                </Button>
              </div>
            </PopoverSurface>
          </Popover>
        ) : (
          <button
            className={mergeClasses(s.navItem, pill ? s.navItemPill : s.navItemRail, phone && s.navItemPhone)}
            onClick={() => setLoginOpen(true)}
            title="未登录，点击扫码登录"
          >
            <Avatar size={pill ? 28 : 32} color="neutral" />
            {pill ? <span>登录</span> : <span>登录</span>}
          </button>
        )}
        {navButton({ id: "settings", label: "设置", icon: <Settings24Regular />, iconOn: <Settings24Filled /> })}
      </nav>

      <main className={mergeClasses(s.main, sidebar && s.mainSidebar)}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={page} className={s.page} variants={pageVariants} initial="initial" animate="animate" exit="exit">
            {page === "parse" && <ParsePage />}
            {page === "favorites" && <FavoritesPage />}
            {page === "downloads" && <DownloadsPage />}
            {page === "library" && <LibraryPage />}
            {page === "naming" && <NamingPage />}
            {page === "settings" && <SettingsPage />}
          </motion.div>
        </AnimatePresence>
      </main>

      <Toaster toasterId={TOASTER_ID} position="bottom-end" offset={{ vertical: 72 }} />
      <DemoPanel />
      <LoginDialog />
      <FirstRunDialog />
    </div>
  );
}
