import { quartzBeat, quartzOf } from '../../engine';
import type { PulseMark } from '../../text';
import type { QuartzPlayer } from './player';

// パルスの記録（QTZ-14、docs/architecture.md 5.21）。履歴の記録だけから求め、いまの位置より先は使わない。

/** 出すビートの数 */
export const RECORDED = 60;
/** 1 段に並べる数 */
export const PER_ROW = 30;

export interface PulseRecord {
  /** 古い順。RECORDED 個まで */
  readonly marks: readonly PulseMark[];
  /** そのうち、太いパルスを送り直したビートの数。それでも回らなかったものも数える */
  readonly resent: number;
  /** 針の遅れの元になる、空振りの数。lostAt の値 */
  readonly lost: number;
}

/** いまのビートの結果が決まる「待つ」に入ったか。空振りも押し直しも、ここから数える */
const isDecided = ({ beat, stage }: QuartzPlayer): boolean => beat.segments[stage]?.phase === 'rest';

/** いまの位置での、最後に針を合わせてからの空振りの数。針の遅れは、これに分針の速さを掛けた秒数（lostTexts）。遅れを出す所は、どこもこれを使う */
export const lostAt = (player: QuartzPlayer): number => quartzOf(isDecided(player) ? player.beat.next : player.beat.start).lost;

/** いまの位置までの記録。いまのビートは、結果の決まる「待つ」に入ったら加える。 */
export function pulseRecord(player: QuartzPlayer): PulseRecord {
  const { movement, beat } = player;
  const records = player.recentBeats(RECORDED).map(({ state }) => state);
  // 操作だけの記録では、ビートは進まない。「実時間」でパルスの後に数え直したときは、そのビートも終わっている
  const beats = records.flatMap((state, index) => ((records[index + 1]?.beat ?? state.beat) > state.beat ? [quartzBeat(movement, state)] : []));
  const pulses = [...beats, ...(isDecided(player) ? [beat] : [])].slice(-RECORDED).map(({ pulse }) => pulse);
  return {
    marks: pulses.map(({ step, resent }) => (step === 0 ? 'missed' : resent ? 'resent' : 'turned')),
    resent: pulses.filter(({ resent }) => resent).length,
    lost: lostAt(player),
  };
}

/** 印を置く場所。いちばん新しいものが、下の段の右の端。step は印の間隔 */
export const placeOfMark = (index: number, count: number, step: number, height: number): readonly [x: number, y: number] => {
  const slot = index + RECORDED - count;
  return [((slot % PER_ROW) + 0.5) * step, (Math.floor(slot / PER_ROW) + 0.5) * height];
};
