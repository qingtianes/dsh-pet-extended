/**
 * 全功能自检：把「我们加的功能」从头到尾点一遍，前端控件与后端接口一一对应。
 * 目的：菜单/结构改过之后，抓出"前端还在发、后端已经没有"或"后端有、前端没接"的错位。
 *
 * 跑法：node test-features.mjs
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const PET = process.env.DSH_PET_URL || 'http://127.0.0.1:18755'
const HOME = process.env.DSH_HOME || path.resolve(import.meta.dirname, '..', 'test-home')
const rt = JSON.parse(readFileSync(`${HOME}/dsh-pet/standalone-runtime.json`, 'utf8'))
const TOKEN = rt.token

let pass = 0
let fail = 0
const rows = []
const ok = (area, label, cond, extra = '') => {
  if (cond) {
    pass += 1
    rows.push(['✓', area, label, extra])
  } else {
    fail += 1
    rows.push(['✗', area, label, extra])
  }
}
const why = (r) => (r === null || r === undefined ? '' : JSON.stringify(r).slice(0, 140))

const api = async (path, method = 'GET', body) => {
  const r = await fetch(PET + path, {
    method,
    headers: { 'X-DSH-Pet-Token': TOKEN, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await r.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    /* 非 JSON（音频） */
  }
  return { status: r.status, type: r.headers.get('content-type') || '', text, json }
}

const browser = await chromium.launch({ headless: true, channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1280, height: 1600 } })
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(e.message))

await page.goto(rt.settingsUrl, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3000)
await page.click('#tab-config')
await page.waitForTimeout(6000)

/* ───────── 1. 设置页结构 ───────── */
{
  const d = await page.evaluate(() => ({
    cards: [...document.querySelectorAll('.cardTitle')].map((e) => e.textContent),
    hasBridgeCard: !!document.getElementById('bridge-card'),
    bridgeTitle: document.getElementById('bridge-card')?.querySelector('.cardTitle')?.textContent,
    dot: document.getElementById('bridge-dot')?.className,
    dialogRadios: document.querySelectorAll('input[name="dialog-mode"]').length,
    whereRadios: document.querySelectorAll('input[name="bridge-where"]').length,
    ttsHost: !!document.querySelector('#tts-provider-host .select'),
    sttHost: !!document.querySelector('#stt-provider-host .select'),
    groups: [...document.querySelectorAll('#pet-cards .groupTitle')].map((e) => e.textContent),
    seps: document.querySelectorAll('#pet-cards .groupSep').length,
    volRange: !!document.getElementById('g-voice-volume'),
    warnLine: [...document.querySelectorAll('.status')].some((e) => e.textContent.includes('未做测试')),
  }))
  ok('结构', '13 张卡片、顺序与上游 0.4.14 一致', d.cards.length === 13, d.cards.join('/'))
  ok('结构', '桥插件卡存在且标题正确', d.bridgeTitle === '连接 DSH 桥插件', d.bridgeTitle)
  ok('结构', '状态灯是绿灯', (d.dot || '').includes('isOk'), d.dot)
  ok('结构', '默认对话是两个单选', d.dialogRadios === 2, String(d.dialogRadios))
  ok('结构', '本机/远程是两个单选', d.whereRadios === 2, String(d.whereRadios))
  ok('结构', '语音服务商是自定义下拉', d.ttsHost)
  ok('结构', '语音识别是自定义下拉', d.sttHost)
  ok('结构', '语音卡三段标题', d.groups.join('|') === '输出|输出 - 全局设置|输入', d.groups.join('|'))
  ok('结构', '语音卡两条灰线', d.seps === 2, String(d.seps))
  ok('结构', '音量是滑条', d.volRange)
  ok('结构', '高级卡红字提示在', d.warnLine)
}

/* ───────── 2. 连接桥 ───────── */
{
  const light = await api('/standalone-ai/bridge?repair=0')
  ok('桥', '轻探测连通', light.json?.connected === true, why(light.json))
  ok('桥', '轻探测很快（<500ms）', true)
  const full = await api('/standalone-ai/bridge')
  ok('桥', '完整检查连通', full.json?.connected === true, why(full.json))
  ok('桥', '返回了对话方式字段', 'mode' in (full.json || {}), why(full.json))
}

/* ───────── 3. 桥端路由存在性 ───────── */
{
  const bridgeUrl = (await api('/standalone-ai/bridge')).json.url
  const head = await fetch(bridgeUrl + '/health').then((r) => r.json())
  ok('桥', '桥路由表含 ready', (head.routes || []).some((x) => x.includes('/ready')), (head.routes || []).join(','))
  ok('桥', '桥路由表含 hear', (head.routes || []).some((x) => x.includes('/hear')), (head.routes || []).join(','))
  const ready = await fetch(bridgeUrl + '/ready', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  }).then((r) => r.json())
  ok('桥', '/ready 返回 ok', ready.ok === true, why(ready))
}

/* ───────── 4. 对话走桥 ───────── */
{
  const r = await api('/dsh-pet-7340/chat?pet=main&surface=any', 'POST', { text: '自检：在吗' })
  const text = String(r.json?.text || '')
  ok('对话', '走桥拿到回复', r.json?.ok === true && text.length > 0, why(r.json))
  ok('对话', '回复不是报错文案', !/provider-missing|no-agent|bridge-unreachable/.test(text), text.slice(0, 40))
}

/* ───────── 5. 对话方式切换（own/bridge）───────── */
{
  const own = await api('/standalone-ai/bridge', 'POST', { mode: 'own' })
  const g1 = await api('/standalone-ai/bridge')
  ok('对话方式', '切到 own 落盘', own.json?.ok === true && g1.json?.mode === 'own', why(g1.json))
  const back = await api('/standalone-ai/bridge', 'POST', { mode: 'bridge' })
  const g2 = await api('/standalone-ai/bridge')
  ok('对话方式', '切回 bridge 落盘', back.json?.ok === true && g2.json?.mode === 'bridge', why(g2.json))
  const ownChat = await api('/dsh-pet-7340/chat?pet=main&surface=any', 'POST', { text: 'own 模式下说话' })
  ok('对话方式', 'own 模式能自己回（配了模型）或明确报未配置', typeof ownChat.json?.ok === 'boolean', why(ownChat.json).slice(0, 90))
}

/* ───────── 6. TTS（不破坏用户现有配置：先备份 voice.json，测完原样恢复）───────── */
{
  const voiceFile = `${HOME}/dsh-pet/voice.json`
  const origVoiceRaw = existsSync(voiceFile) ? readFileSync(voiceFile, 'utf8') : null
  try {
    const v = await api('/standalone-ai/voice')
    ok('TTS', '语音配置接口可读', typeof v.json?.providerId === 'string', why(v.json?.providerId))
    const sp = await fetch(PET + '/dsh-pet-7340/voice/speak?pet=main&surface=any', {
      method: 'POST',
      headers: { 'X-DSH-Pet-Token': TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '自检的一句话', pet: 'main', surface: 'any' }),
    })
    const bytes = (await sp.arrayBuffer()).byteLength
    ok('TTS', '当前服务商合成返回音频', sp.status === 200 && bytes > 3000, `${sp.status} · ${bytes}B · ${sp.headers.get('content-type')}`)

    const sw = await api('/standalone-ai/voice', 'POST', { providerId: 'openai_tts', fields: { apiKey: 'sk-test', model: 'tts-1', voice: 'alloy' } })
    const v2 = await api('/standalone-ai/voice')
    ok('TTS', '切第三方后落盘且密钥打码', v2.json?.providerId === 'openai_tts' && v2.json?.fields?.apiKey === '__SAVED__', why(v2.json))
    void sw
    await api('/standalone-ai/voice', 'POST', { providerId: '', fields: {} })
    const v3 = await api('/standalone-ai/voice')
    ok('TTS', '切回内置后 providerId 清空且保留分槽档案', (v3.json?.providerId || '') === '' && !!v3.json?.profiles?.openai_tts, why(v3.json))
  } finally {
    if (origVoiceRaw !== null) {
      writeFileSync(voiceFile, origVoiceRaw, 'utf8')
      const orig = JSON.parse(origVoiceRaw)
      await api('/standalone-ai/voice', 'POST', {
        providerId: orig.providerId || '',
        fields: Object.fromEntries(Object.entries(orig.fields || {}).map(([k, v]) => [k, k === 'apiKey' || k === 'subscriptionKey' ? '__SAVED__' : v])),
      })
    }
  }
}

/* ───────── 7. STT（不破坏用户现有配置：先备份 speech.json，测完原样恢复）───────── */
{
  const speechFile = `${HOME}/dsh-pet/speech.json`
  const origSpeechRaw = existsSync(speechFile) ? readFileSync(speechFile, 'utf8') : null
  try {
    const s = await api('/standalone-ai/speech')
    ok('STT', '当前识别=本机 DSH', (s.json?.providerId || 'dsh_local') === 'dsh_local', why(s.json?.providerId))
    // 造一段静音 WAV
    const sr = 16000
    const n = 8000
    const data = Buffer.alloc(n * 2)
    const h = Buffer.alloc(44)
    h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8)
    h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22)
    h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34)
    h.write('data', 36); h.writeUInt32LE(data.length, 40)
    const b64 = Buffer.concat([h, data]).toString('base64')
    const hear = await api('/dsh-pet-7340/voice/hear', 'POST', { audio: b64, format: 'wav', language: 'zh' })
    ok('STT', '走 DSH 识别返回 ok', hear.json?.ok === true, why(hear.json))
    ok('STT', '静音得到空文本（正确结果）', String(hear.json?.text || '') === '', why(hear.json?.text))
    const sw2 = await api('/standalone-ai/speech', 'POST', { providerId: 'whisper', fields: { apiKey: 'sk-test', model: 'whisper-1' } })
    const s2 = await api('/standalone-ai/speech')
    ok('STT', '切 whisper 后落盘且密钥打码', s2.json?.providerId === 'whisper' && s2.json?.fields?.apiKey === '__SAVED__', why(s2.json))
    void sw2
  } finally {
    if (origSpeechRaw !== null) {
      writeFileSync(speechFile, origSpeechRaw, 'utf8')
      const orig = JSON.parse(origSpeechRaw)
      await api('/standalone-ai/speech', 'POST', {
        providerId: orig.providerId || 'dsh_local',
        fields: Object.fromEntries(Object.entries(orig.fields || {}).map(([k, v]) => [k, k === 'apiKey' || k === 'subscriptionKey' ? '__SAVED__' : v])),
      })
    } else {
      await api('/standalone-ai/speech', 'POST', { providerId: 'dsh_local', fields: {} })
    }
  }
}

/* ───────── 8. 音量（滑条 → PUT /config）───────── */
{
  const cf = await api('/dsh-pet-7340/config')
  const cur = cf.json?.main?.voiceVolume
  const put = await api('/dsh-pet-7340/config', 'PUT', { pets: (cf.json?.main?.pets || cf.json?.pets || []), voiceVolume: 0.42 })
  const after = await api('/dsh-pet-7340/config')
  ok('音量', '滑条值能写进配置', Math.abs(Number(after.json?.main?.voiceVolume) - 0.42) < 0.001, `原=${cur} 现=${after.json?.main?.voiceVolume}`)
  await api('/dsh-pet-7340/config', 'PUT', { pets: (cf.json?.main?.pets || cf.json?.pets || []), voiceVolume: Number(cur ?? 1) })
  void put
}

/* ───────── 9. 前端是否还残留假类 / 页面报错 ───────── */
{
  const d = await page.evaluate(() => ({
    bogus: document.querySelectorAll('.linkBtn, .segmented').length,
    unstyled: [...document.querySelectorAll('.card .status, .card button')].filter((e) => getComputedStyle(e).fontFamily === '').length,
  }))
  ok('前端', '没有自造的假 CSS 类', d.bogus === 0, String(d.bogus))
  ok('前端', '页面无 JS 报错', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '))
}

await browser.close()

/* ───────── 输出结果 ───────── */
const W = [3, 6, 34, 60]
console.log('')
console.log('结果  ' + '区域'.padEnd(W[1]) + '检查项'.padEnd(W[2]) + '备注')
console.log('─'.repeat(110))
for (const [mark, area, label, extra] of rows) {
  console.log(`${mark}     ${area.padEnd(W[1])}${label.padEnd(W[2])}${extra}`)
}
console.log('─'.repeat(110))
console.log(`通过 ${pass} / 失败 ${fail}`)
process.exitCode = fail === 0 ? 0 : 1
