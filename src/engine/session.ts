import { beatFrom, type StopReason } from './beat';
import { changeFault, type FaultChange, frozenChange } from './faults';
import { type ButtonCause, pressButton } from './stopwatch';
import type { Movement } from './movement/compile';
import { clockTime, frozenState, initialState, setHands, type State, windMainspring } from './state';

/**
 * その記録ができた理由。wind の teeth は、実際に巻けた歯の数。hands の clock は、合わせた時刻（0 時からの秒数）。
 * stop は、前の記録から place までの、途中で終わるビート（5.16）。fault の change は、変えたこと（LAB-09）。
 */
export type Cause =
  | { readonly type: 'initial' }
  | { readonly type: 'beat' }
  | { readonly type: 'wind'; readonly teeth: number }
  | { readonly type: 'hands'; readonly clock: number }
  | { readonly type: 'fault'; readonly change: FaultChange }
  | ButtonCause;

/** 履歴の 1 件。中の値まで凍結してあるので、外へそのまま渡せる。 */
export interface HistoryRecord {
  /** 始まりの状態を 0 とする通し番号。ビート数とは別（AD-08） */
  readonly position: number;
  readonly cause: Cause;
  readonly state: State;
  /** この記録か、それより前で、最後に故障の無かった記録の位置。始まりから故障があれば null。もう残っていないこともある（5.17） */
  readonly clean: number | null;
}

/**
 * 故障を変えたときの、履歴の変わり方（LAB-09）。added: 1 件足した、replaced: 同じつまみの記録を差し替えた、
 * removed: 元の値に戻ったので、その記録を除いた、unchanged: 何も変わらない。
 */
export type FaultResult = 'added' | 'replaced' | 'removed' | 'unchanged';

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
  /** ゼンマイを、角穴車の歯の数で巻く。過去位置なら、後の記録を捨てる。実際に巻けた数を返す（満巻きなら 0 で、何も変えない） */
  wind(teeth: number): number;
  /**
   * 針だけを、初めの時刻から milliseconds だけ進んだところに合わせる。過去位置なら、後の記録を捨てる。
   * clock は、合わせた時刻（0 時からの秒数）。ビートの途中で合わせたときに渡す。省くと、いまのビートの初めの時刻
   */
  setHands(milliseconds: number, clock?: number): void;
  /** ストップウォッチのボタンを押す。seconds は、いまの記録から始まるビートの中の時刻。過去位置なら、後の記録を捨てる（SWT-05） */
  press(seconds: number): void;
  /**
   * 故障を変える。過去位置なら、後の記録を捨てる。
   * merge なら、同じつまみを続けて動かした記録を 1 件にまとめる。その記録の後に、ビートの中で時計を動かしていれば、false を渡す
   */
  setFault(change: FaultChange, merge: boolean): FaultResult;
  /** 始まりの状態だけの履歴に戻す */
  reset(): void;
}

export const DEFAULT_HISTORY_LIMIT = 100_000;

const INITIAL: Cause = Object.freeze({ type: 'initial' });
const BEAT: Cause = Object.freeze({ type: 'beat' });

export interface SessionOptions {
  /** 残す記録の数 */
  readonly limit?: number | undefined;
  /** 始まりの状態。省くと、満巻きで動き始める前。外から来た値は、先に restoreState で検査する */
  readonly start?: State | undefined;
}

export function createSession(movement: Movement, options: SessionOptions = {}): Session {
  const limit = options.limit ?? DEFAULT_HISTORY_LIMIT;
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('履歴の上限は、1 以上の整数にしてください');

  /** clean は、1 つ前の記録の clean */
  const recordOf = (at: number, cause: Cause, state: State, clean: number | null): HistoryRecord =>
    Object.freeze({ position: at, cause, state, clean: state.faults === undefined ? at : clean });
  const first = recordOf(0, INITIAL, frozenState(options.start ?? initialState(movement)), null);
  // slots の head 番目からが、残っている記録。古い記録を 1 件捨てるたびに配列を詰めると遅いので、まとめて詰める
  let slots: (HistoryRecord | undefined)[] = [first];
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
    const { clean } = record(position);
    slots.length = head + position - oldest + 1; // 過去位置なら、後の記録を捨てる
    position += 1;
    slots.push(recordOf(position, cause, state, clean));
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
      const beat = beatFrom(movement, record(position).state);
      if (typeof beat === 'string') return beat;
      append(BEAT, beat.next);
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
    wind(amount) {
      const { state, teeth } = windMainspring(movement, record(position).state, amount);
      if (teeth > 0) append(Object.freeze({ type: 'wind', teeth }), state);
      return teeth;
    },
    setHands(milliseconds, clock) {
      const state = setHands(record(position).state, milliseconds);
      append(Object.freeze({ type: 'hands', clock: clock ?? clockTime(movement, state) }), state);
    },
    press(seconds) {
      const { state, cause } = pressButton(movement, record(position).state, seconds);
      append(cause, state);
    },
    setFault(given, merge) {
      const change = frozenChange(given);
      const { cause, state } = record(position);
      const changed = changeFault(movement, state, change);
      if (changed === state) return 'unchanged';
      const made: Cause = Object.freeze({ type: 'fault', change });
      const before = position === latest() && position > oldest ? record(position - 1) : null;
      const same = cause.type === 'fault' && cause.change.type === 'knob' && change.type === 'knob' && cause.change.knob === change.knob;
      if (!merge || !same || before === null) {
        append(made, changed);
        return 'added';
      }
      if ((before.state.faults?.[change.knob] ?? 0) === change.level) {
        slots.pop();
        position -= 1;
        return 'removed';
      }
      // 記録は書き換えずに、差し替える。前に渡した記録は、変わらない
      slots[head + position - oldest] = recordOf(position, made, changed, before.clean);
      return 'replaced';
    },
    reset() {
      slots = [first];
      head = 0;
      oldest = 0;
      position = 0;
    },
  };
}
