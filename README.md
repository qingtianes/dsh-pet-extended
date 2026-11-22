# dsh-pet-extended

给 [`dsh-pet`](https://www.npmjs.com/package/dsh-pet) **0.4.7** 的加强补丁集。

不是 fork，不是重打包 —— 是一组按序 `git apply` 的补丁，打完再用 `tsdown` 构建。
上游继续更新时，补丁要么照常应用、要么重做冲突的那一个，不用跟整个仓库。

## 它解决什么

原版桌宠很好，但它是**另一个角色**：自己的记忆、自己的模型、跟你在 DSH / QQ 里养的那条鱼没关系。

这套补丁要的是同一只鱼：

- **接上绑定的 DSH 会话** —— 你在桌面说的话进到那个对话，回复也从那边回来；同一份记忆，不是两个 AI
- **语音输出 13 家** —— 内置 edge 免费可用；想换成她真正的声音（克隆音色）就选一家，填 Key 即可
- **语音识别 4 家** —— 默认直接借用你本机 DSH 已经开好的识别，不用另配
- **连接自愈** —— DSH 重启就换端口，桌宠自己找回来，不用手动改
- **状态看得见** —— 连接、工具通道各一盏灯，红 / 黄呼吸 / 绿呼吸

详细说明见 [`docs/PATCH-NOTES.md`](docs/PATCH-NOTES.md)。

## 两个组件

| 组件 | 跑在哪 | 作用 |
|---|---|---|
| **dsh-pet-extended**（本仓库） | 用户自己的电脑 | 桌面上的她：气泡 / 动作 / 语音 |
| **[dsh-pet-bridge](https://github.com/qingtianes/dsh-pet-bridge)**（DSH 插件） | 跑着小鱼会话的那个 DSH | 把你的话投进会话、把回复送回桌面 |

两个可以同机，也可以一个本地一个服务器 —— 靠 6 位配对码握手，不靠文件路径。

## 怎么装

见 [`docs/INSTALL-新用户.md`](docs/INSTALL-新用户.md)。简版：

```bash
# 1. 取上游 0.4.7 源码（npm 包里就带完整 TS 源码）
npm pack dsh-pet@0.4.7 && tar -xzf dsh-pet-0.4.7.tgz

# 2. 按序打补丁
for p in patches/00*.patch; do git apply "$p"; done

# 3. 构建（两步都必须跑！）
npm i && npx tsdown && npm run build:desktop-core

# 4. 起独立模式
DSH_HOME=<你的目录> node lib/standalone.js --port 18755
```

装完之后：设置页 → 配置 → **连接 DSH 桥插件** → 按说明去装桥、配对。

> ⚠️ **`npx tsdown` 和 `npm run build:desktop-core` 是两个不同的构建，缺一不可**（2026-11-22 补）：
>
> - `tsdown` 只构建 `lib/`（node 侧，standalone/宿主用）；
> - `build:desktop-core` 把 `src/shared/` 打包成 `runtime/electron-helper/shared-core.js`，**Electron 渲染端直接加载这个文件**，不经过 tsdown。
>
> 只跑前者 ⇒ 渲染端还是旧产物：`pet_move` 的 `{dx,dy}` 会被旧 `readPosition` 拒绝而**静默无效**、`noMove`/`loop` 被忽略、对话超时还是 60 秒会误报。
> 上游 npm 包漏发了这个构建脚本，由补丁 0018 补上。


## 补丁清单

| # | 补丁 | 内容 |
|---|---|---|
| 0001 | `chat-panel-missing-t` | 修上游 bug：`ChatPanelRuntime` 缺 `t`，对话面板空白 |
| 0002 | `bridge-chat` | 对话走桥（没配桥时行为不变） |
| 0003 | `bridge-ui` | 「连接 DSH 桥插件」卡片 + 端口自动发现 + 自动修复 + 6 位配对码 |
| 0004 | `http-tts` | 11 家 HTTP 语音合成 + 自动注册 |
| 0005 | `voice-ui` | 语音/识别服务商的服务端接口与白名单 |
| 0006 | `http-stt` | 3 家 HTTP 语音识别 |
| 0007 | `bridge-stt-and-dialog-mode` | 借用 DSH 的识别；对话方式（桥 / 自有模型） |
| 0008 | `settings-integration` | 设置页集成：服务商下拉、音量滑条、三段分组、单选按钮 |
| 0009 | `ready-beacon` | 渲染端就绪报到 + 启动即自愈连桥 |
| 0010 | `renderer-chat-timeout` | 渲染端 `/chat` 超时 60s → 185s |
| 0012 | `poke` | 三连戳 + `/poke` 代理 |
| 0013 | `move-anim-timeline` | 移动改由动画时间轴驱动（不再按速度估时） |
| 0014 | `shot-cache-storage` | 截图缓存在存储页可见 |
| 0015 | `screenshot-scope` | 新增 `screenshotScope` 设置 |
| 0016 | `persistent-chat-box` | 常驻聊天框窗口 + STT 走桥 |
| 0017 | `bubble-long-text-wrap` | 长回复/长链接折行 + 行数钳制（含 `sprite.js`） |
| 0018 | `build-desktop-core-script` | 补齐上游缺失的 `scripts/build-desktop-core.mjs` |
| 0019 | `missed-runtime-fixes` | 补回漏网两文件：`constants.js`（错误日志上限）+ `main/displays.js`（换屏挪回屏内） |
| 0020 | `missing-build-configs` | 补齐上游 tarball 漏发的 `tsdown.config.mjs` + `tsconfig.json`（否则 `npx tsdown` 报 No input files） |
| 0021 | `shared-core-bundle` | 把 `shared-core.js` 纳入补丁（Electron 实际加载的打包产物，此前从未进补丁，干净安装跑的是旧产物） |

> `0011` 不存在，其内容已合并进 `0013`。

补丁同时改 `src/`、`runtime/electron-helper/`、`scripts/` 和根 `package.json`，
但**不碰 `assets/config.jsonc`**（内置默认原封不动）。

## 自检

`tools/gen-patches.mjs` 生成补丁后会做**整树自检**：把全部补丁打到干净源码上，
与开发树逐文件比对，一个字节不一致就报错退出。所以「补丁打得进去」等价于「就是能跑的那份代码」。

另有功能自检 `tools/selftest-features.mjs`（37 项：结构 / 桥 / 对话 / 对话方式 / TTS / STT / 音量 / 前端）。

## 许可

补丁部分随上游 `dsh-pet`，遵循其 `LICENSE`。
