/**
 * [PATCH 0007] 用「本机 DSH 已经开好的识别」当桌宠的 STT。
 *
 * 为什么这是首选（而不是让用户在桌宠里再配一家云端 Key）：
 *   本地用户必然开着 DSH —— QQBot 就跑在里面，关了连会话都没有。
 *   而 DSH 本来就带识别能力（SenseVoice 等），用户很可能已经启用并装好依赖。
 *   那桌宠就不该再让他买一份 Key、再装一份引擎：
 *   把音频递给桥，桥用 DSH 的 speechToText 转成文字还回来。
 *
 * 与云端 STT 的关系：这是"零配置默认"，云端那 3 家是"想换更好的/想离线"时的可选项。
 * 桥没连上或 DSH 没启用识别时，失败信息会明确告诉用户该去 DSH 开哪一项。
 *
 * @module dsh-pet/src/host/voice/bridge-stt
 */
import { readBridgeConfig, type BridgeConfig } from '../bridge-client.ts'
import type { SpeechProvider } from './speech-registry.ts'

/** 识别超时：DSH 那边是本地 CPU 推理，一句话正常几秒内 */
const HEAR_TIMEOUT_MS = 60_000

/** 把 `<base>/pet-bridge` 拼成 `<base>/pet-bridge/hear` */
export function hearUrlOf(url: string): string {
  const base = String(url || '').trim().replace(/\/+$/, '')
  if (base === '') return ''
  if (/\/hear$/.test(base)) return base
  if (/\/pet-bridge$/.test(base)) return `${base}/hear`
  return `${base}/pet-bridge/hear`
}

/**
 * 造一个「走桥、用 DSH 识别」的 SpeechProvider。
 * @param cfg - 桥连接配置（url + 配对码）
 */
export function createBridgeSttProvider(cfg: BridgeConfig): SpeechProvider {
  return {
    id: 'bridge:dsh',
    name: '本机 DSH 的语音识别',
    async transcribe(
      input: { readonly audio: Uint8Array; readonly language?: string },
      signal?: AbortSignal,
    ): Promise<string> {
      const url = hearUrlOf(cfg.url)
      if (url === '') throw new Error('桥地址为空')
      const headers: Record<string, string> = { 'content-type': 'application/json' }
      if (cfg.pairingCode !== '') headers.authorization = `Bearer ${cfg.pairingCode}`

      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), HEAR_TIMEOUT_MS)
      // 调用方的中止信号也要能打断
      if (signal !== undefined) signal.addEventListener('abort', () => ctrl.abort(), { once: true })
      try {
        const r = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            audio: Buffer.from(input.audio).toString('base64'),
            language: input.language ?? '',
          }),
          signal: ctrl.signal,
        })
        if (!r.ok) {
          if (r.status === 401) throw new Error('桥要求配对码：回设置页重新连接一次 DSH')
          throw new Error(`桥返回 HTTP ${r.status}`)
        }
        const json = (await r.json()) as { ok?: unknown; text?: unknown; message?: unknown }
        if (json.ok !== true) {
          throw new Error(
            typeof json.message === 'string' ? json.message : 'DSH 那边识别失败（没给出原因）',
          )
        }
        return typeof json.text === 'string' ? json.text.trim() : ''
      } finally {
        clearTimeout(timer)
      }
    },
  }
}

/**
 * 桥连上了就注册「用 DSH 识别」这个 provider。
 * @param userRoot - dsh-pet 用户数据目录
 * @returns 是否注册成功
 */
export async function autoRegisterBridgeStt(
  userRoot: string,
  register: (p: SpeechProvider) => void,
): Promise<boolean> {
  const cfg = await readBridgeConfig(userRoot)
  if (cfg === null) return false
  try {
    register(createBridgeSttProvider(cfg))
    return true
  } catch {
    return false
  }
}
