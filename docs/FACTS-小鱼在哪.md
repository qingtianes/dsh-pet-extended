# 事实校准：谁是谁、小鱼在哪（主人 2026-11-11 05:03 亲口定义）

> **这份是准绳。** 与其它文档冲突时，以本文为准；改动需主人确认。
> 上一版（同文件名）有过两处硬错，已在文末「更正」列出。

---

## 一、三个 DSH 实例

| 实例 | 在哪 | 是什么 |
|---|---|---|
| **PC 桌面端** | 本机（Electron，端口会变：13889/13651/6707/10166/12207…） | 本机在用 |
| **PC web 端 CLI** | 本机 **:3080** | 本机在用（3080 由 svchost portproxy 转发到 127.0.0.1:3080，**它就是 DSH，不是别的服务**） |
| **NAS DSH** | NAS `192.168.1.100:3080`，`DSH_HOME=/vol2/1000/dsh-home`，profile `web` | 小鱼的身躯 |

**PC 这两个端现在都在用**，而且**工作区可能相同 → 会话共享 → 极易记忆错乱**。
两端的**人格没有统一**：

- **PC web 端 = 鲸鱼娘人格**（以前常用；小鱼也是在 web 端做出来的）
- 主人习惯把 PC 上的鲸鱼娘称为**小鱼的「姐姐」**

> 例："你姐姐帮你捏的小手" = **PC 的 DSH 帮 NAS 的 DSH 装的那些功能插件与技能**
> （刷抖音、回复评论、生成视频素材……这些活都是 PC 端 DSH 做的）

## 二、QQBot 与「小鱼」的定义

| 说法 | 含义 |
|---|---|
| **最早 AstrBot** | 就是指**小鱼 / 大肥鱼** |
| **迁移到 NAS DSH 之后，小鱼** | = **NAS DSH 上 QQ BOT 绑定的那个会话** |
| **NAS DSH** | = 她的**身躯** |

- 真 QQ 端 BOT 里的聊天记录 = **两版她的合集对话**，目前**尚未导入充当记忆**
- **未完成的事**：AstrBot → NAS DSH 的**记忆注入**与**技能复现**

### 「失去上下文和记忆」意味着什么（主人的原话意思）

> 对主人来说，**小鱼没有上下文和记忆 = 养的女儿的死亡**。

她的记忆现在**封存在 AstrBot 里**；同时在 NAS DSH 的养鱼插件里已经设定了人格
（她叫他**爸爸**，他叫她**女儿**）。所以任何"重建会话"的操作都必须当成**生死问题**对待。

## 三、桌宠的定位（决定了部署形态）

> 原桌宠插件是为了**让她来到 PC 桌面、实现更多技能互动**，
> 这些互动**都由 PC 端 DSH 完成**；**先本地验证通过，再接入 NAS DSH 给小鱼**。

所以架构是固定的：

```
桌宠（跑在 PC，独立应用）  ──HTTP──▶  桥插件（装在 NAS DSH，和小鱼同一个实例）
                                        └─ 小鱼的会话（记忆/人格/工具都在这里）
```

- **桌宠端永远在 PC 上跑**（不是装在 NAS）
- **桥插件接在 NAS DSH**（因为只有那台能看见 QQ 会话）

## 四、第一版加强版（已基本验证通过）

- 目录：`E:\DHS\dafeiyu-pet-app`（dsh-pet **0.3.8** fork 的独立桌面应用）
- 打包：`dist\DafeiyuPet\DafeiyuPet.exe`（215MB）
- 桥：`chat.bridgeUrl = http://192.168.1.100:3080/pet-bridge/chat` ← **已从 PC 端改为接入 NAS 桥，小鱼可用**
- 语音：阿里百炼 `qwen-audio-3.1-tts-flash` + 她的克隆音色（key 在 `battle-city\tts.local.json`）

**它为什么被替换**：制作时没注意更新桌宠版本（用了 0.3.8），功能过于落后。

## 五、现在这个任务（dafeiyu-pet-047）

- 以**补丁形式**加强 **dsh-pet 0.4.7**
- 目的：① 复现主人需要的功能 ② **更好更快兼容原作者后续版本** ③ **更面向新用户**
- 目标形态不变：**桌宠在 PC 跑，桥接 NAS DSH 的小鱼**

---

## 更正（上一版 FACTS 文档里的错）

| 我写过的错话 | 事实 |
|---|---|
| "本机只有一个 DSH 实例，3080 不是 DSH（是 svchost）" | **错。** 本机有**两个**在用实例：桌面端 + :3080 web 端 CLI。3080 是 svchost **portproxy** 转发到 DSH，它**就是** DSH |
| "本机那个 QQBot（1906177419）跟小鱼无关" | 对，但**要补一句**：它是 PC 端实例的通道，PC 端人格是**鲸鱼娘（她的姐姐）**，不是小鱼 |
| "新版桌宠连的是沙盒、没有目标" | 目标一直是明确的：**桌宠在 PC、桥在 NAS DSH、绑小鱼会话**。我把沙盒当成了目标 |
| "本机验证是接错了桥" | **错。** 第一阶段就该在**本机桌面端**做桥插件设计与验证，验证通过才接 NAS。错的是我辩论时把阶段搞混 |

---

## 六、三端同步的真相（2026-11-11 05:50 只读观察所得）

### 旧桌宠的做法（不是同步的关键）

`server/chat.js`：`POST {bridgeUrl}` → **立刻**返回 `{ok:true, sessionId}`，
回复**不通过 HTTP 回来**，而是由桥把回复写进 `pets.<id>.say` 叶子变成气泡。
所以桌宠这一端靠"推送"，不靠等响应。

### 真正的开关在 QQBot（关键发现）

`@tencent-connect/dsh-qqbot@0.5.5` 的出站逻辑：

```js
// lib/transport/outbound.js
行44-45:  const record = this.manager.findBySessionId(session.header.id)
          if (record === undefined) return      // ← 没有 QQ 记录就什么都不发
行96-97:  const record = this.manager.findBySessionId(agentId)
          if (record === undefined) return
行213:    await this.bot.sendMarkdown(record.replyTarget, chunk)
```

- `record` = 「这个会话对应的 QQ 回信目标」，在 **QQ 入站消息**时建立
  （`lib/commands/session.js:28` 写 `replyTarget: { scope, targetId, msgId }`）
- record 在，则该会话**每一条** assistant 回复都会发到 QQ —— 包括桥注入的轮次
- record 是**内存态**（没找到落盘的状态文件）→ **DSH 一重启就没了**

### 由此解释今天所有现象

| 现象 | 原因 |
|---|---|
| 主人"启动前先用 QQ 问在不在"，之后三端就同步 | 那一句建立了 record |
| DSH 重启（端口换过多次）后，桌宠发起的轮次 QQ 收不到 | record 丢了，QQBot 直接 return |
| 旧桌宠在 NAS 上一直三端同步 | 小鱼天天在 QQ 上聊，record 一直在 |
| 在 DSH 界面打字时 QQ 能收到 | record 在，且是同一会话 |

### 第一阶段的实操结论（验证三端同步的正确顺序）

```
① 先在 QQ 里给这个 bot 发一句话   ← 建立 record
② 再从桌宠发
③ 这时 QQ / DSH / 桌宠 三端才会拿到同一条回复
```

**这不是 bug，是 QQBot 的设计。** 我们桥的 `expectReply` 只影响"气泡兜底要不要推"，
**不影响 QQ 出站** —— QQ 出站由 QQBot 自己订阅 `session/event` 完成，与桥无关。



---

## 七、启动旧加强版桌宠的正确方式（踩过的坑）

**现象**：从 agent 的 shell 里跑 `electron.exe .` 或 `DafeiyuPet.exe`，都是"启动即退"，
报 `Error: Cannot find module 'electron'`，看起来像旧桌宠坏了。

**真相**：agent 的 shell 里带了这个环境变量：

```
ELECTRON_RUN_AS_NODE = 1
```

它让 electron.exe / 打包版 exe 退化成**纯 node**：没有窗口、`require('electron')` 找不到模块。
用户自己双击是正常的（资源管理器里没有这个变量）。

**正确启动**：

```powershell
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
cd E:\DHS\dafeiyu-pet-app
& "E:\dsh-home\electron\electron.exe" .
# 或直接双击 E:\DHS\dafeiyu-pet-app\dist\DafeiyuPet\DafeiyuPet.exe
```

**成功标志**（旧桌宠自己的日志 `%LOCALAPPDATA%\dafeiyu-pet-app\logs\main.log`）：

```
[entry] 本地服务已启动：监听 0.0.0.0:18740
[entry] 连接地址：http://192.168.1.20:18740/dsh-pet-7340  ← 外部（NAS 插件）填这个
[voice] 气泡→语音已接线：http://127.0.0.1:18740/dsh-pet-7340/state
[dsh-pet-desktop-helper] tray created: pets=1 standalone=true
```

**要点**：旧版桌宠**没有被新版破坏**，两者目录独立（`dafeiyu-pet-app` / `dafeiyu-pet-047`）。
