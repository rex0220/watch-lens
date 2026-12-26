import type { Control, HeartCam, MechanicalMovement } from '../../engine';
import { BALANCE_RADIUS, balanceCenter, COLUMN_TEETH, escapementScale, extentOf, LABEL_SIZE, type Point, polar, RIM, SCALE, widthOf } from './geometry';
import { CONTROL_KEYS, type ControlKey } from './parts';

// ストップウォッチのボタンのしくみの、形と動き（docs/architecture.md 5.16）。DOM を使わない。
// 長さは図の長さ（10 が 1 mm）、角度は度で、12 時が 0°、時計回り。ハンマーとレバーは、支点のまわりの回転だけで動かす。

const DEG = Math.PI / 180;
/** −180° 以上 180° 未満に直す */
const wrapped = (degrees: number): number => ((((degrees + 180) % 360) + 360) % 360) - 180;
const minus = ([a, b]: Point, [c, d]: Point): Point => [a - c, b - d];
const distance = (from: Point, to: Point): number => Math.hypot(...minus(to, from));
const spin = ([x, y]: Point, degrees: number): Point => {
  const [sin, cos] = [Math.sin(degrees * DEG), Math.cos(degrees * DEG)];
  return [x * cos - y * sin, x * sin + y * cos];
};
/** pivot のまわりに回す */
const around = (pivot: Point, point: Point, degrees: number): Point => {
  const [x, y] = spin(minus(point, pivot), degrees);
  return [pivot[0] + x, pivot[1] + y];
};
const placed = ([x, y]: readonly [number, number]): Point => [x * SCALE, y * SCALE];

/** 柱の幅の半分（柱の間隔に対する比）と、柱の内側の半径（外側に対する比） */
const COLUMN_HALF = 16 / 72;
export const COLUMN_INNER = 0.65;
/** ハンマーとレバーの、柱に乗るつめの先の丸みと、レバーがテンプの縁に触れる先の丸みの半径 */
export const NOSE_RADIUS = 0.7;
export const TIP_RADIUS = 1.5;
/** テンプの縁の、中心の線から外側までの太さ（拡大図の線の幅の半分）。レバーはここに触れる */
const RIM_HALF = 3.5;
/** ボタンの棒は、右側の歯を、この向きのところから真横まで、まっすぐ下へ押す（1 押しで回る角度は、1 歯ぶん） */
const PUSH_RADIUS = 14;
/** 離れたハンマーの面から、いちばん出たハートの先までのすき間 */
const CLEARANCE = 1;

/** ハートカムの半径。谷からの角度（−180〜180°）に比例して増える */
export const heartRadius = ({ low, high }: HeartCam, degrees: number): number => SCALE * (low + ((high - low) * Math.abs(degrees)) / 180);

/** 平らな面で lean 度（0〜180）傾いたハートを押すときの、中心から面までの距離。lean が大きいほど大きい */
export function heartReach({ low, high }: HeartCam, lean: number): number {
  const grow = (high - low) / Math.PI;
  const tilt = lean * DEG;
  // 半径 × cos がいちばん大きくなる向きを、面の向きから over だけ先とする。いちばん大きいところなので、over の小さな誤差は、2 乗でしか効かない
  let over = 0;
  for (let i = 0; i < 16; i += 1) over = Math.atan(grow / (low + grow * (tilt + over)));
  const at = Math.min(tilt + over, Math.PI); // 山のとがった先より向こうは、低くなる
  return SCALE * (low + grow * at) * Math.cos(at - tilt);
}

/** 面までの距離が gap のとき、ハートの傾ける角度（0〜180） */
function leanAt(heart: HeartCam, gap: number): number {
  let [least, most] = [0, 180];
  for (let i = 0; i < 50; i += 1) {
    const middle = (least + most) / 2;
    if (heartReach(heart, middle) < gap) least = middle;
    else most = middle;
  }
  return (least + most) / 2;
}

/** ハンマーの面 1 つ。ハートの中心と、押し切った姿での、面の触れるところ */
export interface HammerFace {
  readonly heart: HeartCam;
  /** 針とハートの軸の番号 */
  readonly body: number;
  readonly center: Point;
  readonly pushed: Point;
}

export interface ControlShape {
  readonly column: {
    readonly center: Point;
    readonly radius: number;
    readonly columns: number;
    /** 1 回押すと回る角度と、柱の幅の半分の角度 */
    readonly step: number;
    readonly half: number;
    /** 押した回数が 0 のときの、柱の 1 本目の向き */
    readonly start: number;
  };
  readonly hammer: {
    readonly pivot: Point;
    /** 面の外向き（ハートの中心から面へ）の向き */
    readonly outward: number;
    /** 押し切った姿から、離れた姿まで回る角度（符号つき） */
    readonly lift: number;
    /** 押し切った姿での、つめの先の丸みの中心 */
    readonly nose: Point;
    /** 秒針、分針の順 */
    readonly faces: readonly [HammerFace, HammerFace];
  };
  readonly lever: {
    readonly pivot: Point;
    /** テンプを押さえた姿から、離れた姿まで回る角度（符号つき） */
    readonly lift: number;
    /** 押さえた姿での、つめの先と、テンプの縁に触れる先の、丸みの中心 */
    readonly nose: Point;
    readonly tip: Point;
  };
  /** テンプの中心と、縁の外側の半径 */
  readonly balance: { readonly center: Point; readonly radius: number };
  /** ボタンの棒。12 時の外側の頭から、コラムホイールの歯を押す先（押す前の位置）まで */
  readonly pusher: { readonly rim: number; readonly tip: Point; readonly travel: number };
}

/** ハンマーを、押し切った姿から degrees 回したときの、ハートの中心から面までの距離 */
export function faceGap({ pivot, outward }: Pick<ControlShape['hammer'], 'pivot' | 'outward'>, { center, pushed }: HammerFace, degrees: number): number {
  const [x, y] = minus(around(pivot, pushed, degrees), center);
  const [nx, ny] = polar(1, outward + degrees);
  return x * nx + y * ny;
}

const shapes = new WeakMap<Control, ControlShape>();

/** ボタンのしくみの形。機構ごとに 1 回だけ求める。ストップウォッチでなければ null */
export function controlShape(movement: MechanicalMovement): ControlShape | null {
  const { control } = movement;
  if (control === null) return null;
  const known = shapes.get(control);
  if (known !== undefined) return known;
  const made = shapeOf(movement, control);
  shapes.set(control, made);
  return made;
}

function shapeOf(movement: MechanicalMovement, { columnWheel, hammer, lever, hearts }: Control): ControlShape {
  const center = placed(columnWheel.position);
  const radius = (columnWheel.diameter * SCALE) / 2;
  const step = 360 / (columnWheel.columns * 3);
  const noseAt = (toward: number): Point => {
    const [x, y] = polar(radius + NOSE_RADIUS, toward);
    return [center[0] + x, center[1] + y];
  };

  const pivot = placed(hammer.position);
  const outward = hammer.push - 180;
  const faces = hearts.map(({ heart, body }): HammerFace => {
    const position = movement.bodies[body]?.position;
    if (!position) throw new Error('針の軸の位置が決まっていません（compileMovement が確かめる）');
    const at: Point = [position.x * SCALE, position.y * SCALE];
    const [x, y] = polar(heartReach(heart, 0), outward);
    return { heart, body, center: at, pushed: [at[0] + x, at[1] + y] };
  }) as unknown as readonly [HammerFace, HammerFace];
  const gapOf = (face: HammerFace, degrees: number): number => faceGap({ pivot, outward }, face, degrees);
  // 離れる向きは、面がハートから遠ざかる向き。どちらの面も、ハートがどちらを向いていても当たらないところまで回す
  const away = gapOf(faces[0], 1) > gapOf(faces[0], -1) ? 1 : -1;
  const clear = (degrees: number): boolean => faces.every((face) => gapOf(face, away * degrees) >= face.heart.high * SCALE + CLEARANCE);
  let [least, most] = [0, 45];
  for (let i = 0; i < 40; i += 1) {
    const middle = (least + most) / 2;
    if (clear(middle)) most = middle;
    else least = middle;
  }
  const lift = away * most;

  const hub = placed(lever.position);
  const middle = balanceCenter(movement);
  if (middle === null) throw new Error('テンプの位置が決まっていません（compileMovement が確かめる）');
  const rim = (BALANCE_RADIUS + RIM_HALF) * escapementScale(movement.escapement);
  const free = noseAt(lever.nose);
  // 押さえるとき、つめは柱の間（コラムホイールの中心の側）へ入る
  const hold = distance(center, around(hub, free, 1)) < distance(center, around(hub, free, -1)) ? 1 : -1;
  // 支点から縁に引いた接線の触れるところ。2 つのうち、離れるときに縁から遠ざかるほう
  const [far, near] = [distance(hub, middle), rim + TIP_RADIUS];
  const toward = (Math.atan2(middle[0] - hub[0], -(middle[1] - hub[1])) * 180) / Math.PI;
  const spread = (Math.asin(near / far) * 180) / Math.PI;
  const [x, y] = polar(Math.sqrt(far ** 2 - near ** 2), toward - hold * spread);

  return {
    column: { center, radius, columns: columnWheel.columns, step, half: (360 / columnWheel.columns) * COLUMN_HALF, start: hammer.nose - 1.5 * step },
    hammer: { pivot, outward, lift, nose: around(pivot, noseAt(hammer.nose), -lift), faces },
    lever: { pivot: hub, lift: -hold * lever.swing, nose: around(hub, free, hold * lever.swing), tip: [hub[0] + x, hub[1] + y] },
    balance: { center: middle, radius: rim },
    pusher: pusherOf(center, radius, step, extentOf(movement) * RIM),
  };
}

function pusherOf(center: Point, radius: number, step: number, rim: number): ControlShape['pusher'] {
  const reach = (radius * PUSH_RADIUS) / 12;
  const [x, y] = polar(reach, 90 - step);
  return { rim, tip: [center[0] + Math.max(x, reach * 0.94), center[1] + y], travel: -y };
}

/** ハンマーとレバーが、柱に乗って離れているか。押した回数だけで決まる（AD-24） */
export const hammerLifted = (pushes: number): boolean => pushes % 3 !== 0;
export const leverLifted = (pushes: number): boolean => pushes % 3 === 1;

/** ボタンを押したときの動きを見せる秒数 */
export const PRESS_SECONDS = 0.3;
/** ボタンの棒と、コラムホイールと、レバーの動き終わるところ、ハンマーが針を押しに動き始めるところ（全体に対する比） */
const PUSHED = 0.4;
const FALLING = 0.2;

const eased = (share: number): number => {
  const at = Math.min(Math.max(share, 0), 1);
  return at * at * (3 - 2 * at); // 初めと終わりは、ゆっくり
};
const between = (from: number, to: number, share: number): number => from + (to - from) * share;
/**
 * 動きの share（0〜1）での、コラムホイールとレバー、針を押すハンマーの進み具合。レバーは早く動かし終える。テンプは、触れたとたんに止まるため。
 * ハンマーが離れるときは、レバーと一緒に動かす。遅らせると、回り出した針のハートに当たる。
 */
const turnedAt = (share: number): number => eased(share / PUSHED);
const struckAt = (share: number): number => eased((share - FALLING) / (1 - FALLING));

/** ボタンのしくみの姿。どれも、形（ControlShape）からの回転の角度 */
export interface ControlPose {
  readonly column: number;
  readonly hammer: number;
  readonly lever: number;
  /** ボタンの押し込み（0〜1） */
  readonly button: number;
}

/** pushes 回目に押したときの動きの、share（0〜1）まで進んだ姿。share が 1 なら、動き終えた姿 */
export function controlPose({ column, hammer, lever }: ControlShape, pushes: number, share: number): ControlPose {
  const before = Math.max(0, pushes - 1);
  const [turned, struck] = [turnedAt(share), struckAt(share)];
  const [lifted, freed] = [(count: number) => (hammerLifted(count) ? hammer.lift : 0), (count: number) => (leverLifted(count) ? lever.lift : 0)];
  return {
    column: column.step * between(before, pushes, turned),
    hammer: between(lifted(before), lifted(pushes), hammerLifted(pushes) ? turned : struck),
    lever: between(freed(before), freed(pushes), turned),
    button: share < PUSHED ? turned : 1 - eased((share - PUSHED) / (1 - PUSHED)),
  };
}

const point = ([x, y]: Point): string => `${x.toFixed(2)} ${y.toFixed(2)}`;
const polyline = (points: readonly Point[]): string => `M${points.map(point).join('L')}`;

/** ハートの輪郭。軸が原点で、針が 0 を指すとき、谷がハンマーの面を向く */
export const heartPath = (heart: HeartCam, outward: number): string =>
  `${polyline(Array.from({ length: 121 }, (_, i) => -180 + i * 3).map((at) => polar(heartRadius(heart, at), outward + at)))}Z`;

/** コラムホイールの歯の輪郭と、柱（扇形）の輪郭。中心が原点で、押した回数が 0 の姿 */
export function columnPaths({ radius, columns, step, half, start }: ControlShape['column']): { readonly teeth: string; readonly columns: string } {
  // 押される側（反時計回りの側）の面が、切り立っている。歯の 1 つは、ボタンの棒の先にある
  const teeth = Array.from({ length: columns * 3 }, (_, i) => 90 - step + i * step).flatMap((at) => [polar(radius + 0.6, at - step * 0.12), polar(radius + COLUMN_TEETH, at)]);
  const inner = radius * COLUMN_INNER;
  const column = (at: number): string => {
    const [a, b, c, d] = [polar(radius, at - half), polar(radius, at + half), polar(inner, at + half), polar(inner, at - half)];
    return `M${point(a)}A${radius} ${radius} 0 0 1 ${point(b)}L${point(c)}A${inner} ${inner} 0 0 0 ${point(d)}Z`;
  };
  return { teeth: `${polyline(teeth)}Z`, columns: Array.from({ length: columns }, (_, i) => column(start + (360 / columns) * i)).join('') };
}

/** 支点のまわりに回る部品の形。支点が原点。arms は太い腕、faces はハートを押す面、hook は柱に乗る細いつめ */
export interface ArmPaths {
  readonly arms: string;
  readonly faces: string;
  readonly hook: string;
}

/** ハンマー。押し切った姿 */
export function hammerPaths({ hammer: { pivot, outward, nose, faces }, column }: ControlShape): ArmPaths {
  const [back, along] = [polar(1, outward), polar(1, outward + 90)];
  const from = (base: Point, out: number, side: number): Point => {
    const [x, y] = minus(base, pivot);
    return [x + back[0] * out + along[0] * side, y + back[1] * out + along[1] * side];
  };
  const [second, minute] = faces.map(({ pushed }) => pushed) as unknown as readonly [Point, Point];
  // つめは、コラムホイールの外から、柱へまっすぐ入る
  const [away, tip] = [minus(nose, column.center), minus(nose, pivot)];
  const long = Math.hypot(...away) || 1;
  const out: Point = [away[0] / long, away[1] / long];
  const side = Math.sign(-(tip[0] * -out[1] + tip[1] * out[0])) || 1;
  const bend = (far: number, wide: number): Point => [tip[0] + out[0] * far - out[1] * wide * side, tip[1] + out[1] * far + out[0] * wide * side];
  return {
    arms: `${polyline([[0, 0], from(minute, 9, 0), from(second, 7, 0)])}${polyline([[0, 0], bend(9, 7)])}${polyline([from(second, 7, 0), from(second, 2, 0)])}${polyline([from(minute, 9, 0), from(minute, 2, 0)])}`,
    faces: `${polyline([from(second, 1, -9), from(second, 1, 9)])}${polyline([from(minute, 1, -6), from(minute, 1, 6)])}`,
    hook: polyline([bend(9, 7), bend(7, 0.6), tip]),
  };
}

/** 止めるレバー。テンプを押さえた姿 */
export function leverPaths({ lever: { pivot, nose, tip }, column }: ControlShape): ArmPaths {
  const away = minus(nose, column.center);
  const long = Math.hypot(...away) || 1;
  const end = minus(nose, pivot);
  const bend: Point = [end[0] + (away[0] / long) * 7, end[1] + (away[1] / long) * 7];
  return { arms: polyline([bend, [0, 0], minus(tip, pivot)]), faces: '', hook: polyline([bend, end]) };
}

/** ボタンの棒。頭は 12 時の外側にあり、棒は横へ折れて、コラムホイールの歯の上に出る。押し込みが 0 の姿 */
export function pusherPaths({ pusher: { rim, tip }, column }: ControlShape): { readonly rod: string; readonly head: string } {
  const level = column.center[1] - column.radius - COLUMN_TEETH - 5;
  return { rod: polyline([[0, -rim - 6], [0, level], [tip[0], level], tip]), head: `M-10 ${(-rim - 6).toFixed(2)}h20v-5a3 3 0 0 0 -3 -3h-14a3 3 0 0 0 -3 3Z` };
}

/** 正面の図での、名前の置き場所（文字の中心）。コラムホイールは図の中心の側、ハンマーとレバーは支点の外側に書く */
export function controlLabels(movement: MechanicalMovement, nameOf: (key: ControlKey) => string): readonly { readonly key: ControlKey; readonly name: string; readonly at: Point }[] {
  const shape = controlShape(movement);
  if (shape === null) return [];
  const { column, hammer, lever } = shape;
  const spots: Readonly<Record<ControlKey, readonly [center: Point, reach: number, side: number]>> = {
    column: [column.center, column.radius + COLUMN_TEETH, -Math.sign(column.center[0])],
    hammer: [hammer.pivot, 3.7, Math.sign(hammer.pivot[0])],
    lever: [lever.pivot, 3.7, Math.sign(lever.pivot[0])],
  };
  return CONTROL_KEYS.map((key) => {
    const [name, [[x, y], reach, side]] = [nameOf(key), spots[key]];
    return { key, name, at: [x + side * (reach + 2 + (widthOf(name) * LABEL_SIZE) / 2), y] };
  });
}

/** ハンマーがハートに触れるところを探すきざみの数 */
const SWEEP = 120;

/** ハンマーの面 1 つが、ハートに触れるところ */
export interface Touch {
  readonly face: HammerFace;
  /** 触れるまでの針の角度（−180° 以上 180° 未満） */
  readonly start: number;
  /** 触れるときの、ハンマーの角度（押し切った姿からの回転） */
  readonly at: number;
  /** ハートの回る側。1 は反時計回り。触れたときの、面から見たハートの向きで決まる */
  readonly side: 1 | -1;
}

/** 離れた姿からハンマーを下ろして、ハートに初めて触れるところ。angle は、針の角度 */
export function touchOf(hammer: ControlShape['hammer'], face: HammerFace, angle: number): Touch {
  const start = wrapped(angle);
  const touches = (degrees: number): boolean => heartReach(face.heart, Math.abs(wrapped(start - degrees))) >= faceGap(hammer, face, degrees);
  const at = (share: number): number => hammer.lift * (1 - share);
  let step = 1;
  while (step < SWEEP && !touches(at(step / SWEEP))) step += 1;
  let [before, after] = [(step - 1) / SWEEP, step / SWEEP];
  for (let i = 0; i < 40; i += 1) {
    const middle = (before + after) / 2;
    if (touches(at(middle))) after = middle;
    else before = middle;
  }
  // とがった先をちょうど押したとき（180°）は、時計回りに回す
  return { face, start, at: at(after), side: wrapped(start - at(after)) > 0 ? 1 : -1 };
}

/** ハンマーが reached の角度まで動いたときの、針の角度。面が触れるまでは動かさず、その後は、面までの距離から求める */
export const struckAngle = (hammer: ControlShape['hammer'], { face, start, at, side }: Touch, reached: number): number =>
  Math.abs(reached) > Math.abs(at) ? start : side * leanAt(face.heart, faceGap(hammer, face, reached)) + reached;

/** 0 に戻すときに触れるところ（秒針、分針の順）。from は、動き始める前の、すべての軸の角度 */
export const touchesOf = ({ hammer }: ControlShape, from: readonly number[]): readonly Touch[] => hammer.faces.map((face) => touchOf(hammer, face, from[face.body] ?? 0));

/** 0 に戻し始めてから share（0〜1）まで進んだときの、針の軸の角度（軸の番号 → 度） */
export function zeroing({ hammer }: ControlShape, touches: readonly Touch[], share: number): ReadonlyMap<number, number> {
  const reached = between(hammer.lift, 0, struckAt(share));
  return new Map(touches.map((touch) => [touch.face.body, struckAngle(hammer, touch, reached)]));
}

/** 0 に戻すと、針が何度回るか。時計回りが正 */
export const turnOf = ({ start, side }: Touch): number => {
  const angle = (start + 360) % 360;
  return angle === 0 ? 0 : side === -1 ? 360 - angle : -angle;
};
