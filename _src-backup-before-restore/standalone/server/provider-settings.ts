/**
 * [PATCH 0007] 通用的「服务商配置」处理器：TTS 与 STT 只是文件名不同。
 *
 * 原来 voice-handler.ts 只服务 voice.json；识别那边要一份一模一样的逻辑，
 * 与其复制，不如把「文件名 + 允许的服务商表」抽成参数。
 *
 * 与上游 AI 设置保持同一套规矩：**密钥永不回显**。
 * 读的时候把密钥字段换成占位符，保存时值仍为占位符就表示"沿用原来的"。
 *
 * @module dsh-pet/src/standalone/server/provider-settings
 */
import { type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { petHome } from './bridge-repair.ts'
import { rejectRequest } from '../request-security.ts'
import { sendJson } from './respond.ts'

/** 密钥类字段：读时不回显，写时收到占位符就沿用旧值 */
export const SECRET_FIELDS = new Set(['apiKey', 'subscriptionKey'])

/** 占位符 */
export const SAVED = '__SAVED__'

/** 一张配置表的定义 */
export interface ProviderSettingsOptions {
  /** 存到 <DSH_HOME>/dsh-pet/ 下的文件名，如 'voice.json' */
  readonly fileName: string
  /** 允许的 providerId（不含空串 = 内置） */
  readonly allowed: ReadonlyArray<string>
  /** 保存后提示的话 */
  readonly savedNote: string
}

/** 读请求体 */
async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  await new Promise<void>((resolve, reject) => {
    req.on('data', (c: Buffer) => chunks.push(Buffer.from(c)))
    req.once('end', resolve)
    req.once('error', reject)
  })
  const text = Buffer.concat(chunks).toString('utf8')
  if (text === '') return {}
  const parsed: unknown = JSON.parse(text)
  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {}
}

/** 对外视图：密钥打码 */
function redact(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(fields)) {
    out[k] = SECRET_FIELDS.has(k) && typeof v === 'string' && v !== '' ? SAVED : v
  }
  return out
}

/**
 * 造一个处理器：GET 读配置 / POST 保存。
 * @param opt - 文件与服务商表
 */
export function providerSettingsHandler(
  opt: ProviderSettingsOptions,
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const filePath = (): string => join(petHome(), opt.fileName)

  const readRaw = async (): Promise<{ providerId: string; fields: Record<string, unknown> }> => {
    try {
      const json = JSON.parse(await readFile(filePath(), 'utf8')) as {
        providerId?: unknown
        fields?: unknown
      }
      const providerId = typeof json.providerId === 'string' ? json.providerId : ''
      const rawFields = json.fields
      const fields =
        rawFields !== null && typeof rawFields === 'object' && !Array.isArray(rawFields)
          ? (rawFields as Record<string, unknown>)
          : {}
      return { providerId, fields }
    } catch {
      return { providerId: '', fields: {} }
    }
  }

  return async (req, res) => {
    if (req.method === 'GET') {
      const cfg = await readRaw()
      sendJson(res, 200, {
        providerId: cfg.providerId,
        fields: redact(cfg.fields),
        providers: opt.allowed,
        secretPlaceholder: SAVED,
      })
      return
    }

    if (req.method !== 'POST') {
      rejectRequest(res, 405, '仅支持 GET 或 POST')
      return
    }
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      rejectRequest(res, 415, '请使用 JSON')
      return
    }

    let body: Record<string, unknown>
    try {
      body = await readJsonBody(req)
    } catch {
      sendJson(res, 400, { ok: false, message: '请求格式无效' })
      return
    }

    const providerId = String(body.providerId ?? '').trim()
    const isBuiltin = providerId === ''
    if (!isBuiltin && !opt.allowed.includes(providerId)) {
      sendJson(res, 200, { ok: false, message: '不认识的服务商：' + providerId })
      return
    }

    const incoming =
      body.fields !== null && typeof body.fields === 'object' && !Array.isArray(body.fields)
        ? (body.fields as Record<string, unknown>)
        : {}

    // 占位符 = 沿用旧密钥
    const old = await readRaw()
    const fields: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(incoming)) {
      if (typeof v === 'string' && v.trim() === '') continue
      if (v === SAVED) {
        if (typeof old.fields[k] === 'string') fields[k] = old.fields[k]
        continue
      }
      fields[k] = v
    }

    try {
      await mkdir(petHome(), { recursive: true })
      await writeFile(
        filePath(),
        JSON.stringify({ providerId: isBuiltin ? '' : providerId, fields }, null, 2),
        { encoding: 'utf8', mode: 0o600 },
      )
    } catch {
      sendJson(res, 200, { ok: false, message: '写不进配置，检查磁盘权限' })
      return
    }

    sendJson(res, 200, {
      ok: true,
      providerId: isBuiltin ? '' : providerId,
      fields: redact(fields),
      note: opt.savedNote,
    })
  }
}
