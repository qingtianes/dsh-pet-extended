/**
 * [PATCH 0005] 「语音朗读」配置：读写 <DSH_HOME>/dsh-pet/voice.json。
 *
 * 逻辑本体在 provider-settings.ts（与「语音识别」共用），这里只声明文件名与服务商表。
 * 支持列表必须与 host/voice/http-tts-impl.ts 的 IMPL 对齐，写错了那边拿不到值。
 * @module dsh-pet/src/standalone/server/voice-handler
 */
import { providerSettingsHandler } from './provider-settings.ts'

/** 允许的 TTS 服务商（与 http-tts-impl.ts 的 IMPL 对齐；空串 = 内置 edge） */
export const VOICE_PROVIDERS = [
  'openai_tts',
  'mimo_tts',
  'minimax_tts',
  'volcengine_tts',
  'fishaudio_tts',
  'elevenlabs_tts',
  'azure_tts',
  'gemini_tts',
  'gsv_tts',
  'gsvi_tts',
  'dashscope_tts',
] as const

/** 「语音朗读」的处理器 */
export function voiceSettingsHandler() {
  return providerSettingsHandler({
    fileName: 'voice.json',
    allowed: VOICE_PROVIDERS,
    savedNote: '改完要重启桌宠才生效（语音实现是启动时注册的）',
  })
}
