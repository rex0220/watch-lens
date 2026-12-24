import { degrees, radians } from './angle';
import type { Escapement, Movement } from './movement/compile';
import { fractionOfTurn } from './ratio';
import { isUnwound, springTorque, type State } from './state';

// 1 ビート（テンプの折り返しから折り返しまで）の計算（docs/architecture.md 4.4・4.5）。
// トルクが一定の区間に分け、それぞれを減衰振動の式で解く。計算の中の角度は、すべてラジアン。

/** 1 ビートの中の段階（ESC-01）。静止は 2 回あり、解放の前を rest、落下の後を hold とする。 */
export type Phase = 'rest' | 'unlock' | 'impulse' | 'drop' | 'hold';

/** 止まっている理由（ENG-06・ESC-04）。 */
export type StopReason =
  | 'mainspring-empty'
  /** 解放の角度に届かない */
  | 'unlock-not-reached'
  /** 解放の抵抗を越えられない */
  | 'unlock-blocked'
  /** 衝撃の区間を抜けられない */
  | 'impulse-incomplete'
  /** 振り当たりなど、このモデルでは計算できない動きになる */
  | 'out-of-model';

/** テンプの角度（ラジアン）と角速度（ラジアン/秒）。 */
interface Swing {
  readonly angle: number;
  readonly velocity: number;
}

/** トルクが一定の区間。角度と角速度は、区間の初めの値。 */
export interface Segment extends Swing {
  readonly phase: Phase;
  /** ビートの初めからの時刻（秒） */
  readonly from: number;
  readonly seconds: number;
  /** テンプにかかるトルク（N·m） */
  readonly torque: number;
}

export interface Beat {
  readonly start: State;
  /** テンプの振れる向き。ガンギ車の回る向きが 1 */
  readonly direction: 1 | -1;
  /** 段階の順に 5 つ */
  readonly segments: readonly Segment[];
  readonly seconds: number;
  readonly next: State;
}

/** トルクが一定のまま seconds 秒たったときの、テンプの角度と角速度。 */
function swingAfter({ stiffness, omega0, gamma, omegaD }: Escapement, from: Swing, torque: number, seconds: number): Swing {
  const rest = torque / stiffness; // つり合う角度
  const x = from.angle - rest;
  const decay = Math.exp(-gamma * seconds);
  const cos = Math.cos(omegaD * seconds);
  const sin = Math.sin(omegaD * seconds);
  return {
    angle: rest + decay * (x * cos + ((from.velocity + gamma * x) / omegaD) * sin),
    velocity: decay * (from.velocity * cos - ((gamma * from.velocity + omega0 ** 2 * x) / omegaD) * sin),
  };
}

/** トルクが一定のまま進んで、次に折り返すまでの秒数。 */
function secondsToTurn({ stiffness, omega0, gamma, omegaD }: Escapement, from: Swing, torque: number): number {
  const x = from.angle - torque / stiffness;
  const phase = Math.atan2(from.velocity * omegaD, gamma * from.velocity + omega0 ** 2 * x);
  return (phase > 0 ? phase : phase + Math.PI) / omegaD; // 折り返しから始めるなら、半周期
}

/** target の角度に着く時刻を、二分法で求める（AD-13）。turn 秒までに着くことは、確かめてあるものとする。 */
function secondsTo(escapement: Escapement, from: Swing, torque: number, target: number, direction: number, turn: number): number {
  if (from.angle === target) return 0;
  let before = 0;
  let after = turn;
  for (;;) {
    const middle = (before + after) / 2;
    if (!(middle > before && middle < after)) return after; // 小数で表せる、いちばん近いところまで縮んだ
    if (direction * (swingAfter(escapement, from, torque, middle).angle - target) < 0) before = middle;
    else after = middle;
  }
}

/**
 * トルクだけでつり合う角度の上限（ラジアン）。これより強いトルクは、角度が小数の丸めに埋もれるので計算しない。
 * 結果は計算しなくても決まる。どの区間も 1 度以上あるので、解放なら必ず止められ、衝撃なら必ず振り当たりになる（4.4）。
 */
const MAX_REST = 1e4;

/** 状態から 1 ビート進める。進めなければ、その理由。 */
export function beatFrom(movement: Movement, state: State): Beat | StopReason {
  if (isUnwound(movement, state)) return 'mainspring-empty';
  const { escapement } = movement;
  const { wheel, fork, impulseRatio, maxSwing } = escapement;
  const direction = state.swing > 0 ? -1 : 1;
  const wheelTorque = springTorque(movement, state) * (movement.bodies[movement.escapeBody]?.torqueRatio ?? 0);
  const touch = radians(fork.liftAngle / 2); // 振り石がアンクルに触れている角度の、片側

  const segments: Segment[] = [];
  let at: Swing = { angle: state.swing, velocity: 0 };
  let from = 0;
  const add = (phase: Phase, torque: number, seconds: number): void => {
    segments.push({ phase, from, seconds, torque, angle: at.angle, velocity: at.velocity });
    from += seconds;
  };

  // 終わりの角度は、テンプが振れてくる側を正として書く
  const stages = [
    { phase: 'rest', torque: 0, end: touch, failure: 'unlock-not-reached' },
    { phase: 'unlock', torque: -fork.unlockRatio * wheelTorque, end: touch - radians(fork.unlockAngle), failure: 'unlock-blocked' },
    { phase: 'impulse', torque: impulseRatio * wheelTorque, end: -touch, failure: 'impulse-incomplete' },
  ] as const;
  for (const { phase, torque: push, end, failure } of stages) {
    const torque = direction * push;
    const target = -direction * end;
    if (Math.abs(torque) > MAX_REST * escapement.stiffness) return phase === 'unlock' ? failure : 'out-of-model';
    const turn = secondsToTurn(escapement, at, torque);
    const furthest = swingAfter(escapement, at, torque, turn).angle;
    if (direction * (target - at.angle) < 0 || direction * (furthest - target) < 0) return failure;
    const seconds = secondsTo(escapement, at, torque, target, direction, turn);
    add(phase, torque, seconds);
    at = { angle: target, velocity: swingAfter(escapement, at, torque, seconds).velocity };
  }

  // 落下と、その後の静止。どちらもテンプは自由に振れるので、折り返しまでを 1 つの式で解く
  const free = secondsToTurn(escapement, at, 0);
  const swing = swingAfter(escapement, at, 0, free).angle;
  const drop = Math.sqrt((2 * radians(fork.drop) * wheel.inertia) / wheelTorque);
  if (!(drop < free && Math.abs(swing) <= maxSwing)) return 'out-of-model';
  const landed = swingAfter(escapement, at, 0, drop);
  add('drop', 0, drop);
  at = landed;
  add('hold', 0, free - drop);

  const beat = state.beat + 1;
  if (!Number.isSafeInteger(beat)) throw new RangeError('数えられるビート数を超えました');
  const next = Object.freeze({ beat, wound: state.wound, swing, elapsed: state.elapsed + from });
  return { start: state, direction, segments, seconds: from, next };
}

/** ビートの中の 1 点の姿。図に使うので、角度は度で表す。 */
export interface Pose {
  readonly phase: Phase;
  /** テンプの角度と角速度（度、度/秒）、アンクルの角度（度）。どれも、ガンギ車の回る向きが正 */
  readonly balance: number;
  readonly balanceVelocity: number;
  readonly fork: number;
  /** ガンギ車が、1 ビートぶんのどこまで回ったか（0〜1） */
  readonly progress: number;
  /** 軸の角度（0° 以上 360° 未満、時計回り）。順番は `movement.bodies` と同じ */
  readonly bodies: readonly number[];
}

/** すべての軸の角度。beat 回のビートの後、さらに 1 ビートぶんの progress（0〜1）だけ回ったところ。 */
function bodyAngles({ bodies }: Movement, beat: number, progress: number): readonly number[] {
  // 回転の比が大きい軸でも、ビートの境目で角度が飛ばないように、progress も分数にして、整数の部分を除いてから小数へ直す
  const parts = 2n ** 53n;
  const beats = BigInt(beat) * parts + BigInt(Math.round(progress * Number(parts)));
  return bodies.map(({ rate }) => fractionOfTurn({ num: rate.num * beats, den: rate.den * parts }) * 360);
}

/** 止まっているときの姿。アンクルは、歯を止めている側に倒れている。 */
export function restingPose(movement: Movement, { beat, swing }: State): Pose {
  return {
    phase: 'rest',
    balance: degrees(swing),
    balanceVelocity: 0,
    fork: (-Math.sign(swing) * movement.escapement.fork.travel) / 2,
    progress: 0,
    bodies: bodyAngles(movement, beat, 0),
  };
}

/** ビートの初めから seconds 秒の姿。区間の境目では、後の区間とする。範囲の外は、端に合わせる。 */
export function poseAt(movement: Movement, beat: Beat, seconds: number): Pose {
  const { escapement } = movement;
  const { fork, wheel } = escapement;
  const time = Math.min(Math.max(seconds, 0), beat.seconds);
  const segment = beat.segments.filter(({ from }) => from <= time).at(-1);
  if (segment === undefined) throw new Error('区間がありません');
  const inside = time - segment.from;
  const { angle, velocity } = swingAfter(escapement, segment, segment.torque, inside);
  const balance = degrees(angle);

  const touch = fork.liftAngle / 2;
  const dropShare = fork.drop / (180 / wheel.teeth); // ガンギ車が 1 ビートに回る角度のうち、落下のぶん
  const pushed = (touch - fork.unlockAngle + beat.direction * balance) / (fork.liftAngle - fork.unlockAngle);
  const progress = {
    rest: 0,
    unlock: 0,
    impulse: (1 - dropShare) * Math.min(Math.max(pushed, 0), 1),
    drop: 1 - dropShare + dropShare * (inside / segment.seconds) ** 2,
    hold: 1,
  }[segment.phase];
  return {
    phase: segment.phase,
    balance,
    balanceVelocity: degrees(velocity),
    fork: (-Math.min(Math.max(balance, -touch), touch) * fork.travel) / fork.liftAngle,
    progress,
    bodies: bodyAngles(movement, beat.start.beat, progress),
  };
}

/** 1 ビートでの、テンプのエネルギーの出入り（J）。 */
export interface BeatEnergy {
  /** 衝撃で得た仕事 */
  readonly impulse: number;
  /** 解放に使った仕事 */
  readonly unlock: number;
  /** 摩擦の損失。差し引きでなく、`∫ c·ω² dt` を数値積分で求める */
  readonly friction: number;
  /** テンプのエネルギーの増減 */
  readonly change: number;
  /** 合わないぶん: impulse − unlock − friction − change（ESC-02） */
  readonly residual: number;
}

/** 8 点のガウス・ルジャンドル求積の、点（中心からの距離）と重み。 */
const NODES = [
  [0.1834346424956498, 0.362683783378362],
  [0.525532409916329, 0.3137066458778873],
  [0.7966664774136267, 0.2223810344533745],
  [0.9602898564975363, 0.1012285362903763],
] as const;
/** 摩擦の積分で、1 つの区間を分ける数。区間は長くても半周期なので、これで小数の丸めの大きさまで合う（4.5） */
const PIECES = 4;

/** 1 つの区間での摩擦の損失。 */
function frictionIn(escapement: Escapement, segment: Segment): number {
  const half = segment.seconds / (2 * PIECES);
  let sum = 0;
  for (let piece = 0; piece < PIECES; piece += 1) {
    for (const [distance, weight] of NODES) {
      for (const side of [-1, 1]) {
        const seconds = half * (2 * piece + 1 + side * distance);
        sum += weight * swingAfter(escapement, segment, segment.torque, seconds).velocity ** 2;
      }
    }
  }
  return escapement.damping * half * sum;
}

export function energyOf({ escapement }: Movement, { start, segments, next }: Beat): BeatEnergy {
  const { fork, stiffness } = escapement;
  const torqueIn = (phase: Phase): number => Math.abs(segments.find((segment) => segment.phase === phase)?.torque ?? 0);
  const impulse = torqueIn('impulse') * radians(fork.liftAngle - fork.unlockAngle);
  const unlock = torqueIn('unlock') * radians(fork.unlockAngle);
  const friction = segments.reduce((sum, segment) => sum + frictionIn(escapement, segment), 0);
  const change = 0.5 * stiffness * (next.swing ** 2 - start.swing ** 2);
  return { impulse, unlock, friction, change, residual: impulse - unlock - friction - change };
}
