# 控件形态对照：2.x GUI 与 web 面板

> 按 2.x 的 qfluentwidgets 控件（SettingComboBox / SettingSlider / SettingSwitchButton / PushSettingCard / 「自定义…」对话框）逐项对照 web 的实际控件

日期：2026-12-03。由 `verify/controls.json` 生成（`python verify/gen_controls.py`）。

## 结果

| 结论 | 条数 | 含义 |
|---|---|---|
| 同类控件 | 11 | 控件形态与 2.x 同类：该用下拉的是下拉，该用滑杆的是滑杆，该弹选择器的是选择器 |
| 本轮改造 | 8 | 本轮从纯文本改成了同类控件 |
| 接近 | 7 | 形态接近但还差一层（2.x 用对话框装，web 内联；或反之） |
| 模型不同 | 1 | 2.x 与 3.x 的数据模型不同，控件也因此不同（有意差异） |
| 待引擎 | 4 | 要先补引擎接口 |
| 不适用 | 1 | Web 形态没有对应物 |

共 32 条。

## 设置

| 2.x GUI | web 面板 | 结论 |
|---|---|---|
| 下载目录：PushSettingCard，点击弹文件夹选择，卡片上显示路径与可用空间（DownloadPathSettingCard，card.py:145） | 「选择文件夹」按钮 + 目录浏览对话框（子目录列表、上一级、可用空间） | 本轮改造 |
| 同时下载的任务数：SettingSlider（DownloadConcurrencySettingCard，card.py:756） | 滑杆 + 数值 | 本轮改造 |
| 单任务连接数：SettingSlider | 滑杆 + 数值 | 本轮改造 |
| 失败自动重试次数：SettingSlider（DownloadHandlingSettingCard，card.py:736） | 滑杆 0～10 | 本轮改造 |
| 限速：SpeedLimitSettingDialog（开关 + DoubleSpinBox） | 开关 + SpinButton（关掉写 null，即不限速） | 本轮改造 |
| 画质 / 音质 / 编码优先级：PrioritySettingCard → 三个「自定义…」，拖动排序（priority.py） | 三个「自定义…」对话，拖动排序 + 上下移兜底，保存写回 engine 数组 | 本轮改造 |
| 弹幕格式：SettingComboBox 单选 xml/ass/json（DanmakuSettingCard） | 多选下拉（引擎的 extras.danmaku_formats 本来就是多值） | 同类控件 |
| 字幕格式 / 封面格式 / 容器格式：SettingComboBox | 下拉 | 同类控件 |
| 附加内容各开关：SettingSwitchButton | 开关 | 同类控件 |
| 代理：SettingComboBox + 「配置…」对话框（类型 / 地址 / 端口，proxy.py） | 下拉 + 地址输入框内联 | 接近 |
| User-Agent：「自定义…」对话框（user_agent.py） | 内联文本框 | 接近 |
| CDN：CDNSettingCard 的「配置…」（ListWidget + 优先级） | 「配置…」列表编辑对话框 | 本轮改造 |
| FFmpeg 来源：SettingComboBox；自定义路径：「浏览…」文件夹选择 | 下拉 + 文件夹选择对话框 | 本轮改造 |
| 查重与文件冲突：SettingComboBox（duplicate / file conflict） | 四个下拉（同版本 / 其它版本 / 缺失 / 不可达） | 同类控件 |
| 下载内容：MediaOptionsCard 的两个开关（视频流 / 音频流）+ 合并开关 | 单选下拉（音视频 / 只视频 / 只音频 / 只附加） | 模型不同 |
| 主题 / 明暗 / 强调色 / Mica：ComboBox + 色卡 + 开关 | 下拉 + 色卡 + 开关 + 卡片样式与导航样式（3.x 新增） | 同类控件 |
| 语言：SettingComboBox（简 / 繁 / English） | 下拉（只有简体，未接 i18n） | 待引擎 |
| 窗口行为 / 静音启动 / 关闭动作：Switch + ComboBox | 无 | 不适用 |
| 配置导入 / 导出 / 重置：DropDownPushButton 菜单 | 无（引擎只有 config export / reset） | 待引擎 |
| 检查更新：按钮 + 预览版开关 | 按钮 + 开关 | 同类控件 |
| 编号设置：ComboBox + 自定义起始编号（NumberSettingCard） | 无（引擎没有 numbering 配置键） | 待引擎 |
| 解析列表 / 剪贴板 / 自动选择：「配置…」对话框（ParseListSettingsDialog 等） | 视图、筛选内联；剪贴板与自动选择没有 | 接近 |
| MCP 服务器：MCPSettingCard | 无 | 待引擎 |

## 下载

| 2.x GUI | web 面板 | 结论 |
|---|---|---|
| 筛选 / 排序：FilterFlyoutWidget / SortFlyoutWidget | 筛选菜单 + 排序菜单 | 同类控件 |
| 任务操作：行内按钮 + 右键菜单 | 行内按钮 + 「更多」菜单 | 同类控件 |

## 解析

| 2.x GUI | web 面板 | 结论 |
|---|---|---|
| 批量选择：BatchSelectDialog（勾选 / 全选 / 反选） | 选择菜单（全选 / 反选 / 全不选 / 表达式 / 框选） | 同类控件 |
| 下载选项：DownloadOptionsDialog（ComboBox 画质 / 编码 + 开关） | 下载选项对话框（单选卡片 + 开关，3.x 设计） | 接近 |
| 自动解析分页：分页条 + 「自动解析分页」 | 来源上的「更多加载方式」「再加载的页数」 | 同类控件 |

## 命名

| 2.x GUI | web 面板 | 结论 |
|---|---|---|
| 规则编辑：FragmentEditView（片段拖拽拼接） | 可视化模板编辑器（片段拖拽 + 预览） | 同类控件 |
| 限定词：对话框里逐项设置 | 下拉 / 输入框内联 | 接近 |

## 登录

| 2.x GUI | web 面板 | 结论 |
|---|---|---|
| LoginDialog：二维码 + Cookie 两个入口 | LoginDialog：只有二维码 | 接近 |

## 日志

| 2.x GUI | web 面板 | 结论 |
|---|---|---|
| LogViewerDialog：级别 ComboBox + 搜索 + 导出 | 日志列表 + 尾部 200 行，无筛选导出 | 接近 |
