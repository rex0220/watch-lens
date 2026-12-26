import { degrees } from './angle';
import { type Beat, beatFrom, type StopReason } from './beat';
import { inspect } from './inspect';
import type { MechanicalMovement } from './movement/compile';
import { frozenState, initialState, type State } from './state';
import { beatsLeft } from './train';

// 満巻きから動かしたときの見通し（BLD-06・BLD-11、docs/architecture.md 5.22 の「途中で止まるか」）。
// ほどけ切るまで動かすと数秒かかるので、ゼンマイの位置だけを飛び飛びに進めて、振り角の落ち着いた姿を調べる。

export interface Forecast {
  /** 振り角（度）と日差（秒/日）。after ビート動かした値。動き出さないか、そこまでに止まったら null */
  readonly amplitude: number | null;
  readonly dailyRate: number | null;
  readonly after: number;
  /** 振り角が落ち着くまで動かしたか。違えば、まだ変わっている */
  readonly settled: boolean;
  /** 止まるときのビートの数と、わけと、最後の振り角（度）。ほどけ切るまで動けば、わけは mainspring-empty。確かめていなければ null */
  readonly end: { readonly beat: number; readonly reason: StopReason; readonly amplitude: number } | null;
}

/** 落ち着くまでのビートの数の、Q との比。押す力の無い振り角は 2Q/π ビートで 1/e になるので、1/500 ほどまで縮む */
const SETTLING = 4;
/** 落ち着くまでに、これより長く掛かるテンプは、途中で止まるかを調べない（P62） */
const LONGEST = 5000;
/** 残りを分ける段の数と、これより短ければ本当に動かすビートの数 */
const STAGES = 32;
const SHORT = 4000;
/** 一度に続けて動かすビートの数 */
const CHUNK = 500;

const endAt = ({ beat, swing }: State, reason: StopReason): Forecast['end'] => ({ beat, reason, amplitude: degrees(Math.abs(swing)) });

/**
 * 見通しを、短い区切りで計算する。画面が固まらないように、CHUNK ビート（数ミリ秒）ごとに、呼んだ側へ戻る。
 * 途中で止まるかは、残りを段に分け、ゼンマイの位置だけを段の初めへ進めて、落ち着くまで動かして見る。止まった段があれば、そこをまた分ける。
 */
export function* forecast(movement: MechanicalMovement): Generator<undefined, Forecast> {
  /** count ビートまで動かす。止まれば、そのビートとわけ */
  function* run(from: State, count: number): Generator<undefined, { readonly state: State; readonly reason: StopReason | null }> {
    let state = from;
    for (let done = 1; done <= count; done += 1) {
      const beat: Beat | StopReason = beatFrom(movement, state);
      if (typeof beat === 'string') return { state, reason: beat };
      state = beat.next;
      if (done % CHUNK === 0) yield;
    }
    return { state, reason: null };
  }
  const start = initialState(movement);
  const total = beatsLeft(movement, start);
  // 満巻きでも 1 ビートに足りなければ、動かした値は無い
  if (total === 0) return { amplitude: null, dailyRate: null, after: 0, settled: false, end: endAt(start, 'mainspring-empty') };
  const settling = Math.ceil(SETTLING * movement.escapement.balance.quality);
  const after = Math.min(settling, LONGEST, total);
  const first = yield* run(start, after);
  if (first.reason !== null) return { amplitude: null, dailyRate: null, after: first.state.beat, settled: false, end: endAt(first.state, first.reason) };
  const { amplitude, dailyRate } = inspect(movement, first.state);
  const found = { amplitude, dailyRate, after, settled: after === settling };
  // 落ち着くより前でも、ほどけ切るまで動かし終えていれば、終わり方は分かっている
  if (settling > LONGEST && after < total) return { ...found, end: null };

  /** good までは動く。over ビートまでに、ほどけ切るか、止まる */
  let [good, over] = [first.state, total];
  const enough = Math.max(2 * settling, SHORT);
  narrowing: while (over - good.beat > enough) {
    const [from, span] = [good.beat, over - good.beat];
    for (let stage = 1; stage <= STAGES; stage += 1) {
      // テンプの振れる向きが変わらないように、偶数だけ進める。最後の段は、ほどけ切る手前で落ち着くところから始める
      const at = from + 2 * Math.floor((span * stage) / STAGES / 2) - (stage === STAGES ? 2 * Math.ceil(settling / 2) + 2 : 0);
      if (at <= good.beat) continue;
      const { state, reason } = yield* run(frozenState({ ...good, beat: at }), settling);
      if (reason !== null) {
        over = Math.min(over, state.beat);
        continue narrowing;
      }
      good = state;
    }
    break;
  }
  // 数えられるビート数（2⁵³）を超えて動く機構では、終わりまで来ても止まらない
  const { state, reason } = yield* run(good, total - good.beat + 1);
  return { ...found, end: reason === null ? null : endAt(state, reason) };
}

/** 区切りで待たずに、終わりまで計算する */
export function finished<T>(work: Generator<undefined, T>): T {
  for (;;) {
    const { done, value } = work.next();
    if (done === true) return value;
  }
}
