# 补丁清单（对 dsh-pet 上游的改动）

> ⚠️ **历史草稿存档**：本文件记录早期 `dsh-pet@0.4.7` 阶段的前两批补丁设计笔记；`0001` 已由上游 `0.4.14` 原生修复并移除。最新完整的 21 个补丁清单与构建规范请以 [HANDBOOK.md](HANDBOOK.md) 及各 `patches/*.patch` 头部注释为准。

> 目标：**原版 + 补丁**，不 fork。每条补丁都写清「上游 bug / 我们的增强」，方便上游更新后重打。

---

## 补丁 0001：独立模式「对话」面板永远白屏（上游 bug）

**状态**：✅ 已定位、已本地验证修复（临时打在编译产物上）　待做：改成源码级补丁

### 现象

独立模式设置页 →「对话」→ **整块空白**，宠物在右下角，但没有任何对话记录。
用户发的消息其实已经存进 `memory.json`，`GET /chat?pet=main&rounds=10` 也能读到，
只是**界面渲染不出来**。

### 根因（上游 0.4.7 代码缺陷）

```ts
// src/client/chat/runtime.ts —— 面板声明需要 5 个 react 能力
export interface ChatPanelRuntime {
  h, useState, useEffect, useRef,
  readonly t: ChatTranslate     // ← 文案翻译函数
}

// src/standalone/settings-page/chat-mount.ts —— 实际只注入了 4 个
const runtime = { h: jsx, useState, useEffect, useRef } as unknown as ChatPanelRuntime
                                                     // ↑ 少了 t（用了 as unknown 强转，TS 没报错）
```

面板首次渲染调 `rt.t('tabTitle')` → `TypeError: t is not a function`
→ React 抛错 → `#pet-chat-root` 里一个子节点都没渲染出来。

### Playwright 实测（浏览器控制台）

```
[pageerror] t is not a function
[error] The above error occurred in the <PetChatPanel> component
#pet-chat-root: { childCount: 0, html: "" }
```

### 修复（已做，源码级）

**正式方案**：改源码 `src/standalone/settings-page/chat-mount.ts`，从 `client/chat/locales`
取字典按浏览器语言挑一份，实现最小 `t` 注入：

```ts
import { dicts, type Key } from '../../client/chat/locales/index.ts'
const dict = pickDict()
const t: ChatTranslate = (key, params) => { /* {name} 占位符替换 */ }
const runtime = { h: jsx, useState, useEffect, useRef, t } as unknown as ChatPanelRuntime
```

- 补丁文件：`patches/0001-chat-panel-missing-t.patch`（104 行，含完整说明头）
- 重建：`npx tsdown`（约 0.6 秒/入口）
- **已验证**：`git apply --check` 干净；打完后与当前源码逐字一致；构建通过；
  Playwright 打开页面确认标签/工具条/输入框都渲染出来（空态「还没有聊过天」）

**临时方案（已被覆盖，仅留档）**：早期直接改编译产物 `lib/chat-panel.js` 注入 t，
脚本 `plugin/test/patch-chat-t.mjs`。构建一次就被覆盖，只适合"没法构建"的应急场景。

### 正式补丁应该怎么写（源码级）

改 `src/standalone/settings-page/chat-mount.ts`：

```ts
import { dicts } from '../../client/chat/locales/index.ts'

const dict = dicts.zh          // 或按宿主语言选
const t = (key, params) => {
  let s = dict[key] ?? String(key)
  if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (params[k] === undefined ? m : String(params[k])))
  return s
}
const runtime = { h: jsx, useState, useEffect, useRef, t } // 去掉 as unknown as
```

**顺便建议上游**：把 `as unknown as ChatPanelRuntime` 去掉，
让 TS 自己检查——这个 bug 就是因为强转把类型检查绕过去了。

---

## 补丁 0002：桥连接（配对码）—— 让桌宠连上「指定的那个会话」

**状态**：桥侧 ✅ 已完成并自测（21/21 + 13/13）；桌宠侧 ⏳ 待实现

### 为什么要配对码，不用启动令牌

| | dsh-pet 启动令牌 | 配对码 |
|---|---|---|
| 值 | 每次启动随机 | 持久（存 `pairing.json`） |
| 位置 | 本机 `standalone-runtime.json` | 桥自己生成，页面上显示 |
| 本机 | 能读 | 能填 |
| **桌宠在另一台机器** | ❌ 读不到 | ✅ 抄一次就行 |
| **桥在服务器 / 用域名** | ❌ 更不可能 | ✅ 一样 |

结论：**令牌文件只适合"同机快速验证"，配对码才是给用户的方式。**

### 桥侧（已完成）

| 能力 | 端点 / 文件 |
|---|---|
| 配对页（人看：桥地址 + 配对码 + 怎么填） | `GET /pet-bridge/pair` |
| 结构化数据（桌宠自动读） | `GET /pet-bridge/pair?json=1` |
| 换新码 | `GET /pet-bridge/pair?regenerate=1` |
| 配对码持久化 | `<binding.json 同目录>/pairing.json` |
| `/chat` `/poke` 鉴权 | `Authorization: Bearer <码>` 或 `x-pet-bridge-token: <码>`，错/缺 → `401 pairing-required` |
| 开关 | 配置 `pairingRequired`（默认 `true`） |

**自测**（纯 Node，不起 DSH）：
```
node test/routes.test.mjs   → 21/21 通过
node test/apply.test.mjs    → 13/13 通过
```

### 桌宠侧

**② `/chat` 转调桥 —— ✅ 已完成（补丁 0002 后端部分）**

- 新增 `src/host/bridge-client.ts`：读 `<DSH_HOME>/dsh-pet/bridge.json`、POST 到桥、归一化结果
- 改 `src/host/plugin/chat-memory.ts`：生成阶段先问桥，配了就用桥的回复，否则原样走模型
- **未配置用户行为完全不变**
- 端到端验证：`plugin/test/bridge-e2e.mjs` → **12/12**
  （回复来自假桥、配对码正确带上、action 写进 `anim` 叶子、错码给可读提示、删配置退回 `provider-missing`）

**① 设置页 UI —— ⏳ 待做**

1. **设置页新增「桥连接」区块**
   - `桥地址`（如 `http://127.0.0.1:3080/pet-bridge`）
   - `配对码`（43 字符）
   - `测试连接` → `GET <桥地址>/health`
   - 存进 `<DSH_HOME>/dsh-pet/bridge.json`（**不入库、不进日志**）
   - 后端已经会读这个文件，所以 UI 只是"写文件 + 友好提示"，不涉及协议改动

2. **（可选）让桥的写操作免启动令牌**
   补丁在 `src/standalone/request-security.ts` 里加一条：
   请求头带 `x-dsh-pet-bridge: <配对码>` 且与配置值一致 → 视同已鉴权。
   这样跨机部署时，桥不需要读对面的 `standalone-runtime.json`。

3. **UI 要求**：不改变上游其余风格；桥未配置时这一块打灰，不影响原有模型连接。

---

## 待做的补丁（规划中）

| # | 内容 | 落点 | 备注 |
|---|---|---|---|
| 0003 | TTS 13 家 | `src/host/voice/registry.ts` 只有 1 个第三方槽；改成 dispatcher 或扩展设置页 | 设置页也要加 |
| 0004 | STT 5 家 | `src/host/voice/speech-registry.ts` 同上 | 独立模式内置 `dsh` 不存在 |
| 0005 | 戳一下反馈 | `runtime/electron-helper/sprite.js` 点击处理 | 连戳 3 下阈值 + 冷却 |
| 0006 | 设置页接入我们的配置项 | `src/standalone/settings-page/` | 保持上游风格 |

---

## 实测记录（dsh-pet 0.4.7）

### 独立模式的能力边界

| 项 | 结果 |
|---|---|
| 模型连接（OpenAI 兼容 / Anthropic） | ✅ 可用，`deepseek-flash` 测试连接成功 |
| 对话（气泡 + 设置页） | ✅ 可用（修完 0001 后页面能看历史） |
| 对话带动作 | ✅ 回复自带 `action` 字段（如「女仆屈膝礼仪」），由 `chatAnimationEnabled` 控制 |
| 碎碎念（自动周期） | ✅ 可用，日志实测生成过 |
| 对话记忆 | ✅ 存 `<DSH_HOME>/dsh-pet/memory.json`，**与 DSH 会话完全无关** |
| TTS | ⚠️ 只有内置 `edge` + 1 个第三方槽；`voiceEnabled` 默认 **false** |
| STT | ❌ 内置只有 `dsh`（独立模式不存在这个能力），实际不可用 |
| 10 向移动 | ❌ 上游没有；只有 `left`/`right` 朝向 + moves 池 3 段动画 |
| 第三方插件 | ❌ 独立模式**不加载**任何第三方插件 |

### 关键结论（对"她是小鱼本人"这个目标）

- 独立模式的对话**永远是她自己的记忆 + 自己的模型**，碰不到 DSH 会话
- 插件模式（DSH 内）同样用自己的 `memory.json`，但多一个 `registerChatMemoryProvider({recall, capture})` 槽
  —— 能改「发给模型的内容」，但模型还是它自己调的
- **唯一能让她"就是小鱼"的路**：把独立模式的「模型连接」指向我们自己的本地代理，
  代理把请求转给 DSH 里小鱼的会话，回复原样返回

---

*最后更新：2026-11-10*
