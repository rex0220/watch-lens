import { type Body, breakable, type Escapement, type Faults, type Gear, type MechanicalMovement, type Movement, type QuartzMovement, type Winding } from '../../engine';
import { motorReach, motorShape, powerCenter } from './motor';
import { POWER_KEYS, type PowerKey } from './parts';

// 図の線を作る（docs/architecture.md 4.7）。DOM を使わない。角度は度で、12 時が 0°、時計回り。

/** 図の 10 が 1 mm。1 mm を 1 とすると、文字の大きさが、ブラウザーの扱える下限に近くなる。 */
export const SCALE = 10;
const DEG = Math.PI / 180;

export type Point = readonly [x: number, y: number];

export const polar = (radius: number, degrees: number): Point => [radius * Math.sin(degrees * DEG), -radius * Math.cos(degrees * DEG)];
const add = ([a, b]: Point, [c, d]: Point): Point => [a + c, b + d];
const text = ([x, y]: Point): string => `${x.toFixed(2)} ${y.toFixed(2)}`;
const line = (points: readonly Point[]): string => `M${points.map(text).join('L')}`;
const outline = (points: readonly Point[]): string => `${line(points)}Z`;
/** 原点のまわりに回す */
const spin = ([x, y]: Point, degrees: number): Point => {
  const [sin, cos] = [Math.sin(degrees * DEG), Math.cos(degrees * DEG)];
  return [x * cos - y * sin, x * sin + y * cos];
};

/** 歯車の輪郭（歯形は、台形に見立てたもの）。spokes なら、5 本の腕を残して抜く。missing は、欠けた歯の番号（`missingTooth`）。 */
export function gearPath({ teeth, module }: Gear, spokes: boolean, missing: number | null = null): string {
  const size = module * SCALE;
  const root = (teeth * size) / 2 - 1.2 * size;
  const tip = (teeth * size) / 2 + size;
  const points: Point[] = [];
  for (let i = 0; i < teeth; i += 1) {
    for (const [radius, at] of i === missing ? ([[root, -0.32], [root, 0.32]] as const) : ([[root, -0.32], [tip, -0.12], [tip, 0.12], [root, 0.32]] as const)) {
      points.push(polar(radius, (360 / teeth) * (i + at)));
    }
  }
  let path = outline(points);
  if (!spokes) return path;
  const [outer, inner] = [root * 0.84, root * 0.24];
  for (let i = 0; i < 5; i += 1) {
    const [from, to] = [72 * i + 7, 72 * (i + 1) - 7];
    path += `M${text(polar(outer, from))}A${outer} ${outer} 0 0 1 ${text(polar(outer, to))}`;
    path += `L${text(polar(inner, to - 15))}A${inner} ${inner} 0 0 0 ${text(polar(inner, from + 15))}Z`;
  }
  return path;
}

/** 香箱の中の、ゼンマイの渦。 */
export function mainspringPath({ teeth, module }: Gear): string {
  const reach = (teeth * module * SCALE) / 2;
  return line(Array.from({ length: 181 }, (_, i) => polar(reach * (0.17 + 0.0041 * i), i * 12)));
}

/**
 * 歯車ごとの、図での初めの向き（歯車の ID → 度）。
 * 噛み合うところで、片方の歯ともう片方の谷がそろうように決める。回しても、そろったままになる。
 */
export function toothPhases({ meshes }: Pick<Movement, 'meshes'>): ReadonlyMap<string, number> {
  const phases = new Map<string, number>();
  const settle = (gear: Gear): void => {
    const phase = phases.get(gear.id) ?? 0;
    phases.set(gear.id, phase);
    for (const { gears, angle } of meshes) {
      const side = gears.findIndex(({ id }) => id === gear.id);
      const other = gears[1 - side];
      if (side < 0 || other === undefined || phases.has(other.id)) continue;
      const toward = side === 0 ? angle : angle + 180;
      phases.set(other.id, toward + 180 + (gear.teeth * (toward - phase) - 180) / other.teeth);
      settle(other);
    }
  };
  for (const { gears } of meshes) for (const gear of gears) if (!phases.has(gear.id)) settle(gear);
  return phases;
}

/**
 * 欠けた歯の、歯車と、輪郭での番号（`gearPath` の何番目の歯か）。欠けていなければ null。
 * 初めて飛ぶときに、噛み合うところに来ている歯とする。その後も、1 周ごとに同じ歯がそこへ来て、飛ぶ。
 */
export function missingTooth(movement: Movement, faults: Faults | undefined, phases: ReadonlyMap<string, number>): { readonly gear: string; readonly index: number } | null {
  if (movement.kind === 'quartz') return null;
  const tooth = faults?.tooth ?? null;
  const driver = tooth === null ? undefined : breakable(movement).find(({ mesh }) => mesh === tooth.mesh);
  const link = driver === undefined ? undefined : movement.meshes[driver.link];
  if (tooth === null || driver === undefined || link === undefined) return null;
  const { teeth, gear, body } = driver;
  const toward = link.angle + (link.gears[0].id === gear ? 0 : 180);
  const passed = tooth.at * ((movement.bodies[body]?.rate.num ?? 0n) < 0n ? -1 : 1);
  const at = Math.round(((toward - (phases.get(gear) ?? 0)) * teeth) / 360) - passed;
  return { gear, index: ((at % teeth) + teeth) % teeth };
}

/** 図の原点から、いちばん遠い歯先（かテンプの縁、角穴車、コハゼ。クオーツでは、電気の部品も）までの距離。 */
export function extentOf(movement: Movement): number {
  const reaches = movement.bodies.flatMap(({ position, parts }) => {
    if (position === null) return [];
    const far = Math.hypot(position.x, position.y) * SCALE;
    return parts.map((part) => {
      if (part.type === 'gear') return far + (part.module * (part.teeth + 2) * SCALE) / 2;
      return part.type === 'escapement_wheel' ? far + (part.diameter * SCALE) / 2 : far;
    });
  });
  // 電池とコイルは縁の近くにあるので、文字盤の目盛りの内側に入れる
  if (movement.kind === 'quartz') return Math.max(...reaches, motorReach(motorShape(movement)) / DIAL_MARKS);
  const { springBody, winding } = movement;
  const balance = balanceCenter(movement);
  if (balance !== null) reaches.push(Math.hypot(...balance) + BALANCE_RADIUS * escapementScale(movement.escapement));
  const barrel = bodyCenter(movement, springBody);
  if (barrel !== null) {
    reaches.push(Math.hypot(...barrel) + ratchetRadius(winding));
    const { pivot, points, head } = clickShape(winding);
    const from = (point: Point): number => Math.hypot(...add(barrel, spin(point, winding.direction)));
    reaches.push(from(pivot) + head);
    // 歯の谷にいるときと、いちばん押し上げられたとき
    for (const lift of [0, clickLift(winding, 1 - RATCHET_STEEP)]) reaches.push(...points.map((point) => from(add(pivot, spin(point, lift)))));
  }
  if (movement.control !== null) {
    // コラムホイールは縁の近くにあるので、文字盤の目盛りの内側に入れる
    const { position, diameter } = movement.control.columnWheel;
    reaches.push((Math.hypot(...position) * SCALE + (diameter * SCALE) / 2 + COLUMN_TEETH) / DIAL_MARKS);
  }
  return Math.max(...reaches);
}

/** コラムホイールの、柱の外側に出る歯の高さ */
export const COLUMN_TEETH = 3.2;
/** 文字盤の半径に対する、目盛りの内側の比 */
export const DIAL_MARKS = 0.92;
/** 図の縁の、いちばん遠い歯先に対する比。ストップウォッチでは、12 時の外側に、ボタンの出るぶんを足す */
export const RIM = 1.035;
export const MARGIN = 1.05;
export const topMargin = (movement: Movement): number => (movement.kind === 'quartz' || movement.control === null ? MARGIN : 1.17);

/** 軸の部品のうち、いちばん大きいものの半径（図の長さ）。 */
export const radiusOf = ({ parts }: Body): number =>
  Math.max(0, ...parts.map((part) => (part.type === 'gear' ? part.teeth * part.module : part.type === 'escapement_wheel' ? part.diameter : 0))) * (SCALE / 2);

/** 図での軸の位置。決まらなければ null。 */
export function bodyCenter({ bodies }: Pick<Movement, 'bodies'>, index: number): Point | null {
  const position = bodies[index]?.position ?? null;
  return position === null ? null : [position.x * SCALE, position.y * SCALE];
}

/** 脱進機の模式図で、ガンギ車の中心から height のところの、図での位置。ガンギ車の位置が決まらなければ null。 */
function escapementPoint(movement: MechanicalMovement, height: number): Point | null {
  const { escapeBody, escapement } = movement;
  const center = bodyCenter(movement, escapeBody);
  return center === null ? null : add(center, polar(-height * escapementScale(escapement), escapement.direction));
}
/** 図でのテンプの中心と、アンクルの軸 */
export const balanceCenter = (movement: MechanicalMovement): Point | null => escapementPoint(movement, escapementShape(movement.escapement).balanceY);
export const forkCenter = (movement: MechanicalMovement): Point | null => escapementPoint(movement, escapementShape(movement.escapement).forkY);

/** 名前の文字の大きさ */
export const LABEL_SIZE = 5;

/** 字の幅の目安（em）。欧文の字は、和文の半分ほど */
export const widthOf = (name: string): number => [...name].reduce((sum, char) => sum + (char < '\u0100' ? 0.56 : 1), 0);

/** 置き終わった名前など、ほかの名前が重ならないようにするところ */
interface Taken {
  readonly at: Point;
  readonly width: number;
}

/**
 * 力の道の軸の名前を置く位置（文字の中心）。機構 JSON には書かず、ここで決める（AD-10）。
 * 自分の歯車の上で、ほかの軸・歯車・名前からいちばん離れたところを選ぶ。ratchet は、角穴車の中心に書く名前。
 */
export function labelPlaces(movement: MechanicalMovement, names: readonly string[], ratchet: string): readonly (Point | null)[] {
  const balance = balanceCenter(movement);
  const taken: Taken[] = balance === null ? [] : [{ at: balance, width: 4 * LABEL_SIZE }];
  const barrel = bodyCenter(movement, movement.springBody);
  if (barrel !== null) {
    const click = polar(ratchetRadius(movement.winding) * 1.15, movement.winding.direction - movement.winding.sense * 22);
    taken.push({ at: barrel, width: widthOf(ratchet) * LABEL_SIZE }, { at: add(barrel, click), width: 3 * LABEL_SIZE });
  }
  // ツメと歯の触れるところも空けておく
  const escape = bodyCenter(movement, movement.path.at(-1) ?? -1);
  if (escape) taken.push({ at: add(escape, polar(100 * escapementScale(movement.escapement), movement.escapement.direction)), width: 8 * LABEL_SIZE });
  // 角穴車の上には、角穴車の名前だけを書く
  const onRatchet = (at: Point): boolean => barrel !== null && Math.hypot(at[0] - barrel[0], at[1] - barrel[1]) < ratchetRadius(movement.winding) + LABEL_SIZE;
  return placeNames(movement, movement.path, names, taken, onRatchet);
}

/** 電気の部品の名前を、部品の中心から少しずらすところ（mm）。歯車と針の軸を避ける */
const POWER_LABELS: Readonly<Record<PowerKey, Point>> = { battery: [-0.6, 1.4], crystal: [0.3, 0.3], circuit: [0, 0], coil: [0.2, 0.2], stator: [1.9, 3.4] };

/** クオーツの、電気の部品と力の道の軸の名前を置く位置。軸の名前は、機械式と同じ決め方で、ローターだけは小さいので上に書く。 */
export function quartzLabels(movement: QuartzMovement, nameOf: (part: PowerKey | number) => string): { readonly power: ReadonlyMap<PowerKey, Point>; readonly path: readonly (Point | null)[] } {
  const shape = motorShape(movement);
  const power = new Map(POWER_KEYS.map((key) => [key, add(powerCenter(shape, key), [POWER_LABELS[key][0] * SCALE, POWER_LABELS[key][1] * SCALE])] as const));
  const rotor = add(shape.rotor.center, [0.4 * SCALE, -1.35 * SCALE]);
  const taken: Taken[] = [...[...power].map(([key, at]) => ({ at, width: widthOf(nameOf(key)) * LABEL_SIZE })), { at: rotor, width: widthOf(nameOf(movement.rotorBody)) * LABEL_SIZE }];
  const train = movement.path.slice(1);
  const places = placeNames(movement, train, train.map(nameOf), taken, () => false);
  return { power, path: [rotor, ...places] };
}

/** 軸 indexes の名前を、自分の歯車の上に置く。taken は、先に置いたもの。poor は、なるべく避けるところ */
function placeNames(movement: Movement, indexes: readonly number[], names: readonly string[], taken: readonly Taken[], poor: (at: Point) => boolean): readonly (Point | null)[] {
  const path = indexes.map((index) => movement.bodies[index]);
  const centers = indexes.map((index) => bodyCenter(movement, index));
  const placed = [...taken];
  const places: (Point | null)[] = path.map(() => null);
  // 小さい歯車ほど置ける場所が少ないので、先に決める
  const order = [...path.keys()].sort((a, b) => (path[a] ? radiusOf(path[a]) : 0) - (path[b] ? radiusOf(path[b]) : 0));
  for (const index of order) {
    const [body, center] = [path[index], centers[index]];
    if (body === undefined || center === undefined || center === null) continue;
    const width = widthOf(names[index] ?? '') * LABEL_SIZE;
    let best = -Infinity;
    for (let degrees = 0; degrees < 360; degrees += 10) {
      for (const share of [0.45, 0.6, 0.75, 0.82]) {
        const at = add(center, polar(radiusOf(body) * share, degrees));
        const gap = ([x, y]: Point, across: number, down: number): number => Math.max(Math.abs(at[0] - x) - across, Math.abs(at[1] - y) - down);
        const toAxles = centers.map((other) => (other === null ? Infinity : gap(other, width / 2 + 6, LABEL_SIZE / 2 + 6)));
        const toLabels = placed.map((other) => gap(other.at, (width + other.width) / 2, LABEL_SIZE));
        const covered = path.filter((other, i) => other !== undefined && i !== index && Math.hypot(at[0] - (centers[i]?.[0] ?? 0), at[1] - (centers[i]?.[1] ?? 0)) < radiusOf(other)).length;
        const score = Math.min(6, ...toAxles, ...toLabels) - 2.5 * covered - (poor(at) ? 5 : 0);
        if (score <= best) continue;
        best = score;
        places[index] = at;
      }
    }
    const at = places[index];
    if (at) placed.push({ at, width });
  }
  return places;
}

// 巻き上げ。角穴車は香箱の軸に付くので、香箱の中心が原点。

export const ratchetRadius = ({ ratchet }: Winding): number => (ratchet.teeth * ratchet.module * SCALE) / 2;
/** 歯の高さ（歯先の半径に対する比）と、切り立った面の幅（歯の間隔に対する比） */
const RATCHET_DEPTH = 0.11;
const RATCHET_STEEP = 0.08;
/** コハゼの、支点から先までの長さ（歯先の半径に対する比） */
const CLICK_ARM = 0.8;

/**
 * 角穴車の輪郭（内側を抜く）。のこぎりの歯で、巻く向きにはコハゼがゆるい斜面を登り、逆には切り立った面が当たる。
 * 谷の 1 つが 12 時を向く。
 */
export function ratchetPath(winding: Winding): string {
  const { ratchet, sense } = winding;
  const tip = ratchetRadius(winding);
  const root = tip * (1 - RATCHET_DEPTH);
  const pitch = 360 / ratchet.teeth;
  const points = Array.from({ length: ratchet.teeth }, (_, i) => i * pitch).flatMap((at) => [polar(root, sense * at), polar(tip, sense * (at + RATCHET_STEEP * pitch))]);
  const hole = tip * 0.3;
  return `${outline(points)}M0 ${-hole}A${hole} ${hole} 0 1 0 0 ${hole}A${hole} ${hole} 0 1 0 0 ${-hole}Z`;
}

export interface ClickShape {
  /** 支点と、支点を原点とした輪郭。歯にかかる先は、角穴車の 12 時の谷にある */
  readonly pivot: Point;
  readonly points: readonly Point[];
  readonly path: string;
  /** 支点の、丸い頭の半径 */
  readonly head: number;
}

/** コハゼ。先が谷に入り、切り立った面を受け止める。 */
export function clickShape(winding: Winding): ClickShape {
  const { sense, ratchet } = winding;
  const tip = ratchetRadius(winding);
  const size = tip * 0.15;
  // 支点は、先が上下する中ほどの高さに置く。こうすると、先はほぼまっすぐ上下し、歯の斜面から離れない
  const level = 1 - RATCHET_DEPTH / 2;
  /** 角穴車の中心から見た、巻く向きへの位置と高さ（どちらも歯先の半径に対する比） */
  const at = (along: number, height: number): Point => [sense * tip * (CLICK_ARM + along), tip * (level - height)];
  // 先の下側は、歯の斜面より急に立ち上げる。残りは、歯先の外を通す
  const slant = Math.min(0.09, (0.6 * 2 * Math.PI) / ratchet.teeth);
  const points: readonly Point[] = [[0, -size], at(-0.14, 1.16), at(0, 1.03), at(0, 1 - RATCHET_DEPTH), at(-slant, 1.04), at(-0.7, 0.9), [0, size]];
  return { pivot: [-sense * tip * CLICK_ARM, -tip * level], points, path: outline(points), head: size * 1.25 };
}

/** コハゼが歯の斜面に押し上げられて傾く角度（度）。wound は、巻いた歯の数で、途中なら整数でない。 */
export function clickLift(winding: Winding, wound: number): number {
  const passed = wound - Math.floor(wound);
  // 斜面を登り切ると、切り立った面に沿って次の谷へ落ちる
  const climbed = Math.min(passed / (1 - RATCHET_STEEP), (1 - passed) / RATCHET_STEEP);
  return (-winding.sense * climbed * RATCHET_DEPTH) / CLICK_ARM / DEG;
}

// 脱進機の模式図。ガンギ車の歯先の半径を 100 とし、ガンギ車が時計回りのときの向きで描く。
// アンクルとテンプは 12 時の側に置く。反時計回りの機構では、左右を反転して使う。

export const BALANCE_RADIUS = 82;
/** アンクルの軸からテンプの軸までと、テンプの軸から振り石まで */
const FORK_TO_BALANCE = 71;
export const ROLLER_JEWEL = 12;
/** 立体の図での、振り石の半径 */
export const JEWEL_RADIUS = 3.8;
/** アンクルの、振り石を受ける先の形。原点はアンクルの軸 */
export const FORK_HORNS = 'M-9 -64L-4 -52L-4 -49L4 -49L4 -52L9 -64L7 -44L-7 -44Z';

export interface EscapementShape {
  /** ビート数が 0 のときの、ガンギ車の向き（度）。歯の 1 つが、入りヅメに止められている */
  readonly wheelStart: number;
  /** アンクルとテンプの軸の高さ（ガンギ車の中心が 0 で、上が負） */
  readonly forkY: number;
  readonly balanceY: number;
  /** 2 つのツメの輪郭と、腕の付くところ。原点はアンクルの軸 */
  readonly pallets: readonly [entry: Pallet, exit: Pallet];
}
export interface Pallet {
  readonly path: string;
  readonly hold: Point;
}

/** 脱進機の模式図を、輪列の図に重ねるときの縮尺。 */
export const escapementScale = ({ wheel }: Escapement): number => (wheel.diameter * SCALE) / 200;

/** ガンギ車が時計回りなら 1、反時計回りなら -1。模式図は時計回りで作ってあるので、-1 なら左右を反転する。 */
export const senseOf = ({ bodies, escapeBody }: MechanicalMovement): 1 | -1 => ((bodies[escapeBody]?.rate.num ?? 0n) < 0n ? -1 : 1);

/** テンプが balance 度のときの、図での振り石の中心。ガンギ車の位置が決まらなければ null */
export function jewelCenter(movement: MechanicalMovement, balance: number): Point | null {
  const { escapeBody, escapement } = movement;
  const center = bodyCenter(movement, escapeBody);
  if (center === null) return null;
  const [x, y] = add([0, escapementShape(escapement).balanceY], spin([0, ROLLER_JEWEL], balance));
  const scale = escapementScale(escapement);
  return add(center, spin([x * scale * senseOf(movement), y * scale], escapement.direction));
}

export function escapementShape({ wheel, fork }: Escapement): EscapementShape {
  const half = 180 / wheel.teeth;
  const impulse = half - fork.drop; // 歯がツメの斜面を押す間に、ガンギ車の回る角度
  // アンクルがまたぐ角度の半分。n + 1/2 歯ぶんにすると、片方のツメが外れたとき、もう片方が次の歯を受ける
  const span = Math.min((Math.round((63 * wheel.teeth) / 360 - 0.5) + 0.5) * half, 75); // 歯が 1〜2 枚だと、軸が無限に遠くなる
  const forkY = -100 / Math.cos(span * DEG);
  const reach = 100 * Math.tan(span * DEG); // アンクルの軸からツメまで

  // アンクルが中央から release 度のところで、ツメの角が歯先の円を離れる（解放の終わり）
  const swing = fork.travel / 2;
  const touch = fork.liftAngle / 2;
  const release = (swing * (touch - fork.unlockAngle)) / touch;
  const lift = reach * release * DEG;
  const depth = reach * (swing + release) * DEG - 0.55;
  const width = 100 * impulse * DEG * 0.965;
  const pallet = (from: number): Pallet => {
    const [x, y] = polar(100, from);
    const [sin, cos] = [Math.sin((from + impulse / 2) * DEG), Math.cos((from + impulse / 2) * DEG)];
    // along は歯の進む向き、out は外向き
    const at = (along: number, out: number): Point => [
      x + cos * along + sin * (out + lift),
      y + sin * along - cos * (out + lift) - forkY,
    ];
    return { path: outline([at(0, 0), at(width, -depth), at(width, 24), at(0, 24)]), hold: at(width / 2, 19) };
  };
  const wheelStart = -span - impulse / 2;
  return { wheelStart, forkY, balanceY: forkY - FORK_TO_BALANCE, pallets: [pallet(wheelStart), pallet(span - impulse / 2)] };
}

/** ガンギ車の輪郭（内側を抜く）。歯の 1 つが 12 時を向く。 */
export function escapeWheelPath(teeth: number): string {
  const pitch = 360 / teeth;
  const points = Array.from({ length: teeth }, (_, i) => i * pitch).flatMap((at) => [
    polar(74, at - 0.744 * pitch),
    polar(74, at - 0.5 * pitch),
    polar(97, at - 0.167 * pitch),
    polar(100, at),
    polar(74, at - 0.256 * pitch),
  ]);
  return `${outline(points)}M0 -62A62 62 0 1 0 0 62A62 62 0 1 0 0 -62Z`;
}

/** ヒゲゼンマイ。外の端は止まっていて、内の端はテンプと一緒に回る。 */
export function hairspringPath(balance: number, balanceY: number): string {
  return line(
    Array.from({ length: 151 }, (_, i) => {
      const along = i / 150;
      return add(polar(19 + 40 * along, 360 * 5 * along + balance * (1 - along)), [0, balanceY]);
    }),
  );
}
