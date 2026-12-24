import type { Movement } from './movement/compile';
import { compare, type Ratio, ZERO } from './ratio';
import { initialState, nextBeat, type State, type StopReason, stopReason, windMainspring } from './state';

/** その記録ができた理由。wind の turns は、実際に巻けた量。 */
export type Cause =
  | { readonly type: 'initial' }
  | { readonly type: 'beat' }
  | { readonly type: 'wind'; readonly turns: Ratio };

/** 履歴の 1 件。中の値まで凍結してあるので、外へそのまま渡せる。 */
export interface HistoryRecord {
  /** 初期状態を 0 とする通し番号。ビート数とは別（AD-08） */
  readonly position: number;
  readonly cause: Cause;
  readonly state: State;
}

/** 履歴と、いまの位置（docs/architecture.md 3.5）。 */
export interface Session {
  readonly movement: Movement;
  /** いまの位置の記録 */
  readonly current: HistoryRecord;
  /** 残っている記録の範囲 */
  readonly oldest: number;
  readonly latest: number;
  /** 残っている記録を読む。位置は動かさない。範囲の外なら例外 */
  record(position: number): HistoryRecord;
  /** 次の記録へ移る。最新位置では 1 ビート計算する。止まっていれば何もせず、理由を返す */
  step(): StopReason | null;
  /** 1 つ前の記録へ移る。いちばん古い記録では何もせず、false を返す */
  stepBack(): boolean;
  /** 残っている記録へ移る。範囲の外なら例外 */
  seek(position: number): void;
  /** ゼンマイを巻く。過去位置なら、後の記録を捨てる。実際に巻けた量を返す（満巻きなら 0 で、何も変えない） */
  wind(turns: Ratio): Ratio;
  /** 初期状態だけの履歴に戻す */
  reset(): void;
}

export const DEFAULT_HISTORY_LIMIT = 100_000;

const INITIAL: Cause = Object.freeze({ type: 'initial' });
const BEAT: Cause = Object.freeze({ type: 'beat' });

export function createSession(movement: Movement, options: { readonly limit?: number } = {}): Session {
  const limit = options.limit ?? DEFAULT_HISTORY_LIMIT;
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('履歴の上限は、1 以上の整数にしてください');

  const start = (): HistoryRecord => Object.freeze({ position: 0, cause: INITIAL, state: initialState(movement) });
  // slots の head 番目からが、残っている記録。古い記録を 1 件捨てるたびに配列を詰めると遅いので、まとめて詰める
  let slots: (HistoryRecord | undefined)[] = [start()];
  let head = 0;
  let oldest = 0;
  let position = 0;

  const latest = (): number => oldest + slots.length - head - 1;
  const record = (at: number): HistoryRecord => {
    const found = Number.isSafeInteger(at) && at >= oldest ? slots[head + at - oldest] : undefined;
    if (found === undefined) throw new RangeError(`記録 ${at} は残っていません（${oldest}〜${latest()}）`);
    return found;
  };
  const append = (cause: Cause, state: State): void => {
    slots.length = head + position - oldest + 1; // 過去位置なら、後の記録を捨てる
    position += 1;
    slots.push(Object.freeze({ position, cause, state }));
    if (slots.length - head <= limit) return;
    slots[head] = undefined;
    head += 1;
    oldest += 1;
    if (head >= limit) {
      slots = slots.slice(head);
      head = 0;
    }
  };

  return {
    movement,
    get current() {
      return record(position);
    },
    get oldest() {
      return oldest;
    },
    get latest() {
      return latest();
    },
    record,
    step() {
      if (position < latest()) {
        position += 1;
        return null;
      }
      const { state } = record(position);
      const next = nextBeat(movement, state);
      if (next === null) return stopReason(movement, state);
      append(BEAT, next);
      return null;
    },
    stepBack() {
      if (position === oldest) return false;
      position -= 1;
      return true;
    },
    seek(at) {
      position = record(at).position;
    },
    wind(turns) {
      const { state, wound } = windMainspring(movement, record(position).state, turns);
      if (compare(wound, ZERO) > 0) append(Object.freeze({ type: 'wind', turns: wound }), state);
      return wound;
    },
    reset() {
      slots = [start()];
      head = 0;
      oldest = 0;
      position = 0;
    },
  };
}
