# 桌宠项目只读代码审查（Claude Fable 5.2 High）

- **日期**：2026-11-22 约 03:00（本地时间）
- **执行**：Devin CLI v3000.14.30821，模型 `claude-fable-5-2-high`，只读模式（不改文件、不跑构建、不动 git 状态）
- **范围**：`patches/*.patch`（16 个）+ `upstream/runtime/electron-helper/*.js`（手写 classic script）
- **排除**：`upstream/lib`（构建产物）、`_shots/`、`snapshots/`、`_src-backup-before-restore/`、`test-home/`
- **说明**：报告由模型基于静态阅读给出，未经运行时观测；其所在环境未配置 MCP，因此未做 Mnemon 召回。

---

## 补丁集状态

- **应用**：16 个补丁对 pristine 0.4.7（`E:\DHS\_ref\dsh-pet-npm\package`）全部通过 `git apply --check`；对 `upstream/` 反向检查也干净。
- **顺序**：没有任何文件出现在两个补丁里，因此序列不可能冲突。
- **0017 与 0016**：互相独立。两者文件集不相交，`chat-box.html` 自带 CSS。
- **已失效**：`0010` 基本被后续取代（见 P1-5）；`0013` 里有一段是死代码（见 P2-15）。

---

## P0 — 正常使用下就会坏

### 1. `preload.js:76` — `captureScreen()` 丢掉了参数

`ipc.js:373` 因此永远收到 `opts === undefined`。

- **现象**：`screenshotScope: 'current'`（0015）与 chat box 的 `{scope:'current'}`（`chat-box.js:220`）**完全不生效**，每张截图都是全部屏幕。
- **最小修法**：`captureScreen(opts) { return ipcRenderer.invoke('pet:capture-screen', opts) }`

### 2. `main/windows.js:322-346` — 拉状态失败就关掉常驻对话框

`syncChatBoxWindow` 把 fetch 报错、超时、非 OK 响应体一律当作 `want = false`，直接关窗。

- **现象**：宿主卡顿超过 5 秒，常驻对话框**连草稿和图片一起消失**，再出现时跑到默认位置。可疑诱因是 0012 在 `local-resources.ts:30,79` 里用 `spawnSync pwsh` 堵住了主进程事件循环。
- **最小修法**：报错或 `!res.ok` 时直接 return，不要碰窗口。

### 3. `chat-box.js:352-374` — `insertText` 少一个右花括号

导致 `probeHearCapability` 的 IIFE 被嵌进了 `insertText` 内部（括号层级已核对）。

- **现象**：探测在启动时从不运行，没有 STT 的机器上麦克风按钮依旧显示；每次听写成功后还会**多发一次 STT 请求**。
- **最小修法**：把第 374 行的 `}` 移到第 358 行之后。

### 4. 补丁无法复现桌面构建（最严重）

`shared-core.js` 是由 `src/shared` 构建的（`src/shared` 被 0013/0015 改过），但 **`shared-core.js` 本身和 `scripts/build-desktop-core.mjs` 都不在任何补丁里，也不在 npm tarball 里**；同时 `README.md` 只应用 `patches/000*.patch`，**把 0010–0017 全跳过了**。

- **现象**：全新安装后，旧的 `readPosition` 会拒绝相对的 `{dx, dy}` 叶子，于是 **`pet_move` 静默无效**，`noMove` 与 `loop` 被忽略。
- **最小修法**：新增 0018 补丁把构建脚本（或构建产物）纳入版本控制，并把 README 的 glob 改成 `00*`。

---

## P1 — 边界情况下出错

### 5. 对话超时值四处不一致

`shared-core.js:2437`（未打补丁的 `send.ts`）是 60 s；`ipc.js:195` 是 120 s；`bridge-client.ts:127` 是 180 s；`bridge.js:47` 是 900 s。所以 0010 实际只把 45 s 提到了 60 s。

- **现象**：报「对话异常 / 发送失败 … timeout」，而回复其实作为气泡到了；文本被还原到输入框，诱导用户**重发一次**。
- **最小修法**：在 `send.ts` 与 `ipc.js` 统一成一个 ≥185 s 的常量。

### 6. `main.js:299` — `session` 从未解构

第 25 行没有解构 `session`，抛出的 ReferenceError 被外层 `try` 吞掉。

- **现象**：所谓「仅允许媒体」的权限收紧**从未安装**；麦克风实际是靠 Electron 默认全放开工作的，并且每次启动都会记一条错误。
- **最小修法**：正确 import `session`，并把 handler 限定在 chat-box 的 `webContents`。

### 7. `main/windows.js:248-292` — chat box 没有做 DPI 线性化

固定 268×56，且不像宠物窗口那样（第 360 行）调用 `setZoomFactor`。

- **现象**：在 150%–200% 缩放的主屏上，对话框与文字只有正常的 **67%–50% 大小**。
- **最小修法**：尺寸与偏移按 `primaryScale/forcedScale` 缩放，并在 `did-finish-load` 时设置 zoom。

### 8. `sprite/motion.js:109-129` — `pinAfterTail` 定时器无追踪

没有 `moveToken` 校验，而且对上游的随机走动也会触发。

- **现象**：她走完任何一次都会被切成循环的 `idle[0]`，随机走动链一直死到下一次气泡或点击；若在尾段内拖动或下发新命令，动画会被覆盖。
- **最小修法**：用 token 做保护、只对命令移动 pin、改用 `playOnce`。

### 9. 没有 `will-navigate` 防护

`chat-box.js:197-208` 与 `sprite/input.js:453-458` 让非图片文件的拖放落到默认行为。

- **现象**：窗口直接导航到被拖入的文件，界面消失直到重启（对话框连关闭按钮都没了）。
- **最小修法**：两个窗口工厂里都加 `webContents.on('will-navigate', e => e.preventDefault())`。

### 10. `request-security.ts:31-48` + `local-resources.ts:47` — `GET /cursor` 无令牌

文件头声称需要令牌，实际不强校验；同时 `tools/start-pet.ps1` 监听 `0.0.0.0`。

- **现象**：任何局域网客户端都能读光标位置与 `/state`（回复文本）；每次 `/cursor` 命中最多把宿主阻塞 15 秒。
- **最小修法**：把 `cursor` 从 `publicRead` 排除，并对非 loopback 来源要求令牌。

### 11. `events.js:462-491` — 一个叶子 handler 抛错就中断整批

错误被静默 `catch` 吞掉，而此时 `takeChanged`（`shared-core.js:3425`）已经把基线推进了。

- **现象**：气泡或动画**无声丢失**，日志里什么都没有。
- **最小修法**：每个叶子 handler 各自 try/catch，并 `console.error`。

### 12. 对话框不在窗口维护范围内

`windows.js:153-158`、`main.js:313-317`、`displays.js:24-29` 只遍历宠物窗口。

- **现象**：explorer 重启或系统唤醒后任务栏多出一个按钮；显示器被拔掉后对话框可能被丢在屏外。
- **最小修法**：把 `chatBoxWindow` 纳入遍历，并在显示器变化时重新夹回可视区。

### 13. 气泡高度不够

`sprite.js:72-73` 按“约两行文字 + 图片”量出约 358 px 可见高度；而 0017 的换行加上桥的 240 字符上限，一条回复可达约 17 行（≈447 px）。

- **现象**：长回复的**开头几行在窗口顶部被裁掉**。
- **最小修法**：给 `.pet-bubble.is-whisper` 加 `max-height` 与行数 clamp。

---

## P2 — 卫生问题

### 14. CRLF 导致整文件 hunk

有 8 个开发文件被转成 CRLF，于是 `0003/0010/0012/0013` 变成整文件重写（`bridge.js`：真实改动 10 行，却重写了 158 行）。上游一旦改动，整条补丁就会失败。仓库没有 `.gitattributes`。

- **最小修法**：统一回 LF、重新生成补丁、并加 `*.patch -text`。

### 15. 死代码

`sprite/menu.js:380-455` 以及 `dialog.ts`（0013）里的 persistent 分支自 0016 起没有调用者；`sprite.js:114-115` 是一处不属于任何补丁的零散改动；而 `tools/gen-patches.mjs`（约 L699）的自检只比对 6 个 runtime 文件，所以一直没被发现。

### 16. `sprite/input.js:372-384` — poke 没有冷却

注释写着「15 秒节流」，代码里没有；连点 12 次会注入 4 回合。

### 17. 其他小项

- `chat-box.js:473`：发送挂起期间对 Enter 静默忽略最长 120 秒。
- `chat-box.js:298-318`：`AudioContext` 或 `resume()` 抛错时会泄漏麦克风流。
- `bubble.js:229-231`：余额文字行仍用 flex，0017 在这里没做完整。
- `bridge.js:33-47`：注释写 185 s，代码是 900 s。
- `constants.js:179`：向一个无上限的 `errors` 数组追加。

---

## 建议的修复顺序

1. **P0-2**（几行）：它是唯一会毁掉用户输入的路径，多天运行时最致命。
2. **P0-1**（一行）：恢复一个当前失效的用户可见设置。
3. **P1-5**（常量对齐）：消除误报，以及误报诱导的重复发送。
4. **P0-3**：一个括号的移动，可随任意一条一起落。
5. **P0-4**：下次发版前必须解决——否则新机器按文档装完就是坏的。
