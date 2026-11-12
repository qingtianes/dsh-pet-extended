/**
 * 桥连接的自愈：验证 + 自动重新发现端口。
 *
 * 为什么必须有这个：DSH 桌面端的监听端口**每次重启都会变**
 * （实测一台机器上先后用过 4352 / 2092 / 13429 / 12695 / 13889）。
 * 桌宠保存的是上次那个地址，于是界面显示"已连接"，实际上对面早就没人了 ——
 * 用户看到的就是"明明连着，对话却失败"。
 *
 * 这里的策略：
 *   1. 拿保存的地址真去探一次 /health（不信配置文件）
 *   2. 探不通且是「本机」地址 → 扫一遍本机端口找桥
 *   3. 找到新的就写回 bridge.json 并返回新地址
 *   4. 内网/公网地址不做自动扫（扫不到，也不该乱改用户填的东西）
 *
 * @module dsh-pet/src/standalone/server/bridge-repair
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** 探测超时：本机回环，给 1.2 秒足够 */
const PROBE_TIMEOUT_MS = 1200

/** 扫描时每批并发（开太大反而一个都探不到，踩过） */
const SCAN_BATCH = 50
/** 扫描单次超时 */
const SCAN_TIMEOUT_MS = 800

/** dsh-pet 用户数据目录 */
export function petHome(): string {
  const root = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
  return join(root, 'dsh-pet')
}

/** bridge.json 路径 */
export function bridgeFile(): string {
  return join(petHome(), 'bridge.json')
}

/** 地址是不是本机（只有本机才值得扫端口） */
export function isLocalUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]' || u.hostname === '::1'
  } catch {
    return false
  }
}

/** 探一次：这个桥还活着吗 */
export async function probeBridge(url: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<boolean> {
  const base = String(url || '').replace(/\/+$/, '')
  if (base === '') return false
  try {
    const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(timeoutMs) })
    if (!r.ok) return false
    const json = (await r.json()) as { name?: unknown }
    return json.name === 'dsh-pet-bridge'
  } catch {
    return false
  }
}

/** 探一个端口是不是桌宠桥 */
async function portHasBridge(port: number): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/pet-bridge/health`, {
      signal: AbortSignal.timeout(SCAN_TIMEOUT_MS),
    })
    if (!r.ok) return false
    const json = (await r.json()) as { name?: unknown }
    return json.name === 'dsh-pet-bridge'
  } catch {
    return false
  }
}

/** 按批扫一段端口 */
async function scanRange(from: number, to: number): Promise<number> {
  for (let start = from; start <= to; start += SCAN_BATCH) {
    const end = Math.min(start + SCAN_BATCH - 1, to)
    const ports: number[] = []
    for (let p = start; p <= end; p += 1) ports.push(p)
    const hits = await Promise.all(ports.map((p) => portHasBridge(p)))
    const idx = hits.findIndex((v) => v)
    if (idx >= 0) return ports[idx]
  }
  return 0
}

/**
 * 扫本机找桥，返回新的 base url（找不到返回空串）。
 * @param excludePort 排除自己（桌宠自己的端口不是桥）
 */
export async function scanLocalBridge(excludePort = 0): Promise<string> {
  const pick = async (from: number, to: number): Promise<number> => {
    for (let start = from; start <= to; start += SCAN_BATCH) {
      const end = Math.min(start + SCAN_BATCH - 1, to)
      const ports: number[] = []
      for (let p = start; p <= end; p += 1) {
        if (p === excludePort) continue
        ports.push(p)
      }
      const hits = await Promise.all(ports.map((p) => portHasBridge(p)))
      const idx = hits.findIndex((v) => v)
      if (idx >= 0) return ports[idx]
    }
    return 0
  }
  const first = await pick(1024, 20000)
  const port = first > 0 ? first : await pick(20001, 65535)
  return port > 0 ? `http://127.0.0.1:${port}/pet-bridge` : ''
}

/** 读保存的连接（不含密钥） */
export async function readSavedBridge(): Promise<{ url: string; ok: boolean }> {
  try {
    const json = JSON.parse(await readFile(bridgeFile(), 'utf8')) as { url?: unknown }
    if (typeof json.url !== 'string' || json.url === '') return { url: '', ok: false }
    return { url: json.url, ok: true }
  } catch {
    return { url: '', ok: false }
  }
}

/** 把新的地址写回 bridge.json（保留密钥） */
async function rewriteUrl(nextUrl: string): Promise<boolean> {
  try {
    const raw = JSON.parse(await readFile(bridgeFile(), 'utf8')) as Record<string, unknown>
    raw.url = nextUrl
    await mkdir(petHome(), { recursive: true })
    await writeFile(bridgeFile(), JSON.stringify(raw, null, 2), 'utf8')
    return true
  } catch {
    return false
  }
}

/** 自愈结果 */
export interface RepairResult {
  /** 当前可用的地址（空 = 没有可用连接） */
  readonly url: string
  /** 保存的地址是否可用 */
  readonly reachable: boolean
  /** 是否发生了自动修复（端口变了、已改写到配置里） */
  readonly repaired: boolean
}

/**
 * 只探测、不扫描：给"每几秒一次"的状态轮询用。
 *
 * 为什么单独分出来：完整自愈探不通时要扫 1~65535 的端口（约 13 秒），
 * 每 4 秒跑一次那是不可能接受的。轮询只问"现在通不通"，真要不通时再由
 * 调用方决定要不要触发一次完整自愈。
 */
export async function checkBridge(): Promise<RepairResult> {
  const saved = await readSavedBridge()
  if (!saved.ok) return { url: '', reachable: false, repaired: false }
  const reachable = await probeBridge(saved.url)
  return { url: saved.url, reachable, repaired: false }
}

/**
 * 验证保存的连接；本机地址探不通就自动重新发现并改写。
 *
 * @param excludePort 桌宠自己的端口（扫描时跳过）
 */
export async function repairBridge(excludePort = 0): Promise<RepairResult> {
  const saved = await readSavedBridge()
  if (!saved.ok) return { url: '', reachable: false, repaired: false }

  if (await probeBridge(saved.url)) {
    return { url: saved.url, reachable: true, repaired: false }
  }

  // 探不通：只有本机地址才自杀式重扫（内网/公网扫不到也不该乱改）
  if (!isLocalUrl(saved.url)) {
    return { url: saved.url, reachable: false, repaired: false }
  }

  const found = await scanLocalBridge(excludePort)
  if (found === '') return { url: saved.url, reachable: false, repaired: false }

  const written = await rewriteUrl(found)
  return { url: found, reachable: true, repaired: written }
}
