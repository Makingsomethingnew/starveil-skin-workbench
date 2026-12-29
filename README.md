# 星幕皮肤工作台（Starveil Skin Workbench）

面向 **Codex / ChatGPT Desktop** 的一站式**可视化皮肤工作台、无侵入式运行时美化启动器与多应用无感贴窗开机动画守护**（v1.1.0）。  
无需修改客户端原始程序文件，通过 Electron + CDP（Chrome DevTools Protocol）将个性化静态/动态壁纸、透明质感与主题配色平滑注入 Codex / ChatGPT；并通过原生 Win32/WPF 轻量守护进程为 **Codex / ChatGPT**、**Gemini (Antigravity)**、**DeepSeek Harness**、**Claude** 及任意自定义桌面程序提供无感贴窗开机动画与动态背景体验。

---

## 核心特性

- **统一外观工作台、情景模式与所见即所得预览**
  - 内置 **38 款**官方与精选 CG 皮肤（含 33 张 WebP 壁纸与 37 张预生成缩略图），支持「首页 / 对话 / 代码」三场景即时模拟预览、108° 方向遮罩与顶部强调光轨。
  - 新增 **6 种情景模式**（日常 / 深夜 / 编程 / 沉浸 / 节能 / 自动按时段与电源切换），不覆盖单张壁纸参数；支持可拖动预览/调色分隔线、**调整前后分屏对比**、双击沉浸预览、缩放（`100%–300%`）、二维构图拖拽与坐标 HUD（50% 中心吸附）、壁纸模糊（0–12px）、壁纸亮度（60%–130%）、面板磨砂模糊（0–24px）及最多 **12 套可命名透明度预设**。
  - 自动从壁纸提取 5 枚推荐强调色色板，支持 `#HEX` 十六进制输入、**调色台 `Ctrl+Z` / `Ctrl+Y` 30 步撤销重做**、**亮色壁纸智能检测与一键 48% 护眼遮罩建议**、纯壁纸模式（按住 `Space`）、悬浮快捷切肤窗（`Alt+Shift+S`）与实时同步毫秒级热调。
- **静态图、动态视频与快捷导入**
  - 支持文件选择器、视口拖放或 `Ctrl+V` 贴图导入 `.jpg` / `.jpeg` / `.png` / `.webp` / `.gif` / `.bmp`（超 12 MB 自动压缩）及 `.mp4` / `.webm` 动态壁纸；支持直接拖拽 `.moss-skin.json`、`.cdskin`、`.dreamskin`、`.zip` 主题包。
  - 默认关闭不必要 GPU 硬件加速并采用按需缩略图解码（常规工作台仅约 108 MB 内存，后台托盘约 42 MB）；支持锁屏或使用电池时的动态壁纸省电守护。
- **我的主题库、社区图库与自动化换肤**
  - 支持收藏、重命名、分组、回收站（含连带媒体与收藏还原）、批量导入去重、「只看动态壁纸」筛选、最多 20 套整套方案与完整备份 v3 ZIP（含 CRC 校验）恢复，以及托盘「⭐ 我的收藏」快捷切肤；社区图库支持「全部 / 未下载 / 已下载」状态筛选、缩略图失败一键重试与「下载并应用」。
  - 支持日间 / 夜间双外观自动切换（跟随系统或按时段）、定时自动轮播（30 / 60 / 120 分钟）、可选全局快捷键（默认关闭：`Ctrl+Alt+S` / `Ctrl+Alt+R`）与开机自启静默托盘（`--tray`）。
- **无感贴窗开机动画守护（多应用）**
  - 原生 Win32/WPF 轻量化守护进程（`StarveilBootOverlay.exe`，闲置仅约 12 MB），无需先经过启动器窗口：直接打开 **Codex / ChatGPT**、**Gemini (Antigravity)**、**DeepSeek Harness**、**Claude** 或自定义添加的任意桌面进程（如 `cursor` / `code`，最多 12 个），自动在其窗口正上方播放 **双套 1080p 24fps 高清有声二次元**开屏动画；内置**音频波形视频剪辑器**，支持无损截取起止片段、24fps 逐帧微调、倍速与淡入淡出及最多 8 份本地草稿。
  - 支持按应用独立配置开屏视频（支持拖入本地视频并自动给出核显兼容提醒）、**智能防裁字画面适配**（窄窗/分屏或超宽屏自动切换完整居中）、**欢迎语三位置防重叠**（顶部居中 / 右上角 / 底部居中）、`0.28s` 音频柔和淡入、**右下角渐隐角标提示 + 前台安全 `Esc` / 点击跳过**、**可选底边极细进度条**、独立音量覆盖、**托盘一键静音**、夜间自动静音时段、**全屏游戏/演示模式免打扰**、最长播放时长上限、随机轮播开屏池、播完点击穿透动态背景（支持中心护眼暗角 / 暗色柔光阅读遮罩，联动系统锁屏/电池省电暂停）以及触发记录汇总统计与预览状态反馈。
  - 原生守护采用按需进程句柄解析、延迟视频探测与**播完后工作集内存主动回收**，闲置监听零全量进程遍历、零无用磁盘 I/O，并具备异常退出退避自动重启保护。
- **安全与更新校验**
  - 基于 `mtimeMs:size` 内存缓存的配置引擎，支持原子写入、`.last-good` 备份恢复与 `.damaged` 损坏隔离。
  - 所有渲染窗口启用 `contextIsolation: true`、`sandbox: true` 与严格零内联样式 CSP；内置异常启动**安全模式**、**本机健康体检面板**（支持脱敏 JSON 导出）、路径脱敏滚动崩溃日志（`userData/crash.log`）、渲染进程异常自动重载恢复，以及 GitHub Release 检查更新、SHA-256 严格校验下载与校验通过后一键启动安装（自动停止守护并退出工作台以配合覆盖安装）。

---

## 目录结构

```text
starveil-skin-workbench/
├── package.json                         # Electron 工程脚本与 Windows 打包配置
├── wallpapers/                          # 33 张内置 WebP CG 壁纸资源
├── skin/
│   ├── codex-sakura-skin.css            # 樱花夜色注入样式
│   ├── codex-moss-skin.css              # 通用壁纸 / MOSS 注入样式
│   └── codex-moss-inject.js             # 幂等注入与一键清理还原脚本生成器
├── native/
│   ├── StarveilBootOverlay.cs           # Win32/WPF 无感贴窗开机动画守护源码（C# 5）
│   ├── StarveilBootOverlay.manifest     # Per-Monitor V2 DPI 清单
│   └── StarveilBootOverlay.exe          # 预编译原生贴窗守护可执行文件
├── electron/
│   ├── main.js                          # 主进程（CDP 注入、权限校验、省电与 IPC 协调）
│   ├── boot-overlay-config.js           # 多应用白名单、防裁字、全屏免打扰与进度条配置规范化
│   ├── boot-overlay-daemon.js           # 原生贴窗守护进程调度、事件读取与退避自动重启控制器
│   ├── updater.js                       # GitHub Release 检查、SHA-256 严格校验下载与安全安装控制器
│   ├── tray-controller.js               # 系统托盘状态与动态右键菜单控制器
│   ├── crash-logger.js                  # 路径脱敏滚动崩溃日志记录器
│   ├── media-manager.js                 # 大图压缩、核显视频兼容探测与本地素材引用管理
│   ├── boot-overlay-panel.js            # 启动配置页多应用贴窗与触发统计 UI 控制器
│   ├── startup-diagnostics-panel.js     # 启动耗时诊断与冷热对比面板 UI 控制器
│   ├── config-store.js                  # 带内存缓存与 .last-good 容灾的配置存储
│   ├── codex-launcher.js                # 自动探测 MSIX / EXE 版 ChatGPT/Codex 并附带 CDP 拉起
│   ├── cdp-client.js                    # 零第三方依赖的 RFC 6455 WebSocket CDP 客户端
│   ├── skin-builder.js                  # 动态/静态壁纸与滤镜注入 CSS 构建器
│   ├── theme-rotation.js                # 定时与启动随机换肤逻辑
│   ├── day-night-schedule.js            # 日间 / 夜间双外观时段切换与主题重映射
│   ├── workbench-utils.js               # 主题取色对比度、遮罩渐变与启动时间线工具
│   ├── theme-library-backup.js          # 皮肤库与工作台完整备份导入/导出模块
│   ├── community-theme.js               # 社区主题包解析、目录请求与 SHA-256 校验下载
│   ├── theme-preview.* / theme-workbench.css  # 星幕皮肤工作台界面与预加载脚本
│   ├── smoke-video.*                    # 轻量视频冒烟与演示预览视图（无 preload）
│   └── community-gallery.*              # 星幕社区图库窗口与预加载脚本
├── scripts/
│   ├── build-native-overlay.ps1         # 使用系统 .NET Framework 4.x csc.exe 编译原生守护
│   ├── prepare-release.js               # 自动计算 dist 产物大小与 SHA-256 并同步发布文档
│   ├── test-ui-integrity.js             # UI ID 一致性、CSP、配置缓存、备份与贴窗单元测试
│   └── test-cdp.js                      # 本地回环 CDP 握手、注入与卸载集成测试
└── assets/                              # 1080p AI 超采高清（全核显硬解兼容）有声内置开屏视频与应用图标资源
```

---

## 运行、打包与校验

```bash
# 安装依赖
npm install

# 编译原生无感贴窗守护程序（Windows）
npm run build:native

# 打开工作台并连接本地 ChatGPT / Codex（若以 --tray 启动则静默驻留托盘）
npm start

# 轻量视频演示窗口（--smoke-test 用于自动化播放校验）
npm run start:demo

# 全量语法检查、UI CSP 完整性与单元测试
npm run check

# 本地回环 CDP 注入集成测试
npm run test:cdp

# 打包 Windows x64 发行版（NSIS 安装版 / 单文件便携版 / 免安装 ZIP）
npm run dist:win
```

> **提示**：若客户端在启动工作台前已处于无调试端口运行状态，点击工作台「启动 Codex」时会自动检测并提示重启客户端以启用本地调试端口与皮肤注入。
