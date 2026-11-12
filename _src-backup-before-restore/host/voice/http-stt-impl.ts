// @ts-nocheck
// [PATCH 0006] 通用 HTTP STT：从 dafeiyu-pet-app/asr/http-stt.js 移植，
// 请求/响应差异逐字保留，只把 CommonJS 改成 ESM、Buffer 用法改成 Node 标准写法。
// 为什么搬：独立模式没有宿主自带的 speechToText（那只有 DSH 插件模式才有），
// 不自己挂的话「说话给她听」这条路在独立模式完全不通。
/**
 * 远程语音识别（STT）—— 按 AstrBot 的服务商实现搬过来。
 *
 * 本地那家（sensevoice_local）走 asr/index.js 的子进程，不在这里。
 * 这里只处理「把一段 WAV 发给服务商，拿回文字」这个动作，格式照抄：
 *
 *   whisper        POST {apiBase}/audio/transcriptions  （multipart，OpenAI 标准）
 *   mimo_stt       POST {apiBase}/chat/completions      （音频塞进 messages，回文字）
 *   xinference_stt 同 whisper（Xinference 也提供 OpenAI 兼容的 /v1/audio/transcriptions）
 *
 * 来源：astrbot/core/provider/sources/{mimo_stt_api_source.py, whisper…}
 *
 * 统一出口：transcribeHttp(providerId, fields, wavBuffer, opt) → Promise<{text, ...}>
 */
'use strict';

const DEFAULTS = {
  whisper: 'https://api.openai.com/v1',
  xinference_stt: 'http://127.0.0.1:9997',
  mimo_stt: 'https://api.xiaomimimo.com/v1',
};

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const num = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const baseOf = (fields, id) => (str(fields.apiBase) || DEFAULTS[id] || '').replace(/\/+$/, '');

async function request(url, init, ms, what) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, Object.assign({}, init, { signal: ctrl.signal }));
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(what + ' HTTP ' + res.status + ' ' + String(text).slice(0, 200));
    }
    return res;
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/abort|AbortError/i.test(msg)) throw new Error(what + ' 超时（' + ms + 'ms）');
    throw new Error(msg);
  } finally {
    clearTimeout(timer);
  }
}

/** OpenAI 标准：multipart 上传 wav，回 {text} */
async function whisper(fields, wav) {
  const base = baseOf(fields, fields._providerId || 'whisper');
  const form = new FormData();
  form.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav');
  form.append('model', str(fields.model) || 'whisper-1');
  form.append('response_format', 'json');
  const res = await request(
    base + '/audio/transcriptions',
    { method: 'POST', headers: { authorization: 'Bearer ' + str(fields.apiKey) }, body: form },
    num(fields.timeout, 60) * 1000,
    'Whisper 识别',
  );
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('识别响应不是 JSON：' + text.slice(0, 200));
  }
  return { text: String(json.text || '').trim(), raw: json };
}

/** 小米 MiMo：音频以 base64 塞进 messages，模型回文字 */
async function mimo(fields, wav) {
  const base = baseOf(fields, 'mimo_stt');
  const b64 = Buffer.from(wav).toString('base64');
  const body = {
    model: str(fields.model) || 'mimo-v2.5-asr',
    messages: [
      {
        role: 'user',
        content: [
          { type: 'input_audio', input_audio: { data: b64, format: 'wav' } },
        ],
      },
    ],
  };
  const res = await request(
    base + '/chat/completions',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + str(fields.apiKey) },
      body: JSON.stringify(body),
    },
    num(fields.timeout, 20) * 1000,
    'MiMo 识别',
  );
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('识别响应不是 JSON：' + text.slice(0, 200));
  }
  const msg = json && json.choices && json.choices[0] && json.choices[0].message;
  const out = msg && typeof msg.content === 'string' ? msg.content.trim() : '';
  if (!out) throw new Error('MiMo 没返回文字：' + JSON.stringify(json).slice(0, 200));
  return { text: out, raw: json };
}

const IMPL = { whisper: whisper, xinference_stt: whisper, mimo_stt: mimo };

const NOT_YET = {};

/**
 * @param {string} providerId
 * @param {object} fields
 * @param {Buffer} wav 16k/单声道 WAV
 * @param {{language?:string}} [opt]
 */
async function transcribeHttp(providerId, fields, wav, opt) {
  const fn = IMPL[providerId];
  if (!fn) {
    const why = NOT_YET[providerId];
    throw new Error(why ? why : '这家识别还没接：' + providerId);
  }
  const r = await fn(fields || {}, wav);
  void opt;
  return r;
}

export { transcribeHttp, NOT_YET };
export const IMPL_IDS = Object.keys(IMPL);
