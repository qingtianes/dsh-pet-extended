/**
 * [PATCH 0002] 桥客户端：把桌宠的对话转给「养鱼人绑定的那个会话」。
 *
 * 为什么需要：dsh-pet 独立模式自己存一份 memory.json、自己调模型 ——
 * 那是一只**全新的、从零开始的角色**，不是用户养的那条有记忆的鱼。
 * 用户要的是「桌面上的她就是 QQ/DSH 里那个她」。
 *
 * 做法：dsh-pet 的 `/chat` 生成阶段先问一次桥；桥配好就用桥的回复，
 * 没配（或失败）再退回原来的模型调用 —— **不改变未配置用户的既有行为**。
 *
 * 配置放在 `<DSH_HOME>/dsh-pet/bridge.json`：
 *   { "url": "http://127.0.0.1:3080/pet-bridge", "pairingCode": "<43 位>" }
 * 也可以写完整 `/chat` 地址，两种都认。
 *
 * 配对码由桥的 `/pet-bridge/pair` 页面显示，抄一次即可；与网络拓扑无关
 * （本机 / 局域网 / 服务器域名都行）。
 *
 * @module dsh-pet/src/host/bridge-client
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path'
// [PATCH 0006] 连不通时自动重新发现（DSH 重启后端口会变）
import { repairBridge, isLocalUrl } from '../standalone/server/bridge-repair.ts';

/** 桥连接配置（都从本机文件读，不联网、不读环境变量）。 */
export interface BridgeConfig {
  /** 桥地址：可写 `<base>` 或直接写 `<base>/chat` */
  readonly url: string;
  /** 配对码（桥的 /pet-bridge/pair 页面显示的那串） */
  readonly pairingCode: string;
}

/** 生成结果：与 `generateChat` 同一个契约，调用方不用分支。 */
export type BridgeChatResult =
  | { ok: true; text: string; image?: string; action?: string }
  | { ok: false; reason: 'provider-missing' | 'generate-error'; message?: string };

/** 默认文件位置（DSH_HOME/dsh-pet/bridge.json）。 */
export function bridgeConfigPath(userRoot: string): string {
  return join(userRoot, 'bridge.json');
}

/** 把用户填的地址规范化成 `<...>/pet-bridge/chat`。 */
function normalizeChatUrl(raw: string): string {
  const base = raw.trim().replace(/\/+$/, '');
  if (base === '') return '';
  // 已经写了 /chat 就别再拼
  if (/\/chat$/.test(base)) return base;
  // 写了 /pet-bridge 就补 /chat；写了裸域名就补 /pet-bridge/chat
  if (/\/pet-bridge$/.test(base)) return `${base}/chat`;
  return `${base}/pet-bridge/chat`;
}

/**
 * 读桥配置；文件不存在、解析失败、字段不全 → 返回 null（= 没配桥，走原来的模型）。
 * @param userRoot - dsh-pet 的用户数据目录
 */
export async function readBridgeConfig(userRoot: string): Promise<BridgeConfig | null> {
  try {
    const text = await readFile(bridgeConfigPath(userRoot), 'utf8');
    const json: unknown = JSON.parse(text);
    if (json === null || typeof json !== 'object' || Array.isArray(json)) return null;
    const url = (json as { url?: unknown }).url;
    const pairingCode = (json as { pairingCode?: unknown }).pairingCode;
    if (typeof url !== 'string' || url.trim() === '') return null;
    // 配对码允许为空（桥那侧关掉 pairingRequired 时），但桥默认要求，所以这里不做强制
    return { url: url.trim(), pairingCode: typeof pairingCode === 'string' ? pairingCode.trim() : '' };
  } catch {
    // ENOENT / 坏 JSON / 权限 → 一律当"没配"，绝不打扰原有链路
    return null;
  }
}

/**
 * 通过桥发一轮对话，等它把这一轮的回复拿回来。
 *
 * @param cfg - 桥配置
 * @param text - 用户在气泡里打的字
 * @param timeoutMs - 上限；DSH 一轮可能几十秒，默认 180 秒
 * @returns 与 generateChat 同形；任何异常都归一成 `{ ok:false, reason:'generate-error' }`
 */
export async function chatViaBridge(
  cfg: BridgeConfig,
  text: string,
  timeoutMs = 180_000,
  /** [PATCH] 图片：{ mediaType, data(base64) }，桥会用 DSH 附件服务存图后注入会话 */
  image?: { mediaType: string; data: string },
): Promise<BridgeChatResult> {
  const url = normalizeChatUrl(cfg.url);
  if (url === '') return { ok: false, reason: 'generate-error', message: '桥地址为空' };

  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cfg.pairingCode !== '') headers.authorization = `Bearer ${cfg.pairingCode}`;

  const post = (target: string) =>
    fetch(target, {
      method: 'POST',
      headers,
      // wait:true = 请桥把这一轮的回复正文一起返回（而不是只回"已投递"）。
      // 桌宠拿它当她的回复显示；不带这个的话桥会立刻返回空，界面上就只有空气泡。
      body: JSON.stringify({ text, wait: true, ...(image === undefined ? {} : { image }) }),
      signal: AbortSignal.timeout(timeoutMs),
    })

  try {
    let res: Response
    try {
      res = await post(url)
    } catch (first) {
      // 本机地址连不通 → 多半是 DSH 重启换了端口，扫一遍再说
      if (!isLocalUrl(cfg.url)) throw first
      const fixed = await repairBridge()
      if (!fixed.reachable || fixed.url === '' || fixed.url === cfg.url) throw first
      res = await post(normalizeChatUrl(fixed.url))
    };
    const raw = await res.text();
    let json: unknown;
    try {
      json = raw === '' ? {} : JSON.parse(raw);
    } catch {
      return {
        ok: false,
        reason: 'generate-error',
        message: `桥返回的不是 JSON（HTTP ${res.status}）：${raw.slice(0, 120)}`,
      };
    }

    if (res.status === 401) {
      return {
        ok: false,
        reason: 'generate-error',
        message: '桥要求配对码：在浏览器打开 <桥地址>/pair 抄一次到桥连接里',
      };
    }

    const body = json as {
      ok?: unknown;
      text?: unknown;
      action?: unknown;
      image?: unknown;
      reason?: unknown;
      message?: unknown;
    };
    if (body.ok !== true) {
      const reason = typeof body.reason === 'string' ? body.reason : 'generate-error';
      const message = typeof body.message === 'string' ? body.message : `桥 HTTP ${res.status}`;
      return { ok: false, reason: reason === 'no-agent' ? 'provider-missing' : 'generate-error', message };
    }
    const reply = typeof body.text === 'string' ? body.text : '';
    if (reply === '') {
      return { ok: false, reason: 'generate-error', message: '桥返回了空回复' };
    }
    return {
      ok: true,
      text: reply,
      ...(typeof body.action === 'string' && body.action !== '' ? { action: body.action } : {}),
      ...(typeof body.image === 'string' && body.image !== '' ? { image: body.image } : {}),
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const friendly = /abort|timeout/i.test(msg) ? '桥没在时限内回话（那一轮可能还在跑）' : msg;
    return { ok: false, reason: 'generate-error', message: friendly };
  }
}
