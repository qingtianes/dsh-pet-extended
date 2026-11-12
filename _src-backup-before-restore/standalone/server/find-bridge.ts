/**
 * 自动查找本机 DSH 的端口。
 *
 * 为什么要这个：DSH 桌面端的监听端口是**动态的**（这台机器先后用过 1835、13651、4352），
 * 用户根本不知道该填几。让它自己扫一遍，找到就直接连。
 *
 * 只扫 127.0.0.1，且只认「回了 /pet-bridge/health 且 name 对」的端口 ——
 * 扫别人家服务没意义，也不会误连。
 *
 * 并发别开太大：开 400 会导致连接池排队、每请求都超时，结果一个都探不到（实测踩过）。
 * 50 一档、关掉的端口会立刻 ECONNREFUSED，整体仍然很快。
 *
 * @module dsh-pet/src/standalone/server/find-bridge
 */
import { type ServerResponse } from 'node:http'

/** 每批并发数 */
const BATCH = 50

/** 单次探测超时 */
const PROBE_TIMEOUT_MS = 800

/** 本进程自己的端口不扫（桌宠自己不是桥） */
const SELF_PORT = Number(process.env.DSH_PET_PORT || 0)

/** 探测一个端口：是桌宠桥就返回 true。 */
async function isPetBridge(port: number): Promise<boolean> {
  if (SELF_PORT > 0 && port === SELF_PORT) return false
  try {
    const r = await fetch(`http://127.0.0.1:${port}/pet-bridge/health`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
    if (!r.ok) return false
    const json = (await r.json()) as { name?: unknown }
    return json.name === 'dsh-pet-bridge'
  } catch {
    return false
  }
}

/** 按批扫一段端口，返回第一个命中的（0 表示没找到）。 */
async function scanRange(from: number, to: number): Promise<number> {
  for (let start = from; start <= to; start += BATCH) {
    const end = Math.min(start + BATCH - 1, to)
    const ports: number[] = []
    for (let p = start; p <= end; p += 1) ports.push(p)
    const hits = await Promise.all(ports.map((p) => isPetBridge(p)))
    const idx = hits.findIndex((v) => v)
    if (idx >= 0) return ports[idx]
  }
  return 0
}

/**
 * 扫一遍本机，找在跑的 DSH 桌宠桥。
 * 先扫常见的应用端口段，没找到再扫高位段。
 */
export async function findBridgePort(): Promise<number> {
  const first = await scanRange(1024, 20000)
  if (first > 0) return first
  return scanRange(20001, 65535)
}

/** 处理 POST /standalone-ai/find-bridge */
export async function handleFindBridge(res: ServerResponse): Promise<void> {
  const port = await findBridgePort()
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(
    JSON.stringify(
      port > 0
        ? { ok: true, port, base: `http://127.0.0.1:${port}/pet-bridge` }
        : { ok: false, message: '没找到本机的 DSH：确认 DSH 开着，且桌宠桥插件已加载' },
    ),
  )
}
