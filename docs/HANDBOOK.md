# 桌宠加强版 · 操作手册（agent 必读）

> 这份文件是**给下一个 agent 看的操作手册**，不是项目历史。
> 每条都来自踩过的坑；动手前先读它，别去 1MB 的 `CHANGELOG_WORK.md` 里翻。
> 最后更新：2026-11-11 21:20（本次修正了"移动=像素不是比例"这个致命误解）

---

## 0. 三十秒上手

```
项目根   F:\dsh-pet-extended
上游源码 upstream/            ← dsh-pet@0.4.14 npm 包解出来的 TS 源码（纯净基线在 _work/pristine-0.4.14）
补丁集   patches/             ← 21 个 patch，按序 git apply 到纯净 0.4.14
补丁器   tools/patcher/       ← Windows 单文件 GUI 补丁器（build-patcher.ps1 → dist/*.exe）与 tools/patch-asar.mjs
桥插件   E:\DHS\dsh-pet-bridge  ← DSH 插件（工具注入 + 气泡推送 + /pet-bridge/*）
测试家   test-home/           ← 桌宠独立模式的数据目录（DSH_HOME）

桌宠启动（独立模式）：
  cd F:\dsh-pet-extended\upstream
  $env:DSH_HOME="F:\dsh-pet-extended\test-home"; $env:DSH_PET_PORT="18755"
  $env:DSH_PET_ELECTRON_DIST="E:\dsh-home\electron"
  node lib/standalone.js --port 18755
（旧加强版 dafeiyu-pet-app 在 18740，别动它 —— 主人还在用）
```

---

## 1. ⚠️ 改代码前必须知道的三层结构

```
① 网页版（React）        src/client/**          ← 只在浏览器里跑，桌面窗口不用它
② 桌面渲染层（手写 JS）  runtime/electron-helper/sprite/**  ← 桌面窗口真正加载的
   └ 入口 index.html 依次加载：shared-core.js → sprite.js → sprite/motion.js
     → sprite/playback.js → sprite/input.js …（**不是** React 客户端）
③ 宿主（Node）           src/host/**            ← HTTP 路由、写 state 叶子
```

**血泪教训**：改 `src/client/pet/card/*` 对桌面那只**完全无效**。桌面要改就改 `runtime/electron-helper/sprite/*`。

---

## 2. ⚠️ 构建必须跑两个（少一个就白改）

```powershell
cd F:\dsh-pet-extended\upstream
npx tsdown                          # → lib/*.js（宿主 + 网页客户端）
node scripts/build-desktop-core.mjs # → runtime/electron-helper/shared-core.js
```

`shared-core.js` 是 `src/shared/**` 的产物，**tsdown 不管它**。只跑 tsdown → 桌面端拿到的还是旧 shared-core（新增字段一律读不到，表现为"改了没生效"）。

---

## 3. ⚠️⚠️ 移动：步长是【像素】，不是归一化比例

`/position` 的坐标是**分轴归一化**：x 除以 hull 宽，y 除以 hull 高。

```
本机外接矩形：HULL_W = 6840, HULL_H = 1920

要"往某方向走 R 像素"：
  dx = R / HULL_W      例如 R=500 → 0.0731
  dy = R / HULL_H      例如 R=500 → 0.2604   ← 与 dx 差 3.56 倍！

❌ 错误写法：把同一个比例（如 0.03）同时加到两轴
   → 横向 205px、纵向 58px，屏幕上成扁长方形（2026-11-11 踩了一整天）
✅ 正确写法：先定像素 R，再两轴各自除以自己的分母
```

**10 个方向**：`left/right/up/down` + 4 斜向 + `center`（回常用位置）+ `toward`。
**toward 不参与闭环测试**：它只播「原地漂浮踏步」，并**允许动画自身的真实位移**（约 5px），**不许用 /position 锁死**。

**动画选择**（见 CHANGELOG 2026-11-09 定稿）：
```
竖直(上/下)      原地漂浮踏步   起势0.5s  位移=距离/150px·s  到点即停
水平短距(<420px) 螃蟹走路       起势2s 收势2s  位移覆盖动画迈步段
水平长距         原地左转奔跑   起势1.75s 收势4.8s
不加速动画（主人明确否决倍速）
横移前必须设 facing，否则"反着走"（看起来像倒着跑）
```

**位置驱动**：`runtime/electron-helper/sprite/motion.js` 的 `moveByAnimation()` +
`startMoveDrive()`（按 `el.currentTime` 插值，支持 Y 轴 / travelSec / cutAtEnd）；
`el.duration` 未就绪时**等 loadedmetadata**，不准拿 10.09 兜底。

---

## 4. 移动验收：8 方向正方形（唯一正确的测法）

```powershell
cd F:\dsh-pet-extended
$env:DSH_HOME="F:\dsh-pet-extended\test-home"; $env:DSH_PET_PORT="18755"
node tools\test-square-8dir.mjs           # 走 205px + 跑 500px
node tools\test-square-8dir.mjs walk      # 只走
node tools\test-square-8dir.mjs run       # 只跑
```

规矩（都是踩出来的）：
```
· 起点固定 = 主屏中心 (0.187, 0.55)。用"当前位置"当中心 → 贴边起步会被边界夹掉
· 每个方向：跑 R 像素 → 等动画播完 → 回中心(instant) → 等 3 秒 → 下一个
· 判定按【像素】：主轴 |Δ| 与 R 差 <15%；非主轴 <20px
· 用比例判定（dx≈dy≈step）会把"竖向只有 28%"的错误盖住
历史实测：走 8/8（每轴 205px，边长 410px 方）、跑 8/8（每轴 500px，边长 1000px 方）
```

---

## 5. DSH 桥插件（E:\DHS\dsh-pet-bridge）

```
两份副本，改完必须同步：
  源仓库    E:\DHS\dsh-pet-bridge\lib\
  运行中    E:\dsh-home\profiles\desktop\node_modules\dsh-pet-bridge\lib\
重载：给 E:\dsh-home\profiles\desktop\cordis.patch.yml 追加一行 "# reload-HH:mm:ss"
工具签名：execute(args, ctx) —— ctx.agent 用来判定"是不是绑定会话"，7 个工具（pet_say / pet_action / pet_move / pet_where / pet_go / pet_hug / pet_screenshot）都要接 ctx
```

**poke（戳一下）**：5 秒内连戳 **3 次**才算被戳；渲染端 `sprite/input.js notifyPoke()`
→ 宿主 `/poke`（`src/host/routes/poke.ts`）→ 桥 `/pet-bridge/poke` → 投进绑定会话。

**气泡**：`pet_say` 不弹气泡（只演动作）；气泡正文一律由那一轮**完整回复**产生；
若她整轮只有 pet_say 没正文，`dispatch.js` 用 `__petBridgeLastSay` 兜底。
`BUBBLE_MAX = 240`（60 会把长回复截断）。

---

## 6. 补丁工作流

```
改 upstream/ 源码  →  node tools/gen-patches.mjs
  · 自动 diff 出 patches/00NN-*.patch 并做整树自检（打完后与 upstream 逐文件比对）
  · 自检必须全绿："完全一致（能 apply 就等于能用）"
  · runtime/ 下被改的手写文件也纳入自检（bridge.js / sprite/motion.js / sprite/input.js / events.js）
新补丁要加进 tools/gen-patches.mjs 的数组（id/file/files/header）
⚠️ 一个文件只能出现在一个补丁里，否则 apply 冲突（0011 曾因此被合并进 0013）
```

---

## 7. 上下文的正确来源（按优先级）

```
① 本手册（先读这个）
② docs/GAP-加强版差距清单.md        还缺什么功能
③ docs/INSTALL-新用户.md            安装步骤（含 sessionIdleTimeout=0 等必做项）
④ plugin/README.md                  旧插件的 API 规格（10 方向/gait/返回 anim 等）
⑤ docs/CHANGELOG_WORK.md            只做历史查证，不要从头读（1MB+）
⑥ 会话原文（压缩过就搜不出来）：解 zstd 帧再 grep，方法：
   E:\dsh-home\sessions\--E-DHS--\session-*\session.v4.jsonl.zstd（多帧，逐帧 zstdDecompressSync）
```

**规矩：任何"以前是怎么做的"疑问，先搜会话原文 + 旧实现，禁止凭印象自创。**
2026-11-11 就是因为忘了"像素换算法"，自创了比例版测试，来回折腾三个小时。

---

## 8. 已知的坑（每条都真踩过）

```
· ELECTRON_RUN_AS_NODE=1 会让 electron.exe 退化成纯 node → "启动即退"假故障
· dsh-pet 的 /anim **会校验名字**；mood 词（开心/元气…）不是动画名，要映射到真实动作
· pet_* 工具是全局注册，新会话会扮演桌宠 → 必须用 ctx.agent 精确闸门
· QQBot 的回信目标只在内存里：DSH 重启后要先在 QQ 说一句；sessionIdleTimeout=0 防 30 分钟回收
· 桥 resume 会话会 dispose，可能让 QQBot 的 record 失效 → allowResume 默认 false
· /position 的 x/y 归一化分母不同（见第 3 节），这是本文件最重要的一条
```

---

## 9. 工具契约（2026-11-11 对话复现时踩的）

```
· output.schema 必须声明返回值里的每一个字段
  返回 { ..., anim } 但 schema 没写 anim → DSH 直接判
  "tool \"pet_move\" returned invalid output: \"value.anim\" is not a declared property"
  （严格校验，不是警告；模型会看到这句报错）

· 同一函数里 const 的声明顺序必须早于使用
  const speed = ... wantRun ... 写在 const wantRun = ... 之前 → TDZ 报
  "Cannot access 'wantRun' before initialization"

· 验收方式：**必须从对话驱动**（让她自己调工具），不能只测 /position 原始接口。
  2026-11-11 就是靠三条对话（右走/上走/右上跑）抓出上面两个 bug 的。
  期望：右 dx≈205px、上 dy≈-205px、右上跑(distance 0.08) dx≈dy≈547px
```

## 10. ⚠️ 工具 render 的签名是 `render(args, res)`

```
render(args, res)
  args = 工具**入参**（模型调用的参数）
  res  = 工具**返回值**（execute 的返回对象）

模型只能读到 render 输出的文本 —— output.schema 里的 JSON **不会**直接给模型看。
所以想让模型看到某个字段，必须把它拼进 render 的文本里。
```

2026-11-11 踩的坑：`pet_where` 里写了 `render: (args) => ...` 想展示坐标，
拿到的是入参（这工具没入参）→ 模型永远看到 `(?, ?)`，以为"读不到位置"。
改成 `render: (args, res)` 后立刻正常，她自己报出了 `(343, 1398)px 朝 left`。

配套约定（本项目的做法）：
- `pet_where`  → 报 像素坐标 / 归一化 / 朝向 / 画布尺寸 / 一步多少像素
- `pet_move`   → 报 方向 / 步态（走或跑） / 步长px（相对发步，不轮询回报落点坐标；读落点用 `pet_where`，闭环到位用 `pet_go`）
- `pet_action` → 报 动作名 / 是否播完
这样模型可以"读 → 算 → 走 → 再读"闭环，不必靠猜。

## 11. Agent 自由导航（2026-11-11 实现）

```
目标：让 Agent 在对话里自由决定她去哪儿，动作连贯（不是"播完动作再滑过去"）。

链路：
  pet_where        读位置(x/y/xPx/yPx/facing/画布尺寸/每步像素)
  pet_go(x, y)     绝对坐标移动：≥420px 自动跑、动画**循环播放**、轮询到位后回报真实落点
  pet_move(dir)    相对走一步（10 方向 + gait）

循环播放机制（sprite 原生）：
  playback.js switchTo(name, once)
    once=false → el.loop=true, onended=restartLoop   ← 无限循环
    once=true  → 播一次就 handleEnded
  moveByAnimation(rx, ry, anim, loop=true)：
    loop 模式 = 动画循环 + 位移按「距离÷速度」控时（跑 240px/s、走 110px/s），到点收回待机
    非 loop  = 位移吃动画 lead→tail 迈步段（11-09 定稿行为）

/position 的 loop 字段链路（要四层透传，漏一层就不生效）：
  routes/motion.ts：loop: o.loop
  motion-cue.ts   ：decidePosition 校验 → PositionDecision.loop → positionLeafData 写出
  shared/state.ts ：readPosition 透出 loop
  sprite/events.js：applyPositionLeaf → s.moveByAnimation(x, y, anim, hit.loop === true)

实测（对话驱动）：
  起点 (342,1056)px  → pet_go(0.30,0.30) → 落点 (2052,576)px
  误差 0px，位移 Δ(1710,-480)px，动画「原地左转奔跑（循环）」

对话里暴露过的四个坑（都只在这个层出现）：
  ① queue is not defined   → 桥里是 schedule()，不是 queue.push()
  ② api is not defined     → 桥里没有旧 plugin 的 api 对象，位置一律 /pose 原始请求
  ③ missing required property value.x/y → output.schema 必填项要跟"错误分支也返回"对齐
  ④ 长距离不循环 = 播完 10 秒动画还在滑 → 必须 loop

---

## 12. 一次性走 / 跑 参数定稿（2026-11-12 00:44 主人口测逐轮校准）

| 指令 | 方向 | 动作（素材） | 起势 lead | 位移窗口 | 收势 tail | 合计 |
|---|---|---|---|---|---|---|
| 走 | 水平 / 斜向 | 开心小跑 | 1.0s | 6.3s | 2.74s | 10.04s |
| 走 | 上 / 下 | 原地漂浮踏步 | 0.8s | 45px·s⁻¹（205px≈4.56s） | 0（到位即切） | — |
| 跑 | 水平 / 斜向 | 螃蟹走路 | 1.5s | 5.84s | 2.7s | 10.04s |
| 跑 | 上 / 下 | 开心小跑 | 1.3s | 5.74s | 3.0s | 10.04s |

要点：
- 全部素材实测时长 **10.04 秒**（ffprobe）；"合计"= 起势+位移+收势 必须等于动画全长才算"播完"。
- 收势的可见性靠"到位后延迟 tailSec 再切待机"实现（见 `startMoveDrive` 的 `pinAfterTail`）。
- 竖直方向要区分走/跑：走 = 原地漂浮踏步（45px·s⁻¹、无收势）；跑 = 开心小跑（上面那组）。
- 水平/斜向的跑用的是 `螃蟹走路`（主人指定），它的配置参数被实测表覆盖（lead 2→1.5、tail 2→2.7）。
- 全量 8 方向验收：走 8/8、跑 8/8（步长 205px / 547px，误差 0）。

⚠️ 这些数字是**主人肉眼校准**的，不是算法推出来的。以后不要用帧差/公式"优化"它们；
要改必须让主人逐轮看效果（三次、每次回原点）。

---

## 13. toward 的 noMove 语义（2026-11-12 00:55 补回）

**旧加强版定义**（`dafeiyu-pet-app/runtime/sprite.js:2029`）：
> 不位移的点播：原地踏步（朝屏幕跑来 / 要抱抱）这类 —— 只播动画，窗口不动。
> 它属于 moves 池，但调用方明确要求 noMove，不能走 tryMove（那会真的挪位置）。

**新桌宠原来漏了这段移植**，后果：toward 发 `noMove:true` → 被忽略 → 「原地漂浮踏步」
按 moves 池动画走 tryMove → 窗口随机挪 40~120px（实测 -41px），回执又因 /pose 滞后显示 0，看着像"错乱"。

**完整链路（必须四层都通，少一层就失效）**：
```
桥  runTask 的 action 分支       → /anim body 带 noMove:true
宿主 routes/motion.ts            → decideAnim({ noMove: o.noMove })
宿主 host/anim.ts                → AnimDecision.noMove
共享 shared/state.ts readAnim    → 叶子透出 noMove:true
渲染 events.js applyAnimLeaf     → 重建对象时带上 noMove（**最容易漏的一层**）
渲染 sprite/menu.js              → if (leaf.noMove === true) { playOnce(); return }（跳过 tryMove）
```

实测：`/anim {name:'原地漂浮踏步', noMove:true}` → 8 秒采样窗口位移 **0px**；toward 同样 0px。
⚠️ 真机验证方法：不要只看回执（/pose 有滞后），要 sampling `pose` 看窗口坐标变不变。

---

## 14. 自主导航闭环（2026-11-12 01:10 打通）

能力链（全部实测通过）：

```
① pet_screenshot   截整个虚拟桌面（6840×1929）→ PNG 路径 + 坐标换算规则
② read_image       她会话里有这个工具（实测能看图）→ 自己判断窗口在哪
③ 换算             normalizedX = 像素x/6840，normalizedY = 像素y/1920
④ pet_where        读当前位置
⑤ pet_go(x,y)      跑过去（长距离自动循环侧身急躁跑）
⑥ pet_screenshot + read_image 复核：确认真的到了那个位置
```

实测（主人指令："跑到抖音视频窗口旁边去，不要问我坐标"）：
```
截图 → 判断抖音窗口 x 85~670、y 765~1227（原图像素）→ 中心 (378,996)
目标：站窗口右侧外 x≈925、y≈995 → 归一化 (0.135, 0.518)
pet_where 起点 (3686, 960)
pet_go → 回执落到 (923, 995)
再截图确认：已在视频窗口右侧壁纸区、没压住播放器
pet_where 终值 (868, 995)
```

⚠️ 已知偏差：pet_go 回执 923 vs pet_where 实测 868（55px ≈ 半个身位）。
**以 pet_where 为准**；pet_go 的落点回执底层仍受 /pose 快照影响，明天要修"位置源真实性"。

约定：
- 截图保存到 `%TEMP%\dsh-pet-shots\`，只留最近 5 张
- 图像尺寸以工具返回的 width/height 为准（可能被模型侧缩放，需按比例换算）

---

## 15. 对话窗口发图（2026-11-12 01:45 打通，真传输不是外挂）

链路（图片真的随 HTTP 传到会话，非本地路径）：

```
对话框截图/上传
 {mediaType, data(base64)}
   ↓ ①桌宠宿主 src/host/routes/chat.ts admitImage
      没有附件服务（standalone）时不拒绝 → admitted.raw 透传
   ↓ ②src/host/bridge-client.ts chatViaBridge(cfg, text, timeout, image)
      body 带 { text, wait:true, image:{mediaType,data} }
   ↓ ③桥 lib/routes.js  MAX_BODY_BYTES 64KB → 12MB；解析 body.image
   ↓ ④桥 lib/index.js injectUserText(text, image)
      ctx.get('attachments').saveImage({data,mediaType}) → ref
      createUserMessage({ content:[{type:'text'},{type:'image',attachment:ref}] })
      agent.followup(message)
```

实测（桌宠 /chat 带 31KB JPEG）：
```
桥日志：injectUserText 图片已存附件: sha256:8326ed4d…
她的回复：准确描述出四块屏布局、窗口、桌宠位置、任务栏，
          并主动说"压到 800 宽读不出文字，要读字得给原图"
```

关键认知：
- 用的是 **DSH 平台 API**（attachments 服务 + createUserMessage 的 image 块），
  不是 QQBot 的工具；**任何 DSH 会话**（web/CLI/桌面/QQ）都能走这条路。
- 硬条件：桥必须跑在 DSH 里（`ctx.get('attachments')` 存在）；目标会话模型支持视觉。
- 图片字节不进 session log，只留附件引用（与 QQBot 收图同机制）。

---

## 16. 2026-11-12 新增的四个工具/行为

### pet_action 改成「等播完再返回」
- 桥 `tools.js`：`/anim` 回 `playbackId` 后挂 `GET /playback/<id>?wait=ended,cancelled,failed&timeout=10000`
  （宿主单次最多挂 10s，循环等，上限 90s），返回 `{finished,status,waitedMs}`。
- 实测：优雅女仆舞 `status=ended 9924ms`；原地漂浮踏步 `status=ended 10064ms`；她说"跳完了，9.9 秒"。

### pet_hug（完整「过来抱抱」）
- 流程：`System.Windows.Forms` 读光标+虚拟桌面 → 归一化 `(x-vsX)/vsW,(y-vsY)/vsH`（对任意显示器布局都成立）
  → `/position` 侧身急躁跑过去 → `/anim {name:'原地漂浮踏步',noMove:true}` → 等播完。
- 实测：光标 (3333,1074) → 位移 1411px → 落地 (3093,1222) → 抱抱。
- 注意：`/pose` 返回**顶层 `{x,y,facing}`**，不要再套 `.pose`（踩过：位移恒 0px）。
- 桥注入给她的「可用工具」规则文本里必须点名 `pet_hug`，否则模型仍会拆成 pet_go+pet_action。

### 截图范围（全局开关）
- 配置全局字段 `screenshotScope: 'all' | 'current'`，设置 →「全局开关」卡里选（补丁 0015）。
- `all`：主进程按显示器出 JPEG 瓦片（`tiles[] + virtual + expected`），渲染端 canvas 按坐标拼一张，上限 3840 宽。
- `current`：只截宠物所在屏（原行为）。
- 加固：display_id 匹配不到时按顺序回退未用 source；渲染端按比例居中绘制（不拉伸）+ 缺屏 console.warn。

### 多屏截图兼容性备注
- 混合 DPI/竖屏：几何按 DIP 换算，比例居中，不拉伸；4K 那块可能略糊。
- 虚拟显示驱动可能给黑瓦片；缺屏有日志。

---

## 17. ⚠️ 插件重装会覆盖桥（2026-11-12 02:35 事故）

现象：`/pet-bridge/*` 全部 404、桥日志停在 02:35；原因是**插件管理器重装插件时把
`profiles/desktop/node_modules/dsh-pet-bridge` 换成了 npm 上另一个同名插件**
（`wsxwj123/dsh-plugins` 的 cc-pet 版，完全没有我们的路由/工具）。

恢复（已验证）：
1. 把本仓库 `E:\DHS\dsh-pet-bridge\lib\*`、`package.json`、`cordis.patch.yml` 覆盖回
   `E:\dsh-home\profiles\desktop\node_modules\dsh-pet-bridge\`
2. 往 `profiles\desktop\cordis.patch.yml` 末尾加一行注释触发热重载（4 秒内生效）
3. 验证：`GET http://127.0.0.1:1981/pet-bridge/sessions` 应回 200

**结论：以后任何插件重装之后，都必须重做上面第 1 步**（或改用从本仓库安装）。
被覆盖的 npm 版已备份在 `profiles\desktop\node_modules\_dsh-pet-bridge.upstream-0.1.0`。
