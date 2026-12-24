import { type Happening, happeningOf, type Scene, sceneOf, skipped } from '../../explain';
import type { Player } from './player';

export interface Story {
  readonly scene: Scene;
  /** いまの状態になったわけ。動かしている間は、次々に変わって読めないので null */
  readonly happening: Happening | null;
}

/** 解説に出すことを、再生の状態から選ぶ（UI-04・5.7）。 */
export function storyOf(player: Player): Story {
  const { movement, record, previous, beat, stopped, stage, seconds, motion, skippedFrom, syncedAt, opened } = player;
  // 止まっていれば stopped、動けるなら beat が、必ずある
  const scene = sceneOf(movement, beat ?? stopped ?? 'out-of-model', stage);
  // 実時間で動いている間は、針だけを合わせたことを出しておく
  if (syncedAt !== null) return { scene, happening: { kind: 'hands', clock: syncedAt } };
  if (motion !== 'idle' && motion !== 'step') return { scene, happening: null };
  if (skippedFrom !== null) return { scene, happening: skipped(movement, skippedFrom, record.state) };
  // 「1 ビート終えた」は、終えたところでだけ書く。次のビートを進み始めたら、段階の説明に譲る
  if (record.cause.type === 'beat' && (seconds > 0 || motion === 'step')) return { scene, happening: null };
  return { scene, happening: happeningOf(movement, record, previous, opened) };
}
