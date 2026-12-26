import { type Push, type QuartzBeat, type QuartzMovement, type QuartzPose, REACH, turnAt, usualPush, whenComputable } from '../../engine';
import { bodyCenter, type Point, SCALE } from './geometry';
import type { PowerKey } from './parts';

// クオーツの、電気の部品とモーターの形（docs/architecture.md 5.21）。DOM を使わない。
// 時計の図では、機構に書かれた位置と大きさから作る。拡大図は、しくみを見せるための模式で、大きさの比は実物と違う。

/** 傾いた長方形。angle は、長いほうの辺の向き（度。右が 0°、時計回り） */
export interface Box {
  readonly center: Point;
  readonly width: number;
  readonly height: number;
  readonly angle: number;
}

export interface MotorShape {
  readonly battery: { readonly center: Point; readonly radius: number };
  readonly crystal: Box;
  readonly circuit: Box;
  readonly coil: Box;
  /** ローターの中心と、磁石の半径 */
  readonly rotor: { readonly center: Point; readonly radius: number };
  /** ステーターの輪郭。ローターの中心が原点で、コイルが上に来る向き。turn だけ回して置く */
  readonly stator: { readonly path: string; readonly corners: readonly Point[]; readonly bore: number; readonly turn: number };
  /** 電池と回路、回路と水晶、回路とコイルの両端をつなぐ線 */
  readonly wires: readonly (readonly Point[])[];
}

const scaled = ([x, y]: Point): Point => [x * SCALE, y * SCALE];
/** 図の右を 0° として、時計回りに回す */
export const turned = ([x, y]: Point, degrees: number): Point => {
  const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
  return [x * cos - y * sin, x * sin + y * cos];
};
const plus = ([a, b]: Point, [c, d]: Point): Point => [a + c, b + d];
/** center から to へ、length だけ進んだところ */
const toward = (center: Point, to: Point, length: number): Point => {
  const distance = Math.hypot(to[0] - center[0], to[1] - center[1]) || 1;
  return [center[0] + ((to[0] - center[0]) * length) / distance, center[1] + ((to[1] - center[1]) * length) / distance];
};
export const cornersOf = ({ center, width, height, angle }: Box): readonly Point[] =>
  ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => plus(center, turned([(x * width) / 2, (y * height) / 2], angle)));

/** ステーターの板の、ローターのまわりの半分の幅と、コイルへ伸びる腕の幅（mm）。機構に書かれていないので、図のために決めた */
const PLATE = 1.25;
const ARM = 1.1;
/** ローターとステーターの間（mm） */
const AIR_GAP = 0.15;

export function motorShape(movement: QuartzMovement): MotorShape {
  const { battery, crystal, circuit, coil, rotor, angle } = movement.motor;
  const center = bodyCenter(movement, movement.rotorBody) ?? [0, 0];
  const cell = { center: scaled(battery.position), radius: (battery.diameter * SCALE) / 2 };
  const box = ({ position, length, diameter }: Pick<typeof coil, 'position' | 'length' | 'diameter'>, turn: number): Box => ({ center: scaled(position), width: length * SCALE, height: diameter * SCALE, angle: turn });
  const winding = box(coil, angle);
  const fork = box(crystal, crystal.angle);
  const chip: Box = { center: scaled(circuit.position), width: circuit.size * SCALE, height: circuit.size * SCALE, angle: 0 };
  // コイルの芯は、両端の腕でステーターにつながる
  const far = Math.hypot(winding.center[0] - center[0], winding.center[1] - center[1]) / SCALE;
  const [outer, inner] = [coil.length / 2 + ARM / 2, coil.length / 2 - ARM / 2];
  const corners = ([[-outer, 0.3], [-PLATE * 1.3, PLATE], [PLATE * 1.3, PLATE], [outer, 0.3], [outer, -far], [inner, -far], [inner, -1], [PLATE * 1.3, -PLATE], [-PLATE * 1.3, -PLATE], [-inner, -1], [-inner, -far], [-outer, -far]] as const).map(scaled);
  const end = (side: 1 | -1): Point => plus(winding.center, turned([side * (coil.length / 2 - 0.2) * SCALE, 0], angle));
  // 回路からコイルへは、歯車の無い側を回す
  const [near, away] = [end(1), end(-1)];
  const inside = plus(center, turned([(inner - 0.4) * SCALE, 0.5 * SCALE], angle));
  return {
    battery: cell,
    crystal: fork,
    circuit: chip,
    coil: winding,
    rotor: { center, radius: (rotor.diameter * SCALE) / 2 },
    stator: { path: `M${corners.map((point) => point.map((value) => value.toFixed(2)).join(' ')).join('L')}Z`, corners: corners.map((point) => plus(center, turned(point, angle))), bore: (rotor.diameter / 2 + AIR_GAP) * SCALE, turn: angle },
    wires: [
      [toward(cell.center, chip.center, cell.radius * 0.9), chip.center],
      [chip.center, fork.center],
      [plus(chip.center, [0.4 * SCALE, -0.6 * SCALE]), plus(near, turned([0.6 * SCALE, 1.6 * SCALE], angle)), near],
      [plus(chip.center, [-0.4 * SCALE, -0.6 * SCALE]), inside, plus(away, turned([0.8 * SCALE, 1.2 * SCALE], angle)), away],
    ],
  };
}

/** いちばん外まで届くところの、図の原点からの距離。 */
export function motorReach({ battery, crystal, circuit, coil, stator }: MotorShape): number {
  const points = [...[crystal, circuit, coil].flatMap(cornersOf), ...stator.corners];
  return Math.max(Math.hypot(...battery.center) + battery.radius, ...points.map((point) => Math.hypot(...point)));
}

/** 部品の中心。ステーターは、ローターを囲む */
export const powerCenter = (shape: MotorShape, key: PowerKey): Point => (key === 'stator' ? shape.rotor.center : shape[key].center);

/** ローターの回る向き。文字盤の側から見て、時計回りなら 1 */
export const rotorSense = ({ bodies, rotorBody }: QuartzMovement): 1 | -1 => ((bodies[rotorBody]?.rate.num ?? 0n) < 0n ? -1 : 1);
/** N 極の向き（度。図の右が 0°、時計回り）。コイルを上に置いた図でのもので、時計の図では、さらに `motor.angle` だけ回す */
export const magnetAngle = (movement: QuartzMovement, { rotor }: QuartzPose): number => rotorSense(movement) * rotor;

/** 2 で割る回路の段の数。32,768 = 2¹⁵ */
export const STAGES = 15;
export type Lamp = 'on' | 'off' | 'blurred';
/** 1 段ごとの灯り。count は数えた振動の数、perDraw は、1 回の描画の間に数える数。その間に点いて消えることのある段は、見分けられない */
export const lampsAt = (count: number, perDraw: number): readonly Lamp[] =>
  Array.from({ length: STAGES }, (_, stage) => (perDraw >= 2 ** stage && perDraw > 1 ? 'blurred' : Math.floor(count / 2 ** stage) % 2 === 1 ? 'on' : 'off'));

/** 拡大図の、ステーターと腕の外側の枠・腕の間の窓・ローターの中心と半径・ローターの通る穴。単位は図の長さで、横は -125 から 125 */
export const CLOSEUP = {
  plate: { left: -104, right: 104, top: 60, bottom: 168 },
  gap: { left: -82, right: 82, top: 72, bottom: 94 },
  coil: { left: -62, right: 62, top: 55, bottom: 77 },
  rotor: { center: [0, 131], radius: 28 },
  bore: 32,
} as const;
/** 磁石の止まる向きを決める、穴の切り欠き。深さと、幅の半分（度） */
const NOTCH = { depth: 5, spread: 13 } as const;

/** 拡大図のステーター。切り欠きは、止まった磁石の向きと直角のところにある（磁石は、すき間のせまいほうを向く） */
export function closeupStator(movement: QuartzMovement): string {
  const { plate, gap, rotor, bore } = CLOSEUP;
  const box = ({ left, right, top, bottom }: typeof plate | typeof gap): string => `M${left} ${top}H${right}V${bottom}H${left}Z`;
  const notch = rotorSense(movement) * (movement.motor.stator.rest + 90);
  const edge = Array.from({ length: 180 }, (_, i) => {
    const angle = i * 2;
    const off = Math.abs(((((angle - notch) % 180) + 270) % 180) - 90);
    const radius = bore + NOTCH.depth * Math.max(0, 1 - (off / NOTCH.spread) ** 2);
    return plus(rotor.center, turned([radius, 0], angle)).map((value) => value.toFixed(2)).join(' ');
  });
  return `${box(plate)}${box(gap)}M${edge.join('L')}Z`;
}

/** 電流の線を描く長さ（秒）。収まる段階の終わりまで。押し直すビートでは、その 2 倍で、押し直す段階の終わりまで */
export const WAVE = REACH / 4;
/** 線を描く点の数 */
const POINTS = 256;
export interface Sample {
  readonly at: number;
  /** パルスの向きを正とした電流（A） */
  readonly current: number;
}
/** パルスの始まりから reach 秒までの、コイルの電流。 */
export const waveOf = (movement: QuartzMovement, push: Push, reach = WAVE): readonly Sample[] =>
  Array.from({ length: POINTS + 1 }, (_, i) => {
    const at = (reach * i) / POINTS;
    return { at, current: turnAt(movement, push, at).current };
  });

/** 拡大図の電流の線の、横軸の両端と、0 と 500 µA の高さ */
export const PLOT = { left: -100, right: 121, zero: 256, scale: 500e-6, top: 217 } as const;
/** 電流の線の上の点。横軸の右の端が、reach 秒 */
export const plotAt = ({ at, current }: Sample, reach = WAVE): Point => [PLOT.left + ((PLOT.right - PLOT.left) * at) / reach, PLOT.zero - ((PLOT.zero - PLOT.top) * current) / PLOT.scale];
export const plotPath = (samples: readonly Sample[], reach = WAVE): string => `M${samples.map((sample) => plotAt(sample, reach).map((value) => value.toFixed(2)).join(' ')).join('L')}`;

/** 電流の線の、比べ方（5.21）。against は、破線が何か。reversed: 向きの合わないパルス、usual: ふつうのとき */
export interface Compared {
  readonly dashed: Push;
  readonly against: 'reversed' | 'usual';
  /** 横軸の長さ（秒） */
  readonly reach: number;
}

/** そのビートのパルスを、何と比べるか。ふつうの条件で向きも合っていれば、向きの合わないパルス。違えば、同じ出し方の、ふつうのとき */
export function comparedWave(movement: QuartzMovement, { push, pulse }: Pick<QuartzBeat, 'push' | 'pulse'>): Compared {
  const usual = usualPush(movement, push);
  const same = push.aligned && push.voltage === usual.voltage && push.load === usual.load;
  const reach = pulse.resent ? WAVE * 2 : WAVE;
  return same ? { dashed: { ...push, aligned: false, resend: null }, against: 'reversed', reach } : { dashed: usual, against: 'usual', reach };
}
/** 比べる線の形。その条件のパルスを計算できない機構では、線を省くので null（5.22） */
export const dashedPath = (movement: QuartzMovement, { dashed, reach }: Compared): string | null => whenComputable(() => plotPath(waveOf(movement, dashed, reach), reach));
