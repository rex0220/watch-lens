import { type Beat, beatFrom, type Movement, type Phase } from '../../engine';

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
  readonly movement: Movement;
  /** いまの記録のビート数と、そこから始まるビート */
  readonly count: number;
  readonly beat: Beat;
  /** ビートの初めからの秒数 */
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
    next({ movement, count, beat: current, seconds, speed, now, delay }) {
      const strikes: Strike[] = [];
      let offset = -seconds / speed - delay; // そのビートの初めの音を、鳴らし始めるまでの秒数
      let beat = current;
      for (let at = count; offset < HORIZON; at += 1) {
        if (booked === null || at > booked) {
          // 描画の時刻は数ミリ秒ゆれる。前のビートからの続きを基準にし、ずれは少しずつ直す
          const expected = now + offset;
          const follows = booked !== null && Math.abs(expected - upcoming) <= JUMP;
          const from = follows ? upcoming + (expected - upcoming) * CORRECTION : expected;
          for (const { phase, from: inside } of beat.segments) {
            const kind = STRIKES.find((each) => each === phase);
            const when = from + inside / speed;
            if (kind !== undefined && when >= now) strikes.push({ beat: at, kind, at: when }); // 過ぎた音は鳴らさない
          }
          upcoming = from + beat.seconds / speed;
          booked = at;
        }
        offset += beat.seconds / speed;
        const following = beatFrom(movement, beat.next);
        if (typeof following === 'string') break; // 止まる
        beat = following;
      }
      return strikes;
    },
  };
}
