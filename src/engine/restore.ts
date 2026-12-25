import { beatFrom, heldProgress } from './beat';
import type { Movement } from './movement/compile';
import { frozenState, type Held, initialState, isHands, type State, type Stopwatch, type Zero } from './state';
import { AT_TURN, heldRange, nextAction } from './stopwatch';

// 外（共有 URL）から来た値の検査（SHR-02・SWT-08、docs/architecture.md 5.9・5.16）。
// どの項目があるかは型のとおりとし（文字から読むのは src/share）、値だけを検査する。

/** 共有できるビート数の上限。経過時間の丸めが、1 ビートの長さに比べて十分小さい（5.9） */
export const MAX_SHARED_BEATS = 1_000_000_000;

const within = (value: number, least: number, most: number): boolean => Number.isFinite(value) && value >= least && value <= most;

/** 押さえた位置が、この状態のビートの中にありうるか。 */
function isHeld(movement: Movement, state: State, stopwatch: Stopwatch, { stage, angle, share }: Held): boolean {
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
function isStopwatch(movement: Movement, state: State, stopwatch: Stopwatch): boolean {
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

/** 外から来た値を検査し、この機構の状態にする。合わなければ、合わない項目の名前を返す（SHR-02）。 */
export function restoreState(movement: Movement, { beat, wound, hands, swing, elapsed, stopwatch }: State): State | keyof State {
  const start = initialState(movement);
  const { winding, escapement, beatsPerHour, control } = movement;
  if (!Number.isInteger(beat) || beat < 0 || beat > MAX_SHARED_BEATS) return 'beat';
  if (!Number.isSafeInteger(wound) || wound < winding.fullTeeth) return 'wound';
  const { num, den } = winding.teethPerBeat;
  const used = BigInt(beat) * num;
  const left = BigInt(wound) * den - used;
  if (left < 0n || left > BigInt(winding.fullTeeth) * den) return 'wound';
  if (!isHands(hands) || (control !== null && hands !== 0)) return 'hands';
  // 振り角の向きは、ビートごとに入れ替わる。動き始める前の値は、機構で決まっている
  const forward = beat % 2 === 0 ? swing : -swing;
  if (!Number.isFinite(swing) || !(forward > 0 && forward <= escapement.maxSwing) || (beat === 0 && swing !== start.swing)) return 'swing';
  if (!Number.isFinite(elapsed)) return 'elapsed';
  const restored: State = { beat: beat + 0, wound, hands: hands + 0, swing, elapsed: elapsed + 0 }; // -0 を 0 にそろえる
  if ((control === null) !== (stopwatch === undefined)) return 'stopwatch';
  if (stopwatch === undefined) {
    const nominal = (beat * 3600) / beatsPerHour;
    return within(elapsed, nominal / 2, nominal * 2) ? Object.freeze(restored) : 'elapsed';
  }
  return isStopwatch(movement, restored, stopwatch) ? frozenState({ ...restored, stopwatch }) : 'stopwatch';
}
