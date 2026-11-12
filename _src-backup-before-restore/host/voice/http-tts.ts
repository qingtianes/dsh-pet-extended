/**
 * [PATCH 0005] 独立模式的第三方语音（TTS）：配置读取 + 注册。
 *
 * 为什么需要：上游只内置了微软 edge 一家。独立模式**不加载第三方插件**，
 * 所以插件里 `voice.register` 那条路在这里根本走不通 —— 想换嗓子只能自己挂。
 *
 * 配置位置：`<DSH_HOME>/dsh-pet/voice.json`
 *   {
 *     "providerId": "openai_tts",
 *     "fields": { "apiBase": "https://api.openai.com/v1", "apiKey": "sk-...", "voice": "alloy" }
 *   }
 *
 * 支持的 providerId 见 http-tts-impl.ts 的 IMPL（openai/mimo/minimax/volcengine/
 * fishaudio/elevenlabs/azure/gemini/gsv/gsvi 等）。
 * 文件不存在 / 解析失败 / 字段不全 → **当作没配**，照旧走内置 edge，绝不打扰既有行为。
 *
 * @module dsh-pet/src/host/voice/http-tts
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { registerVoiceProvider, type VoiceProvider } from './registry.ts'
import { synthesizeHttp } from './http-tts-impl.ts'

/** voice.json 的结构 */
export interface HttpTtsConfig {
  readonly providerId: string
  readonly fields: Record<string, unknown>
}

/** 配置文件路径 */
export function httpTtsConfigPath(userRoot: string): string {
  return join(userRoot, 'voice.json')
}

/**
 * 读配置；没有/坏了都返回 null（= 没配，走内置）。
 * @param userRoot - dsh-pet 用户数据目录
 */
export async function readHttpTtsConfig(userRoot: string): Promise<HttpTtsConfig | null> {
  try {
    const text = await readFile(httpTtsConfigPath(userRoot), 'utf8')
    const json: unknown = JSON.parse(text)
    if (json === null || typeof json !== 'object' || Array.isArray(json)) return null
    const providerId = (json as { providerId?: unknown }).providerId
    if (typeof providerId !== 'string' || providerId.trim() === '') return null
    const rawFields = (json as { fields?: unknown }).fields
    const fields =
      rawFields !== null && typeof rawFields === 'object' && !Array.isArray(rawFields)
        ? (rawFields as Record<string, unknown>)
        : {}
    return { providerId: providerId.trim(), fields }
  } catch {
    return null
  }
}

/**
 * 把通用 HTTP TTS 包成上游认的 VoiceProvider。
 * 失败必须抛错（上游会归一成 generate-error 并记日志）。
 */
export function createHttpTtsProvider(cfg: HttpTtsConfig): VoiceProvider {
  return {
    id: `http:${cfg.providerId}`,
    name: `HTTP TTS (${cfg.providerId})`,
    async synthesize(input: { readonly text: string; readonly rate: string }): Promise<Uint8Array> {
      // rate 在这里不参与：各家的语速字段不一样，统一由 fields 里的配置决定
      const out = await synthesizeHttp(cfg.providerId, cfg.fields, input.text)
      // 各家适配器统一返回 { buffer, ext }（空 buffer 说明这家这次没给音频）
      const buf: unknown = out !== null && typeof out === 'object' && 'buffer' in (out as object)
        ? (out as { buffer: unknown }).buffer
        : out
      const bytes =
        buf instanceof Uint8Array
          ? buf
          : buf instanceof ArrayBuffer
            ? new Uint8Array(buf)
            : new Uint8Array(0)
      if (bytes.length === 0) throw new Error('TTS 返回了空音频')
      return bytes
    },
  }
}

/**
 * 启动时调用：有配置就注册，没有就什么都不做。
 * @returns 是否注册成功
 */
export async function autoRegisterHttpTts(userRoot: string): Promise<boolean> {
  const cfg = await readHttpTtsConfig(userRoot)
  if (cfg === null) return false
  try {
    registerVoiceProvider(createHttpTtsProvider(cfg))
    return true
  } catch {
    return false
  }
}
