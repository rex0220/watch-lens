import { radians } from './angle';
import type { Movement } from './movement/compile';
import { type Ratio, ratio, toNumber } from './ratio';

/**
 * 時計の状態。どの記録も、テンプの折り返しにある。
 * 軸の角度・残量・トルク・日差・止まった理由は、ここから求める（AD-09・AD-12）。作った値は凍結する。
 */
export interface State {
  /** 0 以上 `Number.MAX_SAFE_INTEGER` 以下 */
  readonly beat: number;
  /** 初めの巻きを含めて、巻いた量の合計。角穴車の歯の数で数える（AD-16） */
  readonly wound: number;
  /** 針だけを進めた時間（ミリ秒の整数、0 以上 1 日未満）。輪列は回さない（5.3） */
  readonly hands: number;
  /** 折り返しでの、テンプの角度（ラジアン）。ガンギ車の回る向きが正で、正なら入りヅメの側で解放する */
  readonly swing: number;
  /** 動き始めから、実際に経過した時間（秒） */
  readonly elapsed: number;
}

export const DAY = 86_400;

/** 満巻きで、まだ 1 ビートも動いていない状態。 */
export const initialState = ({ winding, escapement }: Movement): State =>
  Object.freeze({ beat: 0, wound: winding.fullTeeth, hands: 0, swing: radians(escapement.balance.amplitude), elapsed: 0 });

/** ゼンマイの残りの巻き数。負なら、機構と合わない状態。 */
export function remainingTurns({ winding }: Movement, { beat, wound }: State): Ratio {
  const { num, den } = winding.teethPerBeat;
  return ratio(BigInt(wound) * den - BigInt(beat) * num, den * BigInt(winding.ratchet.teeth));
}

/** ゼンマイ切れか。残量が次の 1 ビートぶんに足りなければ、切れている（MOV-08）。 */
export function isUnwound({ winding }: Movement, { beat, wound }: State): boolean {
  // 1 ビートごとに呼ぶので、約分せずに、分母を払って比べる
  const { num, den } = winding.teethPerBeat;
  return BigInt(wound) * den < num * (BigInt(beat) + 1n);
}

/** ゼンマイのトルク（N·m）。残りの巻き数に対して直線で変わり、切れていれば 0。 */
export function springTorque(movement: Movement, state: State): number {
  if (isUnwound(movement, state)) return 0;
  const { turns, torqueFull, torqueEmpty } = movement.spring;
  const full = toNumber(remainingTurns(movement, state)) / turns;
  return torqueEmpty * (1 - full) + torqueFull * full;
}

/** 満巻きまでに、あと何歯巻けるか。1 歯に満たないぶんは、コハゼがかからないので巻けない（MOV-12）。 */
export function roomTeeth({ winding }: Movement, { beat, wound }: State): number {
  // 小数で求めると、ちょうど 1 歯ぶん空いたところで 0.99999… になるので、整数だけで計算する
  const { num, den } = winding.teethPerBeat;
  return Number((BigInt(winding.fullTeeth - wound) * den + BigInt(beat) * num) / den);
}

/** ゼンマイを、角穴車の歯の数で巻く。満巻きを超えるぶんは巻かない。実際に巻けた歯の数も返す。 */
export function windMainspring(movement: Movement, state: State, teeth: number): { readonly state: State; readonly teeth: number } {
  if (!Number.isSafeInteger(teeth) || teeth < 1) throw new RangeError('巻く歯の数は、1 以上の整数にしてください');
  const added = Math.min(teeth, roomTeeth(movement, state));
  if (added === 0) return { state, teeth: 0 };
  const wound = state.wound + added;
  if (!Number.isSafeInteger(wound)) throw new RangeError('数えられる歯の数を超えました');
  return { state: Object.freeze({ ...state, wound }), teeth: added };
}

const isHands = (value: number): boolean => Number.isInteger(value) && value >= 0 && value < DAY * 1000;

/** 針だけを、初めの時刻から milliseconds だけ進んだところに合わせる（UI-10）。 */
export function setHands(state: State, milliseconds: number): State {
  if (!isHands(milliseconds)) throw new RangeError('針を進める時間は、0 以上 1 日未満の整数（ミリ秒）にしてください');
  return Object.freeze({ ...state, hands: milliseconds + 0 });
}

/**
 * 時計の時刻（0 時からの秒数、0 以上 86,400 未満）。share は、いまのビートの過ぎた割合（0〜1）。
 * なめらかに進む値で、衝撃と落下の間だけ動く図の針とは、半ビートほどずれる（5.3）。
 */
export function clockTime({ startSeconds, beatsPerHour }: Movement, { beat, hands }: State, share = 0): number {
  return (startSeconds + hands / 1000 + ((beat + share) * 3600) / beatsPerHour) % DAY;
}

/** 香箱の軸（角穴車）の角度（度、時計回り）。wound は、巻く途中の姿のために、整数でなくてもよい。 */
export function ratchetAngle({ winding }: Movement, wound: number): number {
  const { ratchet, sense, fullTeeth } = winding;
  return ((sense * ((wound - fullTeeth) % ratchet.teeth)) / ratchet.teeth) * 360;
}

/** 共有できるビート数の上限。経過時間の丸めが、1 ビートの長さに比べて十分小さい（5.9） */
export const MAX_SHARED_BEATS = 1_000_000_000;

/** 外から来た値を検査し、この機構の状態にする。合わなければ、合わない項目の名前を返す（SHR-02）。 */
export function restoreState(movement: Movement, { beat, wound, hands, swing, elapsed }: State): State | keyof State {
  const start = initialState(movement);
  const { winding, escapement, beatsPerHour } = movement;
  if (!Number.isInteger(beat) || beat < 0 || beat > MAX_SHARED_BEATS) return 'beat';
  if (!Number.isSafeInteger(wound) || wound < winding.fullTeeth) return 'wound';
  const { num, den } = winding.teethPerBeat;
  const used = BigInt(beat) * num;
  const left = BigInt(wound) * den - used;
  if (left < 0n || left > BigInt(winding.fullTeeth) * den) return 'wound';
  if (!isHands(hands)) return 'hands';
  // 振り角の向きは、ビートごとに入れ替わる。動き始める前の値は、機構で決まっている
  const forward = beat % 2 === 0 ? swing : -swing;
  if (!Number.isFinite(swing) || !(forward > 0 && forward <= escapement.maxSwing) || (beat === 0 && swing !== start.swing)) return 'swing';
  const nominal = (beat * 3600) / beatsPerHour;
  if (!Number.isFinite(elapsed) || !(elapsed >= nominal / 2 && elapsed <= nominal * 2)) return 'elapsed';
  return Object.freeze({ beat: beat + 0, wound, hands: hands + 0, swing, elapsed: elapsed + 0 }); // -0 を 0 にそろえる
}
