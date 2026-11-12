/**
 * [PATCH 0007] 「语音识别」配置：读写 <DSH_HOME>/dsh-pet/speech.json。
 *
 * 支持列表必须与 host/voice/http-stt-impl.ts 的 IMPL 对齐。
 * 本地那两家（whisper_local / sensevoice_local）要跑 Python 进程，不在这里。
 * @module dsh-pet/src/standalone/server/speech-handler
 */
import { providerSettingsHandler } from './provider-settings.ts'

/** 允许的 STT 服务商（空串 = 不启用） */
export const SPEECH_PROVIDERS = ['dsh_local', 'whisper', 'xinference_stt', 'mimo_stt'] as const

/** 「语音识别」的处理器 */
export function speechSettingsHandler() {
  return providerSettingsHandler({
    fileName: 'speech.json',
    allowed: SPEECH_PROVIDERS,
    savedNote: '改完要重启桌宠才生效（识别实现是启动时注册的）',
  })
}
