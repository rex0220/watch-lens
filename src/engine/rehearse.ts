import { solveBeat } from './beat';
import type { Movement } from './movement/compile';
import type { State } from './state';

/** 設定を変えた後どうなるかを見るために、先に計算するビートの数。引っかかりが終わり、向きがそろうまでには、4 ビートも掛からない（5.21） */
export const AHEAD = 8;

/**
 * 状態から先を計算してみる（docs/architecture.md 5.22）。計算できない機構か設定なら、Uncomputable を投げる。
 * 時計を変える前に呼び、投げたら、何も変えない。待っている設定があれば、それが効き始めてから AHEAD ビートまで見る。
 */
export function rehearse(movement: Movement, state: State): void {
  let at = state;
  for (let left = AHEAD + (state.quartz?.next === undefined ? 0 : 1); left > 0; left -= 1) {
    const beat = solveBeat(movement, at);
    if (typeof beat === 'string') return;
    at = beat.next;
  }
}
