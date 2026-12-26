import { type HistoryRecord, isUnwound, type Movement, restingPose } from '../../engine';
import { type Happening, happeningOf, handsSet, pulsedMany, type Scene, sceneOf, skipped } from '../../explain';
import { controlShape, touchesOf, turnOf } from './control';
import type { Player } from './player';
import { lostAt } from './pulses';

export interface Story {
  readonly scene: Scene;
  /** いまの状態になったわけ。動かしている間は、次々に変わって読めないので null */
  readonly happening: Happening | null;
}

/** 「0 に戻す」で、2 本の針が回った角度と向き。ハンマーの面がハートに触れるところから決まる（5.16）。 */
function zeroed(movement: Movement, previous: HistoryRecord): Happening | null {
  if (movement.kind === 'quartz') return null;
  const shape = controlShape(movement);
  if (shape === null) return null;
  const [second = 0, minute = 0] = touchesOf(shape, restingPose(movement, previous.state).bodies).map(turnOf);
  return { kind: 'zero', turns: [second, minute] };
}

/** 解説に出すことを、再生の状態から選ぶ（UI-04・5.7）。 */
export function storyOf(player: Player): Story {
  const story = tell(player);
  // 針の遅れは、いまの位置での値にする。計測とパルスの記録に出すものと、いつも同じになる
  return player.kind === 'quartz' && story.happening?.kind === 'trial' ? { ...story, happening: { ...story.happening, lost: lostAt(player) } } : story;
}

function tell(player: Player): Story {
  const { movement, record, previous, beat, stopped, stage, seconds, motion, skippedThrough, syncedAt, opened, started, meddled, action, reference } = player;
  // 止まっていれば stopped、動けるなら beat が、必ずある
  const next = action === 'stop' ? null : action === 'start' && movement.kind === 'mechanical' && isUnwound(movement, record.state) ? 'empty' : action;
  const scene = sceneOf(movement, beat ?? stopped ?? 'out-of-model', stage, next, seconds);
  // 「スタート」は同時に動き出すので、次に操作するか止まるまで出しておく
  if (started !== null) return { scene, happening: happeningOf(movement, started, null, opened) };
  // 動いている間に故障を変えたら、次に操作するか止まるまで、何を変えたかを出しておく。針を合わせたことより新しい
  if (meddled !== null) return { scene, happening: happeningOf(movement, meddled.record, meddled.previous, opened, meddled.healthy, record.state) };
  // 実時間で動いている間は、針だけを合わせたことを出しておく
  if (syncedAt !== null) return { scene, happening: handsSet(movement, syncedAt) };
  if (motion !== 'idle' && motion !== 'step') return { scene, happening: null };
  if (skippedThrough !== null) return { scene, happening: movement.kind === 'quartz' ? pulsedMany(movement, skippedThrough, record.state) : skipped(movement, skippedThrough[0] ?? record.state, record.state) };
  // 「1 ビート終えた」は、終えたところでだけ書く。次のビートを進み始めたら、段階の説明に譲る
  if (record.cause.type === 'beat' && (seconds > 0 || motion === 'step')) return { scene, happening: null };
  if (record.cause.type === 'zero') return { scene, happening: previous === null ? null : zeroed(movement, previous) };
  return { scene, happening: happeningOf(movement, record, previous, opened, reference) };
}
