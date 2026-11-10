# 差距清单：旧加强版 → 新补丁版（dsh-pet 0.4.7）

> 日期：2026-11-11　状态：梳理完成，待逐项补齐
> 对照对象：`E:\DHS\dafeiyu-pet-app`（旧加强版，基于 dsh-pet **0.3.8** fork 的自有服务端）
> 目标版本：`dsh-pet-extended`（dsh-pet **0.4.7** 补丁集，9 个补丁）

---

## 一、已经对齐（不用再做）

| 功能 | 旧版位置 | 新版实现 |
|---|---|---|
| 接上绑定的 DSH 会话 | `tts/dsh-detect.js` + 自有 server 直连 | 补丁 0002/0003：桥插件 + `bridge.json`，6 位配对码 |
| 11 家 HTTP 语音合成 | `tts/http-tts.js` + `providers.js` | 补丁 0004：`http-tts-impl.ts`（openai / mimo / minimax / volcengine / fishaudio / elevenlabs / azure / gemini / gsv / gsvi / edge） |
| 3 家 HTTP 语音识别 | `asr/http-stt.js` | 补丁 0006（whisper / xinference_stt / mimo_stt） |
| 借用本机 DSH 的识别 | 无（旧版自己做） | 补丁 0007：`bridge-stt.ts` → DSH `speechToText`，**新版的优势** |
| 桌面上对她说话 | `voice/` + `recorder/` | 0.4.7 自带录音（`chat/hear-control` + 快捷键），已接到识别 |
| 任务队列（不顶掉动作） | `server/task-queue.js` | 0.4.7 内置单槽叶子 + 排队 |
| 余额查询 | `tts/balance.js` | 0.4.7 内置四家 |
| 设置界面 | `tts/settings-window.js`（91KB 自有窗口） | 直接用 0.4.7 设置页（不当外挂，改起来才不乱） |

---

## 二、还缺的（本次梳理的重点）

### A. 语音 —— 她的克隆音色（最高优先）

**A1. 阿里云百炼 `dashscope_tts`** ← 缺
- 旧版：`tts/providers.js` 的 `dashscope_tts`，`adapter: 'dashscope-ws'`，实现走 `tts/ws.js`（14KB WebSocket 传输层）
- 新版：`http-tts-impl.ts` 里**没有**，因为它不是 HTTP 一家 —— 是 **WebSocket 流式协议**
- 为什么重要：**克隆音色只有这家有**。没有它，桌宠用的就不是"她"的声音，而是 edge 的通用音色
- 要做：把 `ws.js` 的传输层 + dashscope 适配搬进 `http-tts-impl.ts`（Node 侧用 `ws` 或原生 WebSocket）

**A2. `sensevoice` 本地识别** ← 缺
- 旧版：`asr/index.js` 走 `sherpa-onnx-node` 子进程
- 新版：没有本地离线识别（只有 `dsh_local` 借 DSH 的云端识别）
- 影响小：`dsh_local` 已经能用且不用配 Key；这是"断网也能用"的补充项，排后面

**A3. `whisper_selfhost` / `genie_tts`** ← 不补
- 旧版 `implemented:false`，从来没实现过，不列入。

### B. 气泡与语音联动

**B1. 气泡也念** ← 缺
- 旧版：`tts/bubble-watch.js` 轮询 `/state` 检测新气泡 → 念出来
- 新版：0.4.7 只念 **对话回复**（`chat/state.ts` → `speakText`）、**工作状态**（`voice-notify.ts` → `speakNotice`）；桥推来的 `/broadcast` 气泡**不念**
- 要做：在 `client/bubble.ts`（或 broadcast 的写入侧）挂一个钩子，气泡出现且「通知播报」开着就念

### C. 交互

**C1. 戳一下（poke）** ← 缺
- 桥里 `POST /pet-bridge/poke` 路由早在，但**桌宠端从来没有 poke 事件** → 这条路由空转
- 旧版没有这功能，是我们自己想要的：点桌宠一下 → 桥通知她 → 她回应
- 要做：桌宠端点宠物 → POST 桥 `/poke`；桥把这件事作为一条用户消息投进会话

### D. 连接（跨网络）

**D1. 远程 / 内网 / 公网的连接自愈** ← 未验证
- 本机已实测：端口变化 → 4 秒内红灯 → 黄灯自愈 → 绿灯
- 非本机地址：`isLocalUrl` 为假 → **不扫描**（设计如此，避免乱改配置）→ 只能红灯 + 手动重连
- 要做：至少给出可用的手动路径（填地址 → 试连 → 成功即写入），并写清楚为什么不自动扫

**D2. 跨网推气泡（NAT）** ← 缺
- 现在是桥 → `petUrl`（桌宠的地址）。同机/同内网可以；跨公网时桥根本连不到桌宠
- 要做：加一条「桌宠主动轮询桥的 outbox」通道（`GET /pet-bridge/outbox`），有就拿走并推送气泡

### E. 模型

**E1. 自动借用本机 DSH 的模型连接** ← 缺
- 旧版：`tts/dsh-llm.js` + `dsh-detect.js` 从本机 DSH 反解出一套可用模型（碎碎念、余额共用）
- 新版：独立模式日志里写着「AI 未配置或未启用，不发送模型请求」—— **碎碎念 / 动作配图 / 余额** 这些依赖自带模型的功能都用不了
- 要做：通过桥向 DSH 要一份模型配置（桥已经有 `agents` 服务，可加 `GET /pet-bridge/llm`）

### F. 小项

| # | 项 | 影响 |
|---|---|---|
| F1 | 托盘菜单里没有语音/服务地址入口 | 小；0.4.7 托盘自成一套，硬塞会打架 |
| F2 | `edge-gec.js`（Sec-MS-GEC 校验码） | 不需要：0.4.7 内置 edge 已自带，我们没动它 |
| F3 | `cleanup.js`（临时文件白名单清理） | 小；0.4.7 有 cache 目录，暂未见膨胀 |

---

## 三、建议的顺序

```
1. A1 阿里云百炼（她的声音）      ← 主人最在意，也是"同一只鱼"的听觉部分
2. B1 气泡也念                    ← 现在她说话时桌面是哑的，体验割裂
3. C1 戳一下                      ← 交互闭环，桥侧路由已就绪，只缺桌宠端
4. E1 自动借用 DSH 模型           ← 解开碎碎念/配图/余额
5. D2 跨网推气泡 → D1 远程自愈     ← 只有真正跨机器部署时才卡住
6. A2 sensevoice 本地识别          ← 锦上添花
```

前四项做完，「加强版」在**日常单机使用**上就与旧版齐平甚至更好（识别借用 DSH 是旧版没有的）。
后两项属于部署形态问题，本机使用不受影响。
