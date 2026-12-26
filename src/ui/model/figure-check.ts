import { type Diagnostic, handBody, type Movement, type MovementDefinition, type Path, SAME_CENTER } from '../../engine';
import { dialOf } from './dial';
import { toothPhases } from './geometry';
import { stackOf } from './stack';

// 図に頼る検査（docs/architecture.md 5.22）。文字盤の大きさ、歯の位置、部品の高さは、図の側で決めているので、エンジンの検査（review.ts）と分ける。

/** 小さな文字盤の半径が、文字盤の半径のこの割合に届かなければ、読めない */
const READABLE = 0.1;
/** 歯と谷の位置のずれ（歯 1 枚を 1 とした長さ）を、ここまで許す。軸の向きは、丸めた度で書いてある */
const ALIGNED = 0.01;

/** 図に出すと、読めないか、重なって見える所。どれも注意で、動かせないものは無い */
export function reviewFigure(definition: MovementDefinition, movement: Movement): readonly Diagnostic[] {
  const found: Diagnostic[] = [];
  const { parts, connections } = definition;
  const partPath = (id: string): Path => ['parts', parts.findIndex((part) => part.id === id)];
  const dial = dialOf(movement);
  const second = movement.bodies[handBody(movement, 'second')]?.position;
  const distance = Math.hypot(second?.x ?? 0, second?.y ?? 0);
  if (dial.small !== null && dial.small.radius < dial.radius * READABLE && distance > SAME_CENTER) {
    found.push({ severity: 'warning', code: 'off-center', hand: 'second', distance, where: [['parts', parts.findIndex((part) => part.type === 'hand' && part.kind === 'second')]] });
  }

  // 初めに着いた道から決めた歯の位置と高さが、輪を閉じる噛み合いでも合うか
  const phases = toothPhases(movement);
  const { wheels } = stackOf(movement);
  for (const { gears, angle } of movement.meshes) {
    const [one, two] = gears;
    const link = connections.findIndex((each) => each.type === 'mesh' && gears.every(({ id }) => each.parts.includes(id)));
    const where: Diagnostic['where'] = [['connections', link], partPath(one.id), partPath(two.id)];
    // 1 つ目の歯が、2 つ目の谷に入る向きとの差を、2 つ目の歯の枚数で表す
    const apart = ((phases.get(two.id) ?? 0) - (angle + 180)) * (two.teeth / 360) - (angle - (phases.get(one.id) ?? 0)) * (one.teeth / 360) + 0.5;
    const shift = Math.abs(apart - Math.round(apart));
    if (shift > ALIGNED) found.push({ severity: 'warning', code: 'uneven-mesh', why: 'teeth', shift, where });
    if (wheels.get(one.id) !== wheels.get(two.id)) found.push({ severity: 'warning', code: 'uneven-mesh', why: 'level', where });
  }
  return found;
}
