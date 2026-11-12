/**
 * 位置 / 抛掷指令（`POST /dsh-pet-7340/position`、`POST /dsh-pet-7340/throw`）的纯决策层。
 *
 * 与 ./anim 同一分工：只判定该不该受理、受理成什么，不碰 HTTP、不碰 S，可完全离线单测。
 * 不负责运动学：抛掷复用渲染端既有的 startThrow，位置的三条路也都是既有运动学，本层只剩参数
 * 校验与坐标夹取。必须始终成立：`?pet=` 必填且必须真实存在，绝不默认退到列表第一只。
 * 契约见 API.md 与 openapi.yaml。
 * @module dsh-pet/src/host/motion-cue
 */

import { flattenPetList } from './config.ts';

/** 受理失败的分类（路由原样透出给调用方，与 ./anim 同一套词汇）。 */
export type MotionFailure = 'bad-request' | 'pet-required' | 'unknown-pet';

/**
 * 位置指令的运动模式（三选一）。
 * 与 shared/state.ts 的同名联合体是两份（宿主不 import src/shared），改动时两边要一起改。
 */
export type PositionMode = 'instant' | 'spring' | 'line';

/** 合法模式集合：校验与错误信息共用一份。 */
export const POSITION_MODES: readonly PositionMode[] = ['instant', 'spring', 'line'];

/** 位置决策结论：通过则给出最终要写进 S 的内容（`duration` 为 `null` = 该模式不用时间）。 */
export type PositionDecision =
  | {
      ok: true;
      petId: string;
      x: number;
      y: number;
      mode: PositionMode;
      duration: number | null;
      /** [PATCH] 本次位移期间要播的动画名（可选）。给了就边播边挪。 */
      anim?: string;
      /** [PATCH] true = 相对位移：dx/dy 是归一化比例增量，渲染端按实时位置换算绝对目标 */
      relative?: true;
      dx?: number;
      dy?: number;
    }
  | { ok: false; reason: MotionFailure; message: string };

/** 抛掷决策结论。 */
export type ThrowDecision =
  { ok: true; petId: string; angle: number; power: number } | { ok: false; reason: MotionFailure; message: string };

/** 夹到 0~1：归一化坐标的合法范围，越界夹取而不是拒绝（响应里回的就是夹取后的值）。 */
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** 有限数字收窄：字符串、布尔、NaN、Infinity 一律不算（配置里也这么判）。 */
const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** 模式收窄：只认三个字面量（大小写、空白、非字符串一律不算），不认识返回 `null`。 */
const positionMode = (v: unknown): PositionMode | null =>
  typeof v === 'string' && (POSITION_MODES as readonly string[]).includes(v) ? (v as PositionMode) : null;

/**
 * 目标宠物解析（与 ./anim、./broadcast 同一口径）：`?pet=` 必填且必须真实存在。
 * 两种失败分开报：没给 → `pet-required`；给了但配置里没有 → `unknown-pet`。
 */
function resolvePet(
  cfg: Record<string, Record<string, unknown>>,
  requested: string,
): { ok: true; petId: string } | { ok: false; reason: MotionFailure; message: string } {
  const petId = String(requested ?? '').trim();
  if (!petId) return { ok: false, reason: 'pet-required', message: 'pet 必填：要指定操作哪只桌宠' };
  if (!flattenPetList(cfg).some((p) => String(p.id) === petId)) {
    return { ok: false, reason: 'unknown-pet', message: '没有这只桌宠：' + petId };
  }
  return { ok: true, petId };
}

/**
 * 把外部给的位置请求核对成一个结论。
 *
 * `x`/`y` 是宠物中心的归一化坐标（0~1）：前端持久位置 `customPos` 存的就是中心，调用方也不必
 * 知道宠物多大。`duration` 只有 `line` 模式要求（非负有限数，`0` = 立即到位），另两种模式给了也
 * 不看——调用方常把 body 模板整个复用，为此报错只会逼他们删字段。
 * 校验顺序：x/y → mode → duration → 宠物解析；参数是调用方的错，先纠它。
 *
 * @param args - 定位参数：`requested` 是 `?pet=` 原值（空串 → `pet-required`）；`mode` 必填
 *   （`instant` / `spring` / `line`）；`duration` 仅 `line` 模式必填（毫秒）。
 */
export function decidePosition(args: {
  cfg: Record<string, Record<string, unknown>>;
  /** `?pet=` 的原值（必填：空串 → `pet-required`） */
  requested: string;
  x: unknown;
  y: unknown;
  /** 必填：`instant` / `spring` / `line` */
  mode?: unknown;
  /** 仅 `line` 模式必填：行程时间（毫秒），非负有限数，`0` = 立即到位 */
  duration?: unknown;
  /**
   * [PATCH] 位移期间同步播放的动画名（可选）。
   *
   * 为什么加：0.4.7 的走路系统只插值 X（`client/pet/motion/walk.ts` 里 Y 恒取起始值），
   * 竖向/斜向根本播不出走路动画，只能"漂移"。旧加强版（0.3.8 fork）有 `moveByAnimation`，
   * 能边播动画边把 X/Y 都插值过去 —— 这里在 `/position` 上补一个 `anim` 字段复现那条路：
   * 渲染端照常线性插值（两轴都动），同时播这段动画。
   * 不给就完全是原行为。
   */
  anim?: unknown;
  /** [PATCH] true = 动画循环播放、位移按"距离÷速度"控时（长距离/Agent 导航） */
  loop?: unknown;
  /**
   * [PATCH] 相对位移（归一化比例增量，-1~1）：桌宠按**自己当前窗口位置**加增量执行。
   * 为什么：单次走/跑指令不该让调用方读位置、算目标、报坐标 —— 只发"往哪、走多少"。
   * 给了 dx/dy 时忽略 x/y。
   */
  dx?: unknown;
  dy?: unknown;
  /**
   * [PATCH] 相对位移（归一化比例增量）：桌宠按**自己当前窗口位置**加增量执行。
   * 为什么：单次走/跑指令不该让调用方（桥）读位置、算目标、报坐标 ——
   * 只发"往哪、走多少"，由渲染端从实时位置换算。给了 dx/dy 时忽略 x/y。
   */
  dx?: unknown;
  dy?: unknown;
}): PositionDecision {
  const relDx = finite(args.dx);
  const relDy = finite(args.dy);
  const relative = relDx !== null || relDy !== null;
  let x = 0;
  let y = 0;
  if (relative) {
    if (relDx === null || relDy === null) {
      return { ok: false, reason: 'bad-request', message: 'dx/dy 必须成对给出，且都是有限数字' };
    }
    if (Math.abs(relDx) > 1 || Math.abs(relDy) > 1) {
      return { ok: false, reason: 'bad-request', message: 'dx/dy 取值范围 -1~1（归一化比例增量）' };
    }
  } else {
    const fx = finite(args.x);
    if (fx === null) return { ok: false, reason: 'bad-request', message: 'x 必须是有限数字' };
    const fy = finite(args.y);
    if (fy === null) return { ok: false, reason: 'bad-request', message: 'y 必须是有限数字' };
    x = fx;
    y = fy;
  }

  const mode = positionMode(args.mode);
  if (mode === null) {
    return { ok: false, reason: 'bad-request', message: 'mode 必须是 instant / spring / line' };
  }
  let duration: number | null = null;
  if (mode === 'line') {
    const d = finite(args.duration);
    if (d === null || d < 0) {
      return { ok: false, reason: 'bad-request', message: 'line 模式的 duration 必须是非负有限数字（毫秒）' };
    }
    duration = d;
  }

  const pet = resolvePet(args.cfg, args.requested);
  if (!pet.ok) return pet;

  // [PATCH] anim 可选：只校验"非空字符串"，名字有效性交给渲染端。
  // 为什么不在这一层查动画池：这里的 cfg 来自 readAllConfig（文件层浅合并），
  // 用户配置覆盖了 pets 却不含 animations，查出来永远是空池 —— 会把合法名字全判成非法。
  // 渲染端对不存在的名字本来就有失败路径（点播回执 failed / 视频 error），不必在这里猜。
  let anim: string | undefined;
  if (args.anim !== undefined && args.anim !== null) {
    if (typeof args.anim !== 'string' || args.anim.trim() === '') {
      return { ok: false, reason: 'bad-request', message: 'anim 必须是非空字符串' };
    }
    anim = args.anim.trim();
  }

  // [PATCH] loop 可选布尔：只在显式 true 时生效（缺省 = 现有一次性播放行为）
  let loop: boolean | undefined;
  if (args.loop === true) loop = true;

  return {
    ok: true,
    petId: pet.petId,
    x: clamp01(x),
    y: clamp01(y),
    mode,
    duration,
    ...(relative ? { relative: true as const, dx: relDx as number, dy: relDy as number } : {}),
    ...(anim === undefined ? {} : { anim }),
    ...(loop === undefined ? {} : { loop }),
  };
}

/**
 * 决策结论 → 写进 S 叶子的载荷。非 `line` 模式不带 `duration`：叶子形状本身就是语义（有
 * `duration` 就是「按时间走直线」），也省得前端去读一个恒为 `0` 的字段。
 */
export const positionLeafData = (d: {
  x: number;
  y: number;
  mode: PositionMode;
  duration: number | null;
  /** [PATCH] 位移期间同步播的动画名（可选） */
  anim?: string;
  /** [PATCH] 位移期间循环播放该动画（长距离/Agent 导航用） */
  loop?: boolean;
  /** [PATCH] true = 相对位移（按实时位置加 dx/dy） */
  relative?: true;
  dx?: number;
  dy?: number;
}): Record<string, unknown> => {
  const extra = {
    ...(d.anim === undefined ? {} : { anim: d.anim }),
    ...(d.loop === undefined ? {} : { loop: d.loop }),
  };
  if (d.relative === true && typeof d.dx === 'number' && typeof d.dy === 'number') {
    // 相对位移：叶子只带增量，渲染端自己换算绝对目标（不需要调用方知道当前位置）
    return d.duration === null
      ? { dx: d.dx, dy: d.dy, mode: d.mode, ...extra }
      : { dx: d.dx, dy: d.dy, mode: d.mode, duration: d.duration, ...extra };
  }
  return d.duration === null
    ? { x: d.x, y: d.y, mode: d.mode, ...extra }
    : { x: d.x, y: d.y, mode: d.mode, duration: d.duration, ...extra };
};

/**
 * 把外部给的抛掷请求核对成一个结论。
 *
 * `angle` 单位度，`0` = 正右、逆时针为正（屏幕坐标 y 向下，所以「往上抛」写 90）；这里不做角度
 * 归一化——前端换算成 vx/vy 时 sin/cos 对任意实数都成立。`power` 是力度倍率（`1.0` = 1200 px/s
 * 软钳速之前，实际初速会被既有软上限压到约 1021）。不设死区：拖拽松手时低于 500 px/s 算
 * 「温柔放下」，那是拖拽语义；接口是明确命令，再小也照抛。
 *
 * @param args - 抛掷参数：`requested` 是 `?pet=` 原值（空串 → `pet-required`）；`angle` 单位度；
 *   `power` 是力度倍率，必须大于 0。
 */
export function decideThrow(args: {
  cfg: Record<string, Record<string, unknown>>;
  /** `?pet=` 的原值（必填：空串 → `pet-required`） */
  requested: string;
  angle: unknown;
  power: unknown;
}): ThrowDecision {
  const angle = finite(args.angle);
  if (angle === null) return { ok: false, reason: 'bad-request', message: 'angle 必须是有限数字' };
  const power = finite(args.power);
  if (power === null || power <= 0) {
    return { ok: false, reason: 'bad-request', message: 'power 必须是大于 0 的有限数字' };
  }

  const pet = resolvePet(args.cfg, args.requested);
  if (!pet.ok) return pet;

  return { ok: true, petId: pet.petId, angle, power };
}
