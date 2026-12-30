#!/usr/bin/env node
/**
 * 跨平台（macOS / Linux / Windows）官方绿色包 app.asar 补丁器（纯 Node ≥22 零依赖）。
 *
 * 用法：
 *   node tools/patch-asar.mjs inspect <官方绿色包目录或 .app 路径>
 *   node tools/patch-asar.mjs apply   <官方绿色包目录或 .app 路径> [--source <已构建的 upstream 目录>]
 *   node tools/patch-asar.mjs restore <官方绿色包目录或 .app 路径>
 *
 * 说明：
 *   · 只覆盖 lib/*.js 与 runtime/electron-helper/**，绝不改动原版 assets/** 动画素材与 runtime/bootstrap.mjs。
 *   · 首次打补丁自动备份 app.asar → app.asar.orig，随时可 restore 一键还原。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'

const TARGET_VERSION = '0.4.15'
const FALLBACK_EXTENDED_MARKER = '0.4.15-ext.4'
const BLOCK_SIZE = 4 * 1024 * 1024

function resolveExtendedMarker(srcDir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(srcDir, 'package.json'), 'utf8'))
    if (pkg && typeof pkg.dshPetExtended === 'string' && pkg.dshPetExtended.trim() !== '') {
      return pkg.dshPetExtended.trim()
    }
  } catch {}
  return FALLBACK_EXTENDED_MARKER
}

function resolveAsarPath(targetDir) {
  const abs = path.resolve(targetDir)
  const check = (dir) => {
    const candidates = [
      path.join(dir, 'resources', 'app.asar'), // Windows / Linux 绿色包根目录
      path.join(dir, 'Contents', 'Resources', 'app.asar'), // macOS dsh-pet.app
      path.join(dir, 'dsh-pet.app', 'Contents', 'Resources', 'app.asar'), // macOS 解压目录
      dir.endsWith('.asar') ? dir : '',
    ].filter(Boolean)
    return candidates.find((c) => fs.existsSync(c)) || ''
  }
  const direct = check(abs)
  if (direct) return direct
  // 兼容多了一层外层解压目录的情况（如 dsh-pet-win-x64/dsh-pet-0.4.15-win-x64）
  if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
    for (const ent of fs.readdirSync(abs, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue
      const nested = check(path.join(abs, ent.name))
      if (nested) return nested
    }
  }
  throw new Error(`在 ${abs} 下找不到 resources/app.asar（或 Contents/Resources/app.asar）`)
}

function readAsarHeader(asarPath) {
  const fd = fs.openSync(asarPath, 'r')
  try {
    const pre = Buffer.alloc(16)
    if (fs.readSync(fd, pre, 0, 16, 0) !== 16) throw new Error('app.asar 文件头损坏')
    const sizePayload = pre.readUInt32LE(0)
    const headerPickleSize = pre.readUInt32LE(4)
    const jsonLen = pre.readUInt32LE(12)
    if (sizePayload !== 4 || headerPickleSize < 8 || jsonLen === 0 || jsonLen > headerPickleSize) {
      throw new Error('app.asar Pickle 头格式异常')
    }
    const jsonBuf = Buffer.alloc(jsonLen)
    fs.readSync(fd, jsonBuf, 0, jsonLen, 16)
    return {
      header: JSON.parse(jsonBuf.toString('utf8')),
      dataStart: 8 + headerPickleSize,
    }
  } finally {
    fs.closeSync(fd)
  }
}

function readAsarEntry(asarPath, relPath) {
  const { header, dataStart } = readAsarHeader(asarPath)
  const parts = relPath.split('/')
  let cur = header
  for (let i = 0; i < parts.length; i++) {
    if (!cur?.files?.[parts[i]]) return null
    cur = cur.files[parts[i]]
  }
  if (cur.offset === undefined || cur.size === undefined) return null
  const fd = fs.openSync(asarPath, 'r')
  try {
    const buf = Buffer.alloc(Number(cur.size))
    fs.readSync(fd, buf, 0, buf.length, dataStart + Number(cur.offset))
    return buf
  } finally {
    fs.closeSync(fd)
  }
}

function flatten(node, prefix, map, unpackedDirs) {
  if (prefix && node.unpacked) unpackedDirs.add(prefix)
  for (const [name, child] of Object.entries(node.files || {})) {
    const rel = prefix ? `${prefix}/${name}` : name
    if (child.files) flatten(child, rel, map, unpackedDirs)
    else map.set(rel, { fromOrig: true, ...child })
  }
}

function integrityOfBuffer(buf) {
  const whole = crypto.createHash('sha256').update(buf).digest('hex')
  const blocks = []
  if (buf.length === 0) blocks.push(whole)
  else {
    for (let off = 0; off < buf.length; off += BLOCK_SIZE) {
      blocks.push(crypto.createHash('sha256').update(buf.subarray(off, Math.min(buf.length, off + BLOCK_SIZE))).digest('hex'))
    }
  }
  return { algorithm: 'SHA256', hash: whole, blockSize: BLOCK_SIZE, blocks }
}

function walkDir(root, prefix = '') {
  const out = []
  for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, ent.name)
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name
    if (ent.isDirectory()) out.push(...walkDir(full, rel))
    else out.push({ rel, full })
  }
  return out
}

function writeAsar(origPath, origDataStart, entries, outPath, unpackedDirs = new Set()) {
  const keys = [...entries.keys()].sort()
  const root = { files: {} }
  const dataList = []
  let nextOffset = 0

  for (const rel of keys) {
    const e = entries.get(rel)
    const leaf = {}
    if (e.link) {
      leaf.link = e.link
    } else if (e.unpacked) {
      leaf.size = Number(e.size || 0)
      leaf.unpacked = true
      if (e.executable) leaf.executable = true
      if (e.integrity) leaf.integrity = e.integrity
    } else {
      const size = e.fromOrig ? Number(e.size) : e.bytes.length
      leaf.size = size
      leaf.offset = String(nextOffset)
      if (e.executable) leaf.executable = true
      if (e.fromOrig && e.integrity) leaf.integrity = e.integrity
      else if (!e.fromOrig) leaf.integrity = integrityOfBuffer(e.bytes)
      dataList.push({ rel, e, size })
      nextOffset += size
    }
    const parts = rel.split('/')
    let cur = root
    let dirRel = ''
    for (let i = 0; i < parts.length - 1; i++) {
      dirRel = dirRel ? `${dirRel}/${parts[i]}` : parts[i]
      cur.files[parts[i]] ||= unpackedDirs.has(dirRel) ? { unpacked: true, files: {} } : { files: {} }
      cur = cur.files[parts[i]]
    }
    cur.files[parts[parts.length - 1]] = leaf
  }

  const jsonBuf = Buffer.from(JSON.stringify(root), 'utf8')
  const alignedLen = (jsonBuf.length + 3) & ~3
  const headerPayloadSize = 4 + alignedLen
  const headerPickleSize = 4 + headerPayloadSize
  const hdr = Buffer.alloc(8 + headerPickleSize)
  hdr.writeUInt32LE(4, 0)
  hdr.writeUInt32LE(headerPickleSize, 4)
  hdr.writeUInt32LE(headerPayloadSize, 8)
  hdr.writeUInt32LE(jsonBuf.length, 12)
  jsonBuf.copy(hdr, 16)

  const inFd = fs.openSync(origPath, 'r')
  const outFd = fs.openSync(outPath, 'w')
  try {
    fs.writeSync(outFd, hdr)
    const chunk = Buffer.alloc(1024 * 1024)
    for (const { e, size } of dataList) {
      if (e.fromOrig) {
        let pos = origDataStart + Number(e.offset)
        let rem = size
        while (rem > 0) {
          const n = fs.readSync(inFd, chunk, 0, Math.min(chunk.length, rem), pos)
          if (n <= 0) throw new Error('读取原始 app.asar 截断')
          fs.writeSync(outFd, chunk, 0, n)
          pos += n
          rem -= n
        }
      } else {
        fs.writeSync(outFd, e.bytes)
      }
    }
  } finally {
    fs.closeSync(inFd)
    fs.closeSync(outFd)
  }
}

function readPkg(asarPath, label) {
  const pkgBuf = readAsarEntry(asarPath, 'package.json')
  if (!pkgBuf) throw new Error(`${label}缺少 package.json，不是有效的 dsh-pet 包：${asarPath}`)
  return JSON.parse(pkgBuf.toString('utf8'))
}

// app.asar.orig 只有在确实是未打补丁的官方原版时才配当备份/还原基线。
// 已打补丁（带 dshPetExtended 标记）或版本不对的 .orig 一律拒绝使用，
// 免得把加强版误存成“原版”、还原时还宣称已恢复官方原版。
function assertCleanOriginal(pkg, label) {
  if (!pkg || typeof pkg !== 'object' || pkg.name !== 'dsh-pet' || pkg.version !== TARGET_VERSION || pkg.dshPetExtended) {
    const desc = pkg && typeof pkg === 'object' ? `${pkg.name}@${pkg.version}` : '无效内容'
    const ext = pkg && typeof pkg === 'object' && pkg.dshPetExtended ? `，已打加强补丁 ${pkg.dshPetExtended}` : ''
    throw new Error(
      `${label}不是干净的官方原版（检测到 ${desc}${ext}），` +
      `已拒绝使用它作备份/还原基线。请重新解压一份官方 dsh-pet@${TARGET_VERSION} 绿色包再操作，` +
      `不要把已打补丁的 app.asar 改名成 app.asar.orig。`,
    )
  }
}

const [cmd, target, ...rest] = process.argv.slice(2)
const srcIdx = rest.indexOf('--source')
const sourceDir = srcIdx >= 0 && rest[srcIdx + 1]
  ? path.resolve(rest[srcIdx + 1])
  : path.resolve(import.meta.dirname, '..', 'upstream')

if (!cmd || !target || !['inspect', 'apply', 'restore'].includes(cmd)) {
  console.error('用法：node tools/patch-asar.mjs <inspect|apply|restore> <官方绿色包目录或 .app> [--source <构建目录>]')
  process.exit(1)
}

const asarPath = resolveAsarPath(target)
const backupPath = `${asarPath}.orig`

if (cmd === 'inspect') {
  const pkg = readPkg(asarPath, 'app.asar ')
  let backup = null
  if (fs.existsSync(backupPath)) {
    try {
      const backupPkg = readPkg(backupPath, 'app.asar.orig ')
      backup = {
        version: (backupPkg && backupPkg.version) || null,
        patched: Boolean(backupPkg && backupPkg.dshPetExtended),
        cleanOriginal:
          Boolean(backupPkg && typeof backupPkg === 'object') &&
          backupPkg.name === 'dsh-pet' &&
          backupPkg.version === TARGET_VERSION &&
          !backupPkg.dshPetExtended,
      }
    } catch (err) {
      backup = { cleanOriginal: false, error: err.message }
    }
  }
  console.log(JSON.stringify({
    asarPath,
    name: pkg.name,
    version: pkg.version,
    patched: Boolean(pkg.dshPetExtended),
    extendedVersion: pkg.dshPetExtended || null,
    hasBackup: fs.existsSync(backupPath),
    backup,
  }, null, 2))
  process.exit(0)
}

function resignMacAppIfNeeded(targetAsar) {
  if (process.platform !== 'darwin') return
  const norm = targetAsar.replace(/\\/g, '/')
  const idx = norm.indexOf('.app/Contents/Resources/app.asar')
  if (idx < 0) return
  const appBundlePath = targetAsar.slice(0, idx + 4)
  try {
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', appBundlePath], { stdio: 'ignore' })
    console.log(`✓ 已重签 macOS 应用包（ad-hoc）：${appBundlePath}`)
  } catch {
    // 系统无 codesign 时静默跳过
  }
}

if (cmd === 'restore') {
  if (!fs.existsSync(backupPath)) throw new Error(`未找到原版备份：${backupPath}`)
  // 还原前先验备份本身；不干净就停手并保留 .orig，绝不删掉它再宣称还原成功。
  assertCleanOriginal(readPkg(backupPath, 'app.asar.orig '), 'app.asar.orig ')
  fs.copyFileSync(backupPath, asarPath)
  fs.unlinkSync(backupPath)
  resignMacAppIfNeeded(asarPath)
  console.log(`✓ 已还原官方原版：${asarPath}`)
  process.exit(0)
}

const pkg = readPkg(asarPath, 'app.asar ')
if (pkg.name !== 'dsh-pet' || pkg.version !== TARGET_VERSION) {
  throw new Error(`版本不匹配：检测到 ${pkg.name}@${pkg.version}，仅适配 dsh-pet@${TARGET_VERSION}`)
}

if (!fs.existsSync(backupPath)) {
  // 当前已经是加强版又没有备份时，绝不能把加强版存成“官方原版”备份。
  if (pkg.dshPetExtended) {
    throw new Error(
      `当前 app.asar 已打加强补丁（${pkg.dshPetExtended}）且没有 app.asar.orig 备份，` +
      `已拒绝把加强版误存为官方原版。请重新解压一份官方 dsh-pet@${TARGET_VERSION} 绿色包，` +
      `或把真正的官方原版 app.asar 放回后再打补丁。`,
    )
  }
  fs.copyFileSync(asarPath, backupPath)
  console.log(`已备份官方原版 → ${backupPath}`)
} else {
  assertCleanOriginal(readPkg(backupPath, 'app.asar.orig '), 'app.asar.orig ')
}

const { header, dataStart } = readAsarHeader(backupPath)
const map = new Map()
const unpackedDirs = new Set()
flatten(header, '', map, unpackedDirs)

for (const k of [...map.keys()]) {
  if ((k.startsWith('lib/') && k.endsWith('.js')) || k.startsWith('runtime/electron-helper/')) {
    map.delete(k)
  }
}

let count = 0
for (const ent of fs.readdirSync(path.join(sourceDir, 'lib'), { withFileTypes: true })) {
  if (ent.isFile() && ent.name.endsWith('.js')) {
    map.set(`lib/${ent.name}`, { fromOrig: false, bytes: fs.readFileSync(path.join(sourceDir, 'lib', ent.name)) })
    count++
  }
}
for (const f of walkDir(path.join(sourceDir, 'runtime', 'electron-helper'), 'runtime/electron-helper')) {
  map.set(f.rel, { fromOrig: false, bytes: fs.readFileSync(f.full) })
  count++
}

const origPkg = JSON.parse(readAsarEntry(backupPath, 'package.json').toString('utf8'))
origPkg.dshPetExtended = resolveExtendedMarker(sourceDir)
map.set('package.json', { fromOrig: false, bytes: Buffer.from(JSON.stringify(origPkg), 'utf8') })

const tmpPath = `${asarPath}.tmp`
try {
  writeAsar(backupPath, dataStart, map, tmpPath, unpackedDirs)
  fs.copyFileSync(tmpPath, asarPath)
  fs.unlinkSync(tmpPath)
} catch (err) {
  try {
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
  } catch {}
  throw err
}
resignMacAppIfNeeded(asarPath)
console.log(`✓ 已打上加强补丁（覆盖 ${count} 个代码文件，保留全部原版素材）：${asarPath}`)
