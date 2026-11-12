/**
 * [PATCH 0006] 独立模式的第三方语音识别（STT）：配置读取 + 注册。
 *
 * 为什么需要：上游的识别能力来自「宿主自带的 speechToText」——那只有 DSH 插件模式才有。
 * 独立模式里 `BUILTIN_SPEECH_ID = 'dsh'` 实际上不存在，所以「说话给她听」完全不通。
 * 独立模式又不加载第三方插件，插件里 `speech.register` 那条路也走不通 —— 只能自己挂。
 *
 * 配置位置：`<DSH_HOME>/dsh-pet/speech.json`
 *   {
 *     "providerId": "whisper",
 *     "fields": { "apiBase": "https://api.openai.com/v1", "apiKey": "sk-...", "model": "whisper-1" }
 *   }
 *
 * 已接：whisper（OpenAI 标准 multipart）/ xinference_stt（同 whisper）/ mimo_stt（音频塞 messages）
 * 未接：whisper_local / sensevoice_local —— 那两个要跑本地 Python 进程，不在 HTTP 这一层。
 *
 * 文件不存在 / 坏了 / 字段缺 → 当作没配，识别照旧走宿主自带（独立模式下就是不可用），
 * 绝不打扰既有行为。
 *
 * @module dsh-pet/src/host/voice/http-stt
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { registerSpeechProvider, type SpeechProvider } from './speech-registry.ts'
import { autoRegisterBridgeStt } from './bridge-stt.ts'
import { transcribeHttp } from './http-stt-impl.ts'

/** speech.json 的结构 */
export interface HttpSttConfig {
  readonly providerId: string
  readonly fields: Record<string, unknown>
}

/** 配置文件路径 */
export function httpSttConfigPath(userRoot: string): string {
  return join(userRoot, 'speech.json')
}

/**
 * 读配置；没有/坏了都返回 null（= 没配）。
 * @param userRoot - dsh-pet 用户数据目录
 */
export async function readHttpSttConfig(userRoot: string): Promise<HttpSttConfig | null> {
  try {
    const text = await readFile(httpSttConfigPath(userRoot), 'utf8')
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
 * 把通用 HTTP STT 包成上游认的 SpeechProvider。
 * 失败必须抛错（上游会归一成 generate-error 并记日志）；空串是合法的「这段没人说话」。
 */
export function createHttpSttProvider(cfg: HttpSttConfig): SpeechProvider {
  return {
    id: `http:${cfg.providerId}`,
    name: `HTTP STT (${cfg.providerId})`,
    async transcribe(
      input: { readonly audio: Uint8Array; readonly language?: string },
      signal?: AbortSignal,
    ): Promise<string> {
      if (signal?.aborted === true) throw new Error('识别已取消')
      const r = await transcribeHttp(cfg.providerId, cfg.fields, input.audio, {
        language: input.language,
      })
      const text = r !== null && typeof r === 'object' && 'text' in (r as object)
        ? String((r as { text: unknown }).text ?? '')
        : ''
      return text.trim()
    },
  }
}

/**
 * 启动时调用：有配置就注册，没有就什么都不做。
 * @returns 是否注册成功
 */
export async function autoRegisterHttpStt(userRoot: string): Promise<boolean> {
  // ① 用户明确在设置里选了云端识别（speech.json）→ 用它
  //    但 'dsh_local' 是"用本机 DSH 的识别"，不是云端，走下面桥那条
  const cfg = await readHttpSttConfig(userRoot)
  if (cfg !== null && cfg.providerId !== 'dsh_local') {
    try {
      registerSpeechProvider(createHttpSttProvider(cfg))
      return true
    } catch {
      /* 配了但注册失败：落到桥那条 */
    }
  }
  // ② 没专门配 → 用本机 DSH 的识别（本地用户必然开着 DSH，零配置）
  return autoRegisterBridgeStt(userRoot, registerSpeechProvider)
}
