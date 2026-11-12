// @ts-nocheck
import { randomUUID } from 'node:crypto';
// [PATCH 0005] 通用 HTTP TTS：从 dafeiyu-pet-app/tts/http-tts.js 移植，
// 逻辑逐字保留（各家的请求/响应差异都在这里），只是把 CommonJS 改成 ESM。
// 为什么搬：上游只有内置 edge 一家，独立模式用户没有别的嗓子可用。
/**
 * 各家的「发声」实现 —— 按 AstrBot 的服务商源码逐个搬成 JS。
 *
 * 为什么单独一个文件：tts/index.js 原来只有阿里百炼一条 WebSocket 链路；
 * 下拉里其它家选得出、却不会出声。这里把每家真正的请求补上：
 *
 *   来源：astrbot/core/provider/sources/*_tts*.py（MIT）
 *   规矩：端点、请求体字段名、鉴权头，一律照抄，不改配方。
 *
 * 统一出口：
 *   synthesizeHttp(providerId, fields, text) → Promise<{ buffer, ext }>
 * 失败抛 Error，message 里带 HTTP 状态和响应前 200 字（排障用）。
 *
 * ⚠️ edge_tts / genie_tts 还没搬（Edge 是微软私有 WS 协议、Genie 是本地模型服务），
 *    调用时明确报「暂未实现」，不假装成功。
 */
'use strict';

/** 各家默认端点（与 providers.js 的默认值一致；fields.apiBase 有值就用用户的） */
const DEFAULTS = {
  openai_tts: 'https://api.openai.com/v1',
  mimo_tts: 'https://api.xiaomimimo.com/v1',
  minimax_tts: 'https://api.minimax.chat/v1/t2a_v2',
  volcengine_tts: 'https://openspeech.bytedance.com/api/v1/tts',
  fishaudio_tts: 'https://api.fish.audio/v1',
  elevenlabs_tts: 'https://api.elevenlabs.io/v1',
  gemini_tts: 'https://generativelanguage.googleapis.com',
  gsv_tts: 'http://127.0.0.1:9880',
  gsvi_tts: 'http://127.0.0.1:8000',
};

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const num = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

function baseOf(fields, id) {
  return (str(fields.apiBase) || DEFAULTS[id] || '').replace(/\/+$/, '');
}

function timeoutMs(fields) {
  return Math.max(5, num(fields.timeout, 20)) * 1000;
}

/** 统一的 fetch + 错误归一 */
async function request(url, init, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, Object.assign({}, init, { signal: ctrl.signal }));
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error('HTTP ' + res.status + ' ' + String(text).slice(0, 200));
    }
    return res;
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/abort|AbortError/i.test(msg)) throw new Error('合成超时（' + ms + 'ms）');
    throw new Error(msg);
  } finally {
    clearTimeout(timer);
  }
}

/** 拿二进制音频 */
async function asBuffer(res) {
  const ab = await res.arrayBuffer();
  return Buffer.from(ab);
}

/** 拿 JSON */
async function asJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('返回的不是 JSON：' + text.slice(0, 200));
  }
}

/* -------------------------------------------------------------------------- */
/* 各家实现                                                                    */
/* -------------------------------------------------------------------------- */

/** OpenAI：POST /audio/speech，直接回音频字节 */
async function openai(fields, text) {
  const base = baseOf(fields, 'openai_tts');
  const res = await request(
    base + '/audio/speech',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + str(fields.apiKey) },
      body: JSON.stringify({
        model: str(fields.model) || 'tts-1',
        input: text,
        voice: str(fields.voice) || 'alloy',
        response_format: 'wav', // 照 AstrBot
      }),
    },
    timeoutMs(fields),
  );
  return { buffer: await asBuffer(res), ext: 'wav' };
}

/** 小米 MiMo：走 /chat/completions，音频在 choices[0].message.audio.data（base64） */
async function mimo(fields, text) {
  const base = baseOf(fields, 'mimo_tts');
  const fmt = str(fields.format) || 'wav';
  const style = str(fields.stylePrompt);
  const audio = { format: fmt };
  const model = str(fields.model) || 'mimo-v2.5-tts';
  // voice design 模型不支持 audio.voice（照 AstrBot 的判断）
  if (model.indexOf('voicedesign') < 0) audio.voice = str(fields.voice) || 'mimo_default';
  const body = {
    model,
    messages: [{ role: 'assistant', content: (style ? style + ' ' : '') + text }],
    audio,
  };
  const res = await request(
    base + '/chat/completions',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + str(fields.apiKey) },
      body: JSON.stringify(body),
    },
    timeoutMs(fields),
  );
  const json = await asJson(res);
  const data = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.audio && json.choices[0].message.audio.data;
  if (!data) throw new Error('MiMo 没返回音频：' + JSON.stringify(json).slice(0, 200));
  return { buffer: Buffer.from(data, 'base64'), ext: fmt };
}

/** MiniMax：POST apiBase?GroupId=xxx，音频是 hex 字符串 */
async function minimax(fields, text) {
  const base = baseOf(fields, 'minimax_tts');
  const group = str(fields.groupId);
  const url = base + (group ? (base.indexOf('?') >= 0 ? '&' : '?') + 'GroupId=' + encodeURIComponent(group) : '');
  const voiceSetting = {
    voice_id: str(fields.voiceId) || 'female-shaonv',
    speed: num(fields.speed, 1),
    vol: num(fields.vol, 1),
    pitch: num(fields.pitch, 0),
  };
  const emo = str(fields.emotion);
  if (emo && emo !== 'auto') voiceSetting.emotion = emo;
  if (fields.voiceLatex === true) voiceSetting.latex = true;
  const body = {
    model: str(fields.model) || 'speech-02-turbo',
    text,
    stream: false,
    voice_setting: voiceSetting,
    audio_setting: { sample_rate: 32000, bitrate: 128000, format: 'wav' },
  };
  const res = await request(
    url,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + str(fields.apiKey) },
      body: JSON.stringify(body),
    },
    timeoutMs(fields),
  );
  const json = await asJson(res);
  const hex = json && json.data && json.data.audio;
  if (!hex) {
    const msg = (json && json.base_resp && json.base_resp.status_msg) || JSON.stringify(json).slice(0, 200);
    throw new Error('MiniMax 没返回音频：' + msg);
  }
  return { buffer: Buffer.from(String(hex), 'hex'), ext: 'wav' };
}

/** 火山引擎：POST /api/v1/tts，音频是 base64；Authorization 头格式特殊（Bearer; key） */
async function volcengine(fields, text) {
  const url = str(fields.apiBase) || DEFAULTS.volcengine_tts;
  const key = str(fields.apiKey);
  const body = {
    app: { appid: str(fields.appid), token: key, cluster: str(fields.cluster) || 'volcano_tts' },
    user: { uid: 'dafeiyu-pet' },
    audio: {
      voice_type: str(fields.voiceType),
      encoding: 'mp3',
      speed_ratio: num(fields.speedRatio, 1),
      volume_ratio: 1.0,
      pitch_ratio: 1.0,
    },
    request: {
      reqid: randomUUID(),
      text,
      text_type: 'plain',
      operation: 'query',
      with_frontend: 1,
      frontend_type: 'unitTson',
    },
  };
  const res = await request(
    url,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer; ' + key },
      body: JSON.stringify(body),
    },
    timeoutMs(fields),
  );
  const json = await asJson(res);
  if (!json || !json.data) throw new Error('火山引擎没返回音频：' + (json && json.message ? json.message : JSON.stringify(json).slice(0, 200)));
  return { buffer: Buffer.from(String(json.data), 'base64'), ext: 'mp3' };
}

/** FishAudio：POST /tts，model 走 HTTP 头（不是请求体） */
async function fishaudio(fields, text) {
  const base = baseOf(fields, 'fishaudio_tts');
  const headers = {
    'content-type': 'application/json',
    authorization: 'Bearer ' + str(fields.apiKey),
    model: str(fields.model) || 's2-pro',
  };
  const body = { text, format: 'mp3', mp3_bitrate: 128 };
  const refId = str(fields.referenceId);
  if (refId) body.reference_id = refId;
  const res = await request(
    base + '/tts',
    { method: 'POST', headers, body: JSON.stringify(body) },
    timeoutMs(fields),
  );
  return { buffer: await asBuffer(res), ext: 'mp3' };
}

/** ElevenLabs：POST /text-to-speech/{voice_id} */
async function elevenlabs(fields, text) {
  const base = baseOf(fields, 'elevenlabs_tts');
  const voiceId = str(fields.voiceId) || 'JBFqnCBsd6RMkjVDRZzb';
  const body = { text, model_id: str(fields.model) || 'eleven_multilingual_v2' };
  const vs = {};
  for (const [k, src] of [['stability', 'stability'], ['similarity_boost', 'similarityBoost'], ['style', 'style']]) {
    const v = str(fields[src]);
    if (v !== '') vs[k] = Number(v);
  }
  if (Object.keys(vs).length) body.voice_settings = vs;
  const res = await request(
    base + '/text-to-speech/' + encodeURIComponent(voiceId),
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'audio/mpeg',
        'xi-api-key': str(fields.apiKey),
      },
      body: JSON.stringify(body),
    },
    timeoutMs(fields),
  );
  return { buffer: await asBuffer(res), ext: 'mp3' };
}

/** Azure：SSML + Ocp-Apim-Subscription-Key */
async function azure(fields, text) {
  const region = str(fields.region) || 'eastus';
  const url = 'https://' + region + '.tts.speech.microsoft.com/cognitiveservices/v1';
  const esc = (s) =>
    String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const rate = str(fields.rate) || '1';
  const volume = str(fields.volume) || '100';
  const pitchPct = Math.round((Number(rate) - 1) * 100);
  const prosody =
    '<prosody rate="' + (pitchPct >= 0 ? '+' : '') + pitchPct + '%" volume="' + volume + '">' + esc(text) + '</prosody>';
  const style = str(fields.style);
  const inner = style
    ? '<mstts:express-as style="' + esc(style) + '" role="' + esc(str(fields.role) || 'Boy') + '">' + prosody + '</mstts:express-as>'
    : prosody;
  const ssml =
    "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' " +
    "xmlns:mstts='http://www.w3.org/2001/mstts' xml:lang='zh-CN'>" +
    "<voice name='" + esc(str(fields.voice) || 'zh-CN-YunxiaNeural') + "'>" + inner + '</voice></speak>';
  const res = await request(
    url,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/ssml+xml',
        'x-microsoft-outputformat': 'riff-48khz-16bit-mono-pcm',
        'ocp-apim-subscription-key': str(fields.subscriptionKey),
      },
      body: ssml,
    },
    timeoutMs(fields),
  );
  return { buffer: await asBuffer(res), ext: 'wav' };
}

/** 给 PCM 套一个 WAV 头（Gemini 回的是裸 PCM，24k / 单声道 / 16bit） */
function pcmToWav(pcm, sampleRate, channels, bits) {
  const byteRate = (sampleRate * channels * bits) / 8;
  const blockAlign = (channels * bits) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bits, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Gemini：generateContent + responseModalities AUDIO，回 inline_data（base64 PCM） */
async function gemini(fields, text) {
  const base = baseOf(fields, 'gemini_tts');
  const model = str(fields.model) || 'gemini-3.8-flash-tts';
  const key = str(fields.apiKey);
  const url = base + '/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
  const prefix = str(fields.prefix);
  const body = {
    contents: [{ parts: [{ text: prefix ? prefix + ': ' + text : text }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: str(fields.voiceName) || 'Leda' } },
      },
    },
  };
  const res = await request(
    url,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    timeoutMs(fields),
  );
  const json = await asJson(res);
  const part =
    json && json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts && json.candidates[0].content.parts[0];
  const data = part && part.inlineData && part.inlineData.data;
  if (!data) throw new Error('Gemini 没返回音频：' + JSON.stringify(json).slice(0, 200));
  const mime = (part.inlineData.mimeType || '') + '';
  const rateMatch = /rate=(\d+)/.exec(mime);
  const pcm = Buffer.from(data, 'base64');
  return { buffer: pcmToWav(pcm, rateMatch ? Number(rateMatch[1]) : 24000, 1, 16), ext: 'wav' };
}

/** GPT-SoVITS 自托管（gsv）：POST /tts */
async function gsv(fields, text) {
  const base = baseOf(fields, 'gsv_tts');
  const body = {
    text,
    text_lang: 'zh',
    ref_audio_path: str(fields.referAudioPath),
    prompt_text: str(fields.promptText),
    prompt_lang: 'zh',
    media_type: 'wav',
    streaming_mode: false,
  };
  const res = await request(
    base + '/tts',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    Math.max(30, num(fields.timeout, 60)) * 1000,
  );
  return { buffer: await asBuffer(res), ext: 'wav' };
}

/** GPT-SoVITS 推理 API（gsvi）：POST /tts */
async function gsvi(fields, text) {
  const base = baseOf(fields, 'gsvi_tts');
  const headers = { 'content-type': 'application/json' };
  const key = str(fields.apiKey);
  if (key) headers.authorization = 'Bearer ' + key;
  const body = {
    text,
    text_lang: str(fields.textLang) || '中文',
    prompt_text_lang: str(fields.promptTextLang) || '中文',
    emotion: str(fields.emotion) || '默认',
    character: str(fields.character),
  };
  const res = await request(
    base + '/tts',
    { method: 'POST', headers, body: JSON.stringify(body) },
    timeoutMs(fields),
  );
  return { buffer: await asBuffer(res), ext: 'wav' };
}


/**
 * 阿里云百炼（DashScope）实时语音合成 —— **克隆音色只有这家有**。
 *
 * 为什么单独走 WebSocket：百炼把克隆音色（qwen-audio 系列）只放在实时合成接口上，
 * 普通 HTTP 那几家拿不到"她的声音"。协议（照 AstrBot / 旧加强版实测参数）：
 *
 *   wss://dashscope.aliyuncs.com/api-ws/v1/inference
 *   头：Authorization: bearer <key> + X-DashScope-DataInspection: enable
 *   run-task → task-started → continue-task(text) → finish-task → 二进制音频帧 → task-finished
 *
 * Node 自带的全局 WebSocket **不能带请求头**，而这里必须带 Authorization，
 * 所以优先用 `ws` 包；拿不到就明确报错，不假装成功。
 */
async function dashscope(fields, text) {
  const apiKey = String(fields.apiKey || '').trim()
  if (apiKey === '') throw new Error('百炼：没填 API Key')
  const model = String(fields.model || 'qwen-audio-3.1-tts-flash').trim()
  const voice = String(fields.voice || '').trim()
  if (voice === '') throw new Error('百炼：没填音色 ID（克隆音色在百炼控制台创建后复制）')
  const TIMEOUT = Number(fields.timeout) > 0 ? Number(fields.timeout) * 1000 : 25000

  // 动态取 ws：只用它连一次，不值得为它在顶层强依赖
  const { WebSocket } = await import('ws').catch(() => {
    throw new Error('百炼需要 ws 依赖：在桌宠目录执行 npm i ws（本补丁已把它写进 package.json，重新 npm i 即可）')
  })

  const taskId = randomUUID()
  const url = 'wss://dashscope.aliyuncs.com/api-ws/v1/inference'
  return new Promise((resolve, reject) => {
    const chunks = []
    let started = false
    let settled = false
    const socket = new WebSocket(url, {
      headers: { Authorization: 'bearer ' + apiKey, 'X-DashScope-DataInspection': 'enable' },
    })
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try {
        socket.close()
      } catch {
        /* ignore */
      }
      reject(new Error('百炼超时：' + TIMEOUT + 'ms'))
    }, TIMEOUT)
    const done = (err, buf) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        socket.close()
      } catch {
        /* ignore */
      }
      if (err) reject(err)
      else resolve({ buffer: buf, ext: 'mp3' })
    }

    socket.on('open', () => {
      socket.send(
        JSON.stringify({
          header: { action: 'run-task', task_id: taskId, streaming: 'duplex' },
          payload: {
            task_group: 'audio',
            task: 'tts',
            function: 'SpeechSynthesizer',
            model,
            parameters: {
              text_type: 'PlainText',
              voice,
              format: 'mp3',
              sample_rate: 24000,
              volume: 50,
              rate: 1,
              pitch: 1,
              enable_ssml: false,
            },
            input: {},
          },
        }),
      )
    })
    socket.on('message', (data, isBinary) => {
      if (isBinary) {
        chunks.push(Buffer.from(data))
        return
      }
      let msg
      try {
        msg = JSON.parse(String(data))
      } catch {
        return
      }
      const event = (msg && msg.header && msg.header.event) || ''
      if (event === 'task-started' && !started) {
        started = true
        socket.send(
          JSON.stringify({
            header: { action: 'continue-task', task_id: taskId, streaming: 'duplex' },
            payload: { input: { text: String(text).slice(0, 240) } },
          }),
        )
        socket.send(
          JSON.stringify({
            header: { action: 'finish-task', task_id: taskId, streaming: 'duplex' },
            payload: { input: {} },
          }),
        )
      } else if (event === 'task-failed') {
        done(new Error('百炼合成失败：' + JSON.stringify(msg.payload || msg).slice(0, 120)))
      } else if (event === 'task-finished') {
        if (chunks.length) done(null, Buffer.concat(chunks))
        else done(new Error('百炼没返回音频'))
      }
    })
    socket.on('error', (e) => done(e instanceof Error ? e : new Error(String(e))))
    socket.on('close', () => {
      if (!settled && chunks.length) done(null, Buffer.concat(chunks))
      else if (!settled) done(new Error('百炼连接提前关闭'))
    })
  })
}

/** Edge TTS：不用 Key，走微软朗读服务（实现见 edge-tts.js） */
async function edge(fields, text) {
  throw new Error('内置 edge 由上游实现负责，不该走到这里');
}

const IMPL = {
  openai_tts: openai,
  mimo_tts: mimo,
  minimax_tts: minimax,
  volcengine_tts: volcengine,
  fishaudio_tts: fishaudio,
  elevenlabs_tts: elevenlabs,
  azure_tts: azure,
  gemini_tts: gemini,
  gsv_tts: gsv,
  gsvi_tts: gsvi,
  dashscope_tts: dashscope,
  edge_tts: edge,
};

/** 还没接的（明确报错，不假装成功） */
const NOT_YET = {
  genie_tts: 'Genie TTS 要本地模型服务（onnx），需要用户自己跑一个服务',
};

/**
 * 按服务商合成。
 * @param {string} providerId
 * @param {object} fields 该服务商当前生效的字段值
 * @param {string} text
 * @returns {Promise<{buffer: Buffer, ext: string}>}
 */
async function synthesizeHttp(providerId, fields, text) {
  const fn = IMPL[providerId];
  if (!fn) {
    const why = NOT_YET[providerId];
    throw new Error(why ? why : '这家还没接：' + providerId);
  }
  return fn(fields || {}, String(text || ''));
}

export { synthesizeHttp, NOT_YET, pcmToWav };
export const IMPL_IDS = Object.keys(IMPL);
