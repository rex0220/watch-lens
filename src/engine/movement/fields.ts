import type { Part, Rule } from './types';

// 部品と接続の項目の表（docs/architecture.md 5.22、AD-49）。JSON の検査、「作る」の入力欄、AI に渡す説明の 3 つが使う。
// 範囲は、実際の時計より十分に広く、かつ、計算の途中で小数の桁があふれない大きさにする。

/** 単位。数だけのものは null */
export type Unit = 'mm' | '°' | 'N·m' | 'kg·m²' | 'V' | 'mAh' | 'Hz' | '°C' | 'ppm/°C²' | 'A' | 'Ω' | 'H' | 'N·m/A' | 'N·m·s/rad' | null;
export interface Field {
  readonly rule: Rule;
  readonly unit: Unit;
}
type PartOf<T extends Part['type']> = Extract<Part, { readonly type: T }>;
/** その型の部品の、`id` と `type` のほかの項目 */
export type FieldOf<T extends Part['type']> = Exclude<keyof PartOf<T>, 'id' | 'type'> & string;

const field = (rule: Rule, unit: Unit = null): Field => ({ rule, unit });
const integer = (max: number): Rule => ({ kind: 'integer', min: 1, max });
const between = (min: number, max: number): Rule => ({ kind: 'between', min, max });
const above = (max: number): Rule => ({ kind: 'above', min: 0, max });

export const TEETH = integer(1000);
export const LENGTH = between(0.001, 1000);
const length = field(LENGTH, 'mm');
const torque = field(between(1e-12, 1000), 'N·m');
const inertia = field(between(1e-18, 1), 'kg·m²');
const angle = field({ kind: 'angle' }, '°');
const position = field({ kind: 'spot', most: 1000 }, 'mm');
export const LIFT = between(2, 180);
export const DROP = between(0.01, 180);
export const AMPLITUDE = above(360);

/** 部品の型ごとの項目。機構 JSON に書く順 */
export const PART_FIELDS: { readonly [T in Part['type']]: Readonly<Record<FieldOf<T>, Field>> } = {
  mainspring: { turns: field(integer(1000)), torqueFull: torque, torqueEmpty: torque },
  gear: { teeth: field(TEETH), module: length },
  escapement_wheel: { teeth: field(TEETH), diameter: length, inertia },
  pallet_fork: {
    liftAngle: field(LIFT, '°'),
    unlockAngle: field(between(1, 179), '°'),
    unlockRatio: field(between(0, 10)),
    drop: field(DROP, '°'),
    efficiency: field(between(0.001, 1)),
    travel: field(above(45), '°'),
  },
  balance: { inertia, quality: field(between(1, 1_000_000)), amplitude: field(AMPLITUDE, '°') },
  click: {},
  hand: { kind: field({ kind: 'hand' }) },
  heart_cam: { low: length, high: length },
  column_wheel: { columns: field(integer(20)), diameter: length, position },
  hammer: { position, push: angle, nose: angle },
  stop_lever: { position, nose: angle, swing: field(above(45), '°'), kick: field(between(0, 180), '°') },
  // 電圧は、実験の「電池の減り」10 で 0.74 V 下がっても（trial.ts）、0 より大きいところまで
  battery: { voltage: field(between(0.8, 10), 'V'), capacity: field(above(10_000), 'mAh'), diameter: length, position },
  crystal: {
    // 回路の 15 段で割って、ちょうど 1 秒に 1 回になる振動数（5.21）
    frequency: field({ kind: 'only', value: 32_768 }, 'Hz'),
    turnover: field(between(-50, 100), '°C'),
    coefficient: field(between(-1, 0), 'ppm/°C²'),
    position,
    length,
    diameter: length,
    angle,
  },
  // pulse は、1 秒のうち、パルスの始まりから 31.25 ミリ秒までに終わる長さ（水晶の振動の数）
  circuit: { pulse: field(integer(1023)), current: field(between(0, 1), 'A'), position, size: length },
  coil: {
    turns: field(integer(1_000_000)),
    resistance: field(between(1, 1_000_000), 'Ω'),
    inductance: field(between(0.01, 1000), 'H'),
    coupling: field(between(1e-6, 1), 'N·m/A'),
    position,
    length,
    diameter: length,
  },
  stator: { detent: torque, rest: field(between(1, 89), '°') },
  rotor: { inertia, diameter: length, drag: field(between(0, 1), 'N·m·s/rad'), load: field(between(0, 1000), 'N·m') },
};
/** 接続の項目。`efficiency` は噛み合いだけにあり、書かなければ 1 */
export const LINK_FIELDS = { angle, efficiency: field(between(0.001, 1)) } as const satisfies Readonly<Record<string, Field>>;
export const BEATS_PER_HOUR = integer(1_000_000);

/** 部品と接続の数の上限 */
export const MAX_PARTS = 200;
export const MAX_CONNECTIONS = 400;
/** 部品の ID・軸の名前・機構の名前の、文字の数の上限 */
export const MAX_NAME = 40;

/** 図の上の場所（数 2 つ）の、横か縦の 1 つの範囲 */
export const alongAxis = ({ most }: Extract<Rule, { readonly kind: 'spot' }>): Rule => ({ kind: 'between', min: -most, max: most });
/** 値が、範囲に入っているか */
export function accepts(rule: Rule, value: unknown): boolean {
  switch (rule.kind) {
    case 'integer':
      return Number.isInteger(value) && (value as number) >= rule.min && (value as number) <= rule.max;
    case 'between':
      return typeof value === 'number' && value >= rule.min && value <= rule.max;
    case 'above':
      return typeof value === 'number' && value > rule.min && value <= rule.max;
    case 'angle':
      return typeof value === 'number' && value >= 0 && value < 360;
    case 'only':
      return value === rule.value;
    case 'spot':
      return Array.isArray(value) && value.length === 2 && value.every((each) => typeof each === 'number' && Math.abs(each) <= rule.most);
    case 'hand':
      return value === 'hour' || value === 'minute' || value === 'second';
  }
}
