import type { Movement, Reading } from '../../engine';
import { digits, fixed, withUnit } from './format';
import type { Player } from './player';
import type { Text } from './text';

/** 部品のいまの様子。turning: 動いている、pushing: 力がかかったまま待っている、still: 止まっている */
export type PartState = 'turning' | 'pushing' | 'still';

export interface PartRow {
  readonly key: string;
  readonly name: string;
  /** 力の道の外（日の裏）か */
  readonly outside: boolean;
  readonly state: PartState;
  readonly torque: string;
  readonly angle: string;
  readonly speed: string;
}

const NONE = '—';

/**
 * 力の道から分かれた軸（日の裏）を、力の道から近い順に並べる。branch は、分かれるところの軸。
 * 力の届かない軸は回らず、機構の検査が注意を出すので、ここには並べない。
 */
export function outsideBodies({ path, meshes }: Movement): { readonly branch: number | null; readonly order: readonly number[] } {
  const reached = new Set(path);
  let branch: number | null = null;
  for (const from of reached) {
    for (const { bodies: ends } of meshes) {
      if (!ends.includes(from)) continue;
      const to = ends[0] === from ? ends[1] : ends[0];
      if (reached.has(to)) continue;
      reached.add(to);
      branch ??= from;
    }
  }
  return { branch, order: [...reached].slice(path.length) };
}

/** 力の通る順に並べた、部品ごとの値（UI-05）。日の裏は、その後に並べる。reading は、いまの記録のもの。 */
export function partRows({ movement, beat, stopped, pose, stage }: Player, reading: Reading, t: Text): readonly PartRow[] {
  const { phase } = pose;
  const running = phase === 'impulse' || phase === 'drop'; // 輪列が回るのは、この 2 つの間だけ
  const touching = phase === 'unlock' || phase === 'impulse'; // 振り石がアンクルに触れている間
  const torqueText = (value: number): string => withUnit(value, 'N·m');
  // 角度は 359.99° が 360.0° と出ないように、丸めてからひと回りを除く
  const angleText = (value: number): string => `${fixed(Number(value.toFixed(1)) % 360, 1)}°`;
  const body = (index: number): PartRow => {
    const { name = '', rate } = movement.bodies[index] ?? {};
    const { torque = null, turnsPerSecond = 0 } = reading.bodies[index] ?? {};
    return {
      key: `body-${index}`,
      name,
      outside: !movement.path.includes(index),
      state: running && rate?.num !== 0n ? 'turning' : torque !== null && torque > 0 ? 'pushing' : 'still',
      torque: torque === null ? NONE : torqueText(torque),
      angle: angleText(pose.bodies[index] ?? 0),
      speed: t.parts.perMinute(digits(turnsPerSecond * 60)),
    };
  };
  const { travel, liftAngle } = movement.escapement.fork;
  return [
    ...movement.path.map(body),
    {
      key: 'fork',
      name: t.escapement.fork,
      outside: false,
      // 落下の間は、歯がツメを離れている
      state: touching ? 'turning' : phase === 'drop' || stopped === 'mainspring-empty' ? 'still' : 'pushing',
      torque: NONE,
      angle: `${fixed(pose.fork, 1)}°`,
      speed: t.parts.perSecond(digits(touching ? (-pose.balanceVelocity * travel) / liftAngle : 0)),
    },
    {
      key: 'balance',
      name: t.escapement.balance,
      outside: false,
      state: stopped === null ? 'turning' : 'still',
      torque: torqueText(Math.abs(beat?.segments[stage]?.torque ?? 0)),
      angle: `${fixed(pose.balance, 1)}°`,
      speed: t.parts.perSecond(digits(pose.balanceVelocity)),
    },
    ...outsideBodies(movement).order.map(body),
  ];
}
