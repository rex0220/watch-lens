import { quartzBeat, quartzOf } from '../../engine';
import type { PulseMark } from '../../text';
import type { QuartzPlayer } from './player';

// パルスの記録（QTZ-14、docs/architecture.md 5.21）。履歴の記録だけから求め、いまの位置より先は使わない。

/** 出すビートの数 */
export const RECORDED = 60;
/** 1 段に並べる数 */
export const PER_ROW = 30;
/** 記録を拾う長さ（秒）。「実時間」で数え直したビートは 1 秒に足りないので、印の数は、後でそろえる */
const SPAN = RECORDED + 2;

export interface PulseRecord {
  /** 古い順。RECORDED 個まで */
  readonly marks: readonly PulseMark[];
  /** そのうち、太いパルスを送り直したビートの数。それでも回らなかったものも数える */
  readonly resent: number;
  /** 最後に針を合わせてから、空振りで進めなかった秒数 */
  readonly lost: number;
}

/** いまの位置までの記録。いまのビートは、結果の決まる「待つ」に入ったら加える。 */
export function pulseRecord(player: QuartzPlayer): PulseRecord {
  const { movement, beat, stage } = player;
  const records = player.recent(SPAN).map(({ state }) => state);
  // 操作だけの記録では、ビートは進まない。「実時間」でパルスの後に数え直したときは、そのビートも終わっている
  const beats = records.flatMap((state, index) => ((records[index + 1]?.beat ?? state.beat) > state.beat ? [quartzBeat(movement, state)] : []));
  const decided = beat.segments[stage]?.phase === 'rest';
  const pulses = [...beats, ...(decided ? [beat] : [])].slice(-RECORDED).map(({ pulse }) => pulse);
  return {
    marks: pulses.map(({ step, resent }) => (step === 0 ? 'missed' : resent ? 'resent' : 'turned')),
    resent: pulses.filter(({ resent }) => resent).length,
    lost: quartzOf(decided ? beat.next : beat.start).lost,
  };
}

/** 印を置く場所。いちばん新しいものが、下の段の右の端。step は印の間隔 */
export const placeOfMark = (index: number, count: number, step: number, height: number): readonly [x: number, y: number] => {
  const slot = index + RECORDED - count;
  return [((slot % PER_ROW) + 0.5) * step, (Math.floor(slot / PER_ROW) + 0.5) * height];
};
