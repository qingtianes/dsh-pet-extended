# dsh-pet-plus：0.4.7 的纯插件增强包（方案定稿）

> 目标：**发布一个"加强补丁"**，用户装官方 `dsh-pet@0.4.7` 后再装它即可。
> **不改上游任何文件**，上游升级后本插件照常工作。
> 状态：方案已用实测证据确认可行性。日期：2026-11-10

---

## 一、为什么能做到"零修改"

0.4.7 对第三方开放了两类接口（实测自包内文档 `API.md` / `CORDIS-API.md` / `openapi.yaml`）：

### 1. HTTP 动作接口（`/dsh-pet-7340/*`）

| 接口 | 用途 | 我们要的参数 |
|---|---|---|
| `POST /broadcast?pet=` | 外部文本 → 气泡（不生成） | `text` `image` `duration` `anim` `speak` |
| `POST /anim?pet=` | 点播动画 | 名字或 `url`、`facing`，回 `playbackId` |
| `GET /playback/{id}?wait=&timeout=` | **播放回执（可挂起等待）** | 正好是我们的任务队列所需 |
| `POST /position?pet=` | 挪位置 | `x` `y` `mode=line` + **`duration` 毫秒** |
| `GET /state` | 读全量状态（含每只宠物位置/动画/气泡） | 起点坐标、当前动画 |
| `POST /sleep` `/wake` `/chat` `/whisper` | 睡觉 / 叫醒 / 对话 / 碎碎念 | 可选复用 |

### 2. Cordis 宿主服务（`ctx.get('petApi7340')`）

| 成员 | 用途 |
|---|---|
| `voice.register({id, name, synthesize})` | **注册我们的 13 家 TTS** |
| `voice.list()` | 确认是否生效 |
| `speech.register({id, name, transcribe})` | **注册我们的 5 家 STT** |
| `balance.register({id, fetch})` | 自定义余额（备用） |
| `memory.register({id, recall, capture})` | 自定义记忆（备用） |

**结论：我们所有"重"功能都有官方槽位，不需要改上游。**

---

## 二、我们的功能 → 实现位置对照

| 功能 | 实现方式 | 需改上游？ |
|---|---|---|
| `pet_say(text, mood, bubble_only)` | 插件选动作名 → `/broadcast`（`anim` 联动、`speak` 控制念不念） | ❌ |
| `pet_action(name)` | `/anim` → `GET /playback/{id}?wait=1` 等播完 | ❌ |
| `pet_move(direction)` | 读 `/state` 起点 → 算目标 → 插件自己夹取 → `/position(mode=line, duration=…)` | ❌ |
| 10 个方向（含 4 斜向） | 插件算 dx/dy | ❌ |
| `toward`（原地踏步） | `/anim` 播踏步，不动位置 | ❌ |
| **情绪通道（20 类）** | 插件内置 mood → 动作名映射表 | ❌ |
| **移动同步动画时长** | 插件按动画起势/迈步段算出 `duration` 传给 `/position` | ❌ |
| **贴边内缩 `edgeInset`** | 插件按 `/state` 的显示器几何自己夹坐标（`/position` 允许半身出屏） | ❌ |
| **任务队列（串行 + 播放回执）** | 插件内部队列 + `/playback?wait=` | ❌ |
| **13 家 TTS** | `voice.register(...)` 逐家适配 | ❌ |
| **5 家 STT** | `speech.register(...)` | ❌ |
| 戳一下（连戳 3 下） | 插件提供 `/pet-plus/poke` 路由 → 注入会话（复用现有逻辑） | ❌ |
| 移动中不打断 | 队列串行即可（气泡等队列轮到再发） | ❌ |

**唯一放弃的**：上游渲染层没有"走路动画随位移同步播放"，我们用「`/anim` 播走路 + `/position` 同时移动 + 时长算法对齐」组合近似，效果接近，代码在插件侧。

---

## 三、交付物结构

```
dsh-pet-plus/                     ← 要发布到 GitHub 的仓库
├── package.json                  name: dsh-pet-plus（Cordis 插件）
├── cordis.patch.yml              挂载声明
├── lib/
│   ├── index.js                  插件入口：注册工具 / 服务 / 路由
│   ├── pet-api.js                对 dsh-pet 的 HTTP 客户端封装
│   ├── tools.js                  pet_say / pet_action / pet_move
│   ├── mood.js                   20 类情绪 → 动作名
│   ├── queue.js                  串行队列 + 播放回执等待
│   ├── geometry.js               方向 → 目标坐标 + 贴边夹取
│   ├── voice/                    13 家 TTS 适配（voice.register）
│   └── speech/                   5 家 STT 适配（speech.register）
├── README.md                     安装方式（先装 dsh-pet，再装本插件）
└── NOTICE-assets.md              素材授权说明（若分发素材）
```

**用户安装方式**（两种）：

```bash
# A. npm
dsh plugin install dsh-pet-plus

# B. 手动
把本目录放进 <DSH_HOME>/profiles/<profile>/node_modules/dsh-pet-plus/
并在配置的 bundles 里加 "dsh-pet-plus"，重启 DSH
```

---

## 四、依赖与前提

| 项 | 说明 |
|---|---|
| 宿主 | DSH ≥ 0.2.1（有 tools/webServer 服务） |
| 上游 | `dsh-pet` ≥ 0.4.7（`/broadcast` 的 `speak`、`/position` 的 `duration`、`petApi7340` 服务） |
| 缺上游时 | 插件自检：`ctx.get('petApi7340')` 拿不到 → 记一条警告，工具调用返回明确错误，不崩 |

---

## 五、与我们现在那套的关系

| | 现在（dafeiyu-pet-app） | 新方案（dsh-pet-plus） |
|---|---|---|
| 形态 | 独立 Electron 应用 | **纯 DSH 插件** |
| 上游 | 重写过（0.3.8 基底 +959/-51 行） | **零修改** |
| 升级 | 极难 | 换个 npm 包即可 |
| 发布 | 只能自己用 | **可以公开发布** |
| 功能 | 全套（TTS/ASR/移动/情绪/设置） | 上面那张表（含 TTS/ASR/移动/情绪） |
| 缺 | — | 上游自带的待办/睡觉/喂食/聊天 → **直接白捡** |

**现在那套保留不动**，作为参考和功能对照（用户明确要求）。

---

## 六、实施顺序

| 步 | 内容 | 验收 |
|---|---|---|
| 1 | 插件骨架 + `pet-api.js`（能读到 `/state`、能 `/anim`） | 桌宠动一下 |
| 2 | 三个工具（say/action/move）+ 队列 | 模型能驱动她说话/动作/走动 |
| 3 | 情绪表 + 移动时长算法 + 贴边夹取 | 与现有效果对齐 |
| 4 | TTS 注册（先接 3 家：edge/dashscope/openai） | 能出声 |
| 5 | STT 注册（先接 1 家） | 能听 |
| 6 | README + NOTICE + 打包发布 | GitHub 仓库可安装 |

---

## 七、待确认

1. **插件命名**：`dsh-pet-plus` / `dafeiyu-pet-plus` / 其他？
2. **工具名**：沿用 `pet_say` / `pet_action` / `pet_move`？（和现在一致，用户无感迁移）
3. **TTS 优先接哪几家**：edge（免 key）必接，其余按你常用排序
4. **要不要带素材**：本插件不带素材（用上游的）；情绪映射只引上游已有的动作名

---

*参考：上游 0.4.7 已解压在 `upstream/`，可随时对照文档与源码。*
