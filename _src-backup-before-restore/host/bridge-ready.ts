/**
 * [PATCH 0009] 渲染端就绪报到：告诉桥"我现在真的能画了"。
 *
 * 为什么需要：桌宠刚启动那十几秒，HTTP 已经能回 200，但 Electron 窗口还在加载，
 * 渲染端画不出东西。而气泡只停留 8 秒 —— 桥在这段时间推的气泡等于白发，
 * 用户看到的就是"没反应"。
 *
 * 怎么判断"渲染端活了"：前端每 1 秒轮询 /state，**第一次轮询到达宿主**就说明
 * 渲染进程已经在跑了（这不是猜，是前端轮询机制本身决定的）。
 * 所以不需要改渲染端代码，宿主在这一刻向桥报到即可。
 *
 * 只报一次：成功后置位，失败退避 60 秒再试（桥没连上时不打扰）。
 *
 * @module dsh-pet/src/host/bridge-ready
 */
import { readBridgeConfig } from './bridge-client.ts'
import { repairBridge } from '../standalone/server/bridge-repair.ts'

/**
 * 启动即确保连上桥：探一次，探不通就自动扫端口并改写配置。
 *
 * 这样"DSH 重启后端口变了"不用等用户打开设置页才修 —— 桌宠一启动就自己修好。
 * @returns 当前可达的桥地址（空 = 没连上）
 */
export async function ensureBridgeConnected(): Promise<string> {
  try {
    const fixed = await repairBridge()
    return fixed.reachable ? fixed.url : ''
  } catch {
    return ''
  }
}

/** 已经报到成功 */
/** 上次报到成功的时间（心跳用：桥重载后最多等 HEARTBEAT_MS 就恢复推送） */
let lastOkAt = 0
/** 上次尝试时间（失败退避用） */
let lastAttempt = 0
/** 失败后多久再试 */
const RETRY_COOLDOWN_MS = 60_000
/** 心跳间隔：桥重载后最多等这么久就恢复推送 */
const HEARTBEAT_MS = 60_000

/**
 * 向桥报到一次（幂等）。
 * @param userRoot - dsh-pet 用户数据目录
 */
export async function notifyBridgeReady(userRoot: string): Promise<void> {
  const now0 = Date.now()
  if (lastOkAt > 0 && now0 - lastOkAt < HEARTBEAT_MS) return
  const now = Date.now()
  if (now - lastAttempt < RETRY_COOLDOWN_MS) return
  lastAttempt = now

  const cfg = await readBridgeConfig(userRoot)
  // 没配桥（独立自己跑）：不必再试，省得每轮都读文件
  if (cfg === null) {
    lastOkAt = Date.now()
    return
  }

  const base = cfg.url.replace(/\/+$/, '')
  if (base === '') {
    lastOkAt = Date.now()
    return
  }
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (cfg.pairingCode !== '') headers.authorization = `Bearer ${cfg.pairingCode}`

  try {
    const r = await fetch(`${base}/ready`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(5000),
    })
    if (r.ok) lastOkAt = Date.now()
  } catch {
    // 桥没起 / 还没配对：下次轮询再试
  }
}
