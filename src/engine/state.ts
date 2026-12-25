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
  /** ストップウォッチだけが持つ（5.16） */
  readonly stopwatch?: Stopwatch;
}

/** 押さえた位置。ここから、はじいて始める（AD-23）。 */
export interface Held {
  /** 段階の番号。落下（3）は無い。落下の途中で止めても、ガンギ車は落ち切る */
  readonly stage: number;
  /** テンプの角度（ラジアン） */
  readonly angle: number;
  /** ビートの、過ぎた時間の割合（0〜1） */
  readonly share: number;
}

/** 針が 0 を指していた位置（AD-25）。 */
export interface Zero {
  readonly beat: number;
  /** ガンギ車が、1 ビートぶんのどこまで回っていたか（0〜1） */
  readonly progress: number;
  /** ビートの、過ぎた時間の割合（0〜1） */
  readonly share: number;
  readonly elapsed: number;
}

/** ボタンのしくみの状態。 */
export interface Stopwatch {
  /** ボタンを押した回数。次の動きは、これだけで決まる（AD-24） */
  readonly pushes: number;
  /** 「計っている」で、もう折り返しを過ぎていれば null */
  readonly from: Held | null;
  readonly zero: Zero;
}

/** 凍結した値。もう凍結してあれば写さない（中身がどれも数の、入れ子の無い値に使う）。 */
const frozen = <T extends object>(value: T): T => (Object.isFrozen(value) ? value : Object.freeze({ ...value }));

/** 状態を、入れ子の中まで凍結する。外から受け取った値は写して、後から書き換えられないようにする。 */
export function frozenState(state: State): State {
  const { stopwatch } = state;
  if (stopwatch === undefined) return frozen(state);
  const { pushes, from, zero } = stopwatch;
  return Object.freeze({ ...state, stopwatch: Object.freeze({ pushes, from: from === null ? null : frozen(from), zero: frozen(zero) }) });
}

export const DAY = 86_400;

/** 満巻きで、まだ 1 ビートも動いていない状態。ストップウォッチでは、テンプを折り返しで押さえて「0 で待つ」。 */
export function initialState({ winding, escapement, control }: Movement): State {
  const swing = radians(escapement.balance.amplitude);
  const state: State = { beat: 0, wound: winding.fullTeeth, hands: 0, swing, elapsed: 0 };
  if (control === null) return Object.freeze(state);
  return frozenState({ ...state, stopwatch: { pushes: 0, from: { stage: 0, angle: swing, share: 0 }, zero: { beat: 0, progress: 0, share: 0, elapsed: 0 } } });
}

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
  return { state: frozenState({ ...state, wound }), teeth: added };
}

export const isHands = (value: number): boolean => Number.isInteger(value) && value >= 0 && value < DAY * 1000;

/** 針だけを、初めの時刻から milliseconds だけ進んだところに合わせる（UI-10）。 */
export function setHands(state: State, milliseconds: number): State {
  if (!isHands(milliseconds)) throw new RangeError('針を進める時間は、0 以上 1 日未満の整数（ミリ秒）にしてください');
  if (state.stopwatch !== undefined) throw new Error('ストップウォッチの針は、時刻に合わせられません');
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
