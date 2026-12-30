#!/usr/bin/env node
/**
 * 从「上游原始源码」和「我们打过补丁的源码」生成标准 patch 文件。
 *
 * 做法：临时 git 仓库里先提交原始版，再覆盖成打过补丁的版本，git diff 出来。
 * 这样新增文件 / 修改文件都能正确表达，且路径是标准的 a/ b/ 前缀（-p1 可直接应用）。
 *
 * 用法：
 *   node tools/gen-patches.mjs                     # 生成全部
 *   node tools/gen-patches.mjs --only 0002         # 只生成某个
 *
 * 依赖：
 *   原始源码  <PRISTINE>/src          （npm 包解压后的 package/src）
 *   打过补丁  <PATCHED>/src           （upstream/src）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, cpSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'

const REPO_ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)))

function argValue(flag, fallback) {
  const idx = process.argv.indexOf(flag)
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback
}

const PRISTINE = argValue('--pristine', process.env.DSH_PET_PRISTINE || path.join(REPO_ROOT, '_work', 'pristine-0.4.15'))
const PATCHED = argValue('--patched', process.env.DSH_PET_PATCHED || path.join(REPO_ROOT, 'upstream'))
const OUT_DIR = argValue('--out', path.join(REPO_ROOT, 'patches'))

/** 补丁定义：一个补丁 = 一组文件 + 头部说明（0001 已由上游 0.4.14 修复并移除） */
const PATCHES = [
  {
    id: '0002',
    file: '0002-bridge-chat.patch',
    files: ['src/host/bridge-client.ts', 'src/host/plugin/chat-memory.ts', 'src/host/routes/chat.ts'],
    header: `# Patch 0002 —— 把对话交给「绑定的那个会话」（桥）
#
# 上游版本：dsh-pet 0.4.15
# 落点：src/host/bridge-client.ts（新增）
#       src/host/plugin/chat-memory.ts（改对话生成分支，兼容 0.4.14 读写拆锁与长期记忆召回）
#       src/host/routes/chat.ts（透传原始图片 rawImage）
#
# 为什么：独立模式自己存 memory.json、自己调模型 —— 那是一只全新的角色，
#         不是用户养的那条有记忆的鱼。用户要「桌面上的她就是 QQ/DSH 里那个她」，
#         而大多数养鱼插件都是单一会话 + 绑定 sessionId，所以必须走桥。
#
# 做法：生成阶段先读 <DSH_HOME>/dsh-pet/bridge.json；
#       配了桥 → POST <桥>/pet-bridge/chat（带 Authorization: Bearer <配对码>），
#                 拿回复当她的回复（text / action 都透传）；
#       没配桥 / 读文件失败 → 一字不改地走原来的 generateChat。
#       **未配置用户的行为完全不变。**
#
# bridge.json 形如：
#   { "url": "http://127.0.0.1:3080/pet-bridge", "pairingCode": "<43 位>" }
#   （url 写 <base>、<base>/pet-bridge 或 <base>/pet-bridge/chat 都认）
#
# 配对码由桥的 /pet-bridge/pair 页面显示；与网络拓扑无关（本机 / 局域网 / 域名都行）。
#
# 应用（在 dsh-pet 源码根目录）：
#   git apply 0002-bridge-chat.patch
#   npx tsdown
#
# 验证（不需要真 DSH，起一个假桥即可）：
#   node <repo>/plugin/test/bridge-e2e.mjs
#   实测 12/12：回复来自假桥、配对码正确带上、action 写进 anim 叶子、
#   配对码错时给可读报错、删掉配置后退回原来的 provider-missing。
`,
  },
  {
    id: '0003',
    file: '0003-bridge-ui.patch',
    files: [
      'src/standalone/server/bridge-repair.ts',
      'src/standalone/server/bridge-handler.ts',
      'src/standalone/request-security.ts',
      'src/standalone/request-security.test.ts',
      'src/standalone/server/respond.ts',
      'src/standalone/settings-page/script/ai.ts',
      'src/standalone/server/find-bridge.ts',
      'src/standalone/server/listener.ts',
      'src/standalone/settings-page.ts',
      'src/standalone/settings-page/chrome.ts',
      'src/standalone/settings-page/script/bridge.ts',
    ],
    header: `# Patch 0003 —— 设置页「连接 DSH」：人能一键连上自己的小鱼
#
# 上游版本：dsh-pet 0.4.15
#
# 落点：
#   src/standalone/server/bridge-handler.ts   （新增）保存/读取桥连接
#   src/standalone/server/find-bridge.ts      （新增）自动查找本机 DSH 端口
#   src/standalone/server/listener.ts         注册 /standalone-ai/bridge 与 /find-bridge
#   src/standalone/settings-page.ts           拼入卡片脚本
#   src/standalone/settings-page/chrome.ts    「连接 DSH」卡片
#   src/standalone/settings-page/script/bridge.ts （新增）卡片交互
#
# 用户看到的样子：
#   本机：选「这台电脑」→ 端口自动查出来 → 点「连接」。**一个数字都不用抄。**
#   内网：选「另一台」→ 填内网 IP → 端口自动/手填 → 点「连接」（配对码自动取）
#   公网：选「另一台」→ 填域名 → 填 6 位配对码 → 点「连接」
#
# 为什么本机/内网不用抄码：桥那边的配对页只对内网开放，桌宠自己去 127.0.0.1 或内网
# 地址取短码即可；公网自动取码等于公开凭据，所以必须人抄一次。
#
# 为什么需要自动查端口：DSH 桌面端的监听端口是动态的（实测用过 1835 / 13651 / 4352），
# 用户不可能知道。扫描只连 127.0.0.1，且只认回了 /pet-bridge/health 的服务。
# 并发必须 ≤50：开 400 会把连接池排队到全部超时，结果一个都探不到（实测踩过）。
#
# 应用：git apply 0003-bridge-ui.patch && npx tsdown
#
# 验证：
#   node probe-oneclick.mjs        # 从"未连接"开始，只点一次连接 → 已连接
#   node probe-modes2.mjs          # 本机/内网/域名 三种模式 UI 各自正确
#
`,
  },
  {
    id: '0004',
    file: '0004-http-tts.patch',
    files: [
      'src/host/voice/http-tts-impl.ts',
      'src/host/voice/http-tts.ts',
      'src/host/plugin/setup.ts',
      // 百炼（WebSocket 克隆音色）要 ws：openai 7.x 只把它标成 optional peer，
      // 干净安装不会有 → 必须由我们在 package.json 里显式声明
      'package.json',
      'src/host/config-concurrency.test.ts',
    ],
    header: `# Patch 0004 —— 独立模式接上 11 家第三方 TTS（含阿里云百炼克隆音色，融合 0.4.14 多槽注册表）
#
# 上游版本：dsh-pet 0.4.15
#
# 为什么：上游 0.4.14 内置了 Edge 与 DeepSeek 两家，但仍没有阿里云百炼克隆音色与
# 其余第三方 HTTP TTS；独立模式不加载外部插件，需将自定义 TTS 同步进多槽注册表。
#
# 落点：
#   src/host/voice/http-tts-impl.ts  （新增）11 家第三方 HTTP / 百炼 WS 合成实现
#   src/host/voice/http-tts.ts       （新增）读 voice.json + 同步/热切换多槽 VoiceProvider
#   src/host/plugin/setup.ts         （改）启动时注册桥 STT 并同步 voice.json / speech.json
#   package.json                     （改）显式声明 ws 依赖供阿里云百炼 WebSocket 使用
#
# 已接（11 家）：
#   dashscope_tts（阿里云百炼 WS 克隆音色）/ openai_tts / mimo_tts / minimax_tts /
#   volcengine_tts / fishaudio_tts / elevenlabs_tts / azure_tts / gemini_tts /
#   gsv_tts / gsvi_tts（内置留空时原生支持上游 Edge + DeepSeek 多音色）
#
# 配置：<DSH_HOME>/dsh-pet/voice.json
#   文件不存在 / providerId 为空 → 原样走上游 Edge / DeepSeek（零影响）
#   修改配置后通过 syncHttpTtsProvider + 清缓存热生效，不必重启。
#
# 应用：git apply 0004-http-tts.patch && npx tsdown
`,
  },
  {
    id: '0005',
    file: '0005-voice-ui.patch',
    files: [
      'src/standalone/server/provider-settings.ts',
      'src/standalone/server/voice-handler.ts',
      'src/standalone/server/speech-handler.ts',
    ],
    header: `# Patch 0005 —— 设置页「语音朗读」「语音识别」后端接口（保存即热生效）
#
# 上游版本：dsh-pet 0.4.15
#
# 为什么：0004/0006 把 11 家第三方 TTS 与 3 家第三方 STT 接进了多槽注册表，
# 但用户只能手写 voice.json / speech.json —— 这里补上设置页对应的读写与热生效接口。
#
# 落点（新增三个后端文件）：
#   src/standalone/server/provider-settings.ts  通用的第三方服务商配置读写、分服务商 profiles 与密钥掩码（__SAVED__）
#   src/standalone/server/voice-handler.ts      读写 <DSH_HOME>/dsh-pet/voice.json，保存后同步多槽 TTS 并清缓存
#   src/standalone/server/speech-handler.ts     读写 <DSH_HOME>/dsh-pet/speech.json，保存后同步多槽 STT
#
# 注意：路由接线（listener.ts / settings-page.ts / chrome.ts）在补丁 0003 里；
#       设置页卡片前端交互（globals.ts / provider-tables.ts）在补丁 0008 里。
#
# 密钥处理与上游 AI 设置一致：接口只回占位符 __SAVED__，保存时仅在同服务商下沿用旧密钥。
#
# 应用：git apply 0002..0005（按序）&& npx tsdown
#
# 验证：
#   GET  /standalone-ai/voice           → { providerId:'', fields:{}, providers:[11 家] }
#   POST /standalone-ai/voice {openai}  → voice.json 写入，回显 apiKey 是 __SAVED__
#   切回内置（providerId:''）            → 清空激活服务商并保留 profiles，走上游内置 Edge / DeepSeek
#   GET  /standalone-ai/speech          → { providerId:'dsh_local'|..., providers:[4 家] }
#
`,
  },
  {
    id: '0006',
    file: '0006-http-stt.patch',
    files: [
      'src/host/voice/http-stt-impl.ts',
      'src/host/voice/http-stt.ts',
    ],
    header: `# Patch 0006 —— 独立模式接上 3 家第三方语音识别（STT，融合 0.4.14 多槽注册表）
#
# 上游版本：dsh-pet 0.4.15
#
# 为什么必须打补丁：上游的识别来自「宿主自带的 speechToText」，而那只有 DSH 插件模式才有。
# 独立模式里 BUILTIN_SPEECH_ID='dsh' 实际上不存在 —— 录音识别完全不通；
# 独立模式又不加载第三方插件，speech.register 也走不通，只能自己挂。
#
# 已接（3 家远端）：
#   whisper          OpenAI 标准 POST /audio/transcriptions（multipart）
#   xinference_stt   同 whisper（Xinference 也提供 OpenAI 兼容接口）
#   mimo_stt         音频以 base64 塞进 /chat/completions 的 messages
#
# 未接（要跑本地 Python 进程，不在 HTTP 这一层）：
#   whisper_local / sensevoice_local
#
# 配置：<DSH_HOME>/dsh-pet/speech.json
#   { "providerId": "whisper",
#     "fields": { "apiBase": "https://api.openai.com/v1", "apiKey": "sk-...", "model": "whisper-1" } }
#   文件不存在 / 坏了 → 当作没配，行为与未配置一致（独立模式下就是不可用）
#
# 注意：setup.ts 的接线在补丁 0004 里（同一个文件同时挂 TTS 与 STT）。
#
# 应用：git apply 0001..0006（按序）&& npx tsdown
#
# 验证（不需要真 Key）：node mock-stt.mjs 18798 起假识别服务，
#   写 speech.json 指向它 → POST /dsh-pet-7340/voice/hear
#   实测：{"ok":true,"text":"这是假识别服务返回的一句话"}
#
`,
  },
  {
    id: '0007',
    file: '0007-bridge-stt-and-dialog-mode.patch',
    files: [
      'src/host/voice/bridge-stt.ts',
      'src/host/dialog-mode.ts',
    ],
    header: `# Patch 0007 —— 用「所连 DSH 的识别」当桥 STT（bridge-dsh 多槽实现）+ 对话方式可选
#
# 上游版本：dsh-pet 0.4.15
#
# 两件事：
#
# ① STT 不再必须买云端 Key
#    本地用户必然开着 DSH（QQBot 就跑在里面，关了连会话都没有），而 DSH 本来就带识别
#    （SenseVoice 等），用户很可能已经启用并装好依赖。那桌宠就没必要再买 Key、再装引擎：
#    音频递给桥，桥用 DSH 的 speechToText 转成文字还回来。
#    零配置（连上桥就自动用），云端那 3 家退化成"想换更好的/想离线"时的可选项。
#    实测：POST /pet-bridge/hear（静音 WAV）→ 3 秒 → OK，桥日志 hear → 空文本（正确）。
#
# ② 对话方式由用户选，不猜
#    「跟她聊」= 说的话进 DSH 那个会话（bridge，默认）
#    「自己的 AI」= 原作者方案：桌宠自己存记忆、自己调模型（own）
#    存 <DSH_HOME>/dsh-pet/dialog.json；没配过时按"桥连上了就走桥"，与打补丁前一致。
#
# 接线（chat-memory / bridge-handler / http-stt / 设置页）在 0002/0003/0005/0006 里，
# 因为那些文件本来就承载对应功能；本补丁只加两个新文件。
#
# 应用：git apply 0001..0007（按序）&& npx tsdown
`,
  },
  {
    id: '0008',
    file: '0008-settings-integration.patch',
    files: [
      'src/standalone/settings-page/script/provider-tables.ts',
      'src/standalone/settings-page/script/globals.ts',
      'src/standalone/settings-page/globals.test.ts',
      'src/standalone/settings-page/script/widgets.ts',
      'src/standalone/settings-page/script/boot.ts',
      'src/standalone/settings-page/style.ts',
    ],
    header: `# Patch 0008 —— 把语音与对话开关并进上游设置卡片（保留 0.4.14 余额/环境/记忆/DeepSeek 音色）
#
# 上游版本：dsh-pet 0.4.15
#
# 之前的做法是另开「语音朗读」「语音识别」两张独立卡片 —— 结构是错的：
# 上游**本来就有**「语音」卡片（globals.ts 的 voiceCard），那才是补语音输出的地方。
#
# 现在改成：
#   「语音」卡片   ← 在里面加「语音服务商」（内置 edge + 10 家）+ 该家字段
#                   再在音色/音量/三个播报开关之后加「语音识别」（默认用本机 DSH 的识别）
#   「全局开关」   ← 加「默认对话」：走 DSH 绑定会话 / 走桌宠自己的 LLM 模型
#                   并标注：碎碎念、余额查询、任务通知依赖桌宠自己的模型配置
#   「连接 DSH」   ← 只负责连桥，不再塞对话方式
#   「模型连接」   ← 就是"桌宠自己的 AI"的配置（上游原样，不动）
#
# 新增文件 provider-tables.ts 是两张服务商表（id 与字段名必须与 host/voice/*
# 里各适配器读的一致，放一处才不会两边漂）。globals.ts 是上游文件，这里加了
# 服务商选择、字段渲染、配置读写三个助手。
#
# 应用：git apply 0001..0008（按序）&& npx tsdown
`,
  },
  {
    id: '0009',
    file: '0009-ready-beacon.patch',
    files: [
      'src/host/bridge-ready.ts',
      'src/host/routes/types.ts',
      'src/host/routes/state.ts',
      'src/host/index.ts',
    ],
    header: `# Patch 0009 —— 渲染端就绪报到 + 启动即自愈连桥 + 语音/识别多槽路由接线
#
# 上游版本：dsh-pet 0.4.15
#
# 解决的现象：桌宠刚启动那十几秒，桥推来的气泡看不到。
#   原因不是丢包 —— HTTP 能回 200，但 Electron 窗口还在加载、渲染端画不出来，
#   而气泡只停留 8 秒，等窗口好了它已经过期。
#
# 做法（两件事）：
#
# ① 启动即确保连上桥（主人提的「自愈后的连接状态」）
#    host 启动时跑一次 repairBridge()：探一次，探不通就自动扫端口并改写 bridge.json。
#    所以 DSH 重启换了端口，桌宠一启动就自己修好，不必等用户去开设置页。
#    实测日志：[dsh-pet] 桥已就绪：http://127.0.0.1:10166/pet-bridge
#
# ② 渲染端真的能画了才向桥报到
#    判断依据不是猜的：前端每 1 秒轮询 /state，**宿主第一次收到 /state 就是渲染进程已在跑**。
#    在 host/routes/state.ts 的 rest==='state' 分支加一个可选钩子 onSurfaceAlive，
#    index.ts 把它接到 bridge-ready.ts → POST <桥>/ready。
#    桥收到 ready 才开始推气泡；未就绪期间推的会攒下最后一条，就绪后补发。
#    只报一次，失败退避 60 秒再试；没配桥就置位不再试。
#
# 实测：重启桌宠后桥日志出现「pet ready → 开始推气泡」（没有人工触发）。
#
# 应用：git apply 0001..0009（按序）&& npx tsdown
`,
  },
  {
    id: '0010',
    file: '0010-renderer-chat-timeout.patch',
    files: ['runtime/electron-helper/main/bridge.js', 'src/shared/chat/send.ts'],
    header: `# Patch 0010 —— 渲染端 /chat 请求超时从 45s 放宽到 185s
#
# 上游版本：dsh-pet 0.4.15
#
# 现象：从桌宠对话框发消息，界面报「出错」（日志 'bridge request timeout'），
#       但实际对话已经通了、气泡随后也出来了 —— 看起来自相矛盾。
#
# 根因：runtime/electron-helper/main/bridge.js 里渲染端 → 宿主的请求有 45 秒硬兜底。
#       桥接模式下 /chat 要等她那一轮真正回复（会话 resume + 模型生成），经常超过 45 秒，
#       于是界面先超时报错，宿主随后才把回复/气泡补上。
#
# 修法：只对 /chat 放宽到 185 秒（与桥的等待上限 180s 对齐）；
#       其它请求（config/state 等）保持 45 秒不变 —— 那些本来就该秒回。
#
# 应用：git apply 0001..0010（按序）
`,
  },
  {
    id: '0012',
    file: '0012-poke.patch',
    files: ['src/host/routes/poke.ts', 'src/host/routes/index.ts', 'src/host/routes/local-resources.ts', 'runtime/electron-helper/sprite/input.js'],
    header: `# Patch 0012 —— 戳一下（三连戳）+ 宿主 /poke 与本地资源代理
#
# 上游版本：dsh-pet 0.4.15
# 行为（复刻旧加强版）：
#   · 5 秒内连戳 3 次才算"被戳了"（单击/双击只播点击回应动画）
#   · 触发 → 渲染端 POST 宿主 /poke → 宿主转发 DSH 桥 POST /pet-bridge/poke
#     → 桥往绑定会话投一条「主人刚才连着戳了你好几下」→ 她用 pet_say 回一句
#
# 为什么经宿主中转：渲染端跨端口会被 CORS 拦；配对码只存在桌宠自己的 bridge.json。
# 没配桥 / 桥不可达 → 返回 ok:false + 原因，渲染端静默（不影响点击手感）。
`,
  },
  {
    id: '0013',
    file: '0013-move-anim-timeline.patch',
    files: [
      'src/host/motion-cue.ts',
      'src/host/motion-cue.test.ts',
      'src/host/anim.ts',
      'src/client/chat/actions.ts',
      'src/shared/chat/dialog.ts',
      'src/host/routes/motion.ts',
      'src/host/routes/motion.test.ts',
      'src/shared/state.ts',
      'src/shared/menu/tree.ts',
      'runtime/electron-helper/main/ipc.js',
      'runtime/electron-helper/sprite/motion.js',
      'runtime/electron-helper/sprite/init.js',
      'runtime/electron-helper/sprite/playback.js',
      'runtime/electron-helper/sprite/menu.js',
      'runtime/electron-helper/events.js',
    ],
    header: `# Patch 0013 —— 移动按动画时间轴驱动（复刻 2026-11-09 定稿的移动系统）
#
# 上游版本：dsh-pet 0.4.15
# 背景：上游走路系统只插值 X（walk.ts 里 Y 恒取起始值），竖向/斜向只能"漂移"。
#       旧加强版的做法是 moveByAnimation：位移按【动画元素的时间轴】推进，
#       起手原地 → 迈步段推进 → 收势到位，两者同时结束。
#
# 本补丁：
#   · POST /position 新增可选 anim 字段（host/motion-cue.ts + routes/motion.ts）
#   · shared/state.ts 的 readPosition 透出 anim（缺省不加字段）
#   · runtime/electron-helper/sprite/motion.js
#       - 新增 moveByAnimation(rx, ry, animName)：换源播动画 + 位移交给驱动
#       - startMoveDrive 改为按 el.currentTime 插值（lead/tail/travelSec/cutAtEnd，双轴）
#       - el.duration 未就绪时等 loadedmetadata，绝不拿 10.09 兜底
#       - 不加速动画（定稿：倍速会让动作又快又笨）
#   · runtime/electron-helper/events.js：applyPositionLeaf 有 anim 就走 moveByAnimation
#
# 参数以 runtime/electron-helper/sprite/motion.js 和 HANDBOOK 第 12 节为准，补丁头不抄数字。
# 横移前设 facing（往哪走朝哪，否则"反着跑"）。
#
# ── 2026-11-22 追加：本补丁同时修复「右键对话发送后输入框不关」──────────────
# 为什么落在 0013：src/shared/chat/dialog.ts 与 sprite/menu.js 本来就在 0013 的清单里。
#   构建产物 runtime/electron-helper/shared-core.js 由补丁 0021 携带。
# 现象：右键「对话」→ 输入 → 回车 → 消息确实发出去了、回复气泡也来了，
#   但那个输入框一直杵在桌面上不消失（只能点弹窗外或按 Esc 才关）。
# 原因：收窗挂在 /chat 的**回执**上（dialog.ts 里 if (state.ok) onOk()），
#   而桥接模式下一次 /chat 要等她那一轮真正回完（host/plugin/chat-memory.ts →
#   chatViaBridge，上限 185s，见 src/host/bridge-client.ts），一轮三五分钟很常见 →
#   回执先超时失败（main/bridge.js 的 185s 兜底），气泡却由桥自己推、照旧到，
#   于是「回复到了、输入框还留着」。
# 修法：把「该收窗了」拆成两种语义 ——
#   · closeOnSend=true（右键菜单这条一次性入口）：请求一发出就收窗，失败用气泡报
#     （menu.js 的 onSendFailed → showWhisper），回复照旧走气泡 + 说话动画；
#   · closeOnSend=false（缺省；网页端桌宠卡片仍是这条）：等回执成功再关，与上游一致。
#   常驻输入框是另一个窗口（0016 的 chat-box.js），语义仍是"不关"，两边不冲突。
# 顺手加固：close() 把 root.remove() 提到 dom.dispose() 之前并包 try/catch ——
#   清理里任一环节抛错都不该让弹窗留在屏幕上（原来会连 onClose 一起跳过，弹窗假死）。
# 验证：右键「对话」→ 输入 → 回车 → 输入框立刻消失、控制台出现「对话已发送」；
#   随后回复气泡 + 说话动画照旧；桥超时的话会弹一条气泡说明原因（不再无声）。
`,
  },
  {
    id: '0014',
    file: '0014-shot-cache-storage.patch',
    files: [
      'src/host/storage-paths.ts',
      'src/host/storage-paths.test.ts',
      'src/client/settings/locales/zh.ts',
      'src/client/settings/locales/en.ts',
    ],
    header: `# Patch 0014 —— 「卸载与存储」里显示读图截图缓存
#
# 上游版本：dsh-pet 0.4.15
# 背景：读图能力（pet_screenshot）会把整屏截图落在 %TEMP%\\dsh-pet-shots，
#       虽然已按「保留最近 3 张 + 1 小时过期」自动清理，但用户在本机的
#       「设置 → 卸载与存储」里应能看到这条路径、也能手动删。
# 做法：storageEntries 增加 shotCache 条目（os.tmpdir()/dsh-pet-shots），
#       zh/en 文案各加 storage.shotCache。
`,
  },
  {
    id: '0015',
    file: '0015-screenshot-scope.patch',
    files: [
      'src/shared/types.ts',
      'src/host/config/constants.ts',
      'src/host/config/merge.ts',
      'src/host/config/save.ts',
      'src/host/config/validate.ts',
      'src/standalone/settings-page/script/pets.ts',
    ],
    header: `# Patch 0015 —— 聊天弹窗「截取屏幕」范围与常驻对话框做成全局开关
#
# 上游版本：dsh-pet 0.4.15
# 需求（主人 2026-11-12）：桌宠设置 →「全局开关」卡片里加一项，跟「默认对话对象」同一张卡；
#   多屏用户截全桌面，单屏/低配用户可切回只截当前屏。
# 落点：
#   shared/types.ts               GlobalConfig.screenshotScope
#   host/config/constants.ts      GLOBAL_DEFAULT_KEYS 增加 screenshotScope
#   host/config/validate.ts       topFieldValid: 'current' | 'all'
#   host/config/merge.ts          内置默认没有该键 → EXTRA_GLOBAL_KEYS 显式透传
#   host/config/save.ts           白名单读写（未传则透传保留）
#   settings-page/script/pets.ts  pickGlobals / petsBody 带上 screenshotScope
#   （设置界面那一行在 0008 的 globals.ts 里，见 g-shot-scope）
`,
  },
  {
    id: '0016',
    file: '0016-persistent-chat-box.patch',
    files: [
      // —— 独立常驻对话框本体（上游没有这两个文件）——
      'runtime/electron-helper/chat-box.html',
      'runtime/electron-helper/chat-box.js',
      // —— 主进程：建这个窗口 / 配置轮询 / 麦克风权限 ——
      'runtime/electron-helper/main.js',
      'runtime/electron-helper/main/windows.js',
      'runtime/electron-helper/preload.js',
      // —— DSH 插件设置页那个开关（原有文件里没有归属的部分；0.4.14 不再改 hear.ts）——
      'src/client/settings.ts',
      'src/client/settings/config/http.ts',
      'src/client/settings/config/http.test.ts',
      'src/client/settings/config/read.ts',
      'src/client/settings/global-card.ts',
      'src/client/settings/global-card.test.ts',
      'src/client/settings/locales/de.ts',
      'src/client/settings/locales/es.ts',
      'src/client/settings/locales/fr.ts',
      'src/client/settings/locales/ja.ts',
      'src/client/settings/locales/pt.ts',
      'src/client/settings/locales/ru.ts',
    ],
    header: `# Patch 0016 —— 桌面常驻对话框（独立窗口）
#
# 上游版本：dsh-pet 0.4.15
# 需求（主人 2026-11-13）：
#   1. 桌面上常驻一个对话输入框：可拖动、可关闭、外观与右键「对话」那个弹窗一致。
#      它是**独立窗口**（不是挂在宠物窗口里的 DOM）—— 挂宠物身上会跟着宠物跑。
#   2. 关闭入口是浮在卡片右上角外的小 X；点它同时把配置改成 false（设置页开关同步）。
#   3. 发图 / 截图 / 粘贴 / 拖拽 / 按住说话 五项能力逐项对齐原本的对话弹窗。
#   4. 设定页加「桌面常驻对话框」开关；改了不用重启（主进程每 5 秒对一次配置）。
#
# 关键技术点（都是踩过的坑，别再改回去）：
#   · 独立窗口是 file:// 页面，自己 fetch 会带 Origin: null，被宿主跨站校验 403
#     → 所有宿主请求走 IPC（preload 的 petBridge.petChat），令牌只留主进程
#   · 图片编码对齐 src/shared/chat/encode.ts：预算 640KiB / 长边 2048 / 质量阶梯 / 小图原样发
#   · 录音必须 AudioContext({sampleRate:16000}) + await ctx.resume()，否则一个样本都不来
#   · 按住说话要 setPointerCapture，否则鼠标移出按钮就收不到 pointerup（"松开不停止"）
#   · 判断"要不要再建一个对话框"只能看模块级句柄，不能靠 windows 表（它不在那张表里，
#     否则每 5 秒轮询都会新建一个，桌面堆出一排框）
#
# 语音识别也跟着桥走（0.4.14 改为多槽 SpeechRegistry 注册，不再改 host/voice/hear.ts）：
#   0007 的 host/voice/bridge-stt.ts 将桥识别注册为多槽 provider（bridge-dsh），直调 <桥>/hear；
#   0004 的 host/plugin/setup.ts 启动时挂入 bridge-dsh 并同步 speech.json；
#   0009 的 host/index.ts 按 speech.json 与桥状态路由到 bridge-dsh 或第三方 HTTP STT。
#   设置页那个「用所连 DSH 已经开好的识别」现在会显示当前桥地址，并每 5 秒跟随。
#
# 注意：本补丁只带「上游原本没有的代码」与「原本无归属的文件」。
# 下面这些改动落在它们各自的文件里，会随原补丁一起生效（不是遗漏）：
#   0013  runtime/electron-helper/main/ipc.js   常驻对话框的 IPC 转发 + 能力探测
#   0013  src/shared/chat/dialog.ts             弹窗常驻模式 + 拖动 + 右上角小 X
#   0007  src/host/voice/bridge-stt.ts          多槽桥识别 provider（bridge-dsh → <桥>/hear）
#   0004  src/host/plugin/setup.ts              启动时注册 bridge-dsh 并同步 speech.json
#   0009  src/host/index.ts                     接线：多槽 TTS/STT 路由
#   0015  src/host/config/{constants,merge,save,validate}.ts   alwaysShowChatBox 配置项
#   0015  src/standalone/settings-page/script/pets.ts          读写 alwaysShowChatBox
#   0008  src/standalone/settings-page/script/globals.ts       「桌面常驻对话框」开关 + 地址跟随
#   0008  src/standalone/settings-page/script/provider-tables.ts  「所连 DSH」文案
#   0003  src/standalone/settings-page.ts       渲染时拼当前桥地址
`,
  },
  {
    id: '0017',
    file: '0017-bubble-long-text-wrap.patch',
    files: [
      'runtime/electron-helper/sprite/bubble.js',
      'runtime/electron-helper/index.html',
      // [2026-11-22] 以前漏了：sprite.js 不在任何补丁、也不在自检里，导致它的改动进不去补丁而无人发现
      'runtime/electron-helper/sprite.js',
    ],
    header: `# Patch 0017 —— 气泡按可用高度动态限行（--pet-bub-lines）+ 长文本折行保护
#
# 上游版本：dsh-pet 0.4.15
# 症状（主人 2026-11-17 截图）：她说的话一多、尤其带一条长 URL 时，整段文字
#   比气泡白底还宽，一行行「跑出对话框」，链接那行最严重。短句不带长链接就正常。
# 根因：对话回复/碎碎念/工作状态文本被塞进 .pet-bub-row（display:flex）。
#   纯文本成为 flex 的「匿名项」，其最小宽度 = 最长不可断词（那条 URL）；
#   flex-shrink 缩不到最小宽度以下 → 匿名项宽度 = URL 宽 > 气泡 max-width，
#   于是所有行都按这个超宽排布，白底（max-width 收口）包不住文字。
#   overflow-wrap:break-word 不减小 min-content，救不了 flex 匿名项。
# 修法：纯文本行改用块级 .pet-bub-line（display:block）。块级宽度 = 气泡内容宽，
#   文本自然折行，长链接由 .pet-bubble 既有的 overflow-wrap:break-word 断开。
#   余额行（多 span 需要 space-between）保留 .pet-bub-row 的 flex，不动。
# 落点：
#   sprite/bubble.js   work / whisper 两个槽的文本行 className 改 pet-bub-line
#   index.html         新增 .pet-bub-line{display:block}（div 默认即块级，显式声明意图）
# 验证：broadcast 一条「长中文 + 长 URL」测试气泡，截图确认全部文字收在白底内、
#   URL 折成两行（2026-11-17 实测通过）。
`,
  },
  // [P0-4 2026-11-22] 补齐构建链：上游 npm 包里 package.json 声明了
  //   "build:desktop-core": "node scripts/build-desktop-core.mjs"，但 tarball 里
  //   **没有这个脚本文件**（scripts 目录只有 ensure-electron.mjs）。
  // 后果：按 README 装完跑 npm run build 会 ENOENT；而 shared-core.js 是
  //   src/shared 的构建产物（Electron 直接加载它），不构建就还是旧产物
  //   （缺 noMove/loop 支持、对话超时还是 60s）→ pet_move 静默无效、设置不生效。
  // 修法：把这个脚本纳入补丁（纯新增文件），README 补「打完补丁必须构建」。
  {
    id: '0018',
    file: '0018-build-desktop-core-script.patch',
    files: ['scripts/build-desktop-core.mjs'],
    header: `# Patch 0018 —— 补齐上游缺失的 build-desktop-core 脚本
#
# 上游版本：dsh-pet 0.4.15
#
# 症状：npm 包里 package.json 有 "build:desktop-core": "node scripts/build-desktop-core.mjs"，
#   但 scripts 目录只有 ensure-electron.mjs，没有 build-desktop-core.mjs。
#   全新安装后 npm run build:desktop-core 直接 ENOENT。
#
# 为什么必须修：runtime/electron-helper/shared-core.js 是 src/shared 打包出的
#   classic script（window.PetShared），Electron 直接加载它，不经过 tsdown。
#   不构建就意味着 src/shared 的所有修改（noMove/loop 叶子、对话超时 185s 等）
#   在新装机器上完全不存在：pet_move 被旧 readPosition 拒绝而静默无效，
#   对话超时还是 60 秒会误报。
#
# 落点：scripts/build-desktop-core.mjs（新增文件，与我们的 upstream 一致）
# 配套：README 的安装步骤必须包含构建（npm run build 或 build:desktop-core + bundle）。
`,
  },
  // [漏网补丁 2026-11-22] Devin 审计发现：以下两个 runtime 文件有改动，但不在
  //   任何补丁的 files 里，也不在 RUNTIME_PATCHED_FILES 里 —— 干净安装会静默
  //   丢掉修复。这和当初 sprite.js 漏掉是同一个病根：自检只对 runtime/ 下
  //   固定清单做逐字节比对，清单外的文件永远不会被发现。
  //   · constants.js      P2-17：__dshPetDebug.errors 上限 50 条，防长期运行吃内存
  //   · main/displays.js  P1-12：换屏/改分辨率后把聊天框挪回屏内、且不占任务栏
  {
    id: '0019',
    file: '0019-missed-runtime-fixes.patch',
    files: [
      'runtime/electron-helper/constants.js',
      'runtime/electron-helper/main/displays.js',
    ],
    header: `# Patch 0019 —— 补回两个漏网文件的修复
#
# 上游版本：dsh-pet 0.4.15
#
# 症状：这两个文件的改动不在任何补丁里，全新安装后修复静默消失：
#   · constants.js      __dshPetDebug.errors 无上限，长期运行（尤其渲染端
#                       反复报错时）会一直吃内存
#   · main/displays.js  换屏/改分辨率后聊天框可能跑到屏幕外，或占住任务栏
#
# 为什么必须修：这跟当初 sprite.js 漏掉是同一个病根 —— gen-patches.mjs 的
#   自检对 src/ 比较全树，但对 runtime/ 只比固定清单里的 7 个文件，
#   清单外的改动永远不会被发现。本补丁把这两个文件纳入 files，
#   并同步加入 RUNTIME_PATCHED_FILES，让自检覆盖到它们。
#
# 落点：runtime/electron-helper/constants.js
#       runtime/electron-helper/main/displays.js
`,
  },
  // [P0-5 2026-11-22] 端到端验证发现：上游 npm 包（dsh-pet-0.4.7.tgz）根本没带
  //   tsdown.config.mjs 和 tsconfig.json —— 顶层只有 LICENSE / package.json /
  //   README.md / cordis.patch.yml。后果：按 README 跑 `npx tsdown` 直接
  //   "FATAL No input files"，lib/ 全靠历史残留；新用户装不上。
  //   两个文件都是上游原版（无我们的改动标记），照原样补回即可。
  {
    id: '0020',
    file: '0020-missing-build-configs.patch',
    files: ['tsdown.config.mjs', 'tsconfig.json'],
    header: `# Patch 0020 —— 补齐上游 tarball 漏发的构建配置
#
# 上游版本：dsh-pet 0.4.15
#
# 症状：npm pack 出来的 tarball 顶层只有 LICENSE / package.json / README.md /
#   cordis.patch.yml，没有任何构建配置。按 README 执行 npx tsdown 会直接报：
#     [tsdown] FATAL  No input files, try "tsdown <your-file>" instead
#   → lib/ 不会重建，装出来的是旧产物或空目录。
#
# 为什么必须修：这两个文件是 tsdown 构建的唯一入口定义（三份配置：浏览器半侧
#   client→lib/client.js、宿主半侧 index→lib/index.js、独立模式
#   standalone→lib/standalone.js，含 @deepseek-ai/* 外部化与 standalone shims
#   alias）。缺了它们，新用户根本无法从源码构建出可用的包。
#
# 落点：tsdown.config.mjs（新增，上游原版 6.8KB）
#       tsconfig.json（新增，上游原版 0.6KB）
#
# 验证：干净 0.4.7 + 全部补丁 → npm i → npx tsdown 应成功产出 lib/（5 个入口）
`,
  },
  // [2026-11-22] 「右键对话发送后输入框不关」的修复，源码在补丁 0013（dialog.ts + menu.js），
  //   但 Electron 真正加载的是构建产物 runtime/electron-helper/shared-core.js ——
  //   它从来没进过任何补丁（0018 只补了生成它的脚本）。结果：不跑 build:desktop-core
  //   的安装，跑的是上游 0.4.7 那份旧 bundle（/chat 超时还是 60s、没有 closeOnSend），
  //   源码改了也不生效。本补丁把这份产物纳入补丁与自检，和当初 constants.js / sprite.js
  //   漏掉是同一类洞：补丁说改了、装出来没改。
  {
    id: '0021',
    file: '0021-shared-core-bundle.patch',
    files: ['runtime/electron-helper/shared-core.js'],
    header: `# Patch 0021 —— 打包产物 runtime/electron-helper/shared-core.js（含右键对话收窗与 185s 超时）
#
# 上游版本：dsh-pet 0.4.15
# 落点：runtime/electron-helper/shared-core.js
#       （由 src/shared 打包出的 classic script，Electron 直接加载它；
#         源码侧改动在补丁 0013 的 src/shared/chat/dialog.ts + sprite/menu.js）
#
# 【现象】（主人 2026-11-22）
#   右键桌宠 → 「对话」→ 出现输入框 → 打字 → 回车。
#   消息其实发出去了、她的回复气泡/说话动画也照常出现，
#   但那个输入框**一直留在桌面上不消失**，只能点弹窗外或按 Esc 才关。
#   （normal 行为：回车发送 → 输入框消失 → 回复用气泡显示，上游 menu.js 注释就是这么写的）
#
# 【原因】
#   收窗挂在了 /chat 的**回执**上：
#     src/shared/chat/dialog.ts  →  bindSend:  sendChat(...).then(s => { if (s.ok) onOk() })
#                                                              onOk = close() + onSent()
#   而桥接模式下这一次 /chat 要等她那一轮真正回完才应答：
#     src/host/plugin/chat-memory.ts   await chatViaBridge(bridge, ..., CHAT_TIMEOUT_MS)
#     src/host/bridge-client.ts        export const CHAT_TIMEOUT_MS = 185_000
#     runtime/electron-helper/main/bridge.js   /chat 单独 185s 兜底（超时即 reject）
#   她一轮（截图 → 看图 → pet_go → 复核）三五分钟很常见 —— bridge.js 里的注释自己写着
#   「超过 CHAT_TIMEOUT_MS（185s）的回合仍会报超时、回复照旧走气泡」。
#   于是：回执先失败（或不回），气泡却已经到了 → 输入框永远不关。
#   ★ 这是**我们自己的回归**：0.4.7 原本发送期间 input.disabled=true（等回执时界面是"忙"，
#     关窗晚也说得通）；2026-11-12 改成"发送即成功、不等回复"（立刻清空输入框 + 提示已发送），
#     但收窗仍然留在回执上 —— 输入框看着空闲、实际在等一条几分钟后才到的回执。
#
# 【修法】
#   1) 「该收窗了」拆成两种入口语义（dialog.ts 新增 closeOnSend / onSendFailed 两个可选入参）：
#      · closeOnSend=true  —— 右键「对话」这条一次性用法：**请求一发出就收窗**（用完即收），
#                             失败原因改走 onSendFailed（桌面用气泡报：menu.js → showWhisper），
#                             回复照旧走 /state 的 say 叶子（气泡 + 说话动画），展示路径一字未改。
#      · closeOnSend=false —— 缺省，网页端桌宠卡片仍是这条：等回执成功再关，与上游行为一致。
#      常驻输入框是另一个入口（补丁 0016 的独立窗口 chat-box.js），它仍然"发完还留着"，
#      两者语义不冲突、互不影响。
#   2) 顺手加固 close()：把 root.remove() 提到 dom.dispose() 之前，并给清理包 try/catch。
#      原来清理里任一环节抛错都会跳过 root.remove() **和 onClose()** → 弹窗假死
#      （视觉上留着、chatMount 还以为开着，再点「对话」也打不开新的）。
#
# 【为什么这个补丁是 bundle】
#   shared-core.js 是 src/shared 的构建产物，Electron 直接加载，不经过 tsdown。
#   它此前**不在任何补丁里**，所以干净安装跑的是上游旧产物（/chat 超时 60s、
#   没有 noMove/loop、没有 closeOnSend）—— 源码改了也不生效。
#   本补丁把它纳入补丁 + 自检清单（RUNTIME_PATCHED_FILES），与 constants.js / sprite.js
#   那两次漏网是同一个病根。产物由 npm run build:desktop-core 生成，源码是唯一真值：
#   以后改 src/shared 一定要重新构建 + 重新生成补丁，否则这里会退回旧逻辑。
#
# 验证：
#   · node tools/gen-patches.mjs → 自检「✓ 完全一致」
#   · 打完全部补丁直接跑（不必先构建）：右键「对话」→ 输入 → 回车
#     → 输入框立刻消失，控制台出现「[dsh-pet] 对话已发送 pet=main」
#     → 随后回复气泡 + 说话动画照旧出现
#     → 桥超时/没配模型时，会弹一条气泡说明原因（不再无声无息）
#   · 网页端桌宠卡片的对话弹窗行为不变（仍等回执成功才关）
`,
  },
  {
    id: '0022',
    file: '0022-tray-reset-position.patch',
    files: [
      'runtime/electron-helper/main/tray.js',
      'runtime/electron-helper/renderer.js',
      'src/host/desktop-tray.test.ts',
    ],
    header: `# Patch 0022 —— 系统托盘驻留图标新增「回到初始位置」入口
#
# 上游版本：dsh-pet 0.4.15
# 需求：防止用户把桌宠拖丢到屏幕外、多屏拔屏后找不回，或被别的窗口遮挡时找不到右键菜单。
#       原版只在宠物本体的右键菜单里有「回到初始位置」（goHome），走丢时根本点不到宠物本体。
#
# 做法：
#   · runtime/electron-helper/main/tray.js
#       createTray 接收可选 onResetPosition 回调；当至少有一只桌面可见宠物时，
#       在系统托盘菜单分隔线下方显示「回到初始位置」，点击触发复位。
#   · runtime/electron-helper/renderer.js
#       订阅 petBridge.onResetPosition(geo)：先同步最新显示器几何，再停掉拖拽/飞行/移动、
#       清掉会话内偏移（customPos）与去重缓存（_lastFitKey），复用 sprite 原生 goHome() 回到主屏初始角落。
#   · src/host/desktop-tray.test.ts
#       补充托盘「回到初始位置」显示与隐藏契约测试。
#
# 注意：以下接线改动落在其最早归属补丁 0016 里（遵循单文件单补丁规则）：
#   0016  runtime/electron-helper/main/windows.js  新增 resetPositions()（清去重缓存 + 派发 pet:reset-position + 拉回置顶可见）
#   0016  runtime/electron-helper/main.js          createTray 传入 onResetPosition: petWindows.resetPositions
#   0016  runtime/electron-helper/preload.js       暴露 petBridge.onResetPosition
`,
  },
  {
    id: '0023',
    file: '0023-app-mode-support.patch',
    files: [
      'src/app/router.ts',
      'src/app/main.ts',
      'src/app/router.test.ts',
    ],
    header: `# Patch 0023 —— 独立打包应用（dsh-pet.exe / lib/app.js）完整支持加强版路由与固定首选端口
#
# 上游版本：dsh-pet 0.4.15
# 为什么需要：
#   上游发布的绿色独立包（dsh-pet-win-x64.zip / mac / linux）入口是 lib/app.js（src/app/main.ts + router.ts），
#   不经过 lib/standalone.js 的 listener.ts，且包内不带 node_modules。
#   未接通前，给官方绿色包打补丁后设置页的「连接 DSH 桥」「语音」「语音识别」接口会 404，
#   阿里云百炼克隆音色在无 node_modules 环境下也会因找不到 ws 而失败。
#
# 做法：
#   · src/app/router.ts     挂载 /standalone-ai/{bridge,find-bridge,voice,speech} 四条加强路由；
#                           startRouter 支持可选 port / host（首选端口被占用时优雅回落随机端口 0）。
#   · src/app/main.ts       默认首选端口 18755（可由 DSH_PET_PORT 覆盖），支持 DSH_PET_HOST=0.0.0.0。
#   · src/app/router.test.ts 补充四条加强路由的鉴权与可用性契约测试。
#   · tsdown.config.mjs（在 0020 中）app 入口 noExternal 加入 ws，使 lib/app.js 零 node_modules 也可运行百炼 WS TTS。
`,
  },
  {
    id: '0024',
    file: '0024-position-picker-multimonitor-bounds.patch',
    files: ['runtime/electron-helper/main/position-picker.js'],
    header: `# Patch 0024 —— 修复 Windows 多屏下「指定位置」选点窗被钳制到主屏尺寸
#
# 上游版本：dsh-pet 0.4.15
#
# 现象：多显示器 Windows 环境下点击「指定位置」选点，点击主屏空白处桌宠却跑到副屏，
#       且主屏下方区域点不到选点窗（取消无反应或点透到桌面）。
#
# 根因：runtime/electron-helper/main/position-picker.js 在 new BrowserWindow(...) 里传了
#       enableLargerThanScreen: true，但该参数在 Windows 下不生效。
#       创建窗口时尺寸被钳制为主屏尺寸（如 2560x1392），而 hull 为多屏并集（如 6840x1920, y=-489），
#       导致选点页用 event.clientX / window.innerWidth 计算出错误归一化比例（如 1280/2560 而非 1280/6840），
#       且超出主屏高度下沿（y > -489+1392）的区域根本不在选点窗内。
#
# 修法：在 new BrowserWindow(...) 之后及 ready-to-show 显示前后检查实际 getBounds()，
#       若与 hull 不一致则显式调用 win.setBounds(hull) 铺满整个工作区并集。
#
# 验证：Electron 43.3.0 / win32 10.0.26300 四屏实测（hull = {x:0, y:-489, width:6840, height:1920}）：
#       修复前 window bounds/innerWidth = 2560x1392；
#       修复后 bounds/content/innerWidth/innerHeight 全部为 6840x1920 (screenX=0, screenY=-489)，
#       模拟点击主屏 (1280, 600) 映射回 (1280.0, 600.0)。
`,
  },
]

const onlyIdx = process.argv.indexOf('--only')
const only = onlyIdx >= 0 ? process.argv[onlyIdx + 1] : null

let generated = 0
for (const p of PATCHES) {
  if (only && !p.id.startsWith(only)) continue

  const tmp = mkdtempSync(path.join(tmpdir(), 'patches-'))
  try {
    // 1. 空仓库
    execFileSync('git', ['init', '-q'], { cwd: tmp })
    execFileSync('git', ['config', 'core.autocrlf', 'false'], { cwd: tmp })
    execFileSync('git', ['config', 'user.email', 'x@x'], { cwd: tmp })
    execFileSync('git', ['config', 'user.name', 'x'], { cwd: tmp })

    // 2. 只放这个补丁涉及的文件（原始版），提交
    //    上游**不存在**的文件（我们新增的）不要建占位 —— 不建才会在 diff 里表现为 new file，
    //    否则 git apply 会当成"修改已存在的文件"而报 No such file or directory。
    for (const rel of p.files) {
      const src = path.join(PRISTINE, rel)
      if (!fs.existsSync(src)) continue
      const dst = path.join(tmp, rel)
      mkdirSync(path.dirname(dst), { recursive: true })
      cpSync(src, dst)
    }
    execFileSync('git', ['add', '-A'], { cwd: tmp })
    // 全是新文件的补丁（如 0005）：原始版没有任何文件，允许空提交
    execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'base'], { cwd: tmp })

    // 3. 覆盖成打过补丁的版本
    for (const rel of p.files) {
      const src = path.join(PATCHED, rel)
      const dst = path.join(tmp, rel)
      if (!fs.existsSync(src)) {
        console.log(`  ! ${rel} 在 patched 里不存在，跳过`)
        continue
      }
      mkdirSync(path.dirname(dst), { recursive: true })
      cpSync(src, dst)
    }

    // 4. git diff（新增文件要 git add 才会出现在 diff 里）
    execFileSync('git', ['add', '-A'], { cwd: tmp })
    let diff = ''
    try {
      diff = execFileSync('git', ['diff', '--cached', '--unified=6'], { cwd: tmp, encoding: 'utf8' })
    } catch (e) {
      diff = String(e.stdout || '')
    }

    if (diff.trim() === '') {
      console.log(`  ! ${p.id} 没有差异，跳过`)
      continue
    }

    mkdirSync(OUT_DIR, { recursive: true })
    const out = path.join(OUT_DIR, p.file)
    writeFileSync(out, p.header + '\n' + diff, 'utf8')
    const lines = (p.header + '\n' + diff).split('\n').length
    console.log(`  ✓ ${p.file}  ${lines} 行，涉及 ${p.files.length} 个文件`)
    generated += 1
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}


// ── 整树自检 ─────────────────────────────────────────────────────────────
// 为什么必须有：补丁只按"我列的文件"生成，我改过但忘了列的文件就不会进补丁 ——
// 结果是能 apply、但装上就崩（radioRow 未定义、样式类不存在这种事）。
// 这里把全部补丁按序打到干净源码上，再与我们的 patched 树做**全树逐文件对比**
// （覆盖 src/、runtime/、scripts/、package.json、tsdown.config.mjs、tsconfig.json），一个字节都不能差。
{
  // 顺便检查补丁清单里是否有重复归属的文件
  const seen = new Map()
  for (const p of PATCHES) {
    for (const rel of p.files) {
      if (seen.has(rel)) {
        console.error(`  ✗ 文件 ${rel} 同时出现在 ${seen.get(rel)} 与 ${p.id}！`)
        process.exitCode = 1
      }
      seen.set(rel, p.id)
    }
  }

  const { execFileSync: run } = await import('node:child_process')
  const tmp = mkdtempSync(path.join(tmpdir(), 'patch-selfcheck-'))
  try {
    for (const dir of ['src', 'runtime', 'scripts']) {
      if (fs.existsSync(path.join(PRISTINE, dir))) {
        cpSync(path.join(PRISTINE, dir), path.join(tmp, dir), { recursive: true })
      }
    }
    for (const topFile of ['package.json', 'tsdown.config.mjs', 'tsconfig.json']) {
      if (fs.existsSync(path.join(PRISTINE, topFile))) {
        cpSync(path.join(PRISTINE, topFile), path.join(tmp, topFile))
      }
    }
    run('git', ['init', '-q'], { cwd: tmp })
    const files = fs
      .readdirSync(OUT_DIR)
      .filter((f) => f.endsWith('.patch'))
      .sort()
    for (const f of files) {
      run('git', ['apply', path.join(OUT_DIR, f)], { cwd: tmp })
    }
    // 全树对比（src / runtime / scripts / 顶层配置文件）
    const walk = (root) => {
      if (!fs.existsSync(root)) return []
      const out = []
      const dfs = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name)
          if (entry.isDirectory()) dfs(full)
          else out.push(full.slice(root.length + 1).replace(/\\/g, '/'))
        }
      }
      dfs(root)
      return out.sort()
    }
    const compareText = (aP, bP) => {
      const a = fs.readFileSync(aP, 'utf8').replace(/\r\n/g, '\n')
      const b = fs.readFileSync(bP, 'utf8').replace(/\r\n/g, '\n')
      return a === b
    }
    for (const topFile of ['package.json', 'tsdown.config.mjs', 'tsconfig.json']) {
      const aP = path.join(PATCHED, topFile)
      const bP = path.join(tmp, topFile)
      if (!fs.existsSync(aP) && !fs.existsSync(bP)) continue
      const ok = fs.existsSync(aP) && fs.existsSync(bP) && compareText(aP, bP)
      console.log(ok ? `  ✓ ${topFile} 一致` : `  ✗ ${topFile} 不一致！`)
      if (!ok) process.exitCode = 1
    }
    for (const dir of ['runtime', 'scripts', 'src']) {
      const mine = walk(path.join(PATCHED, dir))
      const theirs = walk(path.join(tmp, dir))
      const missing = mine.filter((f) => !theirs.includes(f))
      const extra = theirs.filter((f) => !mine.includes(f))
      const diffs = mine.filter((f) => theirs.includes(f) && !compareText(path.join(PATCHED, dir, f), path.join(tmp, dir, f)))
      if (dir === 'src') {
        console.log(`\n【整树自检】打完补丁的结果 vs 我们的 ${dir}/：`)
      } else {
        console.log(`【目录自检】${dir}/：`)
      }
      console.log(`  文件数 ${mine.length} / ${theirs.length}，缺失 ${missing.length}，多余 ${extra.length}，差异 ${diffs.length}`)
      if (missing.length > 0 || extra.length > 0 || diffs.length > 0) {
        for (const f of missing.slice(0, 20)) console.log('    - 缺失:', f)
        for (const f of extra.slice(0, 20)) console.log('    + 多余:', f)
        for (const f of diffs.slice(0, 20)) console.log('    ≠ 差异:', f)
        process.exitCode = 1
      } else {
        console.log('  ✓ 完全一致（能 apply 就等于能用）')
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

console.log(`\n生成 ${generated} 个补丁 → ${OUT_DIR}`)
