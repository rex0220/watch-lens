import { radians } from './angle';
import type { Movement } from './movement/compile';
import { add, compare, multiply, type Ratio, ratio, subtract, toNumber, ZERO } from './ratio';

/**
 * 時計の状態。どの記録も、テンプの折り返しにある。
 * 軸の角度・残量・トルク・日差・止まった理由は、ここから求める（AD-09・AD-12）。作った値は凍結する。
 */
export interface State {
  /** 0 以上 `Number.MAX_SAFE_INTEGER` 以下 */
  readonly beat: number;
  /** 初めの巻きを含めて、巻いた数の合計（回転） */
  readonly wound: Ratio;
  /** 折り返しでの、テンプの角度（ラジアン）。ガンギ車の回る向きが正で、正なら入りヅメの側で解放する */
  readonly swing: number;
  /** 動き始めから、実際に経過した時間（秒） */
  readonly elapsed: number;
}

/** 満巻きで、まだ 1 ビートも動いていない状態。 */
export const initialState = ({ spring, escapement }: Movement): State =>
  Object.freeze({ beat: 0, wound: ratio(spring.turns), swing: radians(escapement.balance.amplitude), elapsed: 0 });

/** ゼンマイの残りの巻き数。 */
export const remainingTurns = (movement: Movement, state: State): Ratio =>
  subtract(state.wound, multiply(movement.unwindPerBeat, ratio(state.beat)));

/** ゼンマイ切れか。残量が次の 1 ビートぶんに足りなければ、切れている（MOV-08）。 */
export function isUnwound({ unwindPerBeat }: Movement, { beat, wound }: State): boolean {
  // 1 ビートごとに呼ぶので、約分せずに、分母を払って比べる
  return wound.num * unwindPerBeat.den < unwindPerBeat.num * (BigInt(beat) + 1n) * wound.den;
}

/** ゼンマイのトルク（N·m）。残りの巻き数に対して直線で変わり、切れていれば 0。 */
export function springTorque(movement: Movement, state: State): number {
  if (isUnwound(movement, state)) return 0;
  const { turns, torqueFull, torqueEmpty } = movement.spring;
  const full = toNumber(remainingTurns(movement, state)) / turns;
  return torqueEmpty * (1 - full) + torqueFull * full;
}

/** ゼンマイを巻く。満巻きを超えるぶんは巻かない。実際に巻けた量も返す。 */
export function windMainspring(movement: Movement, state: State, turns: Ratio): { state: State; wound: Ratio } {
  if (compare(turns, ZERO) <= 0) throw new RangeError('巻き数は、0 より大きくしてください');
  const room = subtract(ratio(movement.spring.turns), remainingTurns(movement, state));
  const wound = compare(turns, room) < 0 ? ratio(turns.num, turns.den) : room; // 渡された値は、写して使う
  if (compare(wound, ZERO) === 0) return { state, wound };
  return { state: Object.freeze({ ...state, wound: add(state.wound, wound) }), wound };
}
