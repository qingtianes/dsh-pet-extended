> ⚠️ 动手前先读 `HANDBOOK.md`（架构分层 / 两个构建 / 移动像素换算 / 正方形测法）

# 差距清单：旧加强版 → 新补丁版（dsh-pet 0.4.7）

> 日期：2026-11-11（第二版，按主人质疑逐条回代码核对后修正）
> 对照：`E:\DHS\dafeiyu-pet-app`（旧加强版，dsh-pet **0.3.8** fork 的自有服务端）
> 目标：`dsh-pet-extended`（dsh-pet **0.4.7** 补丁集）

---

## 一、已对齐 / 不是差距

| 功能 | 说明 |
|---|---|
| 接上绑定的 DSH 会话 | 补丁 0002/0003 |
| 11 家 HTTP 语音合成 | openai / mimo / minimax / volcengine / fishaudio / elevenlabs / azure / gemini / gsv / gsvi / edge |
| 3 家 HTTP 语音识别 | whisper / xinference_stt / mimo_stt |
| 借用本机 DSH 的识别 | 补丁 0007，旧版没有 |
| 桌面麦克风输入 | 0.4.7 自带录音 + 快捷键 |
| **走 / 跑的距离** | **不需要我们管**：`assets/config.jsonc` 的 `moves.actions[].params.minDist/maxDist` 配置驱动，按实际位移自动选（踏步 40–120px、奔跑 120–320px），并按 `size/462` 缩放 |
| **移动方向** | 10 个（8 向 + center + toward），**新旧一样**；0.4.7 底层只有绝对坐标，方向是工具层封装 |
| **让她跳舞** | 会。内置动画 106 个，含 优雅女仆舞 / 轻快摇摆舞 / 可爱宅舞 / 原地360度旋转 |
| 余额查询 | 0.4.7 内置四家 |
| 设置界面 | 直接用 0.4.7 设置页 |

## 二、真正要做的

### 🔴 A1 阿里云百炼 `dashscope_tts` —— 她的克隆音色
- 旧版：`tts/providers.js` 的 `dashscope_tts`，`adapter: 'dashscope-ws'`，传输层在 `tts/ws.js`（14KB）
- 新版：缺。**因为它不是 HTTP 一家 —— 是 WebSocket 流式协议**
- 为什么重要：**克隆音色只有这家**。没有它，桌宠就不是"她"的声音
- 阻塞点：需要主人的 API Key 才能验收"是不是她的音色"

### 🔴 B1 气泡也念 —— 一行修复，不是新功能
- 现状：桥推 `/broadcast` 没带 `speak`，所以只弹气泡不出声
- 上游本来就支持：
  - `host/routes/interaction.ts:152-158` → `...(speak && voiceTo ? { voiceTo } : {})`
  - `shared/voice.ts playSayVoice` → `voiceTo === surface` 就 `speakWhenReady(say.text)`
  - 注释原文：「缺省不念是有意的：投喂的文本与时机都由调用方决定，默认不该出声」
- 要做：`dispatch.js` 推气泡、`tools.js` 的 `pet_say` 都带上 `speak: true`

### 🟠 C1 戳一下（poke）
- 桥里 `POST /pet-bridge/poke` 路由已有，**桌宠端从来没有 poke 事件** → 一直空转
- 旧版没有这功能，是我们想要的：点她一下 → 桥投一条用户消息进会话 → 她回应
- 要做：桌宠端点击 → POST 桥 `/poke`；桥把它当成一条用户消息投进去

### 🟡 A2 `sensevoice` 本地离线识别（旧加强版真做了）
- 旧版：`asr/worker.js` spawn 真 node + `sherpa-onnx` + `sensevoice-onnx` 模型 + `silero VAD`
- 价值：不联网、不花钱、录音不出本机
- 现状：新版有 `dsh_local`（借 DSH 识别）已够日常用；仅"断网/隐私"场景才需要

### ⚪ D2 跨网推气泡 + 远程自愈 —— **第二阶段**
- 主人明确：等所有增强补丁做完，进第二阶段配内网小鱼那边测
- 现在只需记住：桥 → `petUrl` 是单向推送，跨公网到不了；届时要做「桌宠轮询桥 outbox」

## 配图（表情包）—— 本轮不做

```
现状：whisperImageEnabled / chatImageEnabled（碎碎念配图 / 对话配图），默认关闭。
主人评价：内置表情包质量很差；配图没必要。
将来方向：不做在桌宠碎碎念上 —— 改为「DSH 对话里按概率机制发表情」，
          配一个表情收集工具，让它自己攒素材。
性质：锦上添花，**本轮补丁不做**。
```

## 三、撤销的项

| 原编号 | 项 | 为什么撤 |
|---|---|---|
| E1 | 自动借用本机 DSH 模型 | **本地填模型供应商就能用**（主人确认）；碎碎念不需要，她有主动说话功能。配图依赖模型，但那是"要不要配模型"的选择，不是补丁缺陷 |
| F2 | `edge-gec.js` | 0.4.7 内置 edge 自带校验码，我们没动过 |
| F3 | `cleanup.js` 临时文件清理 | 小项，未见缓存膨胀 |

## 四、执行顺序（主人定）

```
1. A1 阿里云百炼（她的声音）        ← 需 API Key 验收
2. B1 气泡也念（一行修复）
3. C1 戳一下
4. A2 sensevoice 本地识别            ← 可延后
5. D2 跨网 / 远程自愈                ← 第二阶段
```

---

## 五、2026-11-12 状态更新（以本节为准）

| 项 | 状态 | 说明 |
|---|---|---|
| A1 阿里云百炼克隆音色 | ✅ **早已完成** | `host/voice/http-tts-impl.ts:393-531` 已有 WebSocket 实现，`dashscope_tts` 已注册；本清单之前误标"缺" |
| B1 气泡也念 | ✅ 完成 | 桥 `dispatch.js` 按 `main.voiceEnabled` 决定 speak（5s 缓存） |
| C1 戳一下 | ✅ 完成 | 真实鼠标点 3 下 → 桥 `poke injected` → 她回话（含 mood） |
| 任务4 动作等播完 | ✅ 完成 | 桥挂 `/playback/<id>` 等终态；实测 ended 9.9s / 10.06s |
| 任务5 toward→抱抱 | ✅ 完成 | 新工具 `pet_hug`：读光标→跑过去→抱抱→等播完；实测位移 1411px |
| 任务6 多屏截图 | ✅ 完成 + 加固 | 全局 `screenshotScope` 开关；display_id 回退、比例绘制、缺屏日志 |
| A2 sensevoice 本地识别 | ⏸ 待主人决策 | 体积：模型 230MB（sensevoice int8 228MB + silero VAD 1.7MB）、原生库 ~23MB（onnxruntime 17MB + sherpa dll 5.4MB）；旧版多一个 node.exe 88.5MB（新版不需要）→ **新增约 253MB**；可改成按需下载 |
| D2 跨网/远程自愈 | ⏸ 第二阶段 | 主明确现在不动 |
