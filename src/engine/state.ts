import { radians } from './angle';
import type { Faults } from './faults';
import type { Movement } from './movement/compile';
import type { HandKind } from './movement/types';
import { type Ratio, ratio, toNumber, ZERO } from './ratio';
import { jumpsAt, PARTS, reaches, teethUsed, type Train, turnedAt } from './train';
import { keptFaults, worksOf } from './works';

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
  /** 故障が 1 つでもあるときだけ持つ（AD-27） */
  readonly faults?: Faults;
  /** アンクルかコハゼを外してからだけ持つ（AD-29） */
  readonly train?: Train;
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

/**
 * 状態を、入れ子の中まで写して凍結する。型にある項目を 1 つずつ読むので、渡された値が後から変わっても、余分な項目があっても、影響を受けない。
 * -0 は 0 にそろえる（共有 URL に書くと、区別が無くなるため）。
 */
export function frozenState({ beat, wound, hands, swing, elapsed, stopwatch, faults, train }: State): State {
  const state: State = { beat: beat + 0, wound: wound + 0, hands: hands + 0, swing: swing + 0, elapsed: elapsed + 0 };
  if (stopwatch === undefined && faults === undefined && train === undefined) return Object.freeze(state);
  return Object.freeze({
    ...state,
    ...(stopwatch === undefined ? {} : { stopwatch: frozenStopwatch(stopwatch) }),
    ...(faults === undefined ? {} : { faults: keptFaults(faults) }),
    ...(train === undefined ? {} : { train: Object.freeze({ beat: train.beat + 0, progress: train.progress + 0, speed: train.speed + 0 }) }),
  });
}

const frozenStopwatch = ({ pushes, from, zero }: Stopwatch): Stopwatch =>
  Object.freeze({
    pushes: pushes + 0,
    from: from === null ? null : Object.freeze({ stage: from.stage + 0, angle: from.angle + 0, share: from.share + 0 }),
    zero: Object.freeze({ beat: zero.beat + 0, progress: zero.progress + 0, share: zero.share + 0, elapsed: zero.elapsed + 0 }),
  });

export const DAY = 86_400;

/** 満巻きで、まだ 1 ビートも動いていない状態。ストップウォッチでは、テンプを折り返しで押さえて「0 で待つ」。 */
export function initialState({ winding, escapement, control }: Movement): State {
  const swing = radians(escapement.balance.amplitude);
  const state: State = { beat: 0, wound: winding.fullTeeth, hands: 0, swing, elapsed: 0 };
  if (control === null) return Object.freeze(state);
  return frozenState({ ...state, stopwatch: { pushes: 0, from: { stage: 0, angle: swing, share: 0 }, zero: { beat: 0, progress: 0, share: 0, elapsed: 0 } } });
}

/** ゼンマイの残りの巻き数。負なら、機構と合わない状態。 */
export function remainingTurns(movement: Movement, state: State): Ratio {
  const { winding } = movement;
  if (state.faults?.click === true) return ZERO; // コハゼが無ければ、一気にほどけている
  const used = teethUsed(movement, state);
  return ratio(BigInt(state.wound) * used.den - used.num, used.den * BigInt(winding.ratchet.teeth));
}

/** ゼンマイ切れか。残量が次の 1 ビートぶんに足りなければ、切れている（MOV-08）。次のビートで歯が飛ぶなら、そのぶんも要る。 */
export const isUnwound = (movement: Movement, state: State): boolean => state.faults?.click === true || !reaches(movement, state, (state.train?.beat ?? state.beat) + 1);

/** ゼンマイのトルク（N·m）。残りの巻き数に対して直線で変わり、切れていれば 0。 */
export function springTorque(movement: Movement, state: State): number {
  if (isUnwound(movement, state)) return 0;
  const { turns, torqueFull, torqueEmpty } = movement.spring;
  const full = toNumber(remainingTurns(movement, state)) / turns;
  return torqueEmpty * (1 - full) + torqueFull * full;
}

/** 満巻きまでに、あと何歯巻けるか。1 歯に満たないぶんは、コハゼがかからないので巻けない（MOV-12）。 */
export function roomTeeth(movement: Movement, state: State): number {
  if (state.faults?.click === true) return 0; // 巻いても、角穴車が戻る
  // 小数で求めると、ちょうど 1 歯ぶん空いたところで 0.99999… になるので、整数だけで計算する
  const used = teethUsed(movement, state);
  return Number((BigInt(movement.winding.fullTeeth - state.wound) * used.den + used.num) / used.den);
}

/** ゼンマイを、角穴車の歯の数で巻く。満巻きを超えるぶんは巻かない。コハゼが無ければ巻けない。実際に巻けた歯の数も返す。 */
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
  return frozenState({ ...state, hands: milliseconds });
}

/** 分針の軸の番号。無ければ -1 */
const minuteBody = ({ bodies }: Movement): number => bodies.findIndex(({ parts }) => parts.some((part) => part.type === 'hand' && part.kind === 'minute'));

/**
 * 針を milliseconds だけ進めたときに、軸 index の日の裏の歯車が、輪列とは別に回る量（回転、時計回りが正）。
 * 分針の軸に摩擦ではまっている筒カナが、軸の上で滑って 1 時間に 1 回転し、その先へは輪列の送りと同じ比で伝わる（5.20）。
 * 図に使うので、合わせる途中の、整数でない値も受け取る。
 */
export function settingTurns(movement: Movement, index: number, milliseconds: number): number {
  const [rate, minute] = [movement.bodies[index]?.rate, movement.bodies[minuteBody(movement)]?.rate];
  if (rate === undefined || minute === undefined || minute.num === 0n) return 0;
  return ((milliseconds / 3_600_000) * toNumber(rate)) / toNumber(minute);
}

/** 歯が飛んだぶん、分針の余分に進んだ時間（秒）。飛ぶのが分針より先（ガンギ車の側）でなければ 0（LAB-08）。 */
export function clockJumped(movement: Movement, state: State, turned = turnedAt(state)): number {
  const { gap } = worksOf(movement, state.faults);
  if (gap === null || gap.springSide[minuteBody(movement)] !== true) return 0;
  return toNumber(ratio(jumpsAt(movement, state, turned) * gap.den * 3600n, gap.num * BigInt(movement.beatsPerHour)));
}

/** 歯の欠けた歯車の、飛び方（LAB-06・LAB-08）。 */
export interface Jumping {
  /** 歯の欠けた歯車の付いた軸 */
  readonly body: number;
  /** 1 回に飛ぶ量と、次に飛ぶまでの間隔。針の時間（秒）で表す */
  readonly seconds: number;
  readonly every: number;
  /** 飛ぶ針。香箱の側に針が無ければ、空 */
  readonly hands: readonly HandKind[];
}

/** 歯が欠けていれば、その飛び方。欠けていなければ null。 */
export function jumpingOf(movement: Movement, { faults }: Pick<State, 'faults'>): Jumping | null {
  const { gap } = worksOf(movement, faults);
  if (gap === null) return null;
  const seconds = (Number(gap.den) / Number(gap.num)) * (3600 / movement.beatsPerHour);
  const hands = movement.bodies.flatMap(({ index, parts }) => (gap.springSide[index] === true ? parts.flatMap((part) => (part.type === 'hand' ? [part.kind] : [])) : []));
  return { body: gap.body, seconds, every: seconds * Number(gap.teeth - 1n), hands };
}

/**
 * 動き始めてから、時計の進んだ時間（秒）。share は、いまのビートの過ぎた割合（0〜1）、turned は、図の輪列の位置（`Pose` の turned）。
 * なめらかに進む値で、衝撃と落下の間だけ動く図の針とは、半ビートほどずれる（5.3）。歯が飛ぶと、そこで一度に進む。
 */
export function clockRun(movement: Movement, state: State, share = 0, turned = turnedAt(state)): number {
  const { beatsPerHour } = movement;
  const run = state.train === undefined ? ((state.beat + share) * 3600) / beatsPerHour : toNumber({ num: turned * 3600n, den: PARTS * BigInt(beatsPerHour) });
  return run + clockJumped(movement, state, turned);
}

/** 時計の時刻（0 時からの秒数、0 以上 86,400 未満）。share と turned は、clockRun と同じ。 */
export function clockTime(movement: Movement, state: State, share = 0, turned = turnedAt(state)): number {
  return (movement.startSeconds + state.hands / 1000 + clockRun(movement, state, share, turned)) % DAY;
}

/** 角穴車の位置（巻いた歯の数）。コハゼが無ければ、ゼンマイがほどけ切ったところ（使った歯の数）まで戻っている。図に使うので、整数とは限らない。 */
export const ratchetTeeth = (movement: Movement, state: State): number => (state.faults?.click === true ? toNumber(teethUsed(movement, state)) : state.wound);

/** 香箱の軸（角穴車）の角度（度、時計回り）。wound は、巻く途中の姿のために、整数でなくてもよい。 */
export function ratchetAngle({ winding }: Movement, wound: number): number {
  const { ratchet, sense, fullTeeth } = winding;
  return ((sense * ((wound - fullTeeth) % ratchet.teeth)) / ratchet.teeth) * 360;
}
