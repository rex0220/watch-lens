import type { MechanicalReading, Reading } from '../../engine';
import { digits, fixed, withUnit } from '../../text/format';
import { settingAngle } from './look';
import type { MechanicalPlayer, Player, QuartzPlayer } from './player';
import type { Text } from '../../text';
import { bodyKey, isRemoved, outsideBodies, type PartKey, shownName, slippingBodies } from './parts';
import { spinningAt } from './whirl';

/** 部品のいまの様子。turning: 動いている、pushing: 力がかかったまま待っている、still: 止まっている、removed: 外してある */
export type PartState = 'turning' | 'pushing' | 'still' | 'removed';

export interface PartRow {
  readonly key: PartKey;
  readonly name: string;
  /** 力の道の外（日の裏か、30 分計と針の軸）か */
  readonly outside: boolean;
  readonly state: PartState;
  readonly torque: string;
  readonly angle: string;
  readonly speed: string;
}

const NONE = '—';

/** 力の通る順に並べた、部品ごとの値（UI-05）。日の裏（ストップウォッチでは、30 分計と針の軸）は、その後に並べる。reading は、いまの記録のもの。 */
export function partRows(player: Player, reading: Reading, t: Text): readonly PartRow[] {
  if (player.kind === 'quartz') return quartzRows(player, reading, t);
  if (reading.kind === 'quartz') throw new Error('機構と値の種類が違います');
  return mechanicalRows(player, reading, t);
}

const torqueText = (value: number): string => withUnit(value, 'N·m');
/** 角度は 0° 以上 360° 未満で書く。359.99° が 360.0° と出ないように、丸めてからひと回りを除く。0 に戻る途中の針の軸は、負の角度で届く */
const angleText = (value: number): string => `${fixed(((Number(value.toFixed(1)) % 360) + 360) % 360, 1)}°`;

/** クオーツの、ローターから分針の車までと、日の裏（5.21）。歯車は、パルス（送り直したものも）からローターが収まるまでの間だけ動く */
function quartzRows({ movement, pose, handsShown, setting }: QuartzPlayer, reading: Reading, t: Text): readonly PartRow[] {
  const running = pose.phase === 'drive' || pose.phase === 'settle' || pose.phase === 'redrive';
  return [...movement.path, ...outsideBodies(movement).order].map((index) => {
    const { torque = null, turnsPerSecond = 0 } = reading.bodies[index] ?? {};
    const outside = !movement.path.includes(index);
    return {
      key: bodyKey(index),
      name: t.name(movement.bodies[index]?.name ?? ''),
      outside,
      state: running || (setting && outside) ? 'turning' : 'still',
      torque: torque === null ? NONE : torqueText(torque),
      angle: angleText((pose.bodies[index] ?? 0) + (outside ? settingAngle(movement, index, handsShown) : 0)),
      speed: t.parts.perMinute(digits(turnsPerSecond * 60)),
    };
  });
}

function mechanicalRows({ movement, beat, stopped, pose, stage, record, handsShown, setting }: MechanicalPlayer, reading: MechanicalReading, t: Text): readonly PartRow[] {
  const { phase } = pose;
  const { faults } = record.state;
  /** アンクルかコハゼを外した後の、衝撃の無い 1 件か */
  const free = beat !== null && beat.spin !== null;
  const { travel, liftAngle } = movement.escapement.fork;
  // ストップウォッチは、どの段階の途中でも止まる
  const running = free ? pose.spinning > 0 : stopped === null && (phase === 'impulse' || phase === 'drop'); // 輪列が回るのは、いつもは、この 2 つの間だけ
  // 振り石がアンクルに触れている間。衝撃の無い 1 件では、アンクルが端に倒れきっていない間
  const touching = free ? faults?.fork !== true && Math.abs(pose.fork) < travel / 2 : stopped === null && (phase === 'unlock' || phase === 'impulse');
  const body = (index: number): PartRow => {
    const { name = '', rate } = movement.bodies[index] ?? {};
    const { torque = null, turnsPerSecond = 0 } = reading.bodies[index] ?? {};
    const outside = !movement.path.includes(index);
    return {
      key: bodyKey(index),
      name: t.name(name),
      outside,
      // 日の裏は、針を合わせる動きでも回る（5.20）
      state: (running || (setting && outside)) && rate?.num !== 0n ? 'turning' : torque !== null && torque > 0 ? 'pushing' : 'still',
      torque: torque === null ? NONE : torqueText(torque),
      angle: angleText((pose.bodies[index] ?? 0) + (outside ? settingAngle(movement, index, handsShown) : 0)),
      speed: t.parts.perMinute(digits((free ? Math.sign(rate === undefined ? 1 : Number(rate.num)) * spinningAt(movement, index, pose) : turnsPerSecond) * 60)),
    };
  };
  const removed = isRemoved('fork', faults);
  return [
    ...movement.path.map(body),
    {
      key: 'fork',
      name: shownName(movement, 'fork', t, faults),
      outside: false,
      // 落下の間は、歯がツメを離れている
      state: removed ? 'removed' : touching ? 'turning' : phase === 'drop' || reading.springTorque === 0 ? 'still' : 'pushing',
      torque: NONE,
      angle: removed ? NONE : `${fixed(pose.fork, 1)}°`,
      speed: removed ? NONE : t.parts.perSecond(digits(touching ? (-pose.balanceVelocity * travel) / liftAngle : 0)),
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
    ...[...outsideBodies(movement).order, ...slippingBodies(movement)].map(body),
  ];
}
