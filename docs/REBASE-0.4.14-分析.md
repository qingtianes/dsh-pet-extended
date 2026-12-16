# 上游迁移分析：dsh-pet 0.4.7 → 0.4.14（只读评估）

> 日期：2026-12-16  
> 性质：接手摸底只读分析。未修改 `upstream/`、`patches/`、`VERSION.txt` 及 `E:\DHS\dsh-pet-bridge`，未重启桌宠。  
> 数据来源：实测执行 `pwsh -File tools\check-upstream-rebase.ps1 -NewVersion 0.4.14 -Keep`，逐一比对纯净 `0.4.7`、纯净 `0.4.14` 与三方合并树。

---

## 一、项目核心机制复述

1. **补丁结构**  
   本仓库不是 fork，而是面向纯净 `dsh-pet@0.4.7` 的 20 个有序补丁（`patches/0001`–`0021`，不含 `0011`，其内容已并入 `0013`），不改动 `assets/config.jsonc`。日常在 `upstream/`（不入库）开发，改完执行 `node tools/gen-patches.mjs` 对比纯净 0.4.7 生成标准 `git diff` 补丁并做整树逐字节自检；**同一个文件只能归属一个补丁**，否则 `git apply` 必然冲突。
2. **两步构建**  
   修改源码后必须跑两步构建，缺一不可：
   - `npx tsdown`：构建 `lib/`（含 Node 宿主、独立模式、应用模式、网页端客户端、对话面板共 5 个入口）；
   - `npm run build:desktop-core`（即 `node scripts/build-desktop-core.mjs`）：将 `src/shared/index.ts` 打包成经典脚本 `runtime/electron-helper/shared-core.js`（挂载全局 `window.PetShared`），供 Electron 桌面窗口在 `file://` 下直接加载。  
   只跑前者会让桌面端停留在旧 `shared-core.js`，导致 `pet_move` 相对位移被旧 `readPosition` 静默丢弃、`noMove`/`loop` 失效、`/chat` 仍按 60 秒误报超时。
3. **三层结构**  
   - **网页版（React）**：`src/client/**`，仅浏览器和 DSH 插件设置页使用，**桌面桌宠窗口不加载它**；
   - **桌面渲染层（手写 classic JS）**：`runtime/electron-helper/sprite/**`、`events.js`、`index.html`、`chat-box.*` 等，才是桌面窗口真正执行的代码；
   - **宿主与独立服务层（Node/TS）**：`src/host/**` 与 `src/standalone/**`，负责 HTTP 路由、配置读写、AI/语音调用和向 `/state` 写状态叶子。
4. **`/position` 的像素换算**  
   `/position` 采用多屏外接矩形（hull）**分轴归一化**坐标。本机 `HULL_W = 6840`、`HULL_H = 1920`，X 轴与 Y 轴分母相差 3.56 倍。计算移动步长必须**先定屏幕像素距离 `R`，再按轴各自换算**（`dx = R / 6840`，`dy = R / 1920`），绝不能将同一比例加到两轴。`toward` 走 `noMove: true` 原地踏步，不通过 `/position` 锁死坐标；8 方向正方形验收固定主屏中心 `(0.187, 0.55)` 起步，按实际像素误差判定。

---

## 二、实测迁移检查总览

`tools/check-upstream-rebase.ps1 -NewVersion 0.4.14 -Keep` 实测结果（耗时 2 分 6 秒）：

| 检查方式 | 结果 | 说明 |
|---|---|---|
| 对照组（纯净 0.4.7） | **20 / 20 干净** | 验证工具与现有补丁集完全自洽 |
| 直接打到纯净 0.4.14（`--reject`） | **6 / 20 干净**，被拒 **56 hunk** | 干净：0005、0006、0007、0014、0018、0020 |
| 三方合并到 0.4.14（`--3way`） | **8 / 20 干净**，剩余 **30 冲突块 / 19 文件** | 多干净 2 个（0003、0019）；去掉构建产物 `shared-core.js`（2 块）后需手工解决 **28 块 / 18 文件** |

**上游 0.4.7 → 0.4.14 变动规模**：585 个文件变动，`+53,504 / -6,970` 行。新增主要特性包括：多槽语音与识别注册表（内置 Edge、DSH、DeepSeek TTS/ASR）、环境与天气气泡、笔记面板、长期记忆（PowerContext）与对话 `withMemoryLock` 拆分、飞行倾斜与撞击动画、说话气泡点击戳破、一级右键菜单自定义、X11/macOS 异缩放屏抖动修复、前台聚焦提醒/悬浮名字/自动化静默开关等。

> ⚠️ **关键提醒**：`git apply --3way` 显示「干净」**不等于**「可直接运行」。逐行核查 0.4.14 源码后发现：**0005、0006、0007** 因全是新增文件而合并干净，但 0.4.14 对 `VoiceProvider`/`SpeechProvider` 做了破坏性重构，它们在编译期和运行期均会直接失败；**0003** 合并干净，但其修改的设置页结构已随 0.4.14 改版，也需联动改写。

---

## 三、20 个补丁逐一判定（含 0.4.14 文件与行号证据）

### 汇总统计

| 判定 | 数量 | 补丁编号 |
|---|---|---|
| **上游已修可删** | **1** | 0001 |
| **原样还需要** | **4** | 0014、0018、0019、0020 |
| **需要改写** | **15** | 0002、0003、0004、0005、0006、0007、0008、0009、0010、0012、0013、0015、0016、0017、0021（重新构建生成） |

### 逐条详情

#### 0001 `chat-panel-missing-t` — **上游已修可删**
- **三方合并**：冲突 3 块（`src/standalone/settings-page/chat-mount.ts`）。
- **0.4.14 证据**：`src/standalone/settings-page/chat-mount.ts:13,16,27-33` 已导入 `zh` 与新增的 `./translate.ts`，构造 `const runtime: ChatPanelRuntime = { h: jsx as ChatPanelRuntime['h'], useState, useEffect, useRef, t: createTranslator(zh) }`，且去掉了原来绕过类型检查的 `as unknown as ChatPanelRuntime`。
- **结论**：直接删除 0001。（唯一细微差异是 0.4.14 固定使用中文 `zh` 字典，不再按 `navigator.language` 切多语，对独立模式中文设置页无影响。）

#### 0002 `bridge-chat` — **需要改写**
- **三方合并**：冲突 2 块（`src/host/plugin/chat-memory.ts`）；`src/host/routes/chat.ts` 干净。
- **0.4.14 证据**：
  - `src/host/plugin/chat-memory.ts:10` 新增从 `../chat.ts:42` 导入 `CHAT_TIMEOUT_MS`（值为 `60_000`），与我们 `bridge-client.ts` 导出的同名 `CHAT_TIMEOUT_MS`（`185_000`）冲突，必须改名（如 `BRIDGE_CHAT_TIMEOUT_MS`）。
  - `src/host/plugin/chat-memory.ts:342-419,430-453,456-525` 重构了 `chatWithPet`：拆出 `readContext`、`writeTurn`、`generateReply`，把网络生成移出 `withMemoryLock` 并接入第三方 `ChatMemoryProvider`。
  - `src/host/routes/chat.ts:126,133,143-151` 仍拒绝无 `attachments` 服务的图片上传（`admitImage` L150 返回「当前模式不支持图片」），只是 L126 改用常量 `CHAT_MESSAGE_LIMIT`。
- **改写要点**：在 `chatWithPet`（L456）增加 `rawImage` 参数，在 L515 调用 `generateReply` 处按 `readDialogMode`/`readBridgeConfig` 分流到 `chatViaBridge`（顺带继承 0.4.14 锁外网络请求的改进，不再长占 `memory.json` 锁）；`routes/chat.ts` 保持透传 `admitted.raw`。

#### 0003 `bridge-ui` — **需要改写**
- **三方合并**：表面干净（0 冲突），但设置页已改版，不能直接当原样用。
- **0.4.14 证据**：
  - 后端 3 个已有文件一字未改：`src/standalone/request-security.ts:30-35,88`（仍放行 `/state` `/pose` `/cursor` 且仅限回环 Host）、`src/standalone/server/listener.ts:118,191`（仍硬编码 `127.0.0.1`）、`src/standalone/server/respond.ts:57`（500 日志仍省略错误详情）。这 3 个文件 + `request-security.test.ts` + 新增的 `bridge-handler.ts`/`bridge-repair.ts`/`find-bridge.ts` 基本可沿用。
  - 前端设置页改版：`src/standalone/settings-page/chrome.ts:32-46` 新增了「服务商」下拉（`service-host`）与「DeepSeek 语音密钥」（`deepseekApiKey`）字段，去掉了余额服务商下拉；`src/standalone/settings-page/script/ai.ts:94-113,269-299` 改为按服务商分栏保存（`wireSave` 仍在 L269-299，仍直接读写 `save.disabled`，若继续隐藏底部第二个保存按钮需保留判空）；`src/standalone/settings-page.ts:10-12,42-62` 改为向 `coreScript` 注入限定音色 id 与 `defaultVoice`/`powerContextProviderId`。
- **改写要点**：调整 `settings-page.ts` 和 `chrome.ts` 的插入点与新表单字段共存；`listener.ts` 里挂载的 `/standalone-ai/voice`、`/standalone-ai/speech` 需与 0005–0008 的语音改造方案对齐。

#### 0004 `http-tts` — **需要改写**
- **三方合并**：冲突 1 块（`src/host/plugin/setup.ts`）；`package.json` 干净。
- **0.4.14 证据**：
  - `package.json:106-113` 仍只有 6 个依赖，**没有 `ws`**（百炼 WebSocket 克隆音色必需）。
  - `src/host/voice/builtin-edge.ts:25-33`、`src/host/voice/builtin-deepseek-tts.ts:16-51` 显示上游仅内置 Edge 和 DeepSeek 两家 TTS，**没有阿里云百炼克隆音色**，也没有 OpenAI/MiMo/MiniMax/火山/FishAudio/ElevenLabs/Azure/Gemini/GPT-SoVITS。
  - **破坏性契约变更**：`src/host/voice/types.ts:20-53,85,131-177`、`src/host/voice/registry.ts:27-50`、`src/host/voice/speak.ts:194-200` 改为多槽注册表：`VoiceProvider.id` 强校验 `/^[a-z0-9][a-z0-9-]*$/`（现有 `http:dashscope_tts` 含冒号/下划线会直接抛 `TypeError`）、必须提供非空 `voices[]`、`synthesize` 参数变为 `{ text, voice, rate: number, signal }`、`speak.ts` 必须通过 `providerId/voiceId` 解析而不再由第三方自动顶替内置。
  - `src/host/plugin/setup.ts:14-15,213-228` 将 `listVoiceProviders`/`listSpeechProviders` 改名为 `listCatalog`/`listSpeechCatalog`。
- **改写要点**：`http-tts-impl.ts`（含百炼 WS 实现）和 `package.json` 加 `ws` 保留；`http-tts.ts` 必须按 0.4.14 `VoiceProvider` 契约重写，并决定如何接入多槽注册表（详见第五节）。

#### 0005 `voice-ui` — **需要改写**
- **三方合并**：干净（3 个纯新增文件：`provider-settings.ts`、`voice-handler.ts`、`speech-handler.ts`）。
- **0.4.14 证据**：0.4.14 新增 `GET /voice/voices`（`src/host/routes/voice.ts:16-19`）与 `GET /voice/hear-providers`（`src/host/routes/voice.ts:35-38`），以及配置项 `main.voiceName`（限定 id `provider/voice`）和 `main.speechProvider`（`assets/config.jsonc:61,64`，校验在 `src/host/config/validate.ts:237-255`）。
- **改写要点**：保存 11 家 TTS / 3 家 STT 的 API Key 与服务商专属字段仍需后端接口与掩码落盘（上游只给 DeepSeek 单设了 `deepseekApiKey`），但 `VOICE_PROVIDERS` / `SPEECH_PROVIDERS` 的 ID 规范及与 `main.voiceName`/`main.speechProvider` 的联动需适配 0.4.14 多槽模型（详见第五节）。

#### 0006 `http-stt` — **需要改写**
- **三方合并**：表面干净（2 个纯新增文件：`http-stt-impl.ts`、`http-stt.ts`），但**直接合入会在编译和运行时双双报错**。
- **0.4.14 证据**：
  - 上游新增 `src/host/voice/builtin-deepseek-asr.ts:11-50`（DeepSeek 官方 ASR），但仍无 Whisper / Xinference / MiMo 三家。
  - `src/host/voice/speech-types.ts:8-32,51,64-82`、`src/host/voice/speech-registry.ts:20-36`、`src/host/voice/hear.ts:119-141` 破坏性重构：`SpeechProvider.id` 必须小写 kebab-case（`http:whisper` 非法直接抛错）；`transcribe` 签名改为 `transcribe({ audio, signal })`（取消 `language` 参数，`signal` 移入 `input`）；注册后不会自动接管，需在 `speechProvider` 中选中。
- **改写要点**：`http-stt-impl.ts` 可复用；`http-stt.ts` 必须按新 `SpeechProvider` 契约改写（合法 kebab-case id + 新 `transcribe` 签名）。

#### 0007 `bridge-stt-and-dialog-mode` — **需要改写**
- **三方合并**：表面干净（2 个纯新增文件：`dialog-mode.ts`、`bridge-stt.ts`），但 `bridge-stt.ts` **编译和运行时均会报错**。
- **0.4.14 证据**：
  - `src/host/dialog-mode.ts` 无上游耦合，可原样保留。
  - 上游 `src/host/voice/builtin-dsh.ts:39-64` 只调用**同进程 DSH 插件宿主**的 `ctx.get('speechToText')`，独立模式下必抛 `SpeechUnavailableError('host has no speech-to-text service')`，**无法替代**我们的跨进程/跨机桥接 STT。
  - `src/host/voice/speech-types.ts:16-40,51,68` 要求 `id` 为 kebab-case（`bridge:dsh` 含冒号非法，需改为如 `bridge-dsh`）、新 `transcribe({ audio, signal })` 签名，且桥未连或远端无识别能力时应抛 `SpeechUnavailableError` 以便 `hear.ts:102,143` 准确返回 `unsupported`。
- **改写要点**：将 `bridge-stt.ts` 改写为 0.4.14 标准 `SpeechProvider`（建议每次调用现读 `bridge.json`，与 `builtin-deepseek-asr.ts:31` 一样惰性读取，连/断桥立刻生效无需重启）。

#### 0008 `settings-integration` — **需要改写**
- **三方合并**：冲突 3 块（`boot.ts` 2 块、`globals.ts` 1 块）；`widgets.ts`、`style.ts`、`provider-tables.ts` 干净。
- **0.4.14 证据**：
  - `src/standalone/settings-page/script/boot.ts:72-108,138-155` 已删除 `mountBalanceSelect()`（改由 `balanceCard` 从 `/balance/providers` 动态渲染），新增 `loadVoiceCatalog()` 在 `loadPets()` 之前拉取 4 个目录。0008 冲突区里的 `mountBalanceSelect()` 若误留会直接抛 `ReferenceError`。
  - `src/standalone/settings-page/script/globals.ts:12-34,80-96,234-239` 大改：新增 `balanceCard`/`memoryCard`/`environmentCard`，`globalFlagsCard` 新增 3 个开关，`voiceCard` 改为基于 `state.voiceOptions`（分组下拉）和 `state.speechProviders` 动态渲染；`voiceVolume` 仍是数字框（未做滑条），`advancedCard` 仍无警示行。
  - `src/standalone/settings-page/script/widgets.ts:72-87` 与 `style.ts:176` 几乎无变化。
- **改写要点**：保留 `widgets.ts`（音量滑条 + 单选行）和 `style.ts`（信号灯与分组线）；按 0.4.14 新的卡片序列和 `loadVoiceCatalog().then(loadPets)` 启动链重写 `boot.ts` 和 `globals.ts` 的 `globalFlagsCard`/`voiceCard`。

#### 0009 `ready-beacon` — **需要改写**（改动小）
- **三方合并**：冲突 2 块（均在 `src/host/index.ts`）；`bridge-ready.ts`、`routes/state.ts`、`routes/types.ts` 干净。
- **0.4.14 证据**：
  - `src/host/routes/state.ts:67`（`if (rest === 'state')`）和 `src/host/routes/types.ts:74-85`（`PetRouteDeps`）与 0.4.7 兼容，挂 `onSurfaceAlive` 无冲突。
  - `src/host/index.ts:34-40,140-153,189-229` 重写了内置余额/语音/记忆的注册和 `deps` 装配，且原 0009 在 `index.ts` 中捎带了 `createHearService({ viaBridge })` 接线。
- **改写要点**：在 `index.ts` 保留上游全部新装配，只接入 `onSurfaceAlive`、启动自愈 `ensureBridgeConnected()`，并把桥接 STT 改为按 0.4.14 注册表方式注册（见第五节）。

#### 0010 `renderer-chat-timeout` — **需要改写**（改动极小）
- **三方合并**：冲突 1 块（`runtime/electron-helper/main/bridge.js`）；`src/shared/chat/send.ts` 干净。
- **0.4.14 证据**：
  - `src/shared/chat/send.ts:19,36` 仍然是 `const SEND_TIMEOUT_MS = 60_000`，未放宽；
  - `runtime/electron-helper/main/bridge.js:52-53` 仍然是 `45000` ms 兜底；冲突仅因 0.4.14 在文件顶部（`bridge.js:11-24`）新增了 `QUIT_FLUSH_DELAY_MS` 和 `tokenMatches`。
- **改写要点**：在 `bridge.js` 顶部保留上游新代码后再声明 `CHAT_TIMEOUT_MS = 185000`，其余原样保留。

#### 0012 `poke` — **需要改写**（改动极小）
- **三方合并**：冲突 1 块（`src/host/routes/index.ts`）；`poke.ts`、`local-resources.ts`、`runtime/electron-helper/sprite/input.js` 干净。
- **0.4.14 证据**：
  - `src/host/routes/index.ts:23-26,39,48-49` 上游新增了 `environment`/`focus-browser`/`memory`/`notes`/`reveal`/`visibility` 路由，导致 import 列表相邻行冲突。
  - `runtime/electron-helper/sprite/input.js:381-425` 仍无三连戳，0.4.14 仅在 `onClick` L386-392 改了 Ctrl+点击唤起逻辑、加了笔记快捷键与戳破气泡判定，与 `notifyPoke()` 无交集。
  - 上游仍无 `/poke`、`/cursor`、`/screenshot` 路由。
- **改写要点**：按字母序把 `handleLocalResourcesRoutes`、`handlePokeRoutes` 合并进 `src/host/routes/index.ts` 即可。

#### 0013 `move-anim-timeline` — **需要改写**（核心动作与校准参数零冲突，3 个非移动文件有冲突）
- **三方合并**：冲突 4 块 / 3 文件（`events.js` 1 块、`sprite/menu.js` 1 块、`src/shared/chat/dialog.ts` 2 块）；其余 10 个文件全部干净。
- **0.4.14 证据**：
  - 移动时间轴核心文件与 0.4.7 保持一致：`runtime/electron-helper/sprite/motion.js:11-40`（`startMoveDrive` 仍只插值 X、兜底 `10.09`）、`:220-285`（`moveToCenter` 未变）、`playback.js:263,445`、`init.js:117`、`src/host/motion-cue.ts:26,71,110`、`src/host/anim.ts:28,125`、`src/host/routes/motion.ts:39,87`、`src/shared/state.ts:328,395`、`src/shared/menu/tree.ts:127-134`、`src/client/chat/actions.ts:67-83`、`runtime/electron-helper/main/ipc.js:134,208`（`pet:capture-screen` 仍只截单屏）。
  - 3 个冲突文件均与移动参数无关，详见第四节。

#### 0014 `shot-cache-storage` — **原样还需要**
- **三方合并**：直接打上与三方合并均干净（0 冲突）。
- **0.4.14 证据**：`src/host/storage-paths.ts:21,81-91` 仍只有 5 个存储项（无 `shotCache`）；`src/client/settings/locales/zh.ts:159,319` 与 `en.ts:166,346` 仍无 `storage.shotCache` 与 `chatBoxToggle`。
- **结论**：原样适用。

#### 0015 `screenshot-scope` — **需要改写**（改动极小）
- **三方合并**：冲突 1 块（`src/host/config/validate.ts`）；其余 5 个文件（`types.ts`、`constants.ts`、`merge.ts`、`save.ts`、`pets.ts`）均干净。
- **0.4.14 证据**：`src/shared/types.ts:111-118`、`src/host/config/constants.ts:51-73`、`merge.ts:33`、`save.ts:210,245`、`src/standalone/settings-page/script/pets.ts:44-88,151-184` 仍均无 `screenshotScope` 和 `alwaysShowChatBox`；唯一冲突在 `src/host/config/validate.ts:211-218`（上游在相邻行新增了 `case 'notePanelScale'`）。
- **改写要点**：在 `validate.ts` 并列保留 `notePanelScale` 与 `screenshotScope`/`alwaysShowChatBox`。

#### 0016 `persistent-chat-box` — **需要改写**（冲突最集中）
- **三方合并**：冲突 7 块 / 5 文件（`main.js` 1、`main/windows.js` 1、`client/settings/config/read.ts` 2、`client/settings/global-card.ts` 1、`host/voice/hear.ts` 2）；其余新增文件、`preload.js`、`http.ts`、6 个 locale 文件干净。
- **0.4.14 证据**：
  - 0.4.14 仍无独立常驻对话框窗口，无 `will-navigate` 拦截，无 `session` 媒体权限钩子，`runtime/electron-helper/preload.js:63` 的 `captureScreen()` 仍不透传 `opts`。
  - 冲突 1：`runtime/electron-helper/main.js:26-43` 上游新增解构 `systemPreferences`（macOS 异缩放修正），需合并加入 `session`。
  - 冲突 2：`runtime/electron-helper/main/windows.js:9-13` 上游新增导入 `leavesBody`/`computeLinuxInputRects` 和 `x11-taskbar.js`，需合并保留。另需注意 `main.js:283` 新增 `__dshPetRebuildUi` 与 `displays.js:32` 缩放自查重建窗口时，`chatBoxWindow` 的行为衔接。
  - 冲突 3 & 4：`src/client/settings/config/read.ts:22-26,117-120` 与 `src/client/settings/global-card.ts:13-22,40-48` 上游新增了 `notifyWhenFocused`/`nameTooltipEnabled`/`automationSilent` 三个开关，并列保留 `alwaysShowChatBox` 即可。
  - 冲突 5（**核心架构变化**）：`src/host/voice/hear.ts:9,119-151` 彻底移除 `speechToText` 入参与单槽 `activeSpeechProvider()`，改为多槽 `resolveSpeechProvider(providerId)`；且 `parseHearInput`（L47-67）仅读取 `audio` 和 `provider`（自动忽略多余的 `language`）。建议将“语音识别走桥”收敛进多槽 `SpeechProvider` 注册，不再往 `hear.ts` 硬塞 `viaBridge` 分支（详见第五节）。

#### 0017 `bubble-long-text-wrap` — **需要改写（上游已修一半，大幅瘦身）**
- **三方合并**：冲突 3 块（全部在 `runtime/electron-helper/sprite/bubble.js`）；`index.html`、`sprite.js` 干净。
- **0.4.14 证据**：
  - **已由上游修复（长链接 flex 撑破白底）**：`runtime/electron-helper/sprite/bubble.js:145-155,266-270` 在 0.4.14 已删除 `work` 槽、`whisper` 槽和余额纯文本行上的 `.pet-bub-row`（直接用默认块级 `<div>` / `.pet-bub-sub`）。这 3 处冲突正是因为上游与我们修了同一个根因。
  - **上游尚未处理（长回复行数钳制）**：`runtime/electron-helper/index.html:174-185` 与 `runtime/electron-helper/sprite.js:72-105` 仍无 `--pet-bub-lines` / `-webkit-line-clamp`（虽然 `sprite.js:87` 新增 `notePanelTopMarginPx` 使上边距略大，但桥接 `BUBBLE_MAX = 240` 长回复仍可能顶破窗口上沿被裁切）。
- **改写要点**：放弃 `bubble.js` 余额行的 `.pet-bub-line` 冲突改动，仅保留 `sprite.js` 注入 `--pet-bub-lines`/`--pet-bub-lines-img`（直接复用 0.4.14 算好的 `this.margin.t`）以及 `index.html` 对 `.pet-bubble.is-whisper` 正文行的 line-clamp 样式。

#### 0018 `build-desktop-core-script` — **原样还需要**
- **三方合并**：直接打上与三方合并均干净。
- **0.4.14 证据**：`package.json:78` 仍声明 `"build:desktop-core": "node scripts/build-desktop-core.mjs"`，但 0.4.14 tarball 的 `scripts/` 下仍仅有 `ensure-electron.mjs`；`runtime/electron-helper/shared-core.js:1-4` 文件头声明与脚本完全一致。
- **结论**：原样适用。

#### 0019 `missed-runtime-fixes` — **原样还需要**
- **三方合并**：干净（普通模式仅 `displays.js` 拒 1 hunk，三方合并无冲突）。
- **0.4.14 证据**：
  - `runtime/electron-helper/constants.js:214` 仍为无上限 `window.__dshPetDebug.errors.push(...)`，仍需保留 50 条截断。
  - `runtime/electron-helper/main/displays.js:57-65` 的 `pushDisplays` 仍只遍历宠物 `windows`，不管常驻对话框，仍需夹回可视区并摘任务栏。
- **迁移注意点**：0.4.14 在 `displays.js:32-55` 新增 `verifyPrimaryScale()`，检测到主屏缩放变化时会 `petWindows.closeAll(); petWindows.create();`。由于 `chatBoxWindow` 不在 `windows` 表内，缩放变更后若希望常驻框同步新 zoom，可后续酌情补充，但不阻塞本补丁原样迁移。

#### 0020 `missing-build-configs` — **原样还需要（搬迁后需实测构建一次）**
- **三方合并**：直接打上与三方合并均干净。
- **0.4.14 证据**：0.4.14 tarball 顶层仍缺少 `tsdown.config.mjs` 与 `tsconfig.json`；`package.json:77` 仍用 `tsdown`；`lib/` 下 5 个主入口（`client.js`、`index.js`、`standalone.js`、`app.js`、`chat-panel.js`）、`src/standalone/shims/` 的 3 个替身、以及 `dependencies` 6 个包均与 0.4.7 一致。0.4.14 `src/` 新增的 `@deepseek-ai/dsh-attachment` 已覆盖在既有 external 正则 `/^@deepseek-ai\//` 内。
- **结论**：基本可原样适用，搬迁后必须实际执行 `npx tsdown` 验证产物无缺失依赖。

#### 0021 `shared-core-bundle` — **需要改写（重新构建生成，勿手工解冲突）**
- **三方合并**：冲突 2 块（`runtime/electron-helper/shared-core.js`）。
- **0.4.14 证据**：0.4.14 的 `runtime/electron-helper/shared-core.js` 已增至 7,867 行（纳入了环境/天气、笔记、飞行倾斜、对话布局等新共享模块）。
- **结论**：绝不手工解冲突。在 0.4.14 上完成 `src/shared/`（0010、0013、0015）源码改写后，运行 `npm run build:desktop-core` 全新产出该文件并由 `gen-patches.mjs` 收录即可。

---

## 四、专题一：0013 主人肉眼校准动作参数在 0.4.14 的落点与冲突

> **铁律重申**：HANDBOOK 第 12 节的所有起势、位移窗口、收势、速度数值均为主人肉眼逐轮校准定稿，搬迁时**必须一字不改原样带过去**，禁止任何帧差法、公式推演或“顺手优化”。

### 1. 校准参数在 0.4.14 上的精确落点（全部零冲突）

| 参数 / 机制 | 校准定稿值（HANDBOOK 第 12 节 & 0013 实测代码） | 0.4.14 落点文件与行号 | 0.4.14 冲突情况 |
|---|---|---|---|
| **走 · 水平 / 斜向**（`开心小跑`） | 起势 `1.0s` / 位移窗口 `6.3s` / 收势 `2.74s`（合计 `10.04s`） | `runtime/electron-helper/sprite/motion.js:10`（顶层常量 `CROSS_POOL_WINDOW`、`CROSS_POOL_TIMING`）+ `:11-40`（`startMoveDrive`）+ 新增 `moveByAnimation` | **0 冲突**（0.4.14 未动 `startMoveDrive` 与 `moveToCenter`，只改了拖拽/抛掷/撞击/倾斜 L64-203, L309-328） |
| **走 · 上 / 下**（`原地漂浮踏步`） | 起势 `0.8s` / 速度 `VERT_SPEED = 45px·s⁻¹` / 收势 `0`（到位即切待机） | 同上 `sprite/motion.js`（`moveByAnimation` 内 `vertical` 分支 + `startMoveDrive` 的 `pinAfterTail`） | **0 冲突** |
| **跑 · 水平 / 斜向**（`螃蟹走路`） | 起势 `1.5s` / 收势 `2.7s`（位移窗口 `5.84s`，覆盖配置里原 `lead 2 / tail 2`） | 同上 `sprite/motion.js`（`CROSS_POOL_TIMING['螃蟹走路']`） | **0 冲突** |
| **跑 · 上 / 下**（`开心小跑`） | 起势 `1.3s` / 位移窗口 `5.74s` / 收势 `3.0s`（合计 `10.04s`） | 同上 `sprite/motion.js`（`moveByAnimation` 内 `vertical` 的 `/开心小跑\|急躁跑\|奔跑/` 分支） | **0 冲突** |
| **loop 循环导航**（`pet_go` / `pet_hug`） | 跑速 `240px·s⁻¹` / 走速 `110px·s⁻¹`；小跑起势 `1.2s`，其余 `0`；`tailSec = 0` | 同上 `sprite/motion.js`（`moveByAnimation` 内 `loop` 分支） | **0 冲突** |
| **素材池基准** | `moves.actions`（含 `螃蟹走路`/`原地漂浮踏步`/`原地左转奔跑`）与 `baifan` 池（含 `开心小跑`/`侧身急躁跑`） | `assets/config.jsonc:393-398,486` | **0 变化**（上游未改动这两个池的动作名与默认参数） |
| **外部指令 15s 抑制漫游 & 显式移动钉待机** | `lastCommandAt` 15s 内把 `move`/`turn` 降为 `idle`；`explicit: Boolean(preferredName)` | `runtime/electron-helper/sprite/init.js:117`、`playback.js:263,445` | **0 冲突** |
| **四层链路透传（`anim`/`loop`/`dx`/`dy`/`noMove`）** | 宿主校验 → state 叶子 → `shared-core` 读取 → `events.js` 分发 → `sprite/menu.js` `noMove` 早退 | `src/host/motion-cue.ts:26,71,110`、`src/host/anim.ts:28,125`、`src/host/routes/motion.ts:39,87`、`src/shared/state.ts:328,395`、`events.js:402,416`、`sprite/menu.js:117-160` | **全部 0 冲突** |

### 2. 0013 仅有的 3 个冲突文件（全部与动作参数无关）

这 3 个文件之所以在 0013 里冲突，是因为当初受“一个文件只能进一个补丁”的约束，把**叶子容错**和**右键对话弹窗收窗修复**放进了 0013：

1. **`runtime/electron-helper/events.js:495-512`（1 块）**：0.4.14 在 `pollStateOnce` 增加了 `else if (change.path === 'sections.env') applyEnvLeaf(change.leaf);`，撞上 0013 外层包的一层 `try { ... } catch`。解决极简单：把 `applyEnvLeaf` 一并放进 `try` 内。
2. **`runtime/electron-helper/sprite/menu.js:353-354`（1 块）**：0.4.14 将 `showChatFromMenu` 里的 `clamp: this.visibleClampRect()` 升级为动态回调 `clamp: () => this.visibleClampRect()` 并新增 `onPlace: () => this.syncInputRegions()`，撞上 0013 在相邻行加的 `closeOnSend: true`。解决极简单：保留上游的 `clamp`/`onPlace` 并保留 `closeOnSend: true` 与 `onSendFailed`。
3. **`src/shared/chat/dialog.ts:83,172-189`（2 块）**：
   - 块 1（`bindSend` L83）：0.4.14 新增消息长度前端校验 `if (!text || !binding.validateLength()) return; binding.err.style.display = 'none';`。合并时保留该校验 + 0013 的「发送即收 / `closeOnSend`」。
   - 块 2（`place`/`refreshLayout` L172-189）：0.4.14 重写为动态布局与 `ResizeObserver`。0013 在此处的 `posX`/`posY` 是常驻窗拆成独立窗口（0016）后残留的**死代码**（Fable 5.2 审查 P2-15 已指出），搬迁时**直接弃用 0013 侧、完整采用 0.4.14 新实现**即可。

### 3. 搬迁时需原样留意的历史现状（不擅自修改）

- `sprite/motion.js` 竖直分支末尾有一行 `pm.cutAtEnd = false;` 紧跟在 `else { ... pm.cutAtEnd = true; }` 之后（现网 0.4.7 靠 `tailSec = 0` 触发 `pinAfterTail` → `playOnce(idle[0])` 完成切待机，这是大王实测验收通过的现网行为，搬迁时务必原样照搬，不要擅自删改）。
- `src/host/motion-cue.ts` 的 `decidePosition` 参数类型里 `dx?: unknown; dy?: unknown;` 重复声明了一次，TS 不报错但搬迁时可保持原样或仅做语法去重。

---

## 五、专题二：上游 0.4.14 新增内置语音与我们 0004–0008 / 0016 的关系

### 1. 架构对比：0.4.7 单槽覆盖 → 0.4.14 多槽目录

| 维度 | 0.4.7（我们的补丁基于此） | 0.4.14（上游新架构） | 对我们的影响 |
|---|---|---|---|
| **注册表模型** | 单槽覆盖：第三方注册后无条件接管全部 TTS / STT | 多槽 `Map<id, Provider>` 目录：内置与第三方平等共存（`registry.ts:18`、`speech-registry.ts:11`） | 我们的注册不再“自动接管”，必须在配置里选定或路由过去 |
| **ID 校验规则** | 宽松 | 强校验 `/^[a-z0-9][a-z0-9-]*$/`（`types.ts:85`、`speech-types.ts:51`） | 现有 `http:dashscope_tts`、`http:whisper`、`bridge:dsh` 含 `:` / `_`，**全会被直接 `throw TypeError`** |
| **TTS 契约** | `{ id, name, synthesize({ text, rate: string }) }` | 必填非空 `voices: VoiceInfo[]`，`synthesize({ text, voice, rate: number, signal })`，可选 `format`/`timeoutMs`（`types.ts:20-53`） | 0004 `http-tts.ts` 必须重写 |
| **STT 契约** | `transcribe({ audio, language? }, signal?)` | `transcribe({ audio, signal? })`，不可用抛 `SpeechUnavailableError`（`speech-types.ts:8-40`） | 0006 `http-stt.ts`、0007 `bridge-stt.ts` 必须重写 |
| **配置字段** | 仅 `voiceName`（裸名）；第三方服务商另存在 `voice.json` / `speech.json` | `main.voiceName` 为限定 id `providerId/voiceId`（如 `edge/zh-CN-XiaoyiNeural`）；新增 `main.speechProvider`（如 `dsh`/`deepseek`）；新增 `GET /voice/voices` & `/voice/hear-providers` | 旧配置里的裸 `voiceName` 会触发 `validate.ts:240` 回落默认；设置页 `voiceCard` 改为动态下拉 |

### 2. 上游 4 个内置实现 vs 我们补丁的能力边界

1. **`builtin-edge.ts`（`edge`）**：把原来硬编码的微软 Edge TTS 包装成多槽 `VoiceProvider`（4 个中文音色）。与我们 0004 的“未配置默认走 Edge”一致。
2. **`builtin-deepseek-tts.ts`（`deepseek`）**：新增 DeepSeek 官方 TTS（`/v1/tools/tts`，`stella` 海星 / `tide` 暗潮，复用 `DEEPSEEK_API_KEY` 或独立模式专设的 `deepseekApiKey`）。**但上游仍然没有阿里云百炼 `dashscope_tts`（大王唯一的克隆音色）以及其余 10 家 TTS** → **0004 的协议层实现与 `ws` 依赖依然刚需**。
3. **`builtin-dsh.ts`（`dsh`）**：把**当前进程 DSH 插件模式**下的 `ctx.get('speechToText')` 包装成 `SpeechProvider`。在**独立模式**（我们日常用的模式）下，宿主没有 `speechToText` 服务，`builtin-dsh.ts:45-47` 必然抛 `SpeechUnavailableError`！**它不能替代 0007 `bridge-stt.ts`（经 HTTP 桥调本机或 NAS 上另一 DSH 进程的识别）**。
4. **`builtin-deepseek-asr.ts`（`deepseek`）**：新增 DeepSeek 官方 ASR（`/v1/tools/asr`，复用 `DEEPSEEK_API_KEY`）。对有 DeepSeek Key 的用户是额外福利，但不能替代零配置的桥接 DSH 本地识别（0007），也不能替代 Whisper / Xinference / MiMo（0006）。

### 3. 若搬到 0.4.14，推荐怎么处理语音（融合方案 vs 最小改写）

- **推荐方案（顺应 0.4.14 多槽注册表融合）**：
  1. **STT（0006 + 0007 + 0016 `hear.ts`）**：把我们的桥接识别注册为一个标准多槽 `SpeechProvider`（如 `id: 'bridge-dsh'`、`name: '所连 DSH 的识别（经桥）'`），内部惰性读 `bridge.json`（连/断桥实时生效，无需重启；未连桥时抛 `SpeechUnavailableError`）；把 0006 配置的云端 STT 注册为合法 kebab-case id（如 `custom-whisper` / `custom-mimo`）。在 `src/host/index.ts` 的 `configuredProvider` 里，若用户未在配置中显式指定或仍为 `dsh` 且已连桥，可默认指向 `bridge-dsh`。这样**彻底消除 0016 对 `hear.ts` 的侵入修改**，并天然兼容上游的 `deepseek` ASR 与设置页 `/voice/hear-providers` 下拉！
  2. **TTS（0004 + 0005 + 0008）**：保留 `voice.json` 存 11 家第三方 TTS（含百炼克隆音色）的密钥与参数，将当前配置的第三方实现以合法 kebab-case id（如 `custom-dashscope` / `custom-openai`，声明单一音色 `default`）注册进 `registry.ts`，并在 `index.ts` 的 `configuredVoice`（或设置页切换保存 `voiceName`）使其生效；未配或选「内置」时，用户照常在音色下拉里自由切换上游的 **Edge 4 音色 + DeepSeek 2 音色**。
  3. **配置兼容**：老用户 `test-home/dsh-pet/main-config.jsonc` 中若保留着旧格式裸 `voiceName`（无 `/`），0.4.14 启动时会自动回落到 `edge/zh-CN-XiaoyiNeural` 并告警一次；如用户已配 `voice.json`（如百炼），上述逻辑接管后不受影响。

---

## 六、两种路线对比：留在 0.4.7 vs 搬到 0.4.14

### 选项 A：留在 dsh-pet 0.4.7（继续维护现有补丁集）

| 维度 | 评估 |
|---|---|
| **工作量** | **0 天迁移成本**。现有 20 个补丁与 `upstream/`、`test-home/`、桥插件已全部磨合完毕，Fable 5.2 审查的 P0/P1/P2 也已清完，可直接投入现有小项（如优化 13 秒端口扫描、验证远程/内网/公网断线重连）或新功能开发。 |
| **收益** | 零回归风险；大王肉眼校准的动作、百炼克隆音色、常驻框、三连戳、多屏截图、发图、桥自愈全部保持已实测可用状态，日常使用完全不断档。 |
| **风险 / 代价** | 拿不到 0.4.7 → 0.4.14 的上游新功能（天气气泡、笔记面板、PowerContext 长期记忆、飞行倾斜/撞击动画、戳破气泡、X11/macOS 异缩放修复、DeepSeek 官方 TTS/ASR、对话锁拆分等）；如果未来等上游更新到 0.5.x 再追，差距会更大、搬迁成本更高。 |
| **回退方式** | 无需回退（本就是当前稳定基线）。 |

### 选项 B：搬到 dsh-pet 0.4.14（重写/适配 15 个补丁）

| 维度 | 评估 |
|---|---|
| **工作量** | **中等偏大（约 1–2 个专注开发日 + 全链路实机验收）**：<br>1. 删 0001；<br>2. 机械解决 ~10 个小冲突补丁（0002、0009、0010、0012、0013 非移动部分、0015、0016 窗口与设置项、0017 瘦身）；<br>3. **核心重头戏**：按 0.4.14 多槽注册表与新版设置页改写语音/识别体系（0003 前端部分、0004、0005、0006、0007、0008、0016 `hear.ts`）；<br>4. 跑通两步构建（`npx tsdown` + `npm run build:desktop-core`），更新 `tools/gen-patches.mjs` 基准到 0.4.14 并整树自检全绿；<br>5. 逐项实机回归（8 方向正方形走/跑、toward `noMove`、百炼克隆音色、桥接 STT、常驻对话框发图/截图/录音、右键对话发送即收、长回复气泡、三连戳、桥自愈与 `pet_hug`）。 |
| **收益** | 一次补齐 7 个上游版本的新特性（天气、笔记、飞行倾斜/撞击动画、戳破气泡、对话不长锁内存文件、DeepSeek 官方语音、更干净的多槽语音/记忆扩展点、跨屏 DPI 抖动修复），并且把 0001 和 0017 一半的历史补丁卸载掉，长期维护负担更轻。 |
| **风险** | 1. 语音与设置页是最大改动面，容易出现配置不兼容（旧 `voiceName` 格式、`voice.json`/`speech.json` 与 `main.speechProvider` 优先级打架）；<br>2. 0.4.14 变动超 5 万行，虽然 0013 动作参数本身零冲突，但桌面渲染层新增了 `_lastFitKey` 落位去重、`tilt.js`、`petTransform`、缩放自查重建窗口等机制，**必须主人肉眼重新验收移动与常驻框**；<br>3. 若只跑静态编译不做真机对话闭环测试，容易遗漏 `shared-core.js` 或 IPC 细微回归。 |
| **回退方式** | **低成本安全回退**：搬迁前切独立 git 分支（或完整保留当前 0.4.7 的 `upstream/` 备份 1 份，且 `E:\DHS\dafeiyu-pet-047` 本就有旧基线），在新版获主人亲口验收确认前不删旧基线、不改桥插件；出问题随时切回 0.4.7 分支即可恢复。 |

---

## 七、待主人拍板事项

1. **大方向选择**：**留在 0.4.7**，还是**搬到 0.4.14**？
2. **（若选搬到 0.4.14）语音体系策略**：是否采用第五节的「**融合多槽注册表**」方案（把百炼等 11 家 TTS 与桥接 STT 注册进 0.4.14 新目录，同时保留上游内置的 Edge 与 DeepSeek TTS/ASR），还是仅做最小改写维持原来的双轨覆盖？
3. **（若选搬到 0.4.14）两个小项去留确认**：
   - `0013` 中 `src/shared/menu/tree.ts` 曾临时加入右键菜单的「玩法」分组（`baifan` 池）是否继续保留？
   - `0017` 中上游已修掉长链接撑破气泡，我们附加的「长回复行数钳制（`--pet-bub-lines`）」是否继续保留？
