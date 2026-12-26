import { type Diagnostic, handBody, type HandKind, type MeshLink, SAME_CENTER } from '../../engine';
import { buildOf, moduleEdits } from './build';
import { type Examined, examine } from './examine';
import { type JsonEdit, rewritten } from './json-text';

// 「中心にそろえる」（BLD-10、docs/architecture.md 5.22）。中間の軸を 1 つはさんだ 2 組の噛み合いで着く針の軸を、分針の軸と同じ中心に置く。
// 2 組目の向きを 1 組目の逆にし、軸の間の長さが同じになるように、2 組目のモジュールを変える。

export interface Centering {
  readonly hand: HandKind;
  /** そろえた後の、機構 JSON の文字 */
  readonly text: string;
  /** 変える値。モジュールは、噛み合う歯車すべてで変える（gears は、その番号） */
  readonly module: { readonly from: number; readonly to: number; readonly gears: readonly number[] };
  /** 2 組目の噛み合い（`connections` の番号）の向き */
  readonly angle: { readonly from: number; readonly to: number; readonly link: number };
}

/** 試す案の数の上限。1 つずつ検査するので、とても多くの噛み合いがある機構でも固まらないようにする */
const TRIES = 12;
const inTurn = (degrees: number): number => ((degrees % 360) + 360) % 360;
/** 引き算で出た、小数の下のほうのごみを落とす */
const tidy = (degrees: number): number => Number(inTurn(degrees).toFixed(9)) % 360;
const away = ({ made }: Examined, hand: HandKind): number => {
  const position = made?.movement.bodies[handBody(made.movement, hand)]?.position;
  return position == null ? Infinity : Math.hypot(position.x, position.y);
};
/** 同じ知らせかを見る文字。値（ずれの長さなど）が変わっただけのものは、同じとみなす */
const keyOf = (found: Diagnostic): string => JSON.stringify([found.code, 'hand' in found ? found.hand : null, 'why' in found ? found.why : null, found.where[0]]);

/** 針の軸を、中心にそろえられる案。無ければ null。作りかけには触れず、写しの上で検査する */
export function centeringOf(examined: Examined, hand: Exclude<HandKind, 'minute'>): Centering | null {
  const { text, read, made, found } = examined;
  if (made === null || read === null || !(away(examined, hand) > SAME_CENTER)) return null;
  const { definition, movement } = made;
  const build = buildOf(read.value);
  const [minute, target] = [handBody(movement, 'minute'), handBody(movement, hand)];
  /** from の軸から見た、噛み合いの向きと、相手の軸。from の軸に無い噛み合いなら null */
  const seen = ({ gears, bodies: [one, two], angle }: MeshLink, from: number) =>
    one === from ? { to: two, angle, teeth: gears[0].teeth + gears[1].teeth } : two === from ? { to: one, angle: inTurn(angle + 180), teeth: gears[0].teeth + gears[1].teeth } : null;
  const before = new Set(found.map(keyOf));
  let tries = 0;
  for (const first of movement.meshes) {
    const near = seen(first, minute);
    if (near === null || near.to === target) continue;
    for (const second of movement.meshes) {
      const far = second === first ? null : seen(second, near.to);
      if (far === null || far.to !== target) continue;
      const gear = definition.parts.findIndex(({ id }) => id === second.gears[0].id);
      const link = definition.connections.findIndex((each) => each.type === 'mesh' && second.gears.every(({ id }) => each.parts.includes(id)));
      const module = (first.gears[0].module * near.teeth) / far.teeth;
      const to = tidy(second.bodies[0] === near.to ? near.angle + 180 : near.angle);
      const modules = moduleEdits(build, read.root, gear, String(module));
      if (modules === null) continue;
      if ((tries += 1) > TRIES) return null;
      const edits: readonly JsonEdit[] = [...modules, { path: ['connections', link, 'angle'], written: String(to) }];
      const moved = rewritten(text, read.root, edits);
      // 1 組目と同じ歯車を使っていれば、1 組目の長さも変わって、この式ではそろわない。実際に変えて検査すれば、分かる
      const after = moved === null ? null : examine(moved);
      if (moved === null || after === null || after.made === null || away(after, hand) > SAME_CENTER || after.found.some((each) => !before.has(keyOf(each)))) continue;
      return { hand, text: moved, module: { from: second.gears[0].module, to: module, gears: modules.map(({ path }) => Number(path[1])) }, angle: { from: second.angle, to, link } };
    }
  }
  return null;
}
