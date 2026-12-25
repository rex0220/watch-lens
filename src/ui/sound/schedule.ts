import type { Beat, Phase } from '../../engine';

// チクタクの音を鳴らす時刻（docs/architecture.md 5.8、AD-20）。DOM も時計も使わない。時刻は、渡された音の時計の秒。

/** 1 回の「チク」の 3 つの音: 解放の始まり、衝撃の始まり、落下の終わり */
export const STRIKES = ['unlock', 'impulse', 'hold'] as const satisfies readonly Phase[];
export type StrikeKind = (typeof STRIKES)[number];

export interface Strike {
  /** 何ビート目か */
  readonly beat: number;
  readonly kind: StrikeKind;
  /** 鳴らし始める時刻。遅れのぶん早くしてあり、図と同じときに聞こえる */
  readonly at: number;
}

export interface Moment {
  /** いまのビートから先に続くビートと、その中の終わりの時刻（`player.coming()`）。止まるところで終わる */
  readonly coming: Iterable<{ readonly beat: Beat; readonly until: number }>;
  /** いまのビートの初めからの秒数 */
  readonly seconds: number;
  readonly speed: number;
  /** 音の時計の、いまの時刻 */
  readonly now: number;
  /** 鳴らし始めてから、スピーカーに届くまでの遅れ（秒）。無線のイヤホンでは 0.2 秒を超えることがある */
  readonly delay: number;
}

export interface Schedule {
  /** 少し先までの、まだ予約していない音を返す。描画のたびに呼ぶ */
  next(moment: Moment): readonly Strike[];
  /** 予約を捨てた後に呼ぶ。次は、いまの位置から予約し直す */
  reset(): void;
}

/** 何秒先まで予約しておくか。描画が少し遅れても、音の間隔が乱れない */
const HORIZON = 0.2;
/** 予約したビートの続きからのずれが、これより大きければ、いまの位置に合わせ直す（秒）。どの見本の 1 ビートよりも短い */
const JUMP = 0.04;
/** 描画の時刻のゆれを、続きの時刻へ少しずつ直す割合 */
const CORRECTION = 0.1;

export function createSchedule(): Schedule {
  /** 予約の済んだ、最後のビート */
  let booked: number | null = null;
  /** 次に予約するビートの初めの時刻 */
  let upcoming = 0;
  return {
    reset() {
      booked = null;
    },
    next({ coming, seconds, speed, now, delay }) {
      const strikes: Strike[] = [];
      let offset = -seconds / speed - delay; // そのビートの初めの音を、鳴らし始めるまでの秒数
      for (const { beat, until } of coming) {
        const { beat: count, stopwatch } = beat.start;
        const skipped = stopwatch?.from?.stage ?? -1; // 途中から始まるビートでは、この段階までの初めの音は、もう過ぎている
        if (booked === null || count > booked) {
          // 描画の時刻は数ミリ秒ゆれる。前のビートからの続きを基準にし、ずれは少しずつ直す
          const expected = now + offset;
          const follows = booked !== null && Math.abs(expected - upcoming) <= JUMP;
          const from = follows ? upcoming + (expected - upcoming) * CORRECTION : expected;
          for (const [stage, { phase, from: inside }] of beat.segments.entries()) {
            const kind = STRIKES.find((each) => each === phase);
            const when = from + inside / speed;
            // 過ぎた音と、記録にある「ストップ」より後の音は、鳴らさない
            if (kind !== undefined && when >= now && stage > skipped && inside < until) strikes.push({ beat: count, kind, at: when });
          }
          upcoming = from + until / speed;
          booked = count;
        }
        offset += until / speed;
        if (offset >= HORIZON) break;
      }
      return strikes;
    },
  };
}
