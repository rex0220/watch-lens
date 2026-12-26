import type { Body, Faults, Gear, MechanicalMovement, Movement } from '../../engine';
import type { Text } from '../../text';

// 選べる部品（docs/architecture.md 5.6）。軸はひとまとまりで選ぶ。

export type PartKey = `body-${number}` | 'ratchet' | 'click' | 'fork' | 'balance' | ControlKey | PowerKey;
/** ストップウォッチの、ボタンのしくみ（5.16） */
export const CONTROL_KEYS = ['column', 'hammer', 'lever'] as const;
export type ControlKey = (typeof CONTROL_KEYS)[number];
export const isControlKey = (key: PartKey): key is ControlKey => CONTROL_KEYS.some((each) => each === key);
/** クオーツの、ローターを回すまでの部品（5.21）。電気の通る順 */
export const POWER_KEYS = ['battery', 'crystal', 'circuit', 'coil', 'stator'] as const;
export type PowerKey = (typeof POWER_KEYS)[number];
export const isPowerKey = (key: PartKey): key is PowerKey => POWER_KEYS.some((each) => each === key);

export const bodyKey = (index: number): PartKey => `body-${index}`;

/** 軸なら、その軸。軸でない部品（角穴車・コハゼ・アンクル・テンプ・ボタンのしくみ・電気の部品）なら null */
export const bodyOf = ({ bodies }: Movement, key: PartKey): Body | null => bodies.find(({ index }) => bodyKey(index) === key) ?? null;

export const gearsOf = ({ parts }: Body): readonly Gear[] => parts.filter((part): part is Gear => part.type === 'gear');

/** 力を伝える歯車か。力の道の軸に付いていても、日の裏へつながる歯車（筒カナ）は入れない */
export const carriesForce = ({ meshes, path }: Movement, { id }: Gear): boolean =>
  meshes.some(({ gears, bodies: ends }) => gears.some((gear) => gear.id === id) && ends.every((index) => path.includes(index)));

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

/** 摩擦ではまっている、針の軸（ストップウォッチ。5.16）。秒針、分針の順 */
export const slippingBodies = ({ control }: MechanicalMovement): readonly number[] => control?.hearts.map(({ body }) => body) ?? [];

/**
 * 部品を、巻き上げからテンプまで力の通る順に並べ、その後に、分かれた輪列（日の裏か 30 分計）、針の軸、ボタンのしくみを並べる。
 * クオーツでは、電池からコイルまで、ローターから分針の車まで、日の裏の順。
 */
export const partKeys = (movement: Movement): readonly PartKey[] =>
  movement.kind === 'quartz'
    ? [...POWER_KEYS, ...movement.path.map(bodyKey), ...outsideBodies(movement).order.map(bodyKey)]
    : [
        'ratchet',
        'click',
        ...movement.path.map(bodyKey),
        'fork',
        'balance',
        ...outsideBodies(movement).order.map(bodyKey),
        ...slippingBodies(movement).map(bodyKey),
        ...(movement.control === null ? [] : CONTROL_KEYS),
      ];

export function partName(movement: Movement, key: PartKey, text: Text): string {
  if (key === 'fork' || key === 'balance') return text.escapement[key];
  if (key === 'ratchet' || key === 'click') return text.winding[key];
  if (isControlKey(key)) return text.button[key];
  if (isPowerKey(key)) return text.motor.names[key];
  return text.name(bodyOf(movement, key)?.name ?? '');
}

/** 外した部品か（LAB-03） */
export const isRemoved = (key: PartKey, faults: Faults | undefined): boolean => (key === 'fork' || key === 'click') && faults?.[key] === true;

/** 外した部品なら、そのことを添えた名前 */
export const shownName = (movement: Movement, key: PartKey, text: Text, faults: Faults | undefined): string => {
  const name = partName(movement, key, text);
  return isRemoved(key, faults) ? text.lab.withoutPart(name) : name;
};

/** クオーツの力の道の色。分針の車から、ローターのほうへ数える。二番車・三番車・四番車は、機械式と同じ色になる */
const QUARTZ_TRAIN = ['center', 'third', 'fourth', 'fifth', 'extra'] as const;

/** 部品の色。力の道は、香箱、中間の車、ガンギ車の順。中間の車が少なければ、後ろの色から使う。 */
export function partColor({ kind, path, bodies }: Movement, key: PartKey): string {
  if (key === 'fork' || key === 'balance') return `var(--color-${key})`;
  if (key === 'ratchet' || key === 'click') return 'var(--color-winding)';
  if (isControlKey(key) || isPowerKey(key)) return `var(--color-${key})`;
  if (bodies.some(({ index, slipsOn }) => slipsOn !== null && bodyKey(index) === key)) return 'var(--color-heart)';
  const at = path.findIndex((index) => bodyKey(index) === key);
  if (at < 0) return 'var(--color-motion)';
  if (kind === 'quartz') return `var(--color-${at === 0 ? 'rotor' : QUARTZ_TRAIN[(path.length - 1 - at) % QUARTZ_TRAIN.length]})`;
  if (at === 0) return 'var(--color-barrel)';
  if (at === path.length - 1) return 'var(--color-escape)';
  const between = ['extra', 'center', 'third', 'fourth'];
  const start = Math.max(0, between.length - (path.length - 2));
  return `var(--color-${between[(start + at - 1) % between.length]})`;
}
