import { beatFrom, carryPlace, type Place, placeOf, type StopReason } from './beat';
import { changeFault, type FaultChange, frozenChange, KNOBS, type RemovablePart } from './faults';
import { type ButtonCause, pressButton } from './stopwatch';
import type { Movement } from './movement/compile';
import { changeTrial, isLate, preparePulse, restartCount, shownTrial } from './quartz';
import { rehearse } from './rehearse';
import { checkKind, clockTime, frozenState, initialState, quartzOf, setHands, type State, windMainspring } from './state';
import { DIALS, frozenTrialChange, type TrialChange } from './trial';

/** 失うもの。外した部品か、欠けた歯 */
export type Lost = RemovablePart | 'tooth';
/** 戻すもの。all は、すべての故障 */
export type Restored = Lost | 'all';

/** 故障を入れる直前の時計。place は、入れたときの、ビートの中の位置 */
export interface Before {
  readonly state: State;
  readonly place: Place;
}

/** 失ったものと、その直前の時計。 */
export interface Loss {
  readonly part: Lost;
  readonly before: Before;
}

/**
 * その記録ができた理由。wind の teeth は、実際に巻けた歯の数。hands の clock は、合わせた時刻（0 時からの秒数）。
 * hands の place は、クオーツだけが持つ。前の記録から place まで進んだところで、回路に数え直させたこと（5.21）。
 * stop は、前の記録から place までの、途中で終わるビート（5.16）。fault の change は、変えたこと（LAB-09）。
 * trial の change は、クオーツの実験の設定を変えたこと（QTZ-15）。late は、次のビートから効くか（AD-44）。変えた後の状態だけからは、分からないことがある。
 * restore は、前の時計に戻したこと（AD-34）。この記録だけは、時計の時間が前に戻る。place は、戻った先の、ビートの中の位置。
 */
export type Cause =
  | { readonly type: 'initial' }
  | { readonly type: 'beat' }
  | { readonly type: 'wind'; readonly teeth: number }
  | { readonly type: 'hands'; readonly clock: number; readonly place?: Place }
  | { readonly type: 'fault'; readonly change: FaultChange }
  | { readonly type: 'trial'; readonly change: TrialChange; readonly late: boolean }
  | { readonly type: 'restore'; readonly what: Restored; readonly place: Place }
  | ButtonCause;

/** 履歴の 1 件。中の値まで凍結してあるので、外へそのまま渡せる。 */
export interface HistoryRecord {
  /** 始まりの状態を 0 とする通し番号。ビート数とは別（AD-08） */
  readonly position: number;
  readonly cause: Cause;
  readonly state: State;
  /** いま続いている故障が入る直前の時計。故障が無いか、開いた URL に書かれていなければ null（5.19） */
  readonly clean: Before | null;
  /** いま失っているものと、その直前の時計。失った順。戻る先の分からないものは入らない（5.19） */
  readonly losses: readonly Loss[];
}

/**
 * 故障か実験の設定を変えたときの、履歴の変わり方（LAB-09・QTZ-15）。added: 1 件足した、replaced: 同じつまみの記録を差し替えた、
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
  /**
   * クオーツの針を、いまの時刻に合わせ、回路に数え直させる（QTZ-08）。seconds は、いまの記録から始まるビートの中の時刻で、その外なら例外。now は、0 時からのミリ秒。
   * 過去位置なら、後の記録を捨てる
   */
  restart(seconds: number, now: number): void;
  /** ストップウォッチのボタンを押す。seconds は、いまの記録から始まるビートの中の時刻。過去位置なら、後の記録を捨てる（SWT-05） */
  press(seconds: number): void;
  /**
   * 故障を変える。過去位置なら、後の記録を捨てる。
   * merge なら、同じつまみを続けて動かした記録を 1 件にまとめる。その記録の後に、ビートの中で時計を動かしていれば、false を渡す。
   * place は、いまのビートの中の位置。戻すときに、そこへ戻る。省くと、ビートの初め。
   * 変えた後の動きを計算できなければ、何も変えずに Uncomputable を投げる
   */
  setFault(change: FaultChange, merge: boolean, place?: Place): FaultResult;
  /**
   * クオーツの実験の設定を変える（QTZ-11・AD-44）。seconds は、いまの記録から始まるビートの中の時刻で、その外なら例外。
   * 過去位置なら、後の記録を捨てる。merge と、計算できないときは、setFault と同じ
   */
  setTrial(change: TrialChange, merge: boolean, seconds: number): FaultResult;
  /**
   * 失ったものを戻す。all なら、故障をすべて無くす。履歴は消さずに、直前の時計を、新しい 1 件として足す（AD-34）。
   * ほかの故障は、かけ直す。過去位置なら、後の記録を捨てる。戻る先が分からなければ何もせず、false を返す
   */
  restore(what: Restored): boolean;
  /** 始まりの状態だけの履歴に戻す */
  reset(): void;
}

export const DEFAULT_HISTORY_LIMIT = 100_000;

const INITIAL: Cause = Object.freeze({ type: 'initial' });
const BEAT: Cause = Object.freeze({ type: 'beat' });
const NO_LOSSES: readonly Loss[] = Object.freeze([]);

/** 前の時計を、写して中まで凍結する。渡した側が後で書き換えても、記録は変わらない。 */
const frozenBefore = (state: State, { stage, part }: Place): Before => Object.freeze({ state: frozenState(state), place: Object.freeze({ stage, part }) });

export interface SessionOptions {
  /** 残す記録の数 */
  readonly limit?: number | undefined;
  /** 始まりの状態。省くと、満巻きで動き始める前。外から来た値は、先に restoreState で検査する */
  readonly start?: State | undefined;
  /** 始まりの状態に故障があるとき、それを入れる直前の時計。分からなければ省く。外から来た値は、先に検査する */
  readonly clean?: Before | undefined;
}

export function createSession(movement: Movement, options: SessionOptions = {}): Session {
  const limit = options.limit ?? DEFAULT_HISTORY_LIMIT;
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('履歴の上限は、1 以上の整数にしてください');

  /** 前の時計の故障を変える。ビートの中の位置も移す */
  const changed = (before: Before, change: FaultChange): Before => {
    const state = changeFault(movement, before.state, change);
    return state === before.state ? before : frozenBefore(state, carryPlace(beatFrom(movement, before.state), before.place, beatFrom(movement, state)));
  };
  /** 時計 before から、parts を順に失う。tooth は、歯の欠けた噛み合い */
  const lose = (before: Before, parts: readonly Lost[], tooth: number): { readonly after: Before; readonly losses: readonly Loss[] } => {
    let after = before;
    const losses = parts.map((part) => {
      const loss: Loss = Object.freeze({ part, before: after });
      after = changed(after, part === 'tooth' ? { type: 'tooth', mesh: tooth } : { type: 'remove', part });
      return loss;
    });
    return { after, losses };
  };
  /** 戻る先（clean と losses）は、故障が無ければ空にする。計算できないビートの始まる状態は、記録にしない。履歴を変える前に呼ぶ */
  const recordOf = (at: number, cause: Cause, state: State, { clean, losses }: Pick<HistoryRecord, 'clean' | 'losses'>): HistoryRecord => {
    if (movement.kind === 'quartz') preparePulse(movement, state);
    return Object.freeze({ position: at, cause, state, ...(state.faults === undefined ? { clean: null, losses: NO_LOSSES } : { clean, losses }) });
  };
  const opened = (): HistoryRecord => {
    const state = frozenState(options.start ?? initialState(movement));
    checkKind(movement, state);
    if (options.clean !== undefined) checkKind(movement, options.clean.state);
    const { faults } = state;
    if (faults === undefined || options.clean === undefined) return recordOf(0, INITIAL, state, { clean: null, losses: NO_LOSSES });
    const clean = frozenBefore(options.clean.state, options.clean.place);
    // 失った順は分からないので、故障の前の時計で、歯・アンクル・コハゼの順に失ったことにする（5.19）
    const parts: readonly Lost[] = [...(faults.tooth === null ? [] : (['tooth'] as const)), ...(['fork', 'click'] as const).filter((part) => faults[part])];
    return recordOf(0, INITIAL, state, { clean, losses: Object.freeze(lose(clean, parts, faults.tooth?.mesh ?? 0).losses) });
  };
  const first = opened();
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
  /** back は、戻る先。省くと、いまの記録から引き継ぐ */
  const append = (cause: Cause, state: State, back: Pick<HistoryRecord, 'clean' | 'losses'> = record(position)): void => {
    const made = recordOf(position + 1, cause, state, back);
    slots.length = head + position - oldest + 1; // 過去位置なら、後の記録を捨てる
    position += 1;
    slots.push(made);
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
    restart(seconds, now) {
      if (movement.kind !== 'quartz') throw new Error('数え直す回路がありません');
      const { state } = record(position);
      const next = restartCount(movement, state, seconds, now);
      append(Object.freeze({ type: 'hands', clock: now / 1000, place: Object.freeze(placeOf(beatFrom(movement, state), seconds)) }), next);
    },
    press(seconds) {
      const { state, cause } = pressButton(movement, record(position).state, seconds);
      append(cause, state);
    },
    setFault(given, merge, place = { stage: 0, part: 0 }) {
      const change = frozenChange(given);
      const { cause, state, clean, losses } = record(position);
      const next = changeFault(movement, state, change);
      if (next === state) return 'unchanged';
      rehearse(movement, next);
      const made: Cause = Object.freeze({ type: 'fault', change });
      const before = position === latest() && position > oldest ? record(position - 1) : null;
      const same = cause.type === 'fault' && cause.change.type === 'knob' && change.type === 'knob' && cause.change.knob === change.knob;
      if (!merge || !same || before === null) {
        const here = frozenBefore(state, place);
        append(made, next, {
          clean: state.faults === undefined ? here : clean,
          losses: change.type === 'knob' ? losses : Object.freeze([...losses, Object.freeze({ part: change.type === 'tooth' ? 'tooth' : change.part, before: here })]),
        });
        return 'added';
      }
      if ((before.state.faults?.[change.knob] ?? 0) === change.level) {
        slots.pop();
        position -= 1;
        return 'removed';
      }
      // 記録は書き換えずに、差し替える。前に渡した記録は、変わらない
      slots[head + position - oldest] = recordOf(position, made, next, { clean: before.state.faults === undefined ? clean : before.clean, losses: before.losses });
      return 'replaced';
    },
    setTrial(given, merge, seconds) {
      if (movement.kind !== 'quartz') throw new Error('この機構には、クオーツの実験はできません');
      const change = frozenTrialChange(given);
      const { cause, state } = record(position);
      const madeFrom = (from: State): Cause => Object.freeze({ type: 'trial', change, late: isLate(quartzOf(from), seconds) });
      const before = position === latest() && position > oldest ? record(position - 1) : null;
      const dial = DIALS.find((key) => key === change.type);
      // 効くビートが違うものは、まとめない。残っていた記録を Step で通った後に、ほかの段階で動かすと、違うことがある。
      // 動かす前から求め直すと、待っていた設定が早く効いたり、決まった結果が変わったりする
      const same = before !== null && cause.type === 'trial' && cause.change.type === dial && cause.late === isLate(quartzOf(before.state), seconds);
      if (!merge || dial === undefined || !same) {
        const next = changeTrial(state, seconds, change);
        if (next === state) return 'unchanged';
        rehearse(movement, next);
        append(madeFrom(state), next);
        return 'added';
      }
      // 同じつまみを続けて動かした。動かす前の記録から、求め直す
      const next = changeTrial(before.state, seconds, change);
      if (next === before.state) {
        slots.pop();
        position -= 1;
        return 'removed';
      }
      if (shownTrial(quartzOf(next))[dial] === shownTrial(quartzOf(state))[dial]) return 'unchanged';
      rehearse(movement, next);
      slots[head + position - oldest] = recordOf(position, madeFrom(before.state), next, before);
      return 'replaced';
    },
    restore(what) {
      const { state, clean, losses } = record(position);
      const made = (place: Place): Cause => Object.freeze({ type: 'restore', what, place });
      if (what === 'all') {
        if (clean === null) return false;
        append(made(clean.place), clean.state);
        return true;
      }
      const index = losses.findIndex(({ part }) => part === what);
      const loss = losses[index];
      if (loss === undefined) return false;
      // 直前の時計に、いまのつまみをかけ、後から失ったものを、順に失い直す。先に失ったものは、直前の時計でも失っている
      const base = KNOBS.reduce((before, knob) => changed(before, { type: 'knob', knob, level: state.faults?.[knob] ?? 0 }), loss.before);
      const later = losses.slice(index + 1).map(({ part }) => part);
      const { after, losses: again } = lose(base, later, state.faults?.tooth?.mesh ?? 0);
      append(made(after.place), after.state, { clean, losses: Object.freeze([...losses.slice(0, index), ...again]) });
      return true;
    },
    reset() {
      slots = [first];
      head = 0;
      oldest = 0;
      position = 0;
    },
  };
}
