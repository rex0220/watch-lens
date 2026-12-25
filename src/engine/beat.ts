import { degrees, radians } from './angle';
import type { Escapement, Movement } from './movement/compile';
import { fractionOfTurn } from './ratio';
import { frozenState, type Held, isUnwound, springTorque, type State } from './state';

// 1 ビート（テンプの折り返しから折り返しまで）の計算（docs/architecture.md 4.4・4.5）。
// トルクが一定の区間に分け、それぞれを減衰振動の式で解く。計算の中の角度は、すべてラジアン。

/** 1 ビートの中の段階（ESC-01）。静止は 2 回あり、解放の前を rest、落下の後を hold とする。 */
export type Phase = 'rest' | 'unlock' | 'impulse' | 'drop' | 'hold';

/** 止まっている理由（ENG-06・ESC-04）。 */
export type StopReason =
  /** ストップウォッチのレバーが、テンプを押さえている */
  | 'held'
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
  /** 段階の順に 5 つ。途中から始まるビートでは、飛ばした段階の長さが 0 になる（AD-23） */
  readonly segments: readonly Segment[];
  readonly seconds: number;
  readonly next: State;
}

/** トルクが一定のまま seconds 秒たったときの、進んだ角度（区間の初めからの差）と角速度。 */
function moveAfter({ stiffness, omega0, gamma, omegaD }: Escapement, from: Swing, torque: number, seconds: number): { readonly moved: number; readonly velocity: number } {
  const x = from.angle - torque / stiffness; // つり合う角度からの差
  const half = (omegaD * seconds) / 2;
  const sinHalf = Math.sin(half);
  const versine = 2 * sinHalf ** 2; // 1 − cos
  const sin = 2 * sinHalf * Math.cos(half);
  const faded = Math.expm1(-gamma * seconds); // e^(−γt) − 1
  const decay = 1 + faded;
  // つり合う角度へ近づいた割合: 1 − decay·(cos + (γ/ωD)·sin)。解放の抵抗が強いと、つり合う角度は振り角よりけた違いに大きい。
  // 角度そのものを求めてから引くと桁落ちするので、進んだ角度を、1 から引かずに求める（4.4・4.5）
  const pulled = decay * (versine - (gamma / omegaD) * sin) - faded;
  return {
    moved: ((decay * from.velocity) / omegaD) * sin - x * pulled,
    velocity: decay * (from.velocity * (1 - versine) - ((gamma * from.velocity + omega0 ** 2 * x) / omegaD) * sin),
  };
}

/** トルクが一定のまま seconds 秒たったときの、テンプの角度と角速度。 */
function swingAfter(escapement: Escapement, from: Swing, torque: number, seconds: number): Swing {
  const { moved, velocity } = moveAfter(escapement, from, torque, seconds);
  return { angle: from.angle + moved, velocity };
}

/** トルクが一定のまま進んで、次に折り返すまでの秒数。 */
function secondsToTurn({ stiffness, omega0, gamma, omegaD }: Escapement, from: Swing, torque: number): number {
  const x = from.angle - torque / stiffness;
  const phase = Math.atan2(from.velocity * omegaD, gamma * from.velocity + omega0 ** 2 * x);
  return (phase > 0 ? phase : phase + Math.PI) / omegaD; // 折り返しから始めるなら、半周期
}

/** direction の向きに distance だけ進む時刻を、二分法で求める（AD-13）。turn 秒までに着くことは、確かめてあるものとする。 */
function secondsTo(escapement: Escapement, from: Swing, torque: number, distance: number, direction: number, turn: number): number {
  if (distance === 0) return 0;
  let before = 0;
  let after = turn;
  for (;;) {
    const middle = (before + after) / 2;
    if (!(middle > before && middle < after)) return after; // 小数で表せる、いちばん近いところまで縮んだ
    if (direction * moveAfter(escapement, from, torque, middle).moved < distance) before = middle;
    else after = middle;
  }
}

/**
 * トルクだけでつり合う角度の上限（ラジアン）。これより強いトルクは、角度が小数の丸めに埋もれるので計算しない。
 * 結果は計算しなくても決まる。どの区間も 1 度以上あるので、解放なら必ず止められ、衝撃なら必ず振り当たりになる（4.4）。
 */
const MAX_REST = 1e4;

/**
 * 押さえた角度（ラジアン）からはじくときの、実際のはじく強さ（ラジアン）。
 * 残っている勢いと合わせて、振り当たりの 1° 手前を超えるぶんは弱める。続けて止めてははじくと、勢いがたまっていくため（5.16）。
 */
export function kickFrom({ escapement, control }: Movement, angle: number): number {
  const limit = escapement.maxSwing - radians(1);
  return Math.min(radians(control?.lever.kick ?? 0), Math.sqrt(Math.max(0, limit ** 2 - angle ** 2)));
}

/** 状態から 1 ビート進める。進めなければ、その理由。ストップウォッチで、押さえた位置から始めるなら、次の折り返しまで。 */
export function beatFrom(movement: Movement, state: State): Beat | StopReason {
  const { stopwatch } = state;
  if (stopwatch !== undefined && stopwatch.pushes % 3 !== 1) return 'held';
  if (isUnwound(movement, state)) return 'mainspring-empty';
  const { escapement } = movement;
  const { wheel, fork, impulseRatio, maxSwing } = escapement;
  const direction = state.swing > 0 ? -1 : 1;
  const wheelTorque = springTorque(movement, state) * (movement.bodies[movement.escapeBody]?.torqueRatio ?? 0);
  const touch = radians(fork.liftAngle / 2); // 振り石がアンクルに触れている角度の、片側

  const segments: Segment[] = [];
  const held = stopwatch?.from ?? null;
  const first = held?.stage ?? 0;
  let at: Swing = held === null ? { angle: state.swing, velocity: 0 } : { angle: held.angle, velocity: direction * kickFrom(movement, held.angle) * escapement.omega0 };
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
  for (const [stage, { phase, torque: push, end, failure }] of stages.entries()) {
    const torque = direction * push;
    if (stage < first) {
      add(phase, torque, 0);
      continue;
    }
    const target = -direction * end;
    if (Math.abs(torque) > MAX_REST * escapement.stiffness) return phase === 'unlock' ? failure : 'out-of-model';
    const turn = secondsToTurn(escapement, at, torque);
    const distance = direction * (target - at.angle);
    if (distance < 0 || direction * moveAfter(escapement, at, torque, turn).moved < distance) return failure;
    const seconds = secondsTo(escapement, at, torque, distance, direction, turn);
    add(phase, torque, seconds);
    at = { angle: target, velocity: moveAfter(escapement, at, torque, seconds).velocity };
  }

  // 落下と、その後の静止。どちらもテンプは自由に振れるので、折り返しまでを 1 つの式で解く
  const landing = first > stages.length; // 落ち切ったところから始まる
  // 落ち切った後で勢いが無ければ、もう折り返しにいる。secondsToTurn は、次の折り返しまでの半周期を返してしまう
  const free = landing && at.velocity === 0 ? 0 : secondsToTurn(escapement, at, 0);
  const swing = swingAfter(escapement, at, 0, free).angle;
  const drop = landing ? 0 : Math.sqrt((2 * radians(fork.drop) * wheel.inertia) / wheelTorque);
  if (!((landing || drop < free) && Math.abs(swing) <= maxSwing)) return 'out-of-model';
  const landed = swingAfter(escapement, at, 0, drop);
  add('drop', 0, drop);
  at = landed;
  add('hold', 0, free - drop);

  const beat = state.beat + 1;
  if (!Number.isSafeInteger(beat)) throw new RangeError('数えられるビート数を超えました');
  const moved = { beat, wound: state.wound, hands: state.hands, swing, elapsed: state.elapsed + from };
  // 折り返しを過ぎれば、もう押さえた位置からではない
  return { start: state, direction, segments, seconds: from, next: frozenState(stopwatch === undefined ? moved : { ...moved, stopwatch: { ...stopwatch, from: null } }) };
}

/** ビートの中の位置。段階の番号（0〜4）と、その中の割合（0〜1）。段階の長さが変わっても、同じ場面を指す。 */
export interface Place {
  readonly stage: number;
  readonly part: number;
}

/** ビートの初めから seconds 秒の位置。区間の境目では、後の区間とする。 */
export function placeOf({ segments, seconds: whole }: Beat, seconds: number): Place {
  const stage = Math.max(0, segments.filter(({ from }) => from <= seconds).length - 1);
  const segment = segments[stage];
  if (seconds >= whole || segment === undefined) return { stage: segments.length - 1, part: 1 };
  return { stage, part: Math.min(Math.max((seconds - segment.from) / segment.seconds, 0), 1) };
}

/** 位置を、ビートの初めからの秒数に直す。段階が変わらないように、丸めで次の段階に入るなら、その手前で止める。 */
export function secondsOf({ segments, seconds: whole }: Beat, { stage, part }: Place): number {
  const segment = segments[stage];
  if (segment === undefined) throw new RangeError('段階がありません');
  const next = segments[stage + 1];
  if (next === undefined && part >= 1) return whole;
  const seconds = segment.from + segment.seconds * part;
  const end = next?.from ?? whole;
  return seconds < end ? seconds : end * (1 - 2 ** -53); // end のすぐ下の小数
}

/** ビートの初めから seconds 秒で、そのビートの時間のどれだけが過ぎたか（0〜1）。途中から始まるビートでは、残りを割り振る（5.16）。 */
export function shareOf({ start, seconds: whole }: Beat, seconds: number): number {
  const before = start.stopwatch?.from?.share ?? 0;
  return before + (1 - before) * (seconds / whole);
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

/**
 * ビート数と、1 ビートぶんのどこまで回ったか（0〜1）を合わせた、回転の進み（1 ビートの PARTS 分の 1 を単位とする整数）。
 * 回転の比が大きい軸でも、ビートの境目で角度が飛ばないように、progress も整数で数え、1 回転に満たない部分にしてから小数へ直す。
 */
export const partsTurned = (beat: number, progress: number): bigint => BigInt(beat) * PARTS + BigInt(Math.round(progress * Number(PARTS)));
export const PARTS = 2n ** 53n;

/** すべての軸の角度。beat 回のビートの後、さらに 1 ビートぶんの progress（0〜1）だけ回ったところ。 */
function bodyAngles({ bodies }: Movement, { beat, stopwatch }: State, progress: number): readonly number[] {
  const turned = partsTurned(beat, progress);
  // 摩擦ではまっている針の軸は、0 を指していた位置からの差だけ回っている（AD-25）
  const zero = stopwatch === undefined ? 0n : partsTurned(stopwatch.zero.beat, stopwatch.zero.progress);
  return bodies.map(({ rate, slipsOn }) => fractionOfTurn({ num: rate.num * (slipsOn === null ? turned : turned - zero), den: rate.den * PARTS }) * 360);
}

const PHASES = ['rest', 'unlock', 'impulse', 'drop', 'hold'] as const satisfies readonly Phase[];

/** ガンギ車の進み具合（0〜1）。balance はテンプの角度（度）、fallen は落下の時間の過ぎた割合（落下だけで使う）。 */
function progressAt({ fork, wheel }: Escapement, direction: number, phase: Phase, balance: number, fallen = 0): number {
  if (phase === 'rest' || phase === 'unlock') return 0;
  if (phase === 'hold') return 1;
  const dropShare = fork.drop / (180 / wheel.teeth); // ガンギ車が 1 ビートに回る角度のうち、落下のぶん
  if (phase === 'drop') return 1 - dropShare + dropShare * fallen ** 2;
  const pushed = (fork.liftAngle / 2 - fork.unlockAngle + direction * balance) / (fork.liftAngle - fork.unlockAngle);
  return (1 - dropShare) * Math.min(Math.max(pushed, 0), 1);
}

/** 押さえた位置での、ガンギ車の進み具合（0〜1）。swing は、そのビートの初めの振り角。 */
export const heldProgress = ({ escapement }: Movement, swing: number, { stage, angle }: Held): number =>
  progressAt(escapement, swing > 0 ? -1 : 1, PHASES[stage] ?? 'rest', degrees(angle));

/** テンプの角度（度）での、アンクルの角度（度）。 */
const forkAt = ({ fork }: Escapement, balance: number): number => (-Math.min(Math.max(balance, -fork.liftAngle / 2), fork.liftAngle / 2) * fork.travel) / fork.liftAngle;

/** 止まっているときの姿。折り返しか、レバーが押さえた位置にある。アンクルは、歯を止めている側に倒れている。 */
export function restingPose(movement: Movement, state: State): Pose {
  const { swing, stopwatch } = state;
  const held = stopwatch?.from ?? null;
  const balance = degrees(held?.angle ?? swing);
  const progress = held === null ? 0 : heldProgress(movement, swing, held);
  return {
    phase: PHASES[held?.stage ?? 0] ?? 'rest',
    balance,
    balanceVelocity: 0,
    fork: held === null ? (-Math.sign(swing) * movement.escapement.fork.travel) / 2 : forkAt(movement.escapement, balance),
    progress,
    bodies: bodyAngles(movement, state, progress),
  };
}

/** ビートの初めから seconds 秒の、テンプの角度と角速度（ラジアン）と、いる区間。範囲の外は、端に合わせる。 */
export function swingAt({ escapement }: Movement, { segments, seconds: whole }: Beat, seconds: number): Swing & { readonly segment: Segment; readonly inside: number } {
  const time = Math.min(Math.max(seconds, 0), whole);
  const segment = segments.filter(({ from }) => from <= time).at(-1);
  if (segment === undefined) throw new Error('区間がありません');
  const inside = time - segment.from;
  return { segment, inside, ...swingAfter(escapement, segment, segment.torque, inside) };
}

/** ビートの初めから seconds 秒の姿。区間の境目では、後の区間とする。範囲の外は、端に合わせる。 */
export function poseAt(movement: Movement, beat: Beat, seconds: number): Pose {
  const { escapement } = movement;
  const { segment, inside, angle, velocity } = swingAt(movement, beat, seconds);
  const balance = degrees(angle);

  const progress = progressAt(escapement, beat.direction, segment.phase, balance, inside / segment.seconds);
  return {
    phase: segment.phase,
    balance,
    balanceVelocity: degrees(velocity),
    fork: forkAt(escapement, balance),
    progress,
    bodies: bodyAngles(movement, beat.start, progress),
  };
}

/** 1 ビートでの、テンプのエネルギーの出入り（J）。 */
export interface BeatEnergy {
  /** レバーにはじかれて得たエネルギー。折り返しから始まるビートでは 0 */
  readonly kick: number;
  /** 衝撃で得た仕事 */
  readonly impulse: number;
  /** 解放に使った仕事 */
  readonly unlock: number;
  /** 摩擦の損失。差し引きでなく、`∫ c·ω² dt` を数値積分で求める */
  readonly friction: number;
  /** テンプのエネルギーの増減 */
  readonly change: number;
  /** 合わないぶん: kick + impulse − unlock − friction − change（ESC-02・SWT-02） */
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
  const { stiffness, omega0 } = escapement;
  const { angle, velocity } = segments[0] ?? { angle: start.swing, velocity: 0 };
  /** 段階の間に、テンプのもらう仕事: トルク × 進んだ角度 */
  const workIn = (phase: Phase): number => {
    const at = segments.findIndex((segment) => segment.phase === phase);
    const [segment, following] = [segments[at], segments[at + 1]];
    return segment === undefined || following === undefined ? 0 : segment.torque * (following.angle - segment.angle);
  };
  const impulse = workIn('impulse');
  const unlock = -workIn('unlock');
  const friction = segments.reduce((sum, segment) => sum + frictionIn(escapement, segment), 0);
  const kick = 0.5 * stiffness * (velocity / omega0) ** 2;
  const change = 0.5 * stiffness * (next.swing ** 2 - angle ** 2);
  return { kick, impulse, unlock, friction, change, residual: kick + impulse - unlock - friction - change };
}
