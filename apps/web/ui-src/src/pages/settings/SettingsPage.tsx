/**
 * 设置：左侧分组导航（滚动联动）+ 右侧分组卡片（页面骨架与命名规则共用 TwoPane），改动即时生效、不弹提示（避开竞品 A 每次弹"保存成功"的噪声）。
 * P5 中由 `config.schema` 驱动表单（W10），这里只定样式与分组。
 */
import { useEffect, useRef, useState } from "react";
import {
  Button,
  Dropdown,
  Option,
  Radio,
  RadioGroup,
  Switch,
  Text,
  makeStyles,
  tokens,
} from "@fluentui/react-components";
import {
  PaintBrush20Regular,
  Search20Regular,
  ArrowDownload20Regular,
  Attach20Regular,
  Rename20Regular,
  Library20Regular,
  Globe20Regular,
  Person20Regular,
  Wrench20Regular,
  Info20Regular,
  ChevronRight16Regular,
} from "@fluentui/react-icons";
import { isLive, useUi } from "../../store";
import { EngineSettings } from "../../components/EngineSettings";
import { EngineAbout, EngineDiagnostics } from "../../components/EngineInfo";
import { api } from "../../api";
import { PaneItem, TwoPane } from "../../components/TwoPane";
import { OptionGroup, OptionRow, fitListbox } from "../../components/OptionList";
import { AccentPicker, CardStylePicker, StylePicker } from "../../components/Appearance";

const useStyles = makeStyles({
  section: { marginBottom: "28px", scrollMarginTop: "12px" },
  // 从全局搜索跳转过来时，目标设置项闪一下
  flash: {
    animationName: { "0%": { background: "var(--b23-brand-soft)" }, "100%": { background: "transparent" } },
    animationDuration: "1.6s",
    animationTimingFunction: "ease-out",
  },
});

const SECTIONS = [
  { id: "appearance", title: "外观", icon: <PaintBrush20Regular /> },
  { id: "parse", title: "解析", icon: <Search20Regular /> },
  { id: "download", title: "下载", icon: <ArrowDownload20Regular /> },
  { id: "extras", title: "附加内容", icon: <Attach20Regular /> },
  { id: "naming", title: "命名", icon: <Rename20Regular /> },
  { id: "library", title: "媒体库", icon: <Library20Regular /> },
  { id: "network", title: "网络", icon: <Globe20Regular /> },
  { id: "account", title: "账号", icon: <Person20Regular /> },
  { id: "advanced", title: "高级", icon: <Wrench20Regular /> },
  { id: "about", title: "关于", icon: <Info20Regular /> },
];

/** 设置项与分组：统一用 OptionRow / OptionGroup（与下载选项等所有配置项同一样式） */
function Item({ label, desc, children, stacked, subs, subOpen }: { label: string; desc?: string; children?: React.ReactNode; stacked?: boolean; subs?: React.ReactNode; subOpen?: boolean }) {
  return (
    <OptionRow label={label} desc={desc} control={children} stacked={stacked} anchor={label} subOpen={subOpen}>
      {subs}
    </OptionRow>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  const s = useStyles();
  return (
    <OptionGroup id={`set-${id}`} title={title} className={s.section}>
      {children}
    </OptionGroup>
  );
}

function Dd({ options, value }: { options: string[]; value?: string }) {
  const [v, setV] = useState(value ?? options[0]);
  return (
    <Dropdown {...fitListbox} value={v} selectedOptions={[v]} onOptionSelect={(_, d) => setV(d.optionValue ?? v)} style={{ minWidth: 200 }}>
      {options.map((o) => (
        <Option key={o} value={o}>
          {o}
        </Option>
      ))}
    </Dropdown>
  );
}

export function SettingsPage() {
  const s = useStyles();
  const [active, setActive] = useState("appearance");
  const scroller = useRef<HTMLDivElement>(null);
  const mode = useUi((x) => x.mode);
  const setMode = useUi((x) => x.setMode);
  const navStyle = useUi((x) => x.navStyle);
  const setNavStyle = useUi((x) => x.setNavStyle);
  const motionPref = useUi((x) => x.motion);
  const setMotion = useUi((x) => x.setMotion);
  const setPage = useUi((x) => x.setPage);
  const loggedIn = useUi((x) => x.loggedIn);
  const profile = useUi((x) => x.profile);
  const setLoggedIn = useUi((x) => x.setLoggedIn);
  const setLoginOpen = useUi((x) => x.setLoginOpen);
  const searchFocus = useUi((x) => x.searchFocus);
  const setSearchFocus = useUi((x) => x.setSearchFocus);

  // 全局搜索选中某个设置项：滚动到它并高亮
  useEffect(() => {
    if (searchFocus?.kind !== "setting") return;
    const root = scroller.current;
    if (!root) return;
    const el =
      root.querySelector<HTMLElement>(`[data-setting="${CSS.escape(searchFocus.label)}"]`) ??
      document.getElementById(`set-${searchFocus.section}`);
    setSearchFocus(null);
    if (!el) return;
    root.style.scrollBehavior = "auto";
    el.scrollIntoView({ block: "center" });
    root.style.scrollBehavior = "";
    el.classList.remove(s.flash);
    void el.offsetWidth;
    el.classList.add(s.flash);
  }, [searchFocus, setSearchFocus, s.flash]);

  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const io = new IntersectionObserver(
      (es) => {
        const vis = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (vis) setActive(vis.target.id.slice(4));
      },
      { root, rootMargin: "0px 0px -70% 0px" },
    );
    root.querySelectorAll("section").forEach((x) => io.observe(x));
    return () => io.disconnect();
  }, []);

  return (
    <TwoPane
      ref={scroller}
      title="设置"
      sideLabel="设置分组"
      smooth
      side={SECTIONS.map((x) => (
        <PaneItem key={x.id} active={active === x.id} icon={x.icon} onClick={() => document.getElementById(`set-${x.id}`)?.scrollIntoView()}>
          {x.title}
        </PaneItem>
      ))}
    >
        <Section id="appearance" title="外观">
          <Item label="主题风格" desc="晴空明亮通透、表面随强调色染色；放映厅深色优先、窄栏导航、更有沉浸感；简约是 macOS 式的简洁窗口" stacked>
            <StylePicker />
          </Item>
          <Item label="明暗" desc="跟随系统时，随系统的浅色 / 深色自动切换">
            <RadioGroup layout="horizontal" value={mode} onChange={(_, d) => setMode(d.value as typeof mode)}>
              <Radio value="system" label="跟随系统" />
              <Radio value="light" label="浅色" />
              <Radio value="dark" label="深色" />
            </RadioGroup>
          </Item>
          <Item label="强调色" desc="用于按钮、选中状态和进度条；自定义颜色会自动调整明暗，保证文字清晰" stacked>
            <AccentPicker />
          </Item>
          <Item label="卡片样式" desc="解析结果的封面卡片；跟随主题风格时，晴空和放映厅叠在封面上，简约在封面下方且没有底框" stacked>
            <CardStylePicker />
          </Item>
          <Item label="导航栏" desc="晴空、简约默认展开，放映厅默认窄栏；展开式在窗口较窄时会自动收起">
            <RadioGroup layout="horizontal" value={navStyle} onChange={(_, d) => setNavStyle(d.value as typeof navStyle)}>
              <Radio value="auto" label="跟随主题风格" />
              <Radio value="rail" label="窄栏" />
              <Radio value="expanded" label="展开（显示文字）" />
            </RadioGroup>
          </Item>
          <Item label="语言">
            <Dd options={["跟随系统", "简体中文", "English"]} />
          </Item>
          <Item label="窗口材质" desc="Windows 11 上使用云母（Mica）效果">
            <Switch defaultChecked />
          </Item>
          <Item label="减少动态效果" desc="默认跟随系统的辅助功能设置">
            <RadioGroup layout="horizontal" value={motionPref} onChange={(_, d) => setMotion(d.value as typeof motionPref)}>
              <Radio value="system" label="跟随系统" />
              <Radio value="reduce" label="开启" />
              <Radio value="full" label="关闭" />
            </RadioGroup>
          </Item>
        </Section>
        <Section id="parse" title="解析">
          <EngineSettings group="parse" />
        </Section>
        <Section id="download" title="下载">
          <EngineSettings group="download" />
        </Section>
        <Section id="extras" title="附加内容">
          <EngineSettings group="extras" />
        </Section>
        <Section id="naming" title="命名">
          <Item label="命名规则" desc="为番剧、合集、多P视频等分别设置默认规则">
            <Button icon={<ChevronRight16Regular />} iconPosition="after" onClick={() => setPage("naming")}>
              管理规则
            </Button>
          </Item>
          <Item label="文件名兼容性" desc="按三个平台中最严格的规则处理文件名，换系统也不会出错">
            <Switch defaultChecked />
          </Item>
        </Section>
        <Section id="library" title="媒体库">
          <EngineSettings group="library" />
        </Section>
        <Section id="network" title="网络">
          <EngineSettings group="network" />
        </Section>
        <Section id="account" title="账号">
          <Item label={loggedIn ? profile?.uname || "已登录" : "未登录"} desc={loggedIn ? (profile?.vip ? "大会员 · 登录信息保存在引擎的凭据库中" : "登录信息保存在引擎的凭据库中") : "登录后可以下载账号有权限的更高清晰度"}>
            {loggedIn ? (
              <Button
                onClick={async () => {
                  if (isLive()) {
                    try {
                      await api.logout();
                    } catch {
                      /* 引擎不可达时也不假装退出了 */
                    }
                  }
                  setLoggedIn(false);
                  useUi.setState({ profile: null });
                }}
              >
                退出登录
              </Button>
            ) : (
              <Button appearance="primary" onClick={() => setLoginOpen(true)}>
                扫码登录
              </Button>
            )}
          </Item>
        </Section>
        <Section id="advanced" title="高级">
          <EngineSettings group="advanced" />
          <div style={{ paddingTop: 8 }}>
            <EngineDiagnostics />
          </div>
        </Section>
        <Section id="about" title="关于">
          <EngineAbout />
          <Text size={200} style={{ color: tokens.colorNeutralForeground3, display: "block", paddingTop: 8 }}>
            Bili23 Downloader 3.x（Web 面板）· 开源许可 GPL-3.0
          </Text>
        </Section>
    </TwoPane>
  );
}
