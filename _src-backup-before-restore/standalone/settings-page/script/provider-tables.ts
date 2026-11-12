/**
 * [PATCH 0009] 语音服务商表：TTS 与 STT 各一份，设置页与后端共用同一份定义。
 *
 * 为什么抽出来：服务商的选择与字段渲染要放进**上游原本的「语音」卡片**里
 * （不是另开一张卡），所以那张卡的生成脚本需要这张表；
 * 而表里的 id 与字段名又必须与 `host/voice/http-tts-impl.ts`、`http-stt-impl.ts`
 * 里各适配器读的完全一致 —— 放一处才不会两边漂。
 *
 * @module dsh-pet/src/standalone/settings-page/script/provider-tables
 */

/** 一家服务商：字段是 [key, 标签, 默认值, 是否密钥?] */
export interface ProviderDef {
  readonly id: string
  readonly name: string
  readonly fields: ReadonlyArray<readonly [string, string, string, (1 | undefined)?]>
}

/** TTS 服务商（id 必须与 http-tts-impl.ts 的 IMPL 对齐） */
export const TTS_PROVIDERS: ReadonlyArray<ProviderDef> = [
  { id: '', name: '内置 edge（免费，不用填任何东西）', fields: [] },
  // 克隆音色只有这家有 —— 想让她用"自己的声音"就选这个
  { id: 'dashscope_tts', name: '阿里云百炼 TTS（可克隆音色）', fields: [
    ['apiKey', 'API Key', ''],
    ['model', '模型', 'qwen-audio-3.1-tts-flash'],
    ['voice', '音色 ID', ''],
  ] },
  { id: 'openai_tts', name: 'OpenAI TTS', fields: [
    ['apiBase', '接口地址', 'https://api.openai.com/v1'], ['apiKey', 'API Key', '', 1],
    ['model', '模型', 'tts-1'], ['voice', '音色', 'alloy'] ] },
  { id: 'mimo_tts', name: '小米 MiMo TTS', fields: [
    ['apiBase', '接口地址', 'https://api.xiaomimimo.com/v1'], ['apiKey', 'API Key', '', 1],
    ['model', '模型', ''], ['voice', '音色', ''] ] },
  { id: 'minimax_tts', name: 'MiniMax 海螺 TTS', fields: [
    ['apiBase', '接口地址', 'https://api.minimax.chat/v1/t2a_v2'], ['apiKey', 'API Key', '', 1],
    ['groupId', 'Group ID', ''], ['voiceId', '音色 ID', ''], ['model', '模型', 'speech-02-hd'] ] },
  { id: 'volcengine_tts', name: '火山引擎语音合成', fields: [
    ['apiBase', '接口地址', 'https://openspeech.bytedance.com/api/v1/tts'],
    ['appid', 'App ID', ''], ['apiKey', 'Access Token', '', 1],
    ['cluster', 'Cluster', 'volcano_tts'], ['voiceType', '音色', ''] ] },
  { id: 'fishaudio_tts', name: 'Fish Audio TTS', fields: [
    ['apiBase', '接口地址', 'https://api.fish.audio/v1'], ['apiKey', 'API Key', '', 1],
    ['referenceId', '音色 / Reference ID', ''], ['model', '模型', ''] ] },
  { id: 'elevenlabs_tts', name: 'ElevenLabs TTS', fields: [
    ['apiBase', '接口地址', 'https://api.elevenlabs.io/v1'], ['apiKey', 'API Key', '', 1],
    ['voiceId', '音色 ID', ''], ['model', '模型', 'eleven_multilingual_v2'] ] },
  { id: 'azure_tts', name: '微软 Azure 语音服务', fields: [
    ['region', '区域（如 eastasia）', 'eastasia'], ['subscriptionKey', '订阅密钥', '', 1],
    ['voice', '音色', 'zh-CN-XiaoxiaoNeural'] ] },
  { id: 'gemini_tts', name: 'Google Gemini TTS', fields: [
    ['apiKey', 'API Key', '', 1], ['model', '模型', 'gemini-2.5-flash-preview-tts'],
    ['voiceName', '音色', 'Kore'] ] },
  { id: 'gsv_tts', name: 'GPT-SoVITS（本地自托管）', fields: [
    ['apiBase', '接口地址', 'http://127.0.0.1:9880'], ['referAudioPath', '参考音频路径', ''],
    ['promptText', '参考音频的文本', ''] ] },
  { id: 'gsvi_tts', name: 'GPT-SoVITS 推理 API', fields: [
    ['apiBase', '接口地址', 'http://127.0.0.1:8000'], ['apiKey', 'API Key', '', 1],
    ['character', '角色名', ''] ] },
]

/** STT 服务商（id 必须与 http-stt-impl.ts 对齐；dsh_local 走桥、用 DSH 自带的识别） */
export const STT_PROVIDERS: ReadonlyArray<ProviderDef> = [
  { id: 'dsh_local', name: '用本机 DSH 已经开好的识别（推荐，不用 Key）', fields: [] },
  { id: '', name: '不用语音识别', fields: [] },
  { id: 'whisper', name: 'OpenAI Whisper', fields: [
    ['apiBase', '接口地址', 'https://api.openai.com/v1'], ['apiKey', 'API Key', '', 1],
    ['model', '模型', 'whisper-1'], ['timeout', '超时（秒）', '60'] ] },
  { id: 'xinference_stt', name: 'Xinference（本地/自建）', fields: [
    ['apiBase', '接口地址', 'http://127.0.0.1:9997'], ['apiKey', 'API Key', '', 1],
    ['model', '模型', 'whisper-1'] ] },
  { id: 'mimo_stt', name: '小米 MiMo 识别', fields: [
    ['apiBase', '接口地址', 'https://api.xiaomimimo.com/v1'], ['apiKey', 'API Key', '', 1],
    ['model', '模型', 'mimo-v2.5-asr'] ] },
]
