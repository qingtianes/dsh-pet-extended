/**
 * [PATCH 0008] 对话方式：原作者方案 vs 锁定 DSH 里的那个会话。
 *
 * 为什么要有这个开关：
 *   上游（原作者方案）的"对话"= 桌宠自己存一份 memory、自己调模型 —— 那是一只**全新的角色**，
 *   跟用户在 QQ/DSH 里养的那条鱼毫无关系。
 *   我们要的是"桌面上的她 = 那个会话里的她"。两条路语义完全不同，不该由代码猜，该让用户选。
 *
 * 存在 `<DSH_HOME>/dsh-pet/dialog.json`：
 *   { "mode": "bridge" }  ← 跟她聊（用 DSH 里那个会话）【默认】
 *   { "mode": "own" }     ← 用桌宠自己的 AI（原作者方案）
 *
 * 默认值的选择：**没配置文件时按"桥连上了就走桥"**，与打补丁前的行为一致；
 * 没连桥自然就落回自己的 AI。这样老用户升级不会被改行为。
 *
 * @module dsh-pet/src/host/dialog-mode
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/** 两种对话方式 */
export type DialogMode = 'bridge' | 'own'

/** dialog.json 路径 */
export function dialogModePath(userRoot: string): string {
  return join(userRoot, 'dialog.json')
}

/**
 * 读用户选的对话方式；没配返回 null（调用方按"有桥走桥"决定）。
 * @param userRoot - dsh-pet 用户数据目录
 */
export async function readDialogMode(userRoot: string): Promise<DialogMode | null> {
  try {
    const json = JSON.parse(await readFile(dialogModePath(userRoot), 'utf8')) as { mode?: unknown }
    if (json.mode === 'bridge' || json.mode === 'own') return json.mode
    return null
  } catch {
    return null
  }
}
