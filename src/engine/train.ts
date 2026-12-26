import type { MechanicalMovement, Movement } from './movement/compile';
import { ZERO } from './ratio';
import { checkKind, type State } from './state';
import { Uncomputable } from './uncomputable';
import { worksOf } from './works';

// 輪列の位置（docs/architecture.md 5.17、AD-29）。ガンギ車の側の位置 x と、香箱の側の位置 X の 2 つがあり、どちらもビートで数える。
// 残量・巻ける量・軸の角度・時計の時刻は、すべてここを通して求める。状態の beat を直接使うのは、履歴・テンプの向き・経過時間・音の順番だけ。

/** アンクルかコハゼを外してからの、輪列の位置と速さ。 */
export interface Train {
  readonly beat: number;
  /** 1 ビートぶんのどこまで回ったか（0 以上 1 未満） */
  readonly progress: number;
  /** ガンギ車の速さ（ラジアン/秒） */
  readonly speed: number;
}

/** 位置を数える単位。1 ビートの PARTS 分の 1 */
export const PARTS = 2n ** 53n;

/**
 * ビート数と、1 ビートぶんのどこまで回ったか（0〜1）を合わせた、回転の進み（1 ビートの PARTS 分の 1 を単位とする整数）。
 * 回転の比が大きい軸でも、ビートの境目で角度が飛ばないように、progress も整数で数え、1 回転に満たない部分にしてから小数へ直す。
 */
export const partsTurned = (beat: number, progress: number): bigint => BigInt(beat) * PARTS + BigInt(Math.round(progress * Number(PARTS)));

/** 記録の初めの x（PARTS を単位とする整数）。クオーツでは、ローターの回った数で数える */
export const turnedAt = ({ beat, train, quartz }: State): bigint => (quartz !== undefined ? BigInt(quartz.steps) * PARTS : train === undefined ? BigInt(beat) * PARTS : partsTurned(train.beat, train.progress));

/** 欠けた歯のところで、飛んだ回数。x（PARTS を単位とする整数）だけで決まるので、境目で 2 度数えることは無い。 */
export function jumpsAt(movement: MechanicalMovement, state: State, turned: bigint): bigint {
  checkKind(movement, state);
  const { gap } = worksOf(movement, state.faults);
  if (gap === null) return 0n;
  const passed = (turned * gap.num) / (gap.den * PARTS); // その噛み合いを通った歯の数
  return passed < gap.at ? 0n : 1n + (passed - gap.at) / (gap.teeth - 1n);
}

/** 欠けた歯の噛み合いを通った歯の数（整数部分）。 */
export function teethPassed(movement: MechanicalMovement, state: State, driver: { readonly body: number; readonly teeth: number }): bigint {
  const rate = movement.bodies[driver.body]?.rate ?? ZERO;
  const size = rate.num < 0n ? -rate.num : rate.num;
  return (turnedAt(state) * size * BigInt(driver.teeth)) / (rate.den * PARTS);
}

/** 約分しない分数。毎回約分すると遅いので、比べるときや小数に直すときまで、そのまま持つ。 */
export interface Fraction {
  readonly num: bigint;
  readonly den: bigint;
}

/** 香箱の側の位置 X（ビート）。歯が欠けていなければ、x と同じ。 */
export function springTurned(movement: MechanicalMovement, state: State, turned: bigint): Fraction {
  const { gap } = worksOf(movement, state.faults);
  if (gap === null) return { num: turned, den: PARTS };
  return { num: turned * gap.num + jumpsAt(movement, state, turned) * gap.den * PARTS, den: PARTS * gap.num };
}

/** 軸ごとの、動き始めからの回転。順番は `movement.bodies` と同じ。zero は、摩擦ではまっている針の軸が 0 を指していた位置（AD-25）。 */
export function bodyTurns(movement: Movement, state: State, turned: bigint, zero = 0n): readonly Fraction[] {
  // クオーツの歯車は、ローターが回った数だけで決まる。歯が飛ぶことも、滑ることも無い
  const gap = movement.kind === 'quartz' ? null : worksOf(movement, state.faults).gap;
  const spring = gap === null || movement.kind === 'quartz' ? null : springTurned(movement, state, turned);
  return movement.bodies.map(({ index, rate, slipsOn }) =>
    spring !== null && gap?.springSide[index] === true
      ? { num: rate.num * spring.num, den: rate.den * spring.den }
      : { num: rate.num * (slipsOn === null ? turned : turned - zero), den: rate.den * PARTS },
  );
}

/** ビート数の位置 beat まで回るのに、ゼンマイが足りるか（MOV-08）。 */
export function reaches(movement: MechanicalMovement, state: State, beat: number): boolean {
  const { num, den } = movement.winding.teethPerBeat;
  // 1 ビートごとに呼ぶので、約分せずに、分母を払って比べる
  if (worksOf(movement, state.faults).gap === null) return BigInt(state.wound) * den >= num * BigInt(beat);
  const spring = springTurned(movement, state, BigInt(beat) * PARTS);
  return BigInt(state.wound) * den * spring.den >= num * spring.num;
}

/** ゼンマイの足りる、いちばん先の位置（ビート）。from までは足り、beyond までは足りないと分かっているところから探す。 */
function lastReached(movement: MechanicalMovement, state: State, from: number, beyond: number): number {
  let [last, over] = [from, beyond];
  while (over - last > 1) {
    const middle = Math.floor((last + over) / 2);
    if (reaches(movement, state, middle)) last = middle;
    else over = middle;
  }
  return last;
}

/** いまの故障のまま、ゼンマイ切れまでに、あと何ビート動けるか。歯が飛ぶぶんも数える（LAB-11）。 */
export function beatsLeft(movement: MechanicalMovement, state: State): number {
  checkKind(movement, state);
  const { num, den } = movement.winding.teethPerBeat;
  const now = state.train?.beat ?? state.beat;
  // 歯が欠けていると、これより早く切れる。数えられるビート数より先へは、動かせない
  const most = Math.min(Number((BigInt(state.wound) * den) / num), Number.MAX_SAFE_INTEGER - 1);
  return most <= now ? 0 : lastReached(movement, state, now, most + 1) - now;
}

/** ゼンマイの使った量（角穴車の歯の数）。 */
export function teethUsed(movement: MechanicalMovement, state: State): Fraction {
  const { num, den } = movement.winding.teethPerBeat;
  // 1 ビートごとに呼ぶので、位置がちょうどビートの数なら、PARTS を掛けない
  if (state.train === undefined && worksOf(movement, state.faults).gap === null) return { num: num * BigInt(state.beat), den };
  const spring = springTurned(movement, state, turnedAt(state));
  return { num: num * spring.num, den: den * spring.den };
}

/** 自由に回る輪列の抵抗の時定数（秒）。油と空気の抵抗をまとめたもので、仮の値（GEN-04） */
export const SPIN_SECONDS = 0.06;

/** テンプの折り返しから折り返しまでの、自由に回る輪列の動き（LAB-05）。 */
export interface Spin {
  readonly from: Train;
  /** ゼンマイの力と抵抗がつり合う速さ（ラジアン/秒）。この間は一定とする */
  readonly settled: number;
  /** 輪列の止まる時刻（秒）。この間に止まらなければ null、初めから止まっていれば 0 */
  readonly stop: number | null;
  readonly to: Train;
}

/** 速さ from.speed から始めて、seconds 秒で回る量（ビート）。`I·dω/dt = T − b·ω` を解いたもの。回り始めのごく短い間は、丸めで負になるので、0 で止める。 */
const spun = ({ escapement }: MechanicalMovement, { speed }: Train, settled: number, seconds: number): number =>
  Math.max(0, settled * seconds - (speed - settled) * SPIN_SECONDS * Math.expm1(-seconds / SPIN_SECONDS)) / (Math.PI / escapement.wheel.teeth);

const moved = (from: Train, amount: number, speed: number): Train => {
  const sum = from.progress + amount;
  const whole = Math.floor(sum);
  const beat = from.beat + whole;
  if (!Number.isSafeInteger(beat)) throw new Uncomputable('train', '輪列が速く回りすぎて、ビートを数えられません');
  return Object.freeze({ beat, progress: sum - whole, speed });
};

/** 状態から seconds 秒の間の、輪列の動き。torque は、ガンギ車の軸のトルク（N·m）。 */
export function spinFrom(movement: MechanicalMovement, state: State, torque: number, seconds: number): Spin {
  const from = state.train ?? Object.freeze({ beat: state.beat, progress: 0, speed: 0 });
  if (torque === 0) return { from, settled: 0, stop: 0, to: from.speed === 0 ? from : Object.freeze({ ...from, speed: 0 }) };
  const settled = (torque * SPIN_SECONDS) / movement.escapement.wheel.inertia;
  const to = moved(from, spun(movement, from, settled, seconds), settled + (from.speed - settled) * Math.exp(-seconds / SPIN_SECONDS));
  if (reaches(movement, state, to.beat + 1)) return { from, settled, stop: null, to };
  // ゼンマイの足りる、最後の整数の位置。そこで止まり、惰性では回らないとみなす
  const last = lastReached(movement, state, from.beat, to.beat + 1);
  if (to.beat < last) return { from, settled, stop: null, to };
  const distance = last - from.beat - from.progress;
  if (distance <= 0) return { from, settled, stop: 0, to: Object.freeze({ ...from, speed: 0 }) };
  let [before, after] = [0, seconds];
  for (;;) {
    const middle = (before + after) / 2;
    if (!(middle > before && middle < after)) break;
    if (spun(movement, from, settled, middle) < distance) before = middle;
    else after = middle;
  }
  return { from, settled, stop: after, to: Object.freeze({ beat: last, progress: 0, speed: 0 }) };
}

/** 動き始めてから seconds 秒の、輪列の位置と速さ。 */
export function spinAt(movement: MechanicalMovement, { from, settled, stop, to }: Spin, seconds: number): Train {
  if (stop !== null && seconds >= stop) return to;
  if (seconds <= 0) return from;
  const at = moved(from, spun(movement, from, settled, seconds), settled + (from.speed - settled) * Math.exp(-seconds / SPIN_SECONDS));
  return stop !== null && at.beat >= to.beat ? to : at; // 丸めで、止まる位置を超えない
}
