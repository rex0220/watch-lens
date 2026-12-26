import type { Gear, Movement } from '../../engine';
import { digits } from '../../text/format';
import { bodyCenter, type Point, SCALE } from './geometry';
import { layerOfGear, type Layers } from './look';
import { bodyOf, gearsOf, type PartKey } from './parts';

// 選んだ部品の寸法（UI-08）。機構に書かれた値だけを出す。テンプとアンクルは、大きさがモデルに無いので出さない。クオーツでは、円い部品（電池とローターの磁石）の直径だけを出す。

export interface Dimensions {
  /** wheel は、歯車・ガンギ車・角穴車・コラムホイール・電池・ローターの ID */
  readonly diameter: { readonly wheel: string; readonly center: Point; readonly radius: number; readonly text: string } | null;
  /** 噛み合う相手との中心距離。wheel は、噛み合う自分の側の歯車の ID */
  readonly distances: readonly { readonly wheel: string; readonly from: Point; readonly to: Point; readonly text: string }[];
}

const millimeters = (value: number): string => `${digits(value)} mm`;

/** 図に出している層の部品だけの寸法。隠れている相手との距離も書かない。 */
export function dimensionsOf(movement: Movement, key: PartKey, layers: Layers): Dimensions {
  const shown = (gear: Gear): boolean => layers[layerOfGear(movement, gear)];
  const across = (wheel: string, center: Point | null, diameter: number): Dimensions['diameter'] =>
    center === null || diameter === 0 ? null : { wheel, center, radius: (diameter * SCALE) / 2, text: `⌀ ${millimeters(diameter)}` };
  if (movement.kind === 'quartz') {
    const { battery } = movement.motor;
    if (key === 'battery') return { diameter: across(battery.id, [battery.position[0] * SCALE, battery.position[1] * SCALE], layers.power ? battery.diameter : 0), distances: [] };
  } else if (key === 'ratchet') {
    const { id, teeth, module } = movement.winding.ratchet;
    return { diameter: across(id, bodyCenter(movement, movement.springBody), layers.winding ? teeth * module : 0), distances: [] };
  } else if (key === 'column' && movement.control !== null) {
    const { id, diameter, position } = movement.control.columnWheel;
    return { diameter: across(id, [position[0] * SCALE, position[1] * SCALE], layers.control ? diameter : 0), distances: [] };
  }
  const body = bodyOf(movement, key);
  if (body === null) return { diameter: null, distances: [] };
  const center = bodyCenter(movement, body.index);
  /** 歯車のほかに、この軸に付いている円いもの: ガンギ車か、ローターの磁石 */
  const [wheel, holder, seen] = movement.kind === 'quartz' ? [movement.motor.rotor, movement.rotorBody, layers.motor] : [movement.escapement.wheel, movement.escapeBody, layers.escapement];
  const wheels = gearsOf(body).filter(shown).map(({ id, teeth, module }) => ({ id, diameter: teeth * module }));
  if (body.index === holder && seen) wheels.push(wheel);
  const largest = wheels.reduce((most, each) => (each.diameter > most.diameter ? each : most), { id: '', diameter: 0 });
  const distances = movement.meshes.flatMap(({ gears, bodies: ends, distance }) => {
    if (!ends.includes(body.index) || !gears.every(shown)) return [];
    const side = ends[0] === body.index ? 0 : 1;
    const to = bodyCenter(movement, ends[1 - side] ?? -1);
    return center === null || to === null ? [] : [{ wheel: gears[side].id, from: center, to, text: millimeters(distance) }];
  });
  return { diameter: across(largest.id, center, largest.diameter), distances };
}
