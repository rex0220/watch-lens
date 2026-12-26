import { radians } from './angle';
import { beatFrom, heldProgress, kickFrom, type MechanicalBeat, type Place, placeOf, poseAt, shareOf, swingAt } from './beat';
import type { MechanicalMovement, Movement } from './movement/compile';
import { frozenState, type Held, type State, type Stopwatch } from './state';

// ストップウォッチのボタンと、計った時間（docs/architecture.md 5.16）。

/** ボタンを押したときの動き。押すたびに、この順で繰り返す（SWT-01）。 */
const ACTIONS = ['start', 'stop', 'zero'] as const;
export type ButtonAction = (typeof ACTIONS)[number];

/** 次に押したときの動き。コラムホイールの向き（押した回数）だけで決まる（AD-24）。 */
export const nextAction = ({ pushes }: Stopwatch): ButtonAction => ACTIONS[pushes % 3] ?? 'start';

/** はじき直しても、これより短い時間（秒）で折り返すところで止めたら、折り返しで止めたとする（5.16）。 */
export const AT_TURN = 1e-6;

/** その段階で、ありうるテンプの角度の範囲。どちらも、テンプの進む向きを正としたラジアン。 */
export function heldRange({ escapement }: MechanicalMovement, swing: number, stage: number): readonly [least: number, most: number] | null {
  const { fork, maxSwing } = escapement;
  const touch = radians(fork.liftAngle / 2);
  const released = touch - radians(fork.unlockAngle);
  const ranges: Readonly<Record<number, readonly [number, number]>> = { 0: [-Math.abs(swing), -touch], 1: [-touch, -released], 2: [-released, touch], 4: [touch, maxSwing] };
  return ranges[stage] ?? null;
}

/** ビートの初めから seconds 秒で、レバーがテンプを押さえた位置。落下の途中なら、ガンギ車だけは落ち切る。 */
function heldAt(movement: MechanicalMovement, beat: MechanicalBeat, seconds: number, { stage }: Place): Held {
  const settled = stage === 3 ? 4 : stage;
  const forward = beat.direction * swingAt(movement, beat, seconds).angle;
  const [least, most] = heldRange(movement, beat.start.swing, settled) ?? [forward, forward];
  // 段階の境目では、丸めで範囲をわずかに出ることがある
  return { stage: settled, angle: beat.direction * Math.min(Math.max(forward, least), most), share: shareOf(beat, seconds) };
}

/** 動いているテンプを止める。返す place は、止めた位置（記録をたどるときに使う）。 */
function stop(movement: MechanicalMovement, state: State, stopwatch: Stopwatch, seconds: number): { readonly state: State; readonly place: Place } {
  const pushes = stopwatch.pushes + 1;
  /** いまの折り返しで押さえる */
  const atTurn = (turned: State): State => ({ ...turned, stopwatch: { ...stopwatch, pushes, from: { stage: 0, angle: turned.swing, share: 0 } } });
  const beat = beatFrom(movement, state);
  if (typeof beat === 'string') {
    // もう止まっている。はじいても動き出せなかったのなら、押さえていた位置のまま
    return { state: stopwatch.from === null ? atTurn(state) : { ...state, stopwatch: { ...stopwatch, pushes } }, place: { stage: 0, part: 0 } };
  }
  const end: Place = { stage: beat.segments.length - 1, part: 1 };
  if (seconds >= beat.seconds) return { state: atTurn(beat.next), place: end };
  const place = placeOf(beat, seconds);
  const from = heldAt(movement, beat, seconds, place);
  const again = beatFrom(movement, { ...state, stopwatch: { ...stopwatch, from } });
  const elapsed = state.elapsed + seconds;
  if (typeof again !== 'string' && again.seconds <= AT_TURN) return { state: atTurn({ ...again.next, elapsed: elapsed + again.seconds }), place: end };
  return { state: { ...state, elapsed, stopwatch: { ...stopwatch, pushes, from } }, place };
}

/** ボタンを押してできる記録の理由。stop の place は、止めた位置 */
export type ButtonCause = { readonly type: 'start' } | { readonly type: 'zero' } | { readonly type: 'stop'; readonly place: Place };

/** ボタンを押す。seconds は、いまの状態から始まるビートの中の時刻。 */
export function pressButton(movement: Movement, state: State, seconds: number): { readonly state: State; readonly cause: ButtonCause } {
  const { stopwatch } = state;
  if (movement.kind === 'quartz' || stopwatch === undefined) throw new Error('ストップウォッチではありません');
  if (!Number.isSafeInteger(stopwatch.pushes + 1)) throw new RangeError('数えられる回数を超えました');
  const type = nextAction(stopwatch);
  if (type === 'stop') {
    const stopped = stop(movement, state, stopwatch, seconds);
    return { state: frozenState(stopped.state), cause: Object.freeze({ type, place: Object.freeze(stopped.place) }) };
  }
  const { from } = stopwatch;
  const zero = type === 'start' || from === null ? stopwatch.zero : { beat: state.beat, progress: heldProgress(movement, state.swing, from), share: from.share, elapsed: state.elapsed };
  return { state: frozenState({ ...state, stopwatch: { pushes: stopwatch.pushes + 1, from, zero } }), cause: Object.freeze({ type }) };
}

/** 計った時間と、その差（秒）。進みが正（SWT-04）。 */
export interface Measured {
  /** 針の読み。30 分を過ぎても、通しで数える */
  readonly shown: number;
  /** テンプが、実際に動いていた時間 */
  readonly ran: number;
  /** shown − ran。下の 2 つを足したもの */
  readonly difference: number;
  /** 針が、きざみごとに跳ぶことによるぶん */
  readonly ticking: number;
  /** テンプの進み・遅れ */
  readonly rate: number;
}

/** 0 に戻してから計った時間。beat は、いまの状態から始まるビート（止まっていれば null）、seconds は、その中の時刻。 */
export function measure(movement: MechanicalMovement, state: State, beat: MechanicalBeat | null, seconds: number): Measured {
  const { stopwatch, swing, elapsed } = state;
  if (stopwatch === undefined) throw new Error('ストップウォッチではありません');
  const { from, zero } = stopwatch;
  const nominal = 3600 / movement.beatsPerHour;
  const progress = beat === null ? (from === null ? 0 : heldProgress(movement, swing, from)) : poseAt(movement, beat, seconds).progress;
  const share = beat === null ? (from?.share ?? 0) : shareOf(beat, seconds);
  const beats = state.beat - zero.beat;
  const ran = elapsed - zero.elapsed + (beat === null ? 0 : seconds);
  const shown = (beats + (progress - zero.progress)) * nominal;
  return { shown, ran, difference: shown - ran, ticking: (progress - zero.progress - (share - zero.share)) * nominal, rate: (beats + (share - zero.share)) * nominal - ran };
}

/** はじいて動き出したビートで、実際のはじく強さ（ラジアン）と、弱めたか。押さえた位置からでなければ null。 */
export function kickOf(movement: MechanicalMovement, { start }: MechanicalBeat): { readonly strength: number; readonly weakened: boolean } | null {
  const from = start.stopwatch?.from ?? null;
  if (from === null) return null;
  const strength = kickFrom(movement, from.angle);
  return { strength, weakened: strength < radians(movement.control?.lever.kick ?? 0) };
}
