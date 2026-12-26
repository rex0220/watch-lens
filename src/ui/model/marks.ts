import type { Faults, Movement, Phase, QuartzMovement } from '../../engine';
import type { Box, Disc, Tag } from './callouts';
import type { Dimensions } from './dimensions';
import { controlShape } from './control';
import { BALANCE_RADIUS, balanceCenter, bodyCenter, COLUMN_TEETH, escapementScale, extentOf, forkCenter, LABEL_SIZE, type Point, SCALE, topMargin, widthOf } from './geometry';
import { motorShape, powerCenter } from './motor';
import { type Frame, type Lens, project, sweptFrame, THICKNESS } from './orbit';
import { bodyKey, CONTROL_KEYS, gearsOf, type PartKey, POWER_KEYS } from './parts';
import { type Floor, reachOf, type Stack } from './stack';

// 斜めから見た図に重ねる、力の道・寸法・名前の指すもの（docs/architecture.md 5.15）。DOM を使わない。
// 高さは層の数で持ち、写すときに層の間を掛ける。

/** 図を置いた場所の大きさ（ピクセル） */
export interface Size {
  readonly width: number;
  readonly height: number;
}

/** 画面での字の大きさ（ピクセル）の下限と上限 */
const LETTERS = [11, 18] as const;
/** 図の短いほうの辺がこれより小さければ、名前を出さない（ピクセル）。字が図を隠してしまう */
export const ROOM_FOR_NAMES = 200;

/** いまの向きで、図の入る枠 */
export function frameOf(movement: Movement, stack: Stack, faced: boolean, lens: Lens, gap: number): Frame {
  const [low, high] = reachOf(stack, faced);
  return sweptFrame(lens, extentOf(movement) * topMargin(movement), low * gap - THICKNESS, high * gap + THICKNESS);
}

/** 見えている範囲と、字の大きさ（どちらも図の長さ）。字は、画面の上で、正面の図とおよそ同じ大きさにする。 */
export function letteringOf(movement: Movement, frame: Frame, { width, height }: Size): { readonly seen: Frame; readonly letter: number } {
  const scale = Math.min(width / frame.width, height / frame.height);
  const front = Math.min(width, height) / (2 * extentOf(movement) * topMargin(movement));
  const letter = Math.min(LETTERS[1], Math.max(LETTERS[0], LABEL_SIZE * front)) / scale;
  // 図は、置いた場所の真ん中に入る。余ったところにも書ける。端から少し空ける
  const [across, down] = [width / scale - letter * 0.4, height / scale - letter * 0.4];
  return { seen: { x: frame.x + (frame.width - across) / 2, y: frame.y + (frame.height - down) / 2, width: across, height: down }, letter };
}

export interface Spot {
  readonly at: Point;
  readonly level: number;
}

/** 力の道の線の種類。force は、力が伝わるところ、current は、クオーツの電気の通るところ */
export const FLOWS = {
  force: { color: 'var(--color-here)', dash: [2.2, 1.4], phases: ['impulse', 'drop', 'drive', 'settle', 'redrive'] },
  current: { color: 'var(--color-coil)', dash: [0.4, 1.7], phases: ['drive', 'redrive'] },
} as const satisfies Readonly<Record<string, { readonly color: string; readonly dash: readonly [number, number]; readonly phases: readonly Phase[] }>>;
export type Flow = keyof typeof FLOWS;
/** その段階で、はっきり見せる濃さ */
export const flowOpacity = (flow: Flow, phase: Phase): string => (FLOWS[flow].phases.some((each) => each === phase) ? '1' : '0.5');

/** クオーツの、電気の道（5.21）。電池から、回路とコイルを通って、ローターの磁石まで */
export function currentRoute(movement: QuartzMovement, { power }: { readonly power: number }): readonly Spot[] {
  const shape = motorShape(movement);
  return [...(['battery', 'circuit', 'coil'] as const).map((key) => powerCenter(shape, key)), shape.rotor.center].map((at) => ({ at, level: power }));
}

/**
 * 力の道。噛み合う層の上を隣の軸へ、軸に沿って次の層へ、を繰り返し、ガンギ車からアンクルの層を通ってテンプまで。アンクルを外していれば、ガンギ車で終わる。
 * クオーツでは、ローターの磁石から分針の車まで。
 */
export function forceRoute(movement: Movement, stack: Stack, faults?: Faults): readonly Spot[] {
  const { path, meshes } = movement;
  const spots: Spot[] = [];
  const go = (at: Point | null, level: number | undefined): void => {
    const last = spots.at(-1);
    if (at === null || level === undefined || (last?.level === level && last.at[0] === at[0] && last.at[1] === at[1])) return;
    spots.push({ at, level });
  };
  if (stack.kind === 'quartz') go(bodyCenter(movement, path[0] ?? -1), stack.power);
  for (const [i, to] of path.slice(1).entries()) {
    const from = path[i] ?? -1;
    const mesh = meshes.find(({ bodies }) => bodies.includes(from) && bodies.includes(to));
    const level = mesh === undefined ? undefined : stack.wheels.get(mesh.gears[0].id);
    go(bodyCenter(movement, from), level);
    go(bodyCenter(movement, to), level);
  }
  if (movement.kind === 'quartz' || stack.kind === 'quartz') return spots;
  go(bodyCenter(movement, movement.escapeBody), stack.wheels.get(movement.escapement.wheel.id));
  if (faults?.fork === true) return spots;
  go(balanceCenter(movement), stack.fork);
  go(balanceCenter(movement), stack.balance);
  return spots;
}

/** 折れ線と矢印の輪郭。短く見えるところには、矢印を付けない。 */
export function routePaths(spots: readonly Spot[], lens: Lens, gap: number, unit: number): { readonly line: string; readonly arrows: string } {
  const points = spots.map(({ at, level }) => project(lens, at, level * gap));
  const text = ([x, y]: Point): string => `${x.toFixed(2)} ${y.toFixed(2)}`;
  const arrows = points.slice(1).map((to, i) => {
    const from = points[i] ?? to;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (length < 6 * unit) return '';
    const [ux, uy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    const middle: Point = [(from[0] + 2 * to[0]) / 3, (from[1] + 2 * to[1]) / 3];
    const at = (along: number, across: number): Point => [middle[0] + (ux * along - uy * across) * unit, middle[1] + (uy * along + ux * across) * unit];
    return `M${text(at(2.6, 0))}L${text(at(-2, 2.2))}L${text(at(-2, -2.2))}Z`;
  });
  return { line: points.length < 2 ? '' : `M${points.map(text).join('L')}`, arrows: arrows.join('') };
}

export interface SizeLine extends Box {
  readonly key: string;
  readonly text: string;
  readonly from: Point;
  readonly to: Point;
}

/** 寸法の文字の置き場所の候補: 線の上の位置（始まりが 0、終わりが 1）と、線のどちら側か。前にあるものほどよい */
const BESIDE = {
  diameter: [[0.75, 1], [0.75, -1], [0.25, 1], [0.25, -1], [0.5, 1], [0.5, -1]],
  distance: [[0.62, -1], [0.62, 1], [0.8, -1], [0.8, 1], [0.4, -1], [0.4, 1], [1, -1], [1, 1], [0.2, -1], [0.2, 1]],
} as const;
/** 線の脇に置けなければ、行の高さのこの倍だけ、線から離す */
const AWAY = [0, 1, 2, 3, 4.5];

/** 寸法の線と文字。直径は、縮んで見えない向きに引く。文字は、枠の中で、ほかの寸法と重ならないところに置く。 */
export function sizeLines({ diameter, distances }: Dimensions, stack: Stack, lens: Lens, gap: number, frame: Frame, size: number): readonly SizeLine[] {
  const placed: SizeLine[] = [];
  const height = size * 1.15;
  const inside = ({ at, width }: Box): boolean =>
    at[0] - width / 2 > frame.x && at[0] + width / 2 < frame.x + frame.width && at[1] - height / 2 > frame.y && at[1] + height / 2 < frame.y + frame.height;
  /** 重なる寸法の数。枠からはみ出すのは、重なるよりはよい */
  const trouble = (box: Box): number =>
    placed.filter((other) => Math.abs(other.at[0] - box.at[0]) <= (other.width + box.width) / 2 && Math.abs(other.at[1] - box.at[1]) <= height).length + (inside(box) ? 0 : 0.5);
  const put = (line: Omit<SizeLine, keyof Box>, places: (typeof BESIDE)[keyof typeof BESIDE]): void => {
    const { from, to, text } = line;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const width = widthOf(text) * size;
    // 線に直角な向きへ、文字の枠が線から離れるまでずらす
    const normal: Point = [-(to[1] - from[1]) / length, (to[0] - from[0]) / length];
    const clear = (Math.abs(normal[0]) * width + Math.abs(normal[1]) * height) / 2 + size * 0.2;
    let best: Box | null = null;
    let least = Infinity;
    for (const away of AWAY) {
      for (const [share, side] of places) {
        const off = side * (clear + away * height);
        const box = { at: [from[0] + (to[0] - from[0]) * share + normal[0] * off, from[1] + (to[1] - from[1]) * share + normal[1] * off], width, height } as const;
        const found = trouble(box);
        if (found >= least) continue;
        [best, least] = [box, found];
      }
      if (least === 0) break;
    }
    if (best !== null) placed.push({ ...line, ...best });
  };
  const levelOf = (wheel: string): number => (stack.wheels.get(wheel) ?? 0) * gap;
  if (diameter !== null) {
    const { center, radius, text, wheel } = diameter;
    const reach: Point = [radius * lens.level[0], radius * lens.level[1]];
    const [from, to] = [-1, 1].map((sign) => project(lens, [center[0] + sign * reach[0], center[1] + sign * reach[1]], levelOf(wheel)));
    put({ key: 'diameter', text, from: from ?? center, to: to ?? center }, BESIDE.diameter);
  }
  for (const { wheel, from, to, text } of distances) {
    const z = levelOf(wheel);
    put({ key: wheel + text, text, from: project(lens, from, z), to: project(lens, to, z) }, BESIDE.distance);
  }
  return placed;
}

/** 名前を付ける部品と、名前の指す縁の円。図に出しているものだけ。1 つの軸の名前は、いちばん大きい歯車に付ける。 */
export function namedDiscs(
  movement: Movement,
  floors: readonly Floor[],
  gap: number,
  nameOf: (part: PartKey) => string,
): { readonly tags: readonly (Tag & { readonly part: PartKey })[]; readonly discs: readonly Disc[] } {
  const { bodies } = movement;
  const discs: Disc[] = [];
  const largest = new Map<PartKey, Disc>();
  const add = (part: PartKey, key: string, center: Point | null, radius: number, level: number, spread = radius): void => {
    if (center === null) return;
    const disc = { key, center, radius, spread, z: level * gap };
    discs.push(disc);
    if (radius > (largest.get(part)?.radius ?? 0)) largest.set(part, disc);
  };
  const slabs = floors.flatMap((floor) => floor.slabs);
  const tagged = (named: readonly PartKey[]) =>
    named.flatMap((part) => {
      const disc = largest.get(part);
      return disc === undefined ? [] : [{ key: disc.key, text: nameOf(part), part }];
    });
  for (const { key, level, shape } of slabs) {
    if (shape.kind === 'gear') add(bodyKey(shape.body), key, bodyCenter(movement, shape.body), ((shape.gear.teeth + 2) * shape.gear.module * SCALE) / 2, level);
  }
  if (movement.kind === 'quartz') {
    const { battery, coil, crystal, circuit, rotor, stator } = motorShape(movement);
    for (const { key, level, shape } of slabs) {
      if (shape.kind === 'battery') add('battery', key, battery.center, battery.radius, level);
      if (shape.kind === 'magnet') add(bodyKey(movement.rotorBody), key, rotor.center, rotor.radius, level);
      // 細長い部品は、短いほうの辺までを縁とする
      if (shape.kind === 'coil') add('coil', key, coil.center, coil.height / 2, level, coil.width / 2);
      if (shape.kind === 'crystal') add('crystal', key, crystal.center, crystal.height / 2, level, crystal.width / 2);
      if (shape.kind === 'circuit') add('circuit', key, circuit.center, circuit.width / 2, level);
      // ステーターは、腕の付け根を指す
      if (shape.kind === 'stator') add('stator', key, stator.corners[3] ?? rotor.center, 2, level);
    }
    return { tags: tagged([...POWER_KEYS, ...bodies.filter((body) => gearsOf(body).length > 0).map(({ index }) => bodyKey(index))]), discs };
  }
  const { escapeBody, escapement, springBody, winding } = movement;
  const scale = escapementScale(escapement);
  const control = controlShape(movement);
  for (const { key, level, shape } of slabs) {
    if (shape.kind === 'escape-wheel') add(bodyKey(escapeBody), key, bodyCenter(movement, escapeBody), 100 * scale, level);
    if (shape.kind === 'fork') add('fork', key, forkCenter(movement), 12 * scale, level, 74 * scale);
    if (shape.kind === 'balance') add('balance', key, balanceCenter(movement), (BALANCE_RADIUS + 4) * scale, level);
    if (shape.kind === 'ratchet') add('ratchet', key, bodyCenter(movement, springBody), (winding.ratchet.teeth * winding.ratchet.module * SCALE) / 2, level);
    if (control === null) continue;
    if (shape.kind === 'column') add('column', key, control.column.center, control.column.radius + COLUMN_TEETH, level);
    // ハンマーとレバーは、支点を指す
    if (shape.kind === 'hammer' || shape.kind === 'lever') add(shape.kind, key, control[shape.kind].pivot, 3.7, level);
  }
  const named: readonly PartKey[] = [...bodies.filter((body) => gearsOf(body).length > 0 || body.index === escapeBody).map(({ index }) => bodyKey(index)), 'fork', 'balance', 'ratchet', ...CONTROL_KEYS];
  return { tags: tagged(named), discs };
}
