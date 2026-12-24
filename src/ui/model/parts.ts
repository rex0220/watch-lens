import type { Body, Gear, Movement } from '../../engine';
import type { Text } from '../../text';

// 選べる部品（docs/architecture.md 5.6）。軸はひとまとまりで選ぶ。

export type PartKey = `body-${number}` | 'ratchet' | 'click' | 'fork' | 'balance';

export const bodyKey = (index: number): PartKey => `body-${index}`;

/** 軸なら、その軸。軸でない部品（角穴車・コハゼ・アンクル・テンプ）なら null */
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

/** 部品を、巻き上げからテンプまで力の通る順に並べ、その後に日の裏を並べる。 */
export const partKeys = (movement: Movement): readonly PartKey[] => [
  'ratchet',
  'click',
  ...movement.path.map(bodyKey),
  'fork',
  'balance',
  ...outsideBodies(movement).order.map(bodyKey),
];

export function partName(movement: Movement, key: PartKey, text: Text): string {
  if (key === 'fork' || key === 'balance') return text.escapement[key];
  if (key === 'ratchet' || key === 'click') return text.winding[key];
  return text.name(bodyOf(movement, key)?.name ?? '');
}

/** 部品の色。力の道は、香箱、中間の車、ガンギ車の順。中間の車が少なければ、後ろの色から使う。 */
export function partColor({ path }: Movement, key: PartKey): string {
  if (key === 'fork' || key === 'balance') return `var(--color-${key})`;
  if (key === 'ratchet' || key === 'click') return 'var(--color-winding)';
  const at = path.findIndex((index) => bodyKey(index) === key);
  if (at < 0) return 'var(--color-motion)';
  if (at === 0) return 'var(--color-barrel)';
  if (at === path.length - 1) return 'var(--color-escape)';
  const between = ['extra', 'center', 'third', 'fourth'];
  const start = Math.max(0, between.length - (path.length - 2));
  return `var(--color-${between[(start + at - 1) % between.length]})`;
}
