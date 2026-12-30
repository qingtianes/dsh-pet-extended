# dsh-pet-extended

> [!CAUTION]
> **仅适配官方 `dsh-pet` 独立版（绿色包 `dsh-pet.exe` / `.app` / `standalone`），不兼容 DSH 插件版（含网页端浏览器 overlay 与桌面应用内插件模式）！**
> 网页端或 DSH 桌面应用内直接安装的 `dsh-pet` 插件不包含本仓库的桥接卡片、13 家 TTS、6 选 STT、常驻聊天框与托盘复位等加强能力。

给官方原版桌宠 **[`PC2005-cloud/dsh-pet`](https://github.com/PC2005-cloud/dsh-pet)（v0.4.15 独立版绿色包）** 打造的加强补丁集（共 **22 个补丁**，当前版本 **`v0.4.15-ext.4`**）与 **Windows 单文件免环境补丁器**。

> **下载与配套链接（三边版本必须对应）**
> 本项目**不是**完整桌宠安装包，也不分发原版任何动画素材；需搭配以下独立仓库使用：
>
> | 编号 | 项目仓库 | 推荐版本 / 直达下载 | 装在哪 | 作用 |
> |---|---|---|---|---|
> | **①** | **[PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet)** | **[v0.4.15 官方绿色包](https://github.com/PC2005-cloud/dsh-pet/releases/tag/v0.4.15)** | 你的电脑（任意目录解压） | 提供 Electron 桌面本体与全部原版动画素材 |
> | **②** | **[qingtianes/dsh-pet-extended](https://github.com/qingtianes/dsh-pet-extended)**（本仓库） | **[v0.4.15-ext.4 补丁器 EXE](https://github.com/qingtianes/dsh-pet-extended/releases/tag/v0.4.15-ext.4)** | 覆盖到 ① 的 `resources/app.asar` | 注入 DSH 桥接、13 家 TTS、6 选 STT、常驻聊天框、托盘复位等能力，并自动创建桌面快捷方式 |
> | **③** | **[qingtianes/dsh-pet-ext-bridge](https://github.com/qingtianes/dsh-pet-ext-bridge)**（可选） | 最新 `main` / 插件市场 | 跑着会话的 DSH（本机或 NAS/服务器，`desktop` / `web` profile 均可） | 把**独立版**桌宠接入现有 DSH / QQBot 会话，共享同一份记忆并注册 7 个桌宠工具 |
>
> - **只想用更丰富的语音 / 聊天框 / 动作修复？** 装 **① + ②** 即可独立运行。
> - **想让桌面上的她就是你 QQ / DSH 里养的那条鱼？** 再给 DSH 装上 **③** 并配对。

![桌宠加强生态三件套分工与部署架构](docs/images/architecture.png)

---

## 核心增强一览

- **接上绑定的 DSH / QQBot 会话** —— 桌面说的话、发图、三连戳直接进到那个对话，回复与动作从那边回来；同一份记忆，不再是两个割裂的 AI。
- **语音输出 13 家（TTS）** —— 在内置免费 Edge 与 DeepSeek 官方音色之外，新增 11 家云端与克隆音色（阿里云百炼 CosyVoice/Qwen 克隆音色、OpenAI、MiniMax、火山引擎、Fish Audio、ElevenLabs、Azure、Gemini 等），按服务商分槽存盘、保存即热生效。
- **语音识别 6 选（STT）** —— 默认可直接复用所连 DSH 已开好的识别（经桥），也支持 DeepSeek 官方及 3 家云端 HTTP STT，或显式关闭。
- **桌面常驻聊天框 + 托盘复位** —— 独立聊天框支持多屏截图、发图、按住说话；右键系统托盘图标新增**「回到初始位置」**，防止桌宠拖丢或换屏找不到。
- **连接自愈 + 跨机安全边界** —— 本机 DSH 重启换端口自动找回；跨机（如 NAS 跑 DSH）靠 6 位短期配对码握手并自动续传能力令牌，非本机请求除 `/health` 外一律强制校验令牌。

---

## 快速安装（按你的习惯选一种）

> 详细图文版（含配对、跨机 NAS、QQBot 配置与排障）请看 👉 **[`docs/INSTALL-新用户.md`](docs/INSTALL-新用户.md)**

### 方式一：Windows 一键补丁器 EXE（最推荐 · 免 Node / Git / npm）

适合网络不稳或不想装开发环境的 Windows 用户，**全程离线打补丁、1 秒完成、自动备份原版、随时一键还原**：

1. **下载并解压官方原版绿色包**：前往 [PC2005-cloud/dsh-pet Releases (v0.4.15)](https://github.com/PC2005-cloud/dsh-pet/releases/tag/v0.4.15) 下载 `dsh-pet-win-x64.zip`，解压到任意目录（例如 `D:\dsh-pet-0.4.15-win-x64`）。
2. **下载单文件补丁器**：前往本仓库 [Releases](https://github.com/qingtianes/dsh-pet-extended/releases) 下载 `dsh-pet-extended-patcher-0.4.15.exe`（仅 ~1.7 MB）。
3. **选目录打补丁**：双击补丁器 → 点「选择目录…」选中刚解压的目录 → 确认勾选「在桌面创建『dsh-pet 加强版』快捷方式」（默认已勾；如 DSH 跑在 NAS / 另一台机器，再顺手勾选生成局域网桥接启动脚本）→ 点 **「安装 / 更新加强补丁」**。
4. **启动桌宠**：直接双击桌面上自动创建的 **`dsh-pet 加强版`** 快捷方式即可（直接双击目录里的 `dsh-pet.exe` 同样生效；跨机桥接用桌面快捷方式或 `启动桌宠-允许局域网桥接.cmd`）。

![Windows 图形界面补丁器](docs/images/patcher-gui.png)

### 方式二：macOS / Linux 官方绿色包补丁（纯 Node ≥ 22 零依赖）

先按下方「方式三」完成一次本地构建（生成 `upstream/lib/` 与 `upstream/runtime/electron-helper/`），再把补丁打进官方绿色包（`.app` 或 Linux 目录）：

```bash
# 查看绿色包状态
node tools/patch-asar.mjs inspect /path/to/dsh-pet.app

# 打上加强补丁（自动备份 app.asar.orig，不改动任何原版素材）
node tools/patch-asar.mjs apply   /path/to/dsh-pet.app

# 需要时一键还原官方原版
node tools/patch-asar.mjs restore /path/to/dsh-pet.app
```

### 方式三：开发者源码打补丁（22 个标准 `.patch`）

不是 fork、不魔改上游仓库 —— 按序 `git apply` 到干净的 `dsh-pet@0.4.15` 源码上即可：

```bash
# 1. 取上游 0.4.15 源码（npm 包自带完整 TS 源码）
npm pack dsh-pet@0.4.15 && tar -xzf dsh-pet-0.4.15.tgz && cd package

# 2. 按序打 22 个补丁
for p in ../patches/00*.patch; do git apply "$p"; done

# 3. 两步构建（缺一不可！）
npm i && npx tsdown && npm run build:desktop-core

# 4. 起独立模式（跨机桥接额外加 DSH_PET_HOST=0.0.0.0）
DSH_HOME=<你的数据目录> node lib/standalone.js --port 18755
```

> ⚠️ **`npx tsdown` 和 `npm run build:desktop-core` 缺一不可**：
> `tsdown` 只构建 Node 侧 `lib/`；`build:desktop-core` 打包 Electron 渲染端直接加载的 `runtime/electron-helper/shared-core.js`。只跑前者会导致移动参数、对话超时与部分配置静默不生效。

---

## 搭配 DSH 桥插件使用（可选，接通你的 QQBot / DSH 会话）

1. 在跑着目标会话的 DSH 中打开 **插件管理 → 添加插件**，输入仓库地址安装：
   ```text
   https://github.com/qingtianes/dsh-pet-ext-bridge
   ```
   （命令行或 NAS 也可用 `dsh plugin --profile web add https://github.com/qingtianes/dsh-pet-ext-bridge`，安装后重启 DSH 并在插件配置里勾选要绑定的会话。）
2. 右键桌面桌宠 → **打开 AI 设置** → 切到 **配置** → **连接 DSH 桥插件**：
   - 同机选 **「这台电脑」** 直接点 **连接**；
   - 跨机（如 NAS）先用 `启动桌宠-允许局域网桥接.cmd` 启动桌宠，再选 **「另一台电脑 / 服务器」** 填地址并点 **连接**。

![桌宠设置页连接 DSH 桥插件卡片](docs/images/settings-bridge.png)

---

## 补丁清单（22 个，适配 `dsh-pet@0.4.15`）

| # | 补丁 | 内容 |
|---|---|---|
| 0002 | `bridge-chat` | 对话走桥（没配桥时行为不变；跳过本地记忆召回污染） |
| 0003 | `bridge-ui` | 「连接 DSH 桥插件」卡片 + 端口自动发现 + 自动修复 + 6 位配对码 + 局域网安全边界 |
| 0004 | `http-tts` | 11 家第三方 TTS（含阿里云百炼克隆音色 + `ws` 依赖），融合 0.4.14 多槽注册表 |
| 0005 | `voice-ui` | 语音/识别服务商接口（按家分槽保存、防跨家漏 Key、保存即热生效） |
| 0006 | `http-stt` | 3 家第三方 HTTP 语音识别（融合 0.4.14 多槽注册表） |
| 0007 | `bridge-stt-and-dialog-mode` | 借用所连 DSH 的识别（`bridge-dsh`）；对话方式（桥 / 自有模型） |
| 0008 | `settings-integration` | 设置页集成：服务商下拉、音量滑条、三段分组、保留 0.4.14 余额/环境/长期记忆卡 |
| 0009 | `ready-beacon` | 渲染端就绪报到 + 启动即自愈连桥 + 多槽语音/识别路由接线 |
| 0010 | `renderer-chat-timeout` | 渲染端 `/chat` 超时放宽至 185s |
| 0012 | `poke` | 三连戳 + `/poke` 代理 + 异步跨机 `/cursor` 与 `/screenshot` |
| 0013 | `move-anim-timeline` | 移动改由动画时间轴驱动 + 右键对话发送即收窗 |
| 0014 | `shot-cache-storage` | 截图缓存在「卸载与存储」页可见 |
| 0015 | `screenshot-scope` | 新增 `screenshotScope` 与 `alwaysShowChatBox` 全局配置项 |
| 0016 | `persistent-chat-box` | 桌面常驻聊天框独立窗口（支持多屏截图、发图、语音输入与点 × 关闭） |
| 0017 | `bubble-long-text-wrap` | 长回复/长链接折行 + 按可用高度限行（`--pet-bub-lines`） |
| 0018 | `build-desktop-core-script` | 补齐上游 tarball 缺失的 `scripts/build-desktop-core.mjs` |
| 0019 | `missed-runtime-fixes` | 补回 `constants.js`（错误日志上限 50）+ `main/displays.js`（换屏挪回屏内） |
| 0020 | `missing-build-configs` | 补齐上游 tarball 漏发的 `tsdown.config.mjs`（含 `app` 入口内联 `ws`）+ `tsconfig.json` |
| 0021 | `shared-core-bundle` | 把 `runtime/electron-helper/shared-core.js` 打包产物纳入补丁 |
| 0022 | `tray-reset-position` | 系统托盘驻留图标新增「回到初始位置」入口，防桌宠走丢找不到 |
| 0023 | `app-mode-support` | 独立应用模式（官方绿色包 `dsh-pet.exe`）挂载全部加强路由、首选端口 `18755`、`DSH_PET_HOST` 跨机监听与运行状态文件 |
| 0024 | `position-picker-multimonitor-bounds` | 修复 Windows 多屏下「指定位置」选点窗被钳制到主屏尺寸导致坐标偏移 |

> `0001`（独立模式对话面板缺 `t`）已由上游 `0.4.14` 原生修复并移除；`0011` 已合并进 `0013`。
> 补丁只改代码与配置脚本，**不触碰、不分发任何 `assets/` 动画素材与 `assets/config.jsonc`**。

## 自检与构建补丁器

- **补丁整树自检**：`node tools/gen-patches.mjs` 会把全部 22 个补丁打到干净的 `0.4.15` 基线上并逐文件比对（`src/`、`runtime/`、`scripts/` 与顶层配置 0 差异）。
- **本地打包 Windows 补丁器 EXE**：`pwsh -File tools/patcher/build-patcher.ps1 -Version 0.4.15`（输出至 `dist/`，不入 Git，支持 GitHub Actions 自动发版）。

## 致谢与许可

- 本项目基于 **[PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet)** 进行非侵入式二次开发，遵循其仓库许可（代码部分遵循上游许可协议，原版动画素材仅由官方绿色包提供，本仓库及 Release 补丁器均不包含任何原版素材文件）。
- 详细改动记录见 [`docs/PATCH-NOTES.md`](docs/PATCH-NOTES.md)。
