import { comingTrial, type Dial, isSameTrial, NO_TRIAL, type QuartzMovement, quartzOf, quartzRate, type Trial, trialEffect } from '../../engine';
import { type Draw, outlookOf, usualDraw } from '../../explain';
import type { Text } from '../../text';
import { fixed, signed, withUnit } from '../../text/format';
import type { Player, QuartzPlayer } from './player';

// 「試す」の、クオーツの実験の欄に出す値（QTZ-11〜16、docs/architecture.md 5.21）。DOM を使わない。

export interface ShownTrial {
  /** 次に始まるパルスの設定。つまみには、これを出す */
  readonly trial: Trial;
  /** いまのビートとは違う設定が、次のパルスを待っているか */
  readonly waiting: boolean;
}

export function trialShown({ record, seconds }: QuartzPlayer): ShownTrial {
  const quartz = quartzOf(record.state);
  return { trial: comingTrial(quartz, seconds), waiting: quartz.next !== undefined };
}

/** つまみの横に出す、変えた後の値 */
export function dialEffect(movement: QuartzMovement, trial: Trial, dial: Dial, { meters }: Text): string {
  const { battery, rotor } = movement.motor;
  switch (dial) {
    case 'battery':
      return `${fixed(battery.voltage - trialEffect(trial).drop, 2)} V`;
    case 'load':
      return withUnit(rotor.load + trialEffect({ ...trial, snag: 'none' }).added, 'N·m');
    case 'temperature':
      return meters.rateText(signed(quartzRate(movement, trial.temperature), 2));
  }
}

/** 変えてある設定の、短い名前の一覧。変えていないか、機械式なら空 */
export function trialNames(player: Player, { trial: { names: t } }: Text): readonly string[] {
  if (player.kind !== 'quartz') return [];
  const { trial } = trialShown(player);
  const { battery, load, temperature, drive, alternate, snag } = trial;
  return [
    ...(battery === NO_TRIAL.battery ? [] : [t.level(t.battery, String(battery))]),
    ...(load === NO_TRIAL.load ? [] : [t.level(t.load, String(load))]),
    ...(temperature === NO_TRIAL.temperature ? [] : [t.temperature(String(temperature))]),
    ...(drive === NO_TRIAL.drive ? [] : [t.drives[drive]]),
    ...(alternate ? [] : [t.same]),
    ...(snag === 'none' ? [] : [t.snags[snag]]),
  ];
}

/** ふつうの設定と、いまの設定のままずっと続けたときの、電気の使い方。1 回だけの引っかかりは入れない。設定を変えていなければ null */
export function drawsOf(player: QuartzPlayer): readonly [usual: Draw, now: Draw] | null {
  const { movement, record } = player;
  if (isSameTrial({ ...trialShown(player).trial, snag: 'none' }, NO_TRIAL)) return null;
  // 変えた設定が次のパルスを待っていても、ずっと続く値は同じになる
  return [usualDraw(movement, record.state), outlookOf(movement, record.state).draw];
}
