/**
 * 「连接 DSH」的服务端处理器：把设置页填的地址 + 6 位配对码变成一条可用的桥连接。
 *
 * 分工（重要）：
 *   - **配对码由 DSH 侧生成**（桌宠桥插件的 /pet-bridge/pair 页面），5 分钟有效、一次性。
 *   - 桌宠这边拿短码去换长期密钥，换完把密钥存本机，之后一直用它。
 *   - 页面永远看不到、也拿不到这个长期密钥。
 *
 * 存盘位置：<DSH_HOME>/dsh-pet/bridge.json
 *   { "url": "http://host:port/pet-bridge", "pairingCode": "<43 位长期密钥>" }
 * 这个文件被 src/host/bridge-client.ts 读，决定"对话走桥还是走本地模型"。
 *
 * @module dsh-pet/src/standalone/server/bridge-handler
 */
import { type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { rejectRequest } from '../request-security.ts'
import { sendJson } from './respond.ts'
// [PATCH 0006] 连接自愈：DSH 端口每次重启都变，保存的地址会悄悄失效
import { repairBridge, checkBridge } from './bridge-repair.ts'
import { dialogModePath, type DialogMode } from '../../host/dialog-mode.ts'
// [PATCH] dshHomeDir：`<DSH_HOME>/dsh-pet` 的唯一来源（与 cli.ts / app/main.ts 同口径）
import { dshHomeDir } from '../../host/helper-process.ts'

/**
 * [PATCH] 工具通道自检：**桥 → 桌宠的写接口**需要 x-dsh-pet-token。
 *
 * 为什么单独显示：连接状态绿只代表"桥探得通"，不代表"她调 pet_say 能成"。
 * 这两件事用的是**不同的凭据**（桥用配对密钥；写桌宠用 runtime token），
 * 之前 tools.js 压根没带 token，界面全绿但她的工具永远失败 —— 用户完全看不出来。
 *
 * 怎么探而不改桌面：打一次 body 为空的 /broadcast。鉴权在参数校验之前，
 *   403                        → 令牌被拒
 *   200 / 400(bad-request)     → 令牌有效（text 为空必然被拒，不会有副作用）
 */
/**
 * 读请求体并解析 JSON。
 *
 * 为什么这里自带一份（2026-11-12 修）：本文件是补丁 0003 **新增**的，曾直接调用
 * `readJsonBody(req)` 却既没导入、也没本地定义（handlers.ts 里那个是模块私有、
 * 未 export）→ 运行时 ReferenceError 被 catch 成「请求格式无效」，
 * 表现就是**所有用户点「连接」永远失败**（400 / 请求格式无效）。
 * 空 body 当 `{}`；非法 JSON 抛错，由调用方回 400。
 */
async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  await new Promise<void>((resolve, reject) => {
    req.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)))
    req.once('end', resolve)
    req.once('error', reject)
  })
  const text = Buffer.concat(chunks).toString('utf8')
  const parsed: unknown = text ? JSON.parse(text) : {}
  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {}
}

/** 连接请求的超时上限（跨机 + 桥那边要探一次桌宠写接口，留足余量）。 */
const CONNECT_TIMEOUT_MS = 20_000

/**
 * 本插件的用户数据目录（`<DSH_HOME>/dsh-pet`）。
 *
 * 补丁 0003 当时只写了调用（`petHome()` / `bridgeFile()`），没写实现 ——
 * 与 readJsonBody 同类的漏项，2026-11-12 一并补齐。
 * 口径与 cli.ts、app/main.ts 一致：都在 dshHomeDir() 下的 `dsh-pet/`。
 */
function petHome(): string {
  return join(dshHomeDir(), 'dsh-pet')
}

/** 桥连接配置（`<DSH_HOME>/dsh-pet/bridge.json`），被 host/bridge-client 读。 */
function bridgeFile(): string {
  return join(petHome(), 'bridge.json')
}

/**
 * 连接卡片的偏好（`<DSH_HOME>/dsh-pet/bridge-prefs.json`）。
 *
 * 存什么：选的是「这台电脑」还是「另一台」、本机地址用自动还是手动获取、
 * 端口/地址、以及「每次自动连接」是否勾选。
 * 为什么单独一个文件：bridge.json 是"当前生效的连接"（含密钥），
 * 偏好只是界面状态与下次启动的行为，两者生命周期不同，混在一起容易互相覆盖。
 */
function bridgePrefsFile(): string {
  return join(petHome(), 'bridge-prefs.json')
}

/** 读偏好；没有或坏了就返回空对象（界面按默认值渲染）。 */
async function readPrefs(): Promise<Record<string, unknown>> {
  try {
    const json: unknown = JSON.parse(await readFile(bridgePrefsFile(), 'utf8'))
    return json !== null && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/**
 * 把用户填的地址规范化成 `<...>/pet-bridge`。
 *
 * 用户可能填 `192.168.1.9`、`http://192.168.1.9:3080`、`.../pet-bridge`
 * 甚至误贴了 `.../pet-bridge/chat` —— 都要收敛到同一个桥根地址。
 */
function normalizeBase(raw: string): string {
  let base = String(raw || '').trim().replace(/\/+$/, '')
  if (base === '') return ''
  // 没写协议：按"是不是域名"补 http/https（与设置页 buildBase 同一口径）
  if (!/^https?:\/\//i.test(base)) {
    base = (/[a-z]/i.test(base) ? 'https://' : 'http://') + base
  }
  // 误贴了 /chat：退回到桥根
  if (/\/chat$/.test(base)) base = base.replace(/\/chat$/, '')
  if (/\/pet-bridge$/.test(base)) return base
  return `${base}/pet-bridge`
}

/** 是不是本机/内网地址（这类地址允许桌宠自己去找桥要配对码）。 */
function isPrivateBase(base: string): boolean {
  let host = ''
  try {
    host = new URL(base).hostname.toLowerCase()
  } catch {
    return false
  }
  if (host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]') return true
  if (host.startsWith('10.')) return true
  if (host.startsWith('192.168.')) return true
  if (host.startsWith('172.')) {
    const second = Number(host.split('.')[1])
    if (second >= 16 && second <= 31) return true
  }
  return false
}

/**
 * 从桥的 `/pair?json=1` 取当前的 6 位短码。
 *
 * 只在"本机/内网且用户没填码"时用 —— 同机/同内网可直接问桥要，
 * 跨公网就不该自动取（那等于把凭据公开）。
 * 取不到返回空串，由调用方给出可操作的提示。
 */
async function fetchShortCodeLocally(base: string): Promise<string> {
  try {
    const res = await fetch(`${base}/pair?json=1`, { signal: AbortSignal.timeout(6000) })
    if (!res.ok) return ''
    const json = (await res.json()) as { shortCode?: unknown }
    return typeof json.shortCode === 'string' ? json.shortCode.trim() : ''
  } catch {
    return ''
  }
}

async function probeToolChannel(bridgeUrl: string): Promise<'ok' | 'token-rejected' | 'unreachable'> {
  if (bridgeUrl === '') return 'unreachable'
  try {
    // 问桥：桥自己会用 runtime token 去探一次桌宠写接口（见 routes.js 的 /health.petToken）。
    // 为什么不在桌宠进程里自己调自己：那样会在同一进程里再打一次自己的 HTTP，
    // 实测会把进程打崩（连接被强断）。让桥（另一个进程）去探，安全且更贴近真实链路。
    const res = await fetch(bridgeUrl.replace(/\/+$/, '') + '/health', {
      signal: AbortSignal.timeout(6000),
    })
    if (!res.ok) return 'unreachable'
    const j = (await res.json()) as { petToken?: unknown }
    if (j.petToken === 'ok') return 'ok'
    if (j.petToken === 'rejected') return 'token-rejected'
    return 'unreachable'
  } catch {
    return 'unreachable'
  }
}

export function bridgeHandler(): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req, res) => {
    if (req.method === 'GET') {
      // 不能只读配置文件：DSH 重启后端口变了，配置里那个地址其实已经没人，
      // 界面却还显示"已连接"——用户看到的就是"明明连着却聊不通"。
      // ?repair=0 → 只探测（给几秒一次的轮询用，绝不在轮询里跑 13 秒的端口扫描）
      const reqUrl = new URL(String(req.url || ''), 'http://localhost')
      const wantRepair = reqUrl.searchParams.get('repair') !== '0'
      const r = wantRepair ? await repairBridge() : await checkBridge()
      let mode: DialogMode | null = null
      try {
        const raw = JSON.parse(await readFile(dialogModePath(petHome()), 'utf8')) as { mode?: unknown }
        if (raw.mode === 'bridge' || raw.mode === 'own') mode = raw.mode
      } catch {
        mode = null
      }
      // [PATCH] toolChannel：桥 → 桌宠写接口的令牌自检。连接绿只说明"桥探得通"，
      // 不代表"她调 pet_say 能成" —— 那是另一套凭据（runtime token），必须单独显示。
      const toolChannel = r.reachable ? await probeToolChannel(r.url) : 'unreachable'
      const prefs = await readPrefs()
    sendJson(res, 200, { connected: r.reachable, url: r.url, repaired: r.repaired, mode, toolChannel, prefs })
      return
    }

    if (req.method === 'DELETE') {
      try {
        await rm(bridgeFile(), { force: true })
      } catch {
        /* 删不掉也当成功：文件本来就没有 */
      }
      sendJson(res, 200, { ok: true })
      return
    }

    if (req.method !== 'POST') {
      rejectRequest(res, 405, '仅支持 GET / POST / DELETE')
      return
    }

    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      rejectRequest(res, 415, '请使用 JSON')
      return
    }

    let body: Record<string, unknown>
    try {
      body = await readJsonBody(req)
    } catch {
      sendJson(res, 400, { ok: false, message: '请求格式无效' })
      return
    }

    // 只保存"连接卡片"的偏好（不建立连接、不改 bridge.json）
    if (body.action === 'prefs') {
      const prefs = {
        mode: body.mode === 'remote' ? 'remote' : 'local',
        localSource: body.localSource === 'manual' ? 'manual' : 'auto',
        host: typeof body.host === 'string' ? body.host : '',
        port: typeof body.port === 'string' ? body.port : '',
        autoConnect: body.autoConnect === true,
        savedAt: new Date().toISOString(),
      }
      try {
        await mkdir(petHome(), { recursive: true })
        await writeFile(bridgePrefsFile(), JSON.stringify(prefs, null, 2), 'utf8')
      } catch {
        sendJson(res, 200, { ok: false, message: '写不进配置，检查磁盘权限' })
        return
      }
      sendJson(res, 200, { ok: true })
      return
    }

    // 只改对话方式（不动连接）
    if (typeof body.mode === 'string' && body.base === undefined) {
      const mode = body.mode === 'own' ? 'own' : 'bridge'
      try {
        await mkdir(petHome(), { recursive: true })
        await writeFile(dialogModePath(petHome()), JSON.stringify({ mode }, null, 2), 'utf8')
      } catch {
        sendJson(res, 200, { ok: false, message: '写不进配置，检查磁盘权限' })
        return
      }
      sendJson(res, 200, { ok: true, mode })
      return
    }

    const base = normalizeBase(String(body.base ?? ''))
    const code = String(body.code ?? '').trim()
    if (base === '') {
      sendJson(res, 200, { ok: false, message: '没填 DSH 地址' })
      return
    }
    // 本机：没填码就自己去要；远程：必须人抄（跨网络自动取码不安全）
    let finalCode = code
    if (!/^\d{6}$/.test(finalCode)) {
      if (isPrivateBase(base)) {
        finalCode = await fetchShortCodeLocally(base)
        if (!/^\d{6}$/.test(finalCode)) {
          sendJson(res, 200, {
            ok: false,
            message:
              `取不到配对码：连不上 ${base}。` +
              `先确认端口填对了 —— 本机用「这台电脑」（自动查端口），` +
              `远程要用 DSH 网页地址栏里的那个端口（默认 3080）；` +
              `也可以直接浏览器打开 ${base}/health 看看通不通。`,
          })
          return
        }
      } else {
        sendJson(res, 200, {
          ok: false,
          message: '公网/域名连接要填 6 位配对码：在 DSH 的桌宠桥配对页上能看到',
        })
        return
      }
    }

    // 拿短码去换长期密钥
    let secret = ''
    try {
      const r = await fetch(`${base}/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: finalCode }),
        signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS),
      })
      const json = (await r.json()) as { ok?: unknown; secret?: unknown; message?: unknown }
      if (json.ok !== true) {
        sendJson(res, 200, {
          ok: false,
          message: typeof json.message === 'string' ? json.message : '配对失败',
        })
        return
      }
      secret = typeof json.secret === 'string' ? json.secret : ''
      if (secret === '') {
        sendJson(res, 200, { ok: false, message: '对方没返回密钥' })
        return
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      const friendly = /timeout|abort/i.test(msg)
        ? '连不上：检查地址和端口，以及 DSH 那边防火墙'
        : `连不上：${msg}`
      sendJson(res, 200, { ok: false, message: friendly })
      return
    }

    // 存盘（目录不存在就建）
    try {
      await mkdir(petHome(), { recursive: true })
      await writeFile(
        bridgeFile(),
        JSON.stringify({ url: base, pairingCode: secret }, null, 2),
        { encoding: 'utf8', mode: 0o600 },
      )
    } catch {
      sendJson(res, 200, { ok: false, message: '密钥拿到了但写不进配置，检查磁盘权限' })
      return
    }

    sendJson(res, 200, { ok: true, url: base })
  }
}
