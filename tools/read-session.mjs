/**
 * 读 dsh 会话文件并导出最近事件。只读，不改文件。
 *
 * dsh 的 session.v4.jsonl.zstd 是**多帧 zstd 追加**格式：每次写盘追加一个完整帧，
 * 所以必须按帧边界切开逐帧解压 —— 直接对整文件 decompress 只会得到第一帧（会话头）。
 *
 * 用法：
 *   node tools/read-session.mjs <sessionDir> [事件条数]
 *   node tools/read-session.mjs <sessionDir> --tools    # 只看工具调用
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const ZSTD_MAGIC = 0xfd2fb528

/** 按帧边界逐帧解压 */
function decompressFrames(buf) {
  const offsets = []
  for (let i = 0; i < buf.length - 3; i++) {
    if (buf.readUInt32LE(i) === ZSTD_MAGIC) offsets.push(i)
  }
  if (offsets.length === 0) return ''
  const parts = []
  for (let k = 0; k < offsets.length; k++) {
    const start = offsets[k]
    const end = k + 1 < offsets.length ? offsets[k + 1] : buf.length
    try {
      parts.push(zlib.zstdDecompressSync(buf.subarray(start, end)))
    } catch {
      // 末帧可能还在写，跳过
    }
  }
  return Buffer.concat(parts).toString('utf8')
}

const dir = process.argv[2]
const onlyTools = process.argv.includes('--tools')
const tailCount = Number(process.argv.find((a) => /^\d+$/.test(a)) || 40)
if (!dir) {
  console.error('用法: node tools/read-session.mjs <sessionDir> [事件条数] [--tools]')
  process.exit(2)
}

const file = path.join(dir, 'session.v4.jsonl.zstd')
if (!fs.existsSync(file)) {
  console.error('找不到:', file)
  process.exit(2)
}

const text = decompressFrames(fs.readFileSync(file))
const lines = text.split('\n').filter((l) => l.trim() !== '')
console.log(`会话事件 ${lines.length} 条\n`)

const out = []
for (const line of lines) {
  let ev
  try {
    ev = JSON.parse(line)
  } catch {
    continue
  }
  const type = ev.type || '?'
  const d = ev.data || {}
  const t = ev.ts ? new Date(ev.ts).toTimeString().slice(0, 8) : ''

  if (type === 'session') {
    out.push(`  ${t} [session] id=${ev.id} cwd=${ev.cwd}`)
    continue
  }
  if (type === 'user/message' || type === 'assistant/message') {
    if (onlyTools) continue
    const parts = (d.message && d.message.content) || d.content || []
    const s = Array.isArray(parts)
      ? parts
          .filter((c) => c && (c.type === 'text' || c.type === 'tool_use' || c.type === 'tool_result'))
          .map((c) => (c.type === 'text' ? c.text : `«${c.type}:${c.name || ''}»`))
          .join(' ')
      : String(parts)
    out.push(`  ${t} [${type.replace('/message', '')}] ${s.replace(/\s+/g, ' ').slice(0, 180)}`)
    continue
  }
  // 工具相关事件：尽量挤出工具名与入参摘要
  const brief = JSON.stringify(d)
  if (onlyTools && !/tool/i.test(type)) continue
  out.push(`  ${t} [${type}] ${brief.slice(0, 220)}`)
}

console.log(out.slice(-tailCount).join('\n'))
