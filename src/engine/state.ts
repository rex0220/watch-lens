import { radians } from './angle';
import type { Faults } from './faults';
import { handBody, isPaced, paceOf, settingOf } from './hands';
import type { MechanicalMovement, Movement } from './movement/compile';
import type { HandKind } from './movement/types';
import { add, fractionOfTurn, multiply, type Ratio, ratio, toNumber, ZERO } from './ratio';
import { jumpsAt, PARTS, reaches, teethUsed, type Train, turnedAt } from './train';
import { frozenTrial, type Trial } from './trial';
import { keptFaults, worksOf } from './works';

/**
 * 時計の状態。機械式では、どの記録も、テンプの折り返しにある。クオーツでは、回路が 1 秒を数え始めるところにある。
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
  /** クオーツだけが、必ず持つ（AD-38）。このとき、巻いた量と振り角は 0 */
  readonly quartz?: Quartz;
}

/** クオーツの回路とモーターの状態（5.21）。 */
export interface Quartz {
  /** 終わったビートで、ローターが半回転した数。止まっているときの歯車と針の位置は、これだけで決まる */
  readonly steps: number;
  /** 次のパルスの向き */
  readonly polarity: 1 | -1;
  /** このビートを数え始めた位置（1000 分の 1 秒の整数、−125 以上 874 以下）。ふだんは 0 で、時刻を合わせたビートだけが違う */
  readonly from: number;
  /** 最後に針を合わせてから、回らなかった数。針の遅れの秒数（P52） */
  readonly lost: number;
  /** いまのビートの、実験の設定。すべて初めの値なら持たない */
  readonly trial?: Trial;
  /** パルスの後に変えた、次のビートからの設定。何も変えないなら持たない（AD-44） */
  readonly next?: Trial;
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
export function frozenState({ beat, wound, hands, swing, elapsed, stopwatch, faults, train, quartz }: State): State {
  const state: State = { beat: beat + 0, wound: wound + 0, hands: hands + 0, swing: swing + 0, elapsed: elapsed + 0 };
  if (stopwatch === undefined && faults === undefined && train === undefined && quartz === undefined) return Object.freeze(state);
  return Object.freeze({
    ...state,
    ...(stopwatch === undefined ? {} : { stopwatch: frozenStopwatch(stopwatch) }),
    ...(faults === undefined ? {} : { faults: keptFaults(faults) }),
    ...(train === undefined ? {} : { train: Object.freeze({ beat: train.beat + 0, progress: train.progress + 0, speed: train.speed + 0 }) }),
    ...(quartz === undefined ? {} : { quartz: frozenQuartz(quartz) }),
  });
}

const frozenQuartz = ({ steps, polarity, from, lost, trial, next }: Quartz): Quartz =>
  Object.freeze({
    steps: steps + 0,
    polarity,
    from: from + 0,
    lost: lost + 0,
    ...(trial === undefined ? {} : { trial: frozenTrial(trial) }),
    ...(next === undefined ? {} : { next: frozenTrial(next) }),
  });

const frozenStopwatch = ({ pushes, from, zero }: Stopwatch): Stopwatch =>
  Object.freeze({
    pushes: pushes + 0,
    from: from === null ? null : Object.freeze({ stage: from.stage + 0, angle: from.angle + 0, share: from.share + 0 }),
    zero: Object.freeze({ beat: zero.beat + 0, progress: zero.progress + 0, share: zero.share + 0, elapsed: zero.elapsed + 0 }),
  });

export const DAY = 86_400;

/** クオーツだけの値。クオーツの状態は、必ず持つ。 */
export function quartzOf({ quartz }: State): Quartz {
  if (quartz === undefined) throw new Error('クオーツの状態ではありません');
  return quartz;
}

/** 機構と状態の種類が合っていることを確かめる。取り違えても、もっともらしい値が出てしまうので、両方を受け取る公開の関数は、初めに調べる（5.21）。 */
export function checkKind({ kind }: Movement, { quartz }: State): void {
  if ((kind === 'quartz') !== (quartz !== undefined)) throw new Error('機構と状態の、種類（機械式・クオーツ）が違います');
}

/** まだ 1 ビートも動いていない状態。機械式では満巻き。ストップウォッチでは、テンプを折り返しで押さえて「0 で待つ」。 */
export function initialState(movement: Movement): State {
  if (movement.kind === 'quartz') return frozenState({ beat: 0, wound: 0, hands: 0, swing: 0, elapsed: 0, quartz: { steps: 0, polarity: 1, from: 0, lost: 0 } });
  const { winding, escapement, control } = movement;
  const swing = radians(escapement.balance.amplitude);
  const state: State = { beat: 0, wound: winding.fullTeeth, hands: 0, swing, elapsed: 0 };
  if (control === null) return Object.freeze(state);
  return frozenState({ ...state, stopwatch: { pushes: 0, from: { stage: 0, angle: swing, share: 0 }, zero: { beat: 0, progress: 0, share: 0, elapsed: 0 } } });
}

/** ゼンマイの残りの巻き数。負なら、機構と合わない状態。 */
export function remainingTurns(movement: MechanicalMovement, state: State): Ratio {
  checkKind(movement, state);
  const { winding } = movement;
  if (state.faults?.click === true) return ZERO; // コハゼが無ければ、一気にほどけている
  const used = teethUsed(movement, state);
  return ratio(BigInt(state.wound) * used.den - used.num, used.den * BigInt(winding.ratchet.teeth));
}

/** ゼンマイ切れか。残量が次の 1 ビートぶんに足りなければ、切れている（MOV-08）。次のビートで歯が飛ぶなら、そのぶんも要る。 */
export function isUnwound(movement: MechanicalMovement, state: State): boolean {
  checkKind(movement, state);
  return state.faults?.click === true || !reaches(movement, state, (state.train?.beat ?? state.beat) + 1);
}

/** ゼンマイのトルク（N·m）。残りの巻き数に対して直線で変わり、切れていれば 0。 */
export function springTorque(movement: MechanicalMovement, state: State): number {
  if (isUnwound(movement, state)) return 0;
  const { turns, torqueFull, torqueEmpty } = movement.spring;
  const full = toNumber(remainingTurns(movement, state)) / turns;
  return torqueEmpty * (1 - full) + torqueFull * full;
}

/** 満巻きまでに、あと何歯巻けるか。1 歯に満たないぶんは、コハゼがかからないので巻けない（MOV-12）。 */
export function roomTeeth(movement: MechanicalMovement, state: State): number {
  checkKind(movement, state);
  if (state.faults?.click === true) return 0; // 巻いても、角穴車が戻る
  // 小数で求めると、ちょうど 1 歯ぶん空いたところで 0.99999… になるので、整数だけで計算する
  const used = teethUsed(movement, state);
  return Number((BigInt(movement.winding.fullTeeth - state.wound) * used.den + used.num) / used.den);
}

/** ゼンマイを、角穴車の歯の数で巻く。満巻きを超えるぶんは巻かない。コハゼかゼンマイが無ければ巻けない。実際に巻けた歯の数も返す。 */
export function windMainspring(movement: Movement, state: State, teeth: number): { readonly state: State; readonly teeth: number } {
  checkKind(movement, state);
  if (movement.kind === 'quartz') return { state, teeth: 0 };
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
  if (state.quartz !== undefined) throw new Error('クオーツは、回路の数え直しと一緒に合わせます（restartCount）');
  return frozenState({ ...state, hands: milliseconds });
}

/**
 * 針を milliseconds だけ進めたときに、軸 index の日の裏の歯車が、輪列とは別に回る量（回転、時計回りが正）。
 * 分針の軸に摩擦ではまっている筒カナが、軸の上で滑って 1 時間に 1 回転し、その先へは輪列の送りと同じ比で伝わる（5.20）。
 * 図に使うので、合わせる途中の、整数でない値も受け取る。針と一緒に回らない軸と、針だけを合わせる機構（5.22）では 0。
 */
export function settingTurns(movement: Movement, index: number, milliseconds: number): number {
  const times = settingTimes(movement, index);
  return times === null ? 0 : (milliseconds / 3_600_000) * toNumber(times);
}
/** ミリ秒を、分数で表す細かさ。時計の 1/1024 ミリ秒は、図では見分けられない */
const FINE = 1024;
/** 針を合わせたぶん回った角度を表す、1 回転に満たない部分（0 以上 1 未満）。けた違いに多く回る歯車でも、歯の位置がずれないように、分数のまま求める */
export function settingFraction(movement: Movement, index: number, milliseconds: number): number {
  const times = settingTimes(movement, index);
  return times === null ? 0 : fractionOfTurn({ num: times.num * BigInt(Math.round(milliseconds * FINE)), den: times.den * BigInt(3_600_000 * FINE) });
}
/** 針を合わせるときの、軸 index の速さが、分針の何倍か。針と一緒に回らなければ null */
function settingTimes(movement: Movement, index: number): Pick<Ratio, 'num' | 'den'> | null {
  const minuteBody = handBody(movement, 'minute');
  const [rate, minute] = [movement.bodies[index]?.rate, movement.bodies[minuteBody]?.rate];
  const setting = settingOf(movement);
  if (setting === null || rate === undefined || minute === undefined || !(index === minuteBody || setting.bodies.has(index))) return null;
  return { num: rate.num * minute.den, den: rate.den * minute.num };
}

/** 歯が飛んだぶん、余分に動いた時間（秒）。pace は掛けていない。飛ぶのが分針より先（ガンギ車の側）でなければ 0 */
function jumpedRun(movement: MechanicalMovement, state: State, turned: bigint): Ratio {
  const { gap } = worksOf(movement, state.faults);
  if (gap === null || gap.springSide[handBody(movement, 'minute')] !== true) return ZERO;
  return ratio(jumpsAt(movement, state, turned) * gap.den * 3600n, gap.num * BigInt(movement.beatsPerHour));
}
/** 動いた時間 run（秒）の間に、時計の時刻の進む量（秒）。分針が 1 時間に 1 回転するなら、同じ（AD-47） */
export const clockGained = (movement: Movement, run: number): number => (isPaced(movement) ? run : run * toNumber(paceOf(movement)));

/** 歯が飛んだぶん、分針の余分に進んだ時間（秒）。飛ぶのが分針より先（ガンギ車の側）でなければ 0（LAB-08）。 */
export function clockJumped(movement: MechanicalMovement, state: State, turned = turnedAt(state)): number {
  checkKind(movement, state);
  return toNumber(multiply(jumpedRun(movement, state, turned), paceOf(movement)));
}

/** 歯の欠けた歯車の、飛び方（LAB-06・LAB-08）。 */
export interface Jumping {
  /** 歯の欠けた歯車の付いた軸 */
  readonly body: number;
  /** 1 回に飛ぶ量（分針の読みの秒数）と、次に飛ぶまでの間隔（公称の振動数での秒数） */
  readonly seconds: number;
  readonly every: number;
  /** 飛ぶ針。香箱の側に針が無ければ、空 */
  readonly hands: readonly HandKind[];
}

/** 歯が欠けていれば、その飛び方。欠けていなければ null。 */
export function jumpingOf(movement: MechanicalMovement, { faults }: Pick<State, 'faults'>): Jumping | null {
  const { gap } = worksOf(movement, faults);
  if (gap === null) return null;
  const seconds = (Number(gap.den) / Number(gap.num)) * (3600 / movement.beatsPerHour);
  const hands = movement.bodies.flatMap(({ index, parts }) => (gap.springSide[index] === true ? parts.flatMap((part) => (part.type === 'hand' ? [part.kind] : [])) : []));
  return { body: gap.body, seconds: clockGained(movement, seconds), every: seconds * Number(gap.teeth - 1n), hands };
}

/**
 * 動き始めてから、時計の動いた時間（秒）。歯の飛んだぶんを含む。時計の時刻は、この pace 倍だけ進む（clockAfter）。share は、いまのビートの過ぎた割合（0〜1）、turned は、図の輪列の位置（`Pose` の turned）。
 * なめらかに進む値で、衝撃と落下の間だけ動く図の針とは、半ビートほどずれる（5.3）。歯が飛ぶと、そこで一度に進む。
 */
export function clockRun(movement: Movement, state: State, share = 0, turned = turnedAt(state)): number {
  checkKind(movement, state);
  if (movement.kind === 'quartz') {
    // ビートの途中は、quartzRun で求める。ここでは、記録の初めだけを扱う
    const { steps, from } = quartzOf(state);
    return steps + 0.125 + from / 1000;
  }
  const { beatsPerHour } = movement;
  const run = state.train === undefined ? ((state.beat + share) * 3600) / beatsPerHour : toNumber({ num: turned * 3600n, den: PARTS * BigInt(beatsPerHour) });
  return run + toNumber(jumpedRun(movement, state, turned));
}

/** 記録の初めまでに、時計の動いた時間（秒）。ちょうどの値 */
function runBefore(movement: Movement, state: State): Ratio {
  if (movement.kind === 'quartz') {
    const { steps, from } = quartzOf(state);
    return ratio(steps * 1000 + 125 + from, 1000);
  }
  const turned = turnedAt(state);
  return add(ratio(turned * 3600n, PARTS * BigInt(movement.beatsPerHour)), jumpedRun(movement, state, turned));
}
/**
 * 動き始めてから run 秒だけ動いたときの、時計の時刻（0 時からの秒数、0 以上 86,400 未満）。within は、run のうち、いまの記録から始まるビートの中のぶん。
 * 分針の速さが違えば、記録の初めまでを分数のまま pace 倍して、1 日の余りをとってから小数に直す。先に小数で掛けると、大きな比では余りの桁が残らない（AD-47）。
 */
export function clockAfter(movement: Movement, state: State, run: number, within: number): number {
  checkKind(movement, state);
  if (isPaced(movement)) return (movement.startSeconds + state.hands / 1000 + run) % DAY;
  const days = multiply(add(ratio(movement.startSeconds * 1000 + state.hands, 1000), multiply(paceOf(movement), runBefore(movement, state))), ratio(1, DAY));
  // 空振りしたビートの途中では、within が負になる
  return (((fractionOfTurn(days) * DAY + clockGained(movement, within)) % DAY) + DAY) % DAY;
}

/** 時計の時刻（0 時からの秒数、0 以上 86,400 未満）。share と turned は、clockRun と同じ。 */
export function clockTime(movement: Movement, state: State, share = 0, turned = turnedAt(state)): number {
  const run = clockRun(movement, state, share, turned);
  // 記録の初めでは、ちょうど 0 になる
  return clockAfter(movement, state, run, run - clockRun(movement, state));
}

/** 角穴車の位置（巻いた歯の数）。コハゼが無ければ、ゼンマイがほどけ切ったところ（使った歯の数）まで戻っている。図に使うので、整数とは限らない。 */
export function ratchetTeeth(movement: MechanicalMovement, state: State): number {
  checkKind(movement, state);
  return state.faults?.click === true ? toNumber(teethUsed(movement, state)) : state.wound;
}

/** 香箱の軸（角穴車）の角度（度、時計回り）。wound は、巻く途中の姿のために、整数でなくてもよい。 */
export function ratchetAngle({ winding }: MechanicalMovement, wound: number): number {
  const { ratchet, sense, fullTeeth } = winding;
  return ((sense * ((wound - fullTeeth) % ratchet.teeth)) / ratchet.teeth) * 360;
}
