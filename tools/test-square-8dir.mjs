/**
 * 移动「8 方向正方形」测试 —— 像素判定版（复刻 2026-11-11 历史做法）
 *
 * 历史做法（本会话原文，桥 cdecd6d 也引用了）：
 *   $HULLW=6840; $HULLH=1920; $R=500
 *   $dx=$R/$HULLW; $dy=$R/$HULLH            ← 两轴各自除以自己的分母
 *   每个方向：跑 R 像素 → 等 3 秒 → 回中心(instant) → 等 3 秒 → 下一个
 *   → 8 个落点围成边长 2R 的正方形
 *
 * 判定（像素）：
 *   主轴 |Δ| 与 R 相差 < 15%；非主轴 |Δ| < 20px
 *
 * 用法：
 *   node tools/test-square-8dir.mjs            # 走 205px + 跑 500px
 *   node tools/test-square-8dir.mjs walk       # 只测走（205px）
 *   node tools/test-square-8dir.mjs run        # 只测跑（500px）
 */
import fs from 'node:fs'
import path from 'node:path'

const PORT = Number(process.env.DSH_PET_PORT || 18755)
const HOME = process.env.DSH_HOME || path.resolve(import.meta.dirname, '..', 'test-home')
const rt = JSON.parse(fs.readFileSync(path.join(HOME, 'dsh-pet', 'standalone-runtime.json'), 'utf8'))
const BASE = `http://127.0.0.1:${PORT}/dsh-pet-7340`
const HEADERS = { 'content-type': 'application/json', 'x-dsh-pet-token': rt.token }

// 外接矩形像素（本机实测）；改机器时按窗口并集改这两个数
const HULL_W = 6840
const HULL_H = 1920
/**
 * 测试起点 = 主屏中心（不是"当前位置"）。
 * 为什么必须固定：起点贴边时，朝那边的第一步会被屏幕边界夹掉
 * （实测起点 y=0.29 时往北只走了 67px 就被夹），整张正方形表就废了。
 * 0.187 = 主屏中心横向（1280/6840），0.55 ≈ 视觉中间偏下。
 */
const CENTER = { x: 0.187, y: 0.55 }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const DIRS = [
  { name: '北', dx: 0, dy: -1 },
  { name: '东北', dx: 1, dy: -1 },
  { name: '东', dx: 1, dy: 0 },
  { name: '东南', dx: 1, dy: 1 },
  { name: '南', dx: 0, dy: 1 },
  { name: '西南', dx: -1, dy: 1 },
  { name: '西', dx: -1, dy: 0 },
  { name: '西北', dx: -1, dy: -1 },
]

async function pose() {
  const r = await fetch(`${BASE}/pose?pet=main`, { headers: HEADERS })
  const j = await r.json()
  return j.pose || j
}

async function position(body) {
  const r = await fetch(`${BASE}/position?pet=main&surface=desktop`, {
    method: 'POST', headers: HEADERS, body: JSON.stringify({ ...body, surface: 'desktop' }),
  })
  return r.json()
}

/** 一个模式：mode = 'walk' | 'run'，R 为像素半径 */
async function runMode(mode, R) {
  // 2026-11-11 改动后：跑 = 侧身急躁跑（循环），走 = 螃蟹走路 / 竖直 原地漂浮踏步
  const animH = mode === 'run' ? '侧身急躁跑' : '螃蟹走路'
  const animV = mode === 'run' ? '侧身急躁跑' : '原地漂浮踏步'
  const useLoop = mode === 'run'
  // 等动画走完：水平/斜向等迈步段（走约 10s、跑约 8s）；竖直按 距离/150 + 起势 0.5s
  // 跑：500px / 240px·s⁻¹ ≈ 2.1s，留足余量；走：动画迈步段较长
  const waitH = mode === 'run' ? 5 : 11
  const waitV = mode === 'run' ? 5 : Math.ceil(R / 150 + 1.5)

  await position({ x: CENTER.x, y: CENTER.y, mode: 'instant' })
  await sleep(900)
  const center = await pose()
  console.log(`\n########## ${mode === 'run' ? '跑 run' : '走 walk'}  R=${R}px ##########`)
  console.log(`中心点: x=${center.x.toFixed(4)} y=${center.y.toFixed(4)}  (屏幕约 ${Math.round(center.x * HULL_W)}, ${Math.round(center.y * HULL_H)}px)`)
  console.log('方向   目标位移        实际位移           判定')

  let pass = 0
  for (const d of DIRS) {
    const tx = center.x + (d.dx * R) / HULL_W
    const ty = center.y + (d.dy * R) / HULL_H
    const vertical = d.dx === 0
    await position({ x: tx, y: ty, mode: 'line', duration: mode === 'run' ? Math.round((R / 240) * 1000) : 1600, anim: vertical ? animV : animH, ...(useLoop ? { loop: true } : {}) })
    await sleep((vertical ? waitV : waitH) * 1000)
    const p = await pose()
    const pdx = Math.round((p.x - center.x) * HULL_W)
    const pdy = Math.round((p.y - center.y) * HULL_H)
    const okX = d.dx === 0 ? Math.abs(pdx) < 20 : Math.abs(Math.abs(pdx) - R) < R * 0.15 && Math.sign(pdx) === d.dx
    const okY = d.dy === 0 ? Math.abs(pdy) < 20 : Math.abs(Math.abs(pdy) - R) < R * 0.15 && Math.sign(pdy) === d.dy
    const ok = okX && okY
    if (ok) pass += 1
    console.log(
      d.name.padEnd(4) +
        `(${(d.dx * R).toString().padStart(5)},${(d.dy * R).toString().padStart(5)})px`.padEnd(18) +
        `dx=${pdx.toString().padStart(5)} dy=${pdy.toString().padStart(5)} px`.padEnd(20) +
        (ok ? '✓' : '✗'),
    )
    // 复位（instant）后等 3 秒，与历史做法一致
    await position({ x: center.x, y: center.y, mode: 'instant' })
    await sleep(3000)
  }
  console.log(`通过 ${pass} / ${DIRS.length}`)
  return pass
}

const which = (process.argv[2] || 'both').toLowerCase()
let ok = 0
let total = 0
if (which === 'both' || which === 'walk') { total += 8; ok += await runMode('walk', Math.round(0.03 * HULL_W)) }
if (which === 'both' || which === 'run') { total += 8; ok += await runMode('run', 500) }
console.log(`\n总计：通过 ${ok} / ${total}`)
process.exitCode = ok === total ? 0 : 1
