import type { Movement } from './movement/compile';
import type { HandKind } from './movement/types';
import { multiply, type Ratio, ratio } from './ratio';

// 針と、日の裏の歯車（docs/architecture.md 5.20・5.22）。分針の速さから決まる、時計の時刻の進み方と、針を合わせるときに回る歯車。

/** 正しい時計の、針の 1 回転の時間（秒） */
export const DIAL_SECONDS: Readonly<Record<HandKind, number>> = { hour: 43_200, minute: 3600, second: 60 };

/** 針の付いた軸の番号。無ければ -1 */
export const handBody = ({ bodies }: Movement, kind: HandKind): number => bodies.findIndex(({ parts }) => parts.some((part) => part.type === 'hand' && part.kind === kind));

const ONE = ratio(1);
const paces = new WeakMap<Movement, Ratio>();
/**
 * 分針が 1 時間に回る数（AD-47）。時計の時刻は、分針の読みなので、動いた時間のこの倍だけ進む。分針は時計回りにそろえてあるので、正。
 * 分針に力が届かなければ、時刻を読めないので 1 とする。ストップウォッチの分針は 30 分計なので、これも 1
 */
export function paceOf(movement: Movement): Ratio {
  let pace = paces.get(movement);
  if (pace === undefined) {
    const rate = movement.kind === 'mechanical' && movement.control !== null ? undefined : movement.bodies[handBody(movement, 'minute')]?.rate;
    pace = rate === undefined || rate.num === 0n ? ONE : multiply(rate, ratio(movement.beatsPerHour));
    paces.set(movement, pace);
  }
  return pace;
}
/** 分針が 1 時間にちょうど 1 回転するか。このときは、時刻に何も掛けない。掛けて割るだけでも、最後の桁が変わることがある */
export const isPaced = (movement: Movement): boolean => {
  const { num, den } = paceOf(movement);
  return num === den;
};

/** 針を合わせるときに、輪列を残して回る歯車と、その軸（分針の軸のほか） */
export interface Setting {
  readonly gears: ReadonlySet<string>;
  readonly bodies: ReadonlySet<number>;
}

/** 分針の軸に摩擦ではまっている筒カナから、力の道の外をたどる（5.22）。時計の針と一緒に回せなければ null */
function findSetting(movement: Movement): Setting | null {
  const { bodies, meshes, path } = movement;
  const rateOf = (index: number): Ratio => bodies[index]?.rate ?? ratio(0);
  const minute = handBody(movement, 'minute');
  if (!path.includes(minute)) return null;
  const force = new Set(meshes.flatMap(({ gears, bodies: ends }) => (ends.every((index) => path.includes(index)) ? gears.map(({ id }) => id) : [])));
  const reached = new Set<number>();
  const gears = new Set<string>();
  const follow = (from: number): void => {
    for (const { gears: pair, bodies: ends } of meshes) {
      for (const side of [0, 1] as const) {
        const [gear, to] = [pair[side], ends[side === 0 ? 1 : 0]];
        if (ends[side] !== from || (from === minute && force.has(gear.id)) || path.includes(to)) continue;
        gears.add(gear.id);
        if (reached.has(to)) continue;
        reached.add(to);
        for (const part of bodies[to]?.parts ?? []) if (part.type === 'gear') gears.add(part.id);
        follow(to);
      }
    }
  };
  follow(minute);
  // 筒カナのほかで、力の道の歯車とも噛み合っていれば、そこで歯がぶつかる
  const jammed = meshes.some(({ gears: pair, bodies: ends }) => ends.some((index) => reached.has(index)) && pair.some(({ id }) => !gears.has(id)));
  /** 軸の速さが、分針の何倍か */
  const timesOf = (index: number): Ratio => multiply(rateOf(index), ratio(rateOf(minute).den, rateOf(minute).num));
  // 12 時間で、どの歯車も初めの姿に戻る
  const closes = [...reached].every((index) => multiply(timesOf(index), ratio(12)).den === 1n);
  const followed = (['hour', 'second'] as const).every((kind) => {
    const body = handBody(movement, kind);
    if (body < 0 || rateOf(body).num === 0n || (kind === 'second' && !reached.has(body))) return true;
    const { num, den } = multiply(timesOf(body), ratio(DIAL_SECONDS[kind], DIAL_SECONDS.minute));
    return reached.has(body) && num === den;
  });
  return jammed || !closes || !followed ? null : { gears, bodies: reached };
}

const settings = new WeakMap<Movement, Setting | null>();
/** 針を合わせるときに、一緒に回る歯車。針だけを合わせる機構（比の合わない時計など）と、ストップウォッチでは null */
export function settingOf(movement: Movement): Setting | null {
  let setting = settings.get(movement);
  if (setting === undefined) settings.set(movement, (setting = movement.kind === 'mechanical' && movement.control !== null ? null : findSetting(movement)));
  return setting;
}
