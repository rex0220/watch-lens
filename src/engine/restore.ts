import { beatFrom, heldProgress } from './beat';
import { type Faults, hasFault, isLevel, KNOBS } from './faults';
import type { MechanicalMovement, Movement } from './movement/compile';
import { restoreQuartz } from './quartz';
import { frozenState, type Held, initialState, isHands, type State, type Stopwatch, type Zero } from './state';
import { AT_TURN, heldRange, nextAction } from './stopwatch';
import { SPIN_SECONDS, teethPassed, teethUsed, type Train } from './train';
import { driverAt } from './works';

// 外（共有 URL）から来た値の検査（SHR-02・SWT-08・LAB-10、docs/architecture.md 5.9・5.16・5.17）。
// どの項目があるかは型のとおりとし（文字から読むのは src/share）、値だけを検査する。

/** 共有できるビート数の上限。経過時間の丸めが、1 ビートの長さに比べて十分小さい（5.9） */
export const MAX_SHARED_BEATS = 1_000_000_000;

const within = (value: number, least: number, most: number): boolean => Number.isFinite(value) && value >= least && value <= most;

/** 押さえた位置が、この状態のビートの中にありうるか。 */
function isHeld(movement: MechanicalMovement, state: State, stopwatch: Stopwatch, { stage, angle, share }: Held): boolean {
  const { swing } = state;
  if (stage === 0 && angle === swing && share === 0) return true; // 折り返し。振り角が小さくて、解放に届かなくてもよい
  const range = heldRange(movement, swing, stage);
  if (range === null || !within(swing > 0 ? -angle : angle, ...range) || !within(share, 0, 1)) return false;
  if (share === 0) return false;
  // 折り返しのすぐ手前で止めたものは、折り返しで止めたことになっている
  const again = beatFrom(movement, { ...state, stopwatch: { ...stopwatch, pushes: 1 } });
  return typeof again === 'string' || again.seconds > AT_TURN;
}

const samePlace = (zero: Zero, state: State, { share }: Held): boolean => zero.beat === state.beat && zero.share === share && zero.elapsed === state.elapsed;

/** ボタンのしくみの状態が、時計の状態と合っているか。 */
function isStopwatch(movement: MechanicalMovement, state: State, stopwatch: Stopwatch): boolean {
  const { pushes, from, zero } = stopwatch;
  const { beat, elapsed } = state;
  const nominal = 3600 / movement.beatsPerHour;
  if (!Number.isInteger(pushes) || !within(pushes, 0, MAX_SHARED_BEATS)) return false;
  // はじくたびに、多くても 1 ビートぶん、長く動く
  const starts = Math.floor((pushes + 2) / 3);
  if (!within(elapsed, (nominal * beat) / 2, 2 * nominal * (beat + starts))) return false;

  if (!Number.isInteger(zero.beat) || !within(zero.beat, 0, beat) || !within(zero.progress, 0, 1) || !within(zero.share, 0, 1) || !within(zero.elapsed, 0, elapsed)) return false;
  if (pushes < 3 && [zero.beat, zero.progress, zero.share, zero.elapsed].some((value) => value !== 0)) return false;
  const beats = beat - zero.beat;
  if (!within(elapsed - zero.elapsed, (nominal * (beats - 1)) / 2, 2 * nominal * (beats + 1))) return false;

  // 「計っている」では、0 に戻してから折り返すまでだけ、押さえていた位置を持つ
  if (from === null) return nextAction(stopwatch) === 'stop' && beats > 0;
  if (!isHeld(movement, state, stopwatch, from)) return false;
  const progress = heldProgress(movement, state.swing, from);
  switch (nextAction(stopwatch)) {
    case 'start':
    case 'stop':
      return samePlace(zero, state, from) && zero.progress === progress;
    case 'zero':
      // 0 に戻したのと同じビートなら、そこより先で止めている。ガンギ車も戻らない
      return beats > 0 || (from.share >= zero.share && progress >= zero.progress);
  }
}

/** 計算の順が違うと、終わりの桁の丸めだけ、上限を超えることがある。そのぶんの余裕 */
const ROUNDING = 1 + 1e-12;

/** 輪列の位置が、外した部品と合っているか。 */
function isTrain(movement: MechanicalMovement, { beat }: State, { fork, click }: Faults, train: Train | undefined): boolean {
  if (!fork && !click) return train === undefined;
  if (train === undefined || !Number.isInteger(train.beat) || !within(train.beat, 0, MAX_SHARED_BEATS)) return false;
  if (beat === 0 && (train.beat !== 0 || train.progress !== 0 || train.speed !== 0)) return false; // まだ動いていない
  if (!within(train.progress, 0, 1) || train.progress === 1) return false;
  // アンクルがあれば、外した折り返しで止まったまま
  if (!fork && (train.progress !== 0 || train.beat > beat)) return false;
  const { spring, bodies, escapeBody, escapement } = movement;
  // ゼンマイのトルクは、残りに比例して変わるので、いちばん強いのは、満巻きか、ほどけ切ったところ
  const fastest = (Math.max(spring.torqueFull, spring.torqueEmpty) * (bodies[escapeBody]?.torqueRatio ?? 0) * SPIN_SECONDS) / escapement.wheel.inertia;
  return click ? train.speed === 0 : within(train.speed, 0, fastest * ROUNDING);
}

/** 欠けた歯が、この状態までに欠いたものとして、ありうるか。at は、欠いたときに通っていた歯の数に 2 を足したもの。 */
function isTooth(movement: MechanicalMovement, state: State, { tooth }: Faults): boolean {
  if (tooth === null) return true;
  if (!Number.isSafeInteger(tooth.at) || tooth.at < 2 || !Number.isInteger(tooth.mesh)) return false;
  const driver = driverAt(movement, tooth.mesh);
  return driver !== null && driver.teeth > 1 && BigInt(tooth.at) <= teethPassed(movement, state, driver) + 2n;
}

/** 外から来た値を検査し、この機構の状態にする。合わなければ、合わない項目の名前を返す（SHR-02）。 */
export function restoreState(movement: Movement, given: State): State | keyof State {
  const state = frozenState(given); // 先に写して、その値を検査する。検査した後に変わることは無い
  if (movement.kind === 'quartz') return restoreQuartz(movement, state, MAX_SHARED_BEATS);
  if (state.quartz !== undefined) return 'quartz';
  const { beat, wound, hands, swing, elapsed, stopwatch, faults, train } = state;
  const start = initialState(movement);
  const { winding, escapement, beatsPerHour, control } = movement;
  if (!Number.isInteger(beat) || beat < 0 || beat > MAX_SHARED_BEATS) return 'beat';
  if (!Number.isSafeInteger(wound) || wound < winding.fullTeeth) return 'wound';
  const damage = { ...(faults === undefined ? {} : { faults }), ...(train === undefined ? {} : { train }) };
  if (faults === undefined) {
    if (train !== undefined) return 'train';
  } else {
    const placed: State = { ...start, beat, ...damage };
    if (control !== null || !KNOBS.every((knob) => isLevel(faults[knob])) || !hasFault(faults)) return 'faults';
    if (!isTrain(movement, placed, faults, train)) return 'train';
    if (!isTooth(movement, placed, faults)) return 'faults';
  }
  const used = teethUsed(movement, { ...start, beat, ...damage });
  const left = BigInt(wound) * used.den - used.num;
  if (left < 0n || left > BigInt(winding.fullTeeth) * used.den) return 'wound';
  if (!isHands(hands) || (control !== null && hands !== 0)) return 'hands';
  // 振り角の向きは、ビートごとに入れ替わる。動き始める前の値は、機構で決まっている
  const forward = beat % 2 === 0 ? swing : -swing;
  if (!Number.isFinite(swing) || !(forward > 0 && forward <= escapement.maxSwing) || (beat === 0 && swing !== start.swing)) return 'swing';
  if (!Number.isFinite(elapsed)) return 'elapsed';
  if ((control === null) !== (stopwatch === undefined)) return 'stopwatch';
  if (stopwatch === undefined) {
    const nominal = (beat * 3600) / beatsPerHour;
    return within(elapsed, nominal / 2, nominal * 2) ? state : 'elapsed';
  }
  return isStopwatch(movement, state, stopwatch) ? state : 'stopwatch';
}

/**
 * 故障を入れる前の時計 before が、いまの時計 now より前のものとして、ありうるか（LAB-10・5.19）。どちらも、restoreState の検査を通ったもの。
 * 実際にたどり着けるかまでは調べず、2 つの値を比べるだけで分かる矛盾を断る。
 */
export function isEarlier(movement: MechanicalMovement, before: State, now: State): boolean {
  const beats = now.beat - before.beat;
  const passed = now.elapsed - before.elapsed;
  const nominal = (beats * 3600) / movement.beatsPerHour;
  if (beats < 0 || now.wound < before.wound) return false;
  if (beats === 0 ? passed !== 0 || now.swing !== before.swing : !within(passed, nominal / 2, nominal * 2)) return false;
  if (now.train !== undefined) {
    // 輪列の位置は、外したビートから始まる。同じビートなら、まだ動いていない
    const { beat, progress, speed } = now.train;
    if (beat < before.beat || (beats === 0 && (beat !== before.beat || progress !== 0 || speed !== 0))) return false;
  }
  const tooth = now.faults?.tooth ?? null;
  const driver = tooth === null ? null : driverAt(movement, tooth.mesh);
  return tooth === null || driver === null || BigInt(tooth.at) >= teethPassed(movement, before, driver) + 2n;
}
