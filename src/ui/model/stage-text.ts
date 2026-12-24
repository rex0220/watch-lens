import type { BeatEnergy } from '../../engine';
import { fixed, withUnit } from './format';
import type { Player } from './player';
import type { Text } from './text';

/** いまの段階の短い説明。値は、いまのビートの計算の結果を使う。energy は、止まっていれば null。 */
export function describeStage(player: Player, energy: BeatEnergy | null, t: Text['stage']): string {
  const { beat, stopped, record, seconds, pose } = player;
  if (stopped !== null) return t.stopped[stopped];
  if (beat === null || energy === null) return '';
  if (seconds === 0 && record.cause.type === 'wind') return t.wound;
  // テンプの角度が正の側から始まるビートでは、入りヅメが外れる（4.3）
  const [entry = '', exit = ''] = t.pallets;
  const [holding, catching] = beat.start.swing > 0 ? [entry, exit] : [exit, entry];
  const degrees = (swing: number): string => fixed((Math.abs(swing) * 180) / Math.PI, 1);
  switch (pose.phase) {
    case 'rest':
      return t.rest(holding, degrees(beat.start.swing));
    case 'unlock':
      return t.unlock(holding, withUnit(energy.unlock, 'J'));
    case 'impulse':
      return t.impulse(holding, withUnit(energy.impulse, 'J'));
    case 'drop':
      return t.drop(holding, catching);
    case 'hold':
      return t.hold(catching, degrees(beat.next.swing));
  }
}
