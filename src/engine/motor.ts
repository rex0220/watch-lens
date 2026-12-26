import type { QuartzMovement } from './movement/compile';
import { Uncomputable } from './uncomputable';

// クオーツのモーターの 1 パルス（QTZ-02・QTZ-04、docs/architecture.md 5.21、AD-39）。
// 式では解けないので、決まった刻みで積分する。計算の中の角度はラジアンで、コイルの磁力の向きから、ローターの回る向きに測る。

/** 計算の刻み（秒）。水晶の振動の 4 分の 1 なので、パルスの始まりと終わりが、ちょうど刻みの上に来る */
export const TICK = 2 ** -17;
const TICKS_PER_VIBRATION = 4;
/** 計算に使う、水晶の 1 秒の振動の数。機構の検査で、この数だけを受け付けている */
const VIBRATIONS = 1 / (TICK * TICKS_PER_VIBRATION);
/** パルスの始まりから、計算する長さ（秒）と、その刻みの数。揺れは、この間に収まる */
export const REACH = 1 / 8;
const TICKS = REACH / TICK;
/** 輪列の重さの向きが、ローターの向きに合わせて、なめらかに入れ替わる速さ（rad/s）。仮の値（GEN-04） */
const LOAD_SPEED = 150;
/** 補正（QTZ-13）で、回ったかを見る時間（細いパルスの終わりからの秒）と、回ったとみなす、パルスと逆向きの電流（A）。この試作で決めた値（5.21） */
export const WATCHED = { from: 0.003, until: 0.007 } as const;
export const TURNED_CURRENT = 30e-6;
/** 送り直すパルスの始まり。初めのパルスの始まりから数えた、水晶の振動の数 */
export const RESEND = 1024;
/** 姿を描くための列を残す、条件の数 */
const KEPT_TRACES = 32;

/** 1 パルスの結果を決めるもの。これが同じなら、結果も同じ */
export interface Push {
  /** 電池の電圧（V） */
  readonly voltage: number;
  /** 輪列の重さ（N·m）。ローターの軸で測る */
  readonly load: number;
  /** パルスの向きが、ローターの止まっている向きと合っているか */
  readonly aligned: boolean;
  /** パルスの幅（水晶の振動の数） */
  readonly width: number;
  /** 補正があれば、回らなかったと見たときに送り直すパルスの幅。無ければ null */
  readonly resend: number | null;
}

/** 1 パルスの結果。角度は度で、止まっていた向きから、回る向きに測る。時刻は、パルスの始まりからの秒。 */
export interface Pulse {
  /** 回った数。空振りなら 0 */
  readonly step: 0 | 1;
  /** 電池から出たエネルギー（J）と、その行き先。left は、回り切った後に捨てるぶんと、計算の誤差 */
  readonly energy: { readonly battery: number; readonly copper: number; readonly drag: number; readonly load: number; readonly left: number };
  /** いちばん先まで回った角度と、いちばん戻った角度 */
  readonly farthest: number;
  readonly nearest: number;
  /** 90° の山と、170° に、初めて届いた時刻。届かなければ null */
  readonly overAt: number | null;
  readonly strikeAt: number | null;
  /** 揺れが、止まる向きから 1° 以内に収まる時刻 */
  readonly settledAt: number;
  /** 計算の終わりに、止まる向きから残っていた角度。ここをそろえる */
  readonly trimmed: number;
  /** 初めのパルスだけの動き。cut は、電圧を切ったときの角度、farthest と nearest は、送り直すパルスの始まる前までで、いちばん進んだ角度と、いちばん戻った角度 */
  readonly first: { readonly cut: number; readonly farthest: number; readonly nearest: number };
  /** 補正の回路が見た、パルスと逆向きの電流のいちばん強いところ（A）。補正が無ければ null */
  readonly seen: number | null;
  /** 太いパルスを、送り直したか */
  readonly resent: boolean;
}

/** パルスの間の姿。刻みごとの、回った角度（度）と、パルスの向きを正とした電流（A） */
interface Trace {
  readonly moved: Float64Array;
  readonly current: Float64Array;
}

const DEGREES = 180 / Math.PI;
/** 収支の残差の上限。電池から出たエネルギーとの比（QTZ-04） */
const LARGEST_LEFT = 1e-6;
/** 刻みを細かくする数の上限 */
const MOST_DIVIDE = 64;

interface Solved {
  readonly pulse: Pulse;
  readonly trace: Trace;
}
/** 計算できないわけ。unsolved: 発散したか、収支が合わない、over-turn: 回った数が、0 でも 1 でもない */
type Unsolvable = 'unsolved' | 'over-turn';
const REASONS: Readonly<Record<Unsolvable, string>> = { unsolved: 'このパルスは、決まった刻みでは計算できません', 'over-turn': '1 回のパルスで、半回転より多く回ったか、逆へ半回転しました' };

/** 1 パルスを、始まりから REACH 秒だけ計算する。divide は、刻みを何分の 1 にするか（テストで、誤差を確かめるため）。 */
export function runPulse(movement: QuartzMovement, push: Push, divide = 1, turned = false): Solved {
  if (!Number.isInteger(divide) || divide < 1 || divide > MOST_DIVIDE) throw new RangeError(`刻みを細かくする数は、1〜${MOST_DIVIDE} の整数にしてください`);
  const solved = check(movement, push, divide, turned);
  if (typeof solved === 'string') throw new Uncomputable('pulse', REASONS[solved]);
  return solved;
}

/**
 * 1 ビートぶんを計算する。補正があれば、コイルの電流だけを見て、回らなかったら太いパルスを送り直す（QTZ-13・AD-42）。回ったかどうかの答え（step）は使わない。
 * 初めのパルスは、送り直しても同じなので、送り直すところまでの動きは、見分けたときと変わらない。
 */
function check(movement: QuartzMovement, push: Push, divide: number, turned: boolean): Solved | Unsolvable {
  const once = solve(movement, push, divide, turned, null);
  if (push.resend === null || typeof once === 'string') return once;
  const seen = seenIn(once.trace, push.width);
  if (seen > TURNED_CURRENT) return { ...once, pulse: Object.freeze({ ...once.pulse, seen }) };
  const again = solve(movement, push, divide, turned, push.resend);
  return typeof again === 'string' ? again : { ...again, pulse: Object.freeze({ ...again.pulse, seen, resent: true }) };
}

/** 回ったかを見る時間のうちの、パルスと逆向きの電流の、いちばん強いところ（A）。逆向きに流れなければ 0 */
function seenIn({ current }: Pick<Trace, 'current'>, width: number): number {
  const end = width / VIBRATIONS;
  let seen = 0;
  for (let at = Math.ceil((end + WATCHED.from) / TICK); at * TICK <= end + WATCHED.until; at += 1) seen = Math.max(seen, -(current[at] ?? 0));
  return seen;
}

/** resend は、RESEND 回めの振動から送り直すパルスの幅。送り直さなければ null */
function solve({ motor }: QuartzMovement, { voltage, load, aligned, width }: Push, divide: number, turned: boolean, resend: number | null): Solved | Unsolvable {
  const { coil, stator, rotor } = motor;
  const { resistance, inductance, coupling } = coil;
  const { detent } = stator;
  const { inertia, drag } = rotor;
  const rest = stator.rest / DEGREES + (turned ? Math.PI : 0);
  const h = TICK / divide;
  const pushing = width * TICKS_PER_VIBRATION * divide;
  const again = RESEND * TICKS_PER_VIBRATION * divide;
  const until = again + (resend ?? 0) * TICKS_PER_VIBRATION * divide;
  const applied = (aligned ? 1 : -1) * (turned ? -1 : 1) * voltage;
  const sense = Math.sign(applied);
  const trace: Trace = { moved: new Float64Array(TICKS + 1), current: new Float64Array(TICKS + 1) };

  let [angle, speed, current] = [rest, 0, 0];
  let [battery, copper, viscous, lifted] = [0, 0, 0, 0];
  let v = applied;
  // 4 次のルンゲ・クッタ法。k は、角速度・角加速度・電流の変わり方・4 つの仕事率
  const slope = (a: number, w: number, i: number): readonly [number, number, number, number, number, number, number] => {
    const k = coupling * Math.sin(a);
    const weight = load * Math.tanh(w / LOAD_SPEED);
    return [w, (k * i - detent * Math.sin(2 * (a - rest)) - drag * w - weight) / inertia, (v - resistance * i - k * w) / inductance, v * i, resistance * i * i, drag * w * w, weight * w];
  };
  let [farthest, nearest, settledTick, cut] = [0, 0, 0, 0];
  let first: readonly [farthest: number, nearest: number] = [0, 0];
  let [overAt, strikeAt]: [number | null, number | null] = [null, null];
  const steps = TICKS * divide;
  for (let n = 0; ; n += 1) {
    if (n % divide === 0) {
      const at = n / divide;
      const moved = (angle - rest) * DEGREES;
      const before = trace.moved[at - 1] ?? 0;
      trace.moved[at] = moved;
      trace.current[at] = current * sense + 0;
      farthest = Math.max(farthest, moved);
      nearest = Math.min(nearest, moved);
      if (n === pushing) cut = moved;
      if (n === again) first = [farthest, nearest];
      const reached = (target: number): number => (at - 1 + (target - before) / (moved - before)) * TICK;
      if (overAt === null && moved >= 90) overAt = reached(90);
      if (strikeAt === null && moved >= 170) strikeAt = reached(170);
    }
    if (n === steps) break;
    v = n < pushing || (n >= again && n < until) ? applied : 0; // パルスの後は、回路がコイルの両端をつなぐ
    const a = slope(angle, speed, current);
    const b = slope(angle + (h / 2) * a[0], speed + (h / 2) * a[1], current + (h / 2) * a[2]);
    const c = slope(angle + (h / 2) * b[0], speed + (h / 2) * b[1], current + (h / 2) * b[2]);
    const d = slope(angle + h * c[0], speed + h * c[1], current + h * c[2]);
    const add = (k: 0 | 1 | 2 | 3 | 4 | 5 | 6): number => (h / 6) * (a[k] + 2 * b[k] + 2 * c[k] + d[k]);
    angle += add(0);
    speed += add(1);
    current += add(2);
    battery += add(3);
    copper += add(4);
    viscous += add(5);
    lifted += add(6);
  }

  const final = trace.moved[TICKS] ?? 0;
  const step = Math.round(final / 180) + 0; // -0 を 0 にそろえる
  const energy = { battery, copper, drag: viscous, load: lifted, left: battery - copper - viscous - lifted };
  // 発散したか、揺れが収まり切らなかった。実験の設定で条件が変わったときも、合わない結果を返さない
  if (!isBalanced(energy)) return 'unsolved';
  if (step !== 0 && step !== 1) return 'over-turn';
  for (let at = TICKS; at >= 0 && settledTick === 0; at -= 1) if (Math.abs((trace.moved[at] ?? 0) - step * 180) > 1) settledTick = at + 1;
  return {
    pulse: Object.freeze({
      step,
      energy: Object.freeze(energy),
      farthest,
      nearest,
      overAt,
      strikeAt,
      settledAt: settledTick * TICK,
      trimmed: final - step * 180,
      first: Object.freeze({ cut, farthest: first[0], nearest: first[1] }),
      seen: null,
      resent: false,
    }),
    trace,
  };
}

/** 収支が合っているか。数でない値なら、合っていない */
const isBalanced = ({ battery, left }: Pulse['energy']): boolean => Math.abs(left) <= LARGEST_LEFT * battery;

/** この機構を動かせないわけ。no-step: ふつうのパルスで回らない、wrong-step: 向きの逆のパルスで回る */
export type MotorProblem = Unsolvable | 'no-step' | 'wrong-step';

/** ふつうのパルスと、向きの逆のパルスを計算してみて、この機構を動かせるかを調べる（5.21）。値の範囲だけでは、見分けられない。動かせれば null。 */
export function motorProblem(movement: QuartzMovement): MotorProblem | null {
  const { battery, circuit, rotor } = movement.motor;
  for (const aligned of [true, false]) {
    const solved = solve(movement, { voltage: battery.voltage, load: rotor.load, aligned, width: circuit.pulse, resend: null }, 1, false, null);
    if (typeof solved === 'string') return solved === 'over-turn' && !aligned ? 'wrong-step' : solved;
    const { step } = solved.pulse;
    if ((step === 1) !== aligned) return aligned ? 'no-step' : 'wrong-step';
  }
  return null;
}

interface Known {
  readonly pulses: Map<string, Pulse>;
  /** 使った順。新しいほうから KEPT_TRACES だけ残す */
  readonly traces: Map<string, Trace>;
}
const known = new WeakMap<QuartzMovement, Known>();

function knownOf(movement: QuartzMovement): Known {
  let found = known.get(movement);
  if (found === undefined) known.set(movement, (found = { pulses: new Map(), traces: new Map() }));
  return found;
}
const keyOf = ({ voltage, load, aligned, width, resend }: Push): string => [voltage, load, aligned, width, resend].join();

function traceOf(movement: QuartzMovement, push: Push): Trace {
  const { pulses, traces } = knownOf(movement);
  const key = keyOf(push);
  let trace = traces.get(key);
  if (trace === undefined) {
    const made = runPulse(movement, push);
    if (!pulses.has(key)) pulses.set(key, made.pulse); // 列だけを計算し直したときは、前の結果を使い続ける
    ({ trace } = made);
  }
  traces.delete(key);
  traces.set(key, trace);
  for (const oldest of traces.keys()) {
    if (traces.size <= KEPT_TRACES) break;
    traces.delete(oldest);
  }
  return trace;
}

/** 1 パルスの結果。同じ条件なら、計算したものを使い回す。 */
export function pulseOf(movement: QuartzMovement, push: Push): Pulse {
  const { pulses } = knownOf(movement);
  const key = keyOf(push);
  if (!pulses.has(key)) traceOf(movement, push);
  const pulse = pulses.get(key);
  if (pulse === undefined) throw new Error('パルスの結果がありません');
  return pulse;
}

/** パルスの始まりから seconds 秒の、回った角度（度）と、パルスの向きを正とした電流（A）。計算した範囲の後は、止まっている。 */
export function turnAt(movement: QuartzMovement, push: Push, seconds: number): { readonly moved: number; readonly current: number } {
  if (seconds <= 0) return { moved: 0, current: 0 };
  if (seconds >= REACH) return { moved: pulseOf(movement, push).step * 180, current: 0 };
  const { moved, current } = traceOf(movement, push);
  const at = Math.floor(seconds / TICK);
  const part = seconds / TICK - at;
  const between = (list: Float64Array): number => (list[at] ?? 0) + ((list[at + 1] ?? 0) - (list[at] ?? 0)) * part;
  return { moved: between(moved), current: between(current) };
}
