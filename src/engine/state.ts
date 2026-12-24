import type { Movement } from './movement/compile';
import { add, compare, multiply, type Ratio, ratio, subtract, ZERO } from './ratio';

/** 時計の状態。角度・残量・トルク・時刻・止まった理由は、ここから求める（AD-09）。作った値は凍結する。 */
export interface State {
  /** 0 以上 `Number.MAX_SAFE_INTEGER` 以下 */
  readonly beat: number;
  /** 初めの巻きを含めて、巻いた数の合計（回転） */
  readonly wound: Ratio;
}

/** 止まっている理由（ENG-06）。 */
export type StopReason = 'mainspring-empty';

/** 満巻きで、まだ 1 ビートも動いていない状態。 */
export const initialState = (movement: Movement): State =>
  Object.freeze({ beat: 0, wound: ratio(movement.spring.turns) });

/** ゼンマイの残りの巻き数。 */
export const remainingTurns = (movement: Movement, state: State): Ratio =>
  subtract(state.wound, multiply(movement.unwindPerBeat, ratio(state.beat)));

/** 残量が次の 1 ビートぶんに足りなければ、止まっている（MOV-08）。 */
export function stopReason({ unwindPerBeat }: Movement, { beat, wound }: State): StopReason | null {
  // 1 ビートごとに呼ぶので、約分せずに、分母を払って比べる
  const needed = unwindPerBeat.num * (BigInt(beat) + 1n) * wound.den;
  return wound.num * unwindPerBeat.den < needed ? 'mainspring-empty' : null;
}

/** 1 ビート進めた状態。止まっていれば null。 */
export function nextBeat(movement: Movement, state: State): State | null {
  if (stopReason(movement, state) !== null) return null;
  const beat = state.beat + 1;
  if (!Number.isSafeInteger(beat)) throw new RangeError('数えられるビート数を超えました');
  return Object.freeze({ beat, wound: state.wound });
}

/** ゼンマイを巻く。満巻きを超えるぶんは巻かない。実際に巻けた量も返す。 */
export function windMainspring(movement: Movement, state: State, turns: Ratio): { state: State; wound: Ratio } {
  if (compare(turns, ZERO) <= 0) throw new RangeError('巻き数は、0 より大きくしてください');
  const room = subtract(ratio(movement.spring.turns), remainingTurns(movement, state));
  const wound = compare(turns, room) < 0 ? ratio(turns.num, turns.den) : room; // 渡された値は、写して使う
  if (compare(wound, ZERO) === 0) return { state, wound };
  return { state: Object.freeze({ beat: state.beat, wound: add(state.wound, wound) }), wound };
}
