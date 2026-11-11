/**
 * 移动「8 方向正方形」测试（复刻旧版调试移动距离时的做法）
 *
 * 方法（主人 2026-11-11 修正）：
 *   从同一个原点出发，8 个方向各走一步；**每步之前先回到原点**。
 *   8 个落点围出来的就是正方形：
 *     · 4 个斜向落点 = 四个角
 *     · 4 个正向落点 = 四条边的中点
 *   第 9 个方向 toward 不参与本测试（它只演动作 + 动画自身的真实位移，不许用定位锁死）。
 *
 * 判定：
 *   主轴 |Δ| ≈ 步长（≥0.015）；非主轴 |Δ| < 0.006（不许漂移）
 *   走的动画：水平/斜向 螃蟹走路，竖直 原地漂浮踏步
 *   跑的动画：水平/斜向 原地左转奔跑（≥420px 自动跑），竖直 原地漂浮踏步
 *
 * 用法：
 *   node tools/test-square-8dir.mjs            # 走 + 跑 各一遍
 *   node tools/test-square-8dir.mjs walk       # 只测走
 *   node tools/test-square-8dir.mjs run        # 只测跑
 * 前置：桌宠 standalone 在跑（默认 18755），token 从 DSH_HOME 的 standalone-runtime.json 读。
 */
import fs from 'node:fs'
import path from 'node:path'

const PORT = Number(process.env.DSH_PET_PORT || 18755)
const HOME = process.env.DSH_HOME || path.resolve(import.meta.dirname, '..', 'test-home')
const rt = JSON.parse(fs.readFileSync(path.join(HOME, 'dsh-pet', 'standalone-runtime.json'), 'utf8'))
const BASE = `http://127.0.0.1:${PORT}/dsh-pet-7340`
const TOKEN = rt.token
const ORIGIN = { x: 0.2, y: 0.55 }
const DIRS = ['right', 'down-right', 'down', 'down-left', 'left', 'up-left', 'up', 'up-right']
const EXPECT = {
  right: [1, 0], 'down-right': [1, 1], down: [0, 1], 'down-left': [-1, 1],
  left: [-1, 0], 'up-left': [-1, -1], up: [0, -1], 'up-right': [1, -1],
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const headers = { 'content-type': 'application/json', 'x-dsh-pet-token': TOKEN }

async function pose() {
  const r = await fetch(`${BASE}/pose?pet=main`, { headers })
  const j = await r.json()
  return j.pose || j
}

async function position(body) {
  const r = await fetch(`${BASE}/position?pet=main&surface=desktop`, {
    method: 'POST', headers, body: JSON.stringify({ ...body, surface: 'desktop' }),
  })
  return r.json()
}

async function runMode(label, step, mode) {
  const animH = mode === 'run' ? '原地左转奔跑' : '螃蟹走路'
  const animV = '原地漂浮踏步'
  // 动画时长：水平/斜向等迈步段走完（走约 12s、跑约 9s）；竖直 4~5s
  const waitH = mode === 'run' ? 9 : 12
  const waitV = mode === 'run' ? 5 : 4
  let pass = 0
  const rows = []
  for (const dir of DIRS) {
    await position({ ...ORIGIN, mode: 'instant' })
    await sleep(800)
    const before = await pose()
    const [ex, ey] = EXPECT[dir]
    const tx = Number((before.x + ex * step).toFixed(4))
    const ty = Number((before.y + ey * step).toFixed(4))
    const vertical = ey !== 0 && ex === 0
    await position({ x: tx, y: ty, mode: 'line', duration: 3000, anim: vertical ? animV : animH })
    await sleep((vertical ? waitV : waitH) * 1000)
    const after = await pose()
    const dx = after.x - before.x
    const dy = after.y - before.y
    const okX = ex === 0 ? Math.abs(dx) < 0.006 : Math.sign(dx) === ex && Math.abs(dx) > 0.015
    const okY = ey === 0 ? Math.abs(dy) < 0.006 : Math.sign(dy) === ey && Math.abs(dy) > 0.015
    const ok = okX && okY
    if (ok) pass += 1
    rows.push([dir, vertical ? animV : animH, after.x.toFixed(3), after.y.toFixed(3), dx.toFixed(4), dy.toFixed(4), ok ? '✓' : '✗'])
  }
  console.log(`\n########## ${label}（步长 ${step}）##########`)
  console.log('方向        动画        落点x   落点y    dx       dy      判定')
  for (const r of rows) console.log(r[0].padEnd(11) + r[1].padEnd(12) + r[2].padStart(6) + r[3].padStart(8) + r[4].padStart(9) + r[5].padStart(9) + '   ' + r[6])
  console.log(`通过 ${pass} / 失败 ${DIRS.length - pass}`)
  await position({ ...ORIGIN, mode: 'instant' })
  return pass
}

const which = (process.argv[2] || 'both').toLowerCase()
let ok = 0
let total = 0
if (which === 'both' || which === 'walk') { total += 8; ok += await runMode('走 walk', 0.03, 'walk') }
if (which === 'both' || which === 'run') { total += 8; ok += await runMode('跑 run', 0.08, 'run') }
console.log(`\n总计：通过 ${ok} / ${total}`)
process.exitCode = ok === total ? 0 : 1
