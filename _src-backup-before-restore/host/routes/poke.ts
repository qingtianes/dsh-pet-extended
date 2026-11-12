/**
 * [PATCH 0012] 戳一下：渲染端点击 → 转发给 DSH 桥的 `POST /pet-bridge/poke`。
 *
 * 为什么要宿主中转，而不是渲染端直接打桥：
 *   · 渲染端跑在桌面窗口里，跨端口请求会被 CORS 拦掉；
 *   · 桥的配对码只存在桌宠自己的 `bridge.json` 里，渲染端不该知道它。
 *
 * 桥收到 poke 后会往绑定会话里投一条「主人刚才戳了你的身体一下」的提示，
 * 让她用 pet_say(bubble_only=true, mood=…) 回一句 —— 提示词在桥里内置，
 * 所以所有用户的反应口径一致。
 *
 * 没配桥 / 桥不可达：返回 ok:false + 原因，渲染端静默忽略即可（不影响点击动画与音效）。
 * @module dsh-pet/src/host/routes/poke
 */
import { readBridgeConfig } from '../bridge-client.ts';
import type { PetRouteDeps, RouteInput } from './types.ts';
import type { RouteResult } from '../http.ts';
import { failResult, methodNotAllowed, okResult } from './result.ts';

/** 桥的 poke 端点由会话 URL 推导：…/pet-bridge/chat → …/pet-bridge/poke */
function pokeUrlOf(chatUrl: string): string {
  const base = String(chatUrl || '').trim().replace(/\/+$/, '').replace(/\/chat$/, '');
  if (base === '') return '';
  return `${base}/poke`;
}

/** 领域：未命中返回 undefined，命中返回应答。 */
export async function handlePokeRoutes(
  deps: PetRouteDeps,
  input: RouteInput,
): Promise<RouteResult | undefined> {
  const { method, rest, url } = input;
  if (rest !== 'poke') return undefined;
  if (method !== 'POST') return methodNotAllowed();

  const petId = String(url.searchParams.get('pet') ?? '').trim();
  const cfg = await readBridgeConfig(deps.userRoot);
  if (cfg === null) return okResult({ ok: false, reason: 'no-bridge', message: '这只桌宠还没连 DSH 桥' });

  const target = pokeUrlOf(cfg.url);
  if (target === '') return okResult({ ok: false, reason: 'no-bridge', message: '桥地址为空' });

  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cfg.pairingCode !== '') headers.authorization = `Bearer ${cfg.pairingCode}`;

  try {
    const res = await fetch(target, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'click', pet: petId }),
      // 桥那边最多等 1.5 秒就回「已投递」，这里留足余量
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text === '' ? null : JSON.parse(text);
    } catch {
      json = null;
    }
    if (!res.ok) {
      return okResult({ ok: false, reason: 'bridge-error', status: res.status, message: text.slice(0, 160) });
    }
    const body = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
    // 桥的应答形状：{ ok, reason?, message?, sessionId? }
    if (body.ok !== true) {
      return okResult({
        ok: false,
        reason: String(body.reason ?? 'bridge-refused'),
        message: String(body.message ?? ''),
      });
    }
    return okResult({ ok: true, sessionId: String(body.sessionId ?? '') });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // 桥没起 / 网络不通：不是渲染端的错，按「没反应」处理
    if (/timeout|abort/i.test(msg)) {
      return okResult({ ok: false, reason: 'bridge-timeout', message: '桥没在 10 秒内应答（可能正在跑一轮）' });
    }
    return failResult('bridge-unreachable', '连不上 DSH 桥：' + msg);
  }
}
