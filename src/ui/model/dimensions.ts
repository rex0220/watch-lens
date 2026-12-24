import type { Gear, Movement } from '../../engine';
import { digits } from '../../text/format';
import { bodyCenter, type Point, SCALE } from './geometry';
import type { Layers } from './look';
import { bodyOf, carriesForce, gearsOf, type PartKey } from './parts';

// 選んだ部品の寸法（UI-08）。機構に書かれた値だけを出す。テンプとアンクルは、大きさがモデルに無いので出さない。

export interface Dimensions {
  readonly diameter: { readonly center: Point; readonly radius: number; readonly text: string } | null;
  /** 噛み合う相手との中心距離 */
  readonly distances: readonly { readonly from: Point; readonly to: Point; readonly text: string }[];
}

const millimeters = (value: number): string => `${digits(value)} mm`;

/** 図に出している層の部品だけの寸法。隠れている相手との距離も書かない。 */
export function dimensionsOf(movement: Movement, key: PartKey, layers: Layers): Dimensions {
  const shown = (gear: Gear): boolean => layers[carriesForce(movement, gear) ? 'main' : 'motion'];
  const across = (center: Point | null, diameter: number): Dimensions['diameter'] =>
    center === null || diameter === 0 ? null : { center, radius: (diameter * SCALE) / 2, text: `⌀ ${millimeters(diameter)}` };
  if (key === 'ratchet') {
    const { teeth, module } = movement.winding.ratchet;
    return { diameter: across(bodyCenter(movement, movement.springBody), layers.winding ? teeth * module : 0), distances: [] };
  }
  const body = bodyOf(movement, key);
  if (body === null) return { diameter: null, distances: [] };
  const center = bodyCenter(movement, body.index);
  const wheel = body.index === movement.escapeBody && layers.escapement ? movement.escapement.wheel.diameter : 0;
  const largest = Math.max(wheel, ...gearsOf(body).filter(shown).map(({ teeth, module }) => teeth * module));
  const distances = movement.meshes.flatMap(({ gears, bodies: ends, distance }) => {
    if (!ends.includes(body.index) || !gears.every(shown)) return [];
    const other = ends[0] === body.index ? ends[1] : ends[0];
    const to = bodyCenter(movement, other);
    return center === null || to === null ? [] : [{ from: center, to, text: millimeters(distance) }];
  });
  return { diameter: across(center, largest), distances };
}
