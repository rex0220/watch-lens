import { degrees, radians } from './angle';
import type { Escapement, MechanicalMovement, Movement, QuartzMovement } from './movement/compile';
import { type QuartzBeat, quartzBeat, type QuartzPhase, type QuartzPose, quartzPose, type QuartzStage } from './quartz';
import { fractionOfTurn } from './ratio';
import { checkKind, frozenState, type Held, isUnwound, springTorque, type State } from './state';
import { bodyTurns, partsTurned, type Spin, spinAt, spinFrom, turnedAt } from './train';
import { whenComputable } from './uncomputable';
import { type Works, worksOf } from './works';

// 1 ビートの計算（docs/architecture.md 4.4・4.5）。ここには、機械式（テンプの折り返しから折り返しまで）を書く。クオーツは quartz.ts。
// トルクが一定の区間に分け、それぞれを減衰振動の式で解く。計算の中の角度は、すべてラジアン。
// 公開する関数は元の機構を受け取り、状態の故障を、中で当てる（AD-28）。

/** 機械式の 1 ビートの中の段階（ESC-01）。静止は 2 回あり、解放の前を rest、落下の後を hold とする。 */
export type MechanicalPhase = 'rest' | 'unlock' | 'impulse' | 'drop' | 'hold';
export type Phase = MechanicalPhase | QuartzPhase;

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
  | 'out-of-model'
  /** アンクルかコハゼを外した後、ゼンマイの力が無くなり、テンプの振りもおさまった */
  | 'run-down';

/** テンプの角度（ラジアン）と角速度（ラジアン/秒）。 */
interface Swing {
  readonly angle: number;
  readonly velocity: number;
}

/** トルクが一定の区間。角度と角速度は、区間の初めの値。 */
export interface Segment extends Swing {
  readonly phase: MechanicalPhase;
  /** ビートの初めからの時刻（秒） */
  readonly from: number;
  readonly seconds: number;
  /** テンプにかかるトルク（N·m） */
  readonly torque: number;
}

/** 機械式の 1 ビート */
export interface MechanicalBeat {
  readonly kind: 'mechanical';
  readonly start: State;
  /** テンプの振れる向き。ガンギ車の回る向きが 1 */
  readonly direction: 1 | -1;
  /** 段階の順に 5 つ。途中から始まるビートでは、飛ばした段階の長さが 0 になる（AD-23） */
  readonly segments: readonly Segment[];
  readonly seconds: number;
  readonly next: State;
  /** アンクルかコハゼを外した、衝撃の無い 1 件なら、その間の輪列の動き（LAB-05）。いつもの 1 ビートなら null */
  readonly spin: Spin | null;
}
export type Beat = MechanicalBeat | QuartzBeat;
/** ビートの中の位置を求めるのに使うもの */
type Stages = { readonly segments: readonly (Segment | QuartzStage)[]; readonly seconds: number };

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
export function kickFrom({ escapement, control }: MechanicalMovement, angle: number): number {
  const limit = escapement.maxSwing - radians(1);
  return Math.min(radians(control?.lever.kick ?? 0), Math.sqrt(Math.max(0, limit ** 2 - angle ** 2)));
}

/** 状態から 1 ビート進める。進めなければ、その理由。ストップウォッチで、押さえた位置から始めるなら、次の折り返しまで。 */
export function beatFrom(movement: MechanicalMovement, state: State): MechanicalBeat | StopReason;
export function beatFrom(movement: QuartzMovement, state: State): QuartzBeat;
export function beatFrom(movement: Movement, state: State): Beat | StopReason;
export function beatFrom(movement: Movement, state: State): Beat | StopReason {
  if (state.train === undefined || movement.kind === 'quartz') return solveBeat(movement, state);
  // 自由に回る輪列が速すぎて、ビートを数えられなければ、扱えない動きとして止める
  return whenComputable(() => solveBeat(movement, state)) ?? 'out-of-model';
}

/** beatFrom と同じ。計算できなければ、わけが分かるように、Uncomputable を投げる（5.22 の `rehearse` のため） */
export function solveBeat(movement: Movement, state: State): Beat | StopReason {
  checkKind(movement, state);
  if (movement.kind === 'quartz') return quartzBeat(movement, state);
  const { stopwatch } = state;
  if (stopwatch !== undefined && stopwatch.pushes % 3 !== 1) return 'held';
  const works = worksOf(movement, state.faults);
  if (state.train !== undefined) return freeBeat(movement, state, works); // 切れた後や止まった後に外しても、テンプは振れる
  if (isUnwound(movement, state)) return 'mainspring-empty';
  const { escapement, offset } = works;
  const { wheel, fork, impulseRatio, maxSwing } = escapement;
  const direction = state.swing > 0 ? -1 : 1;
  const wheelTorque = wheelTorqueOf(movement, state, works);
  const touch = radians(fork.liftAngle / 2); // 振り石がアンクルに触れている角度の、片側

  const segments: Segment[] = [];
  const held = stopwatch?.from ?? null;
  const first = held?.stage ?? 0;
  let at: Swing = held === null ? { angle: state.swing, velocity: 0 } : { angle: held.angle, velocity: direction * kickFrom(movement, held.angle) * escapement.omega0 };
  let from = 0;
  const add = (phase: MechanicalPhase, torque: number, seconds: number): void => {
    segments.push({ phase, from, seconds, torque, angle: at.angle, velocity: at.velocity });
    from += seconds;
  };

  // 終わりの角度は、アンクルの中心から測り、テンプが振れてくる側を正として書く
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
    const target = offset - direction * end;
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
  if (!((landing || drop < free) && Math.abs(swing - offset) <= maxSwing)) return 'out-of-model';
  const landed = swingAfter(escapement, at, 0, drop);
  add('drop', 0, drop);
  at = landed;
  add('hold', 0, free - drop);

  const beat = state.beat + 1;
  if (!Number.isSafeInteger(beat)) throw new RangeError('数えられるビート数を超えました');
  const moved: State = { beat, wound: state.wound, hands: state.hands, swing, elapsed: state.elapsed + from, ...(state.faults === undefined ? {} : { faults: state.faults }) };
  // 折り返しを過ぎれば、もう押さえた位置からではない
  return { kind: 'mechanical', start: state, direction, segments, seconds: from, next: frozenState(stopwatch === undefined ? moved : { ...moved, stopwatch: { ...stopwatch, from: null } }), spin: null };
}

/** ガンギ車の軸のトルク（N·m）。 */
const wheelTorqueOf = (movement: MechanicalMovement, state: State, { torqueRatios }: Works): number => springTorque(movement, state) * (torqueRatios[movement.escapeBody] ?? 0);

/** 振り角を、これより小さくしない（ラジアン）。0 になると、振れる向きが決まらなくなる。見える大きさではない */
const LEAST_SWING = 1e-9;

/**
 * 衝撃の無い 1 件で、テンプの動きを求める値。次の折り返しで LEAST_SWING を下回るところまで小さくなったら、摩擦も無いものとして、
 * 同じ振り角のまま振らせる。振り角だけを下げ止めると、摩擦で減ったはずのエネルギーと合わなくなる（ESC-02）。
 */
function freeEscapement(escapement: Escapement, swing: number): Escapement {
  const { omega0, gamma, omegaD } = escapement;
  return Math.abs(swing) * Math.exp((-gamma * Math.PI) / omegaD) >= LEAST_SWING ? escapement : { ...escapement, damping: 0, gamma: 0, omegaD: omega0 };
}

/** ビートの間の、テンプの動きを求める値。 */
const escapementIn = (movement: MechanicalMovement, { start, spin }: Pick<MechanicalBeat, 'start' | 'spin'>): Escapement => {
  const { escapement } = worksOf(movement, start.faults);
  return spin === null ? escapement : freeEscapement(escapement, start.swing);
};

/** アンクルかコハゼを外した後の 1 件（LAB-05）。テンプは摩擦だけで、次の折り返しまで振れる。輪列は、アンクルが無ければ自由に回る。 */
function freeBeat(movement: MechanicalMovement, state: State, works: Works): MechanicalBeat | StopReason {
  const escapement = freeEscapement(works.escapement, state.swing);
  const torque = wheelTorqueOf(movement, state, works);
  const start: Swing = { angle: state.swing, velocity: 0 };
  const seconds = secondsToTurn(escapement, start, 0);
  const spin = spinFrom(movement, state, torque, seconds);
  // 26°（いつもなら、振り石がアンクルに触れる角度）を下回ったら、テンプはほぼ止まったとみなす。片振りがあっても、同じ値を使う
  if (spin.stop === 0 && Math.abs(state.swing) < radians(escapement.fork.liftAngle / 2)) return 'run-down';
  const beat = state.beat + 1;
  if (!Number.isSafeInteger(beat)) throw new RangeError('数えられるビート数を超えました');
  const swing = swingAfter(escapement, start, 0, seconds).angle;
  const still = (phase: MechanicalPhase): Segment => ({ phase, from: 0, seconds: 0, torque: 0, ...start });
  return {
    kind: 'mechanical',
    start: state,
    direction: state.swing > 0 ? -1 : 1,
    segments: [...PHASES.slice(0, -1).map(still), { ...still('hold'), seconds }],
    seconds,
    next: frozenState({ ...state, beat, swing, elapsed: state.elapsed + seconds, train: spin.to }),
    spin,
  };
}

/** ビートの中の位置。段階の番号（0〜4）と、その中の割合（0〜1）。段階の長さが変わっても、同じ場面を指す。 */
export interface Place {
  readonly stage: number;
  readonly part: number;
}

/** ビートの初めから seconds 秒の位置。区間の境目では、後の区間とする。 */
export function placeOf({ segments, seconds: whole }: Stages, seconds: number): Place {
  const stage = Math.max(0, segments.filter(({ from }) => from <= seconds).length - 1);
  const segment = segments[stage];
  if (seconds >= whole || segment === undefined) return { stage: segments.length - 1, part: 1 };
  return { stage, part: Math.min(Math.max((seconds - segment.from) / segment.seconds, 0), 1) };
}

/** 位置を、ビートの初めからの秒数に直す。段階が変わらないように、丸めで次の段階に入るなら、その手前で止める。 */
export function secondsOf({ segments, seconds: whole }: Stages, { stage, part }: Place): number {
  const segment = segments[stage];
  if (segment === undefined) throw new RangeError('段階がありません');
  const next = segments[stage + 1];
  if (next === undefined && part >= 1) return whole;
  const seconds = segment.from + segment.seconds * part;
  const end = next?.from ?? whole;
  return seconds < end ? seconds : end * (1 - 2 ** -53); // end のすぐ下の小数
}

/**
 * 時計に手を加えて、ビートが from から to に替わったとき、同じ場面の位置。段階の長さが変わるので、時刻でなく「どの段階の、どこまで進んだか」を保つ。
 * 部品を外した後の、衝撃の無い 1 件には、段階が無いので、過ぎた時間の割合を保つ（5.17）。どちらかが止まっていれば、初めの位置。
 * クオーツでは、時計に何をしても、ビートの長さとパルスの始まりは変わらないので、時刻を保つ。押し直す段階が無くなっても、位置が決まる（5.21）。
 */
export function carryPlace(from: Beat | StopReason, place: Place, to: Beat | StopReason): Place {
  if (typeof from === 'string' || typeof to === 'string') return { stage: 0, part: 0 };
  if (from.kind === 'quartz' || to.kind === 'quartz') return placeOf(to, secondsOf(from, place));
  if (to.spin === null || from.spin !== null) return place;
  return placeOf(to, (secondsOf(from, place) / from.seconds) * to.seconds);
}

/** ビートの初めから seconds 秒で、そのビートの時間のどれだけが過ぎたか（0〜1）。途中から始まるビートでは、残りを割り振る（5.16）。 */
export function shareOf({ start, seconds: whole }: Beat, seconds: number): number {
  const before = start.stopwatch?.from?.share ?? 0;
  return before + (1 - before) * (seconds / whole);
}

/** ビートの中の 1 点の姿。図に使うので、角度は度で表す。 */
export type Pose = MechanicalPose | QuartzPose;
export interface MechanicalPose {
  readonly kind: 'mechanical';
  readonly phase: MechanicalPhase;
  /** テンプの角度と角速度（度、度/秒）、アンクルの角度（度）。どれも、ガンギ車の回る向きが正 */
  readonly balance: number;
  readonly balanceVelocity: number;
  readonly fork: number;
  /** ガンギ車が、1 ビートぶんのどこまで回ったか（0〜1） */
  readonly progress: number;
  /** 輪列の位置 x（PARTS を単位とする整数。train.ts）。時計の時刻と、飛んだ回数を求めるのに使う */
  readonly turned: bigint;
  /** アンクルを外して自由に回っている、ガンギ車の速さ（回転/秒）。いつもの送りでは 0（送りの速さは、段階ごとの角度から分かる） */
  readonly spinning: number;
  /** 軸の角度（0° 以上 360° 未満、時計回り）。順番は `movement.bodies` と同じ */
  readonly bodies: readonly number[];
}

/** 輪列の位置が turned（PARTS を単位とする整数）のときの、すべての軸の角度。 */
function bodyAngles(movement: MechanicalMovement, state: State, turned: bigint): readonly number[] {
  const zero = state.stopwatch === undefined ? 0n : partsTurned(state.stopwatch.zero.beat, state.stopwatch.zero.progress);
  return bodyTurns(movement, state, turned, zero).map((turns) => fractionOfTurn(turns) * 360);
}

const PHASES = ['rest', 'unlock', 'impulse', 'drop', 'hold'] as const satisfies readonly MechanicalPhase[];

/** ガンギ車の進み具合（0〜1）。balance は、アンクルの中心から測ったテンプの角度（度）、fallen は落下の時間の過ぎた割合（落下だけで使う）。 */
function progressAt({ fork, wheel }: Escapement, direction: number, phase: MechanicalPhase, balance: number, fallen = 0): number {
  if (phase === 'rest' || phase === 'unlock') return 0;
  if (phase === 'hold') return 1;
  const dropShare = fork.drop / (180 / wheel.teeth); // ガンギ車が 1 ビートに回る角度のうち、落下のぶん
  if (phase === 'drop') return 1 - dropShare + dropShare * fallen ** 2;
  const pushed = (fork.liftAngle / 2 - fork.unlockAngle + direction * balance) / (fork.liftAngle - fork.unlockAngle);
  return (1 - dropShare) * Math.min(Math.max(pushed, 0), 1);
}

/** 押さえた位置での、ガンギ車の進み具合（0〜1）。swing は、そのビートの初めの振り角。 */
export const heldProgress = ({ escapement }: MechanicalMovement, swing: number, { stage, angle }: Held): number =>
  progressAt(escapement, swing > 0 ? -1 : 1, PHASES[stage] ?? 'rest', degrees(angle));

/** アンクルの中心から測ったテンプの角度（度）での、アンクルの角度（度）。 */
const forkAt = ({ fork }: Escapement, balance: number): number => (-Math.min(Math.max(balance, -fork.liftAngle / 2), fork.liftAngle / 2) * fork.travel) / fork.liftAngle;

/** 止まっているときの姿。折り返しか、レバーが押さえた位置にある。アンクルは、歯を止めている側に倒れている。クオーツでは、ビートの初めの姿。 */
export function restingPose(movement: MechanicalMovement, state: State): MechanicalPose;
export function restingPose(movement: Movement, state: State): Pose;
export function restingPose(movement: Movement, state: State): Pose {
  checkKind(movement, state);
  if (movement.kind === 'quartz') return quartzPose(movement, quartzBeat(movement, state), 0);
  const { swing, stopwatch, train } = state;
  const { escapement, offset } = worksOf(movement, state.faults);
  const held = stopwatch?.from ?? null;
  const balance = degrees(held?.angle ?? swing);
  const progress = held === null ? (train?.progress ?? 0) : heldProgress(movement, swing, held);
  const turned = train === undefined ? partsTurned(state.beat, progress) : turnedAt(state);
  // 片振りを変えた後と、力の無くなった後は、折り返しの位置で、振り石がまだアンクルの溝の中にいることがある
  const following = held !== null || offset !== 0 || train !== undefined;
  return {
    kind: 'mechanical',
    phase: PHASES[held?.stage ?? 0] ?? 'rest',
    balance,
    balanceVelocity: 0,
    fork: following ? forkAt(escapement, balance - degrees(offset)) : (-Math.sign(swing) * escapement.fork.travel) / 2,
    progress,
    turned,
    spinning: 0,
    bodies: bodyAngles(movement, state, turned),
  };
}

/** ビートの初めから seconds 秒の、テンプの角度と角速度（ラジアン）と、いる区間。範囲の外は、端に合わせる。 */
export function swingAt(movement: MechanicalMovement, beat: MechanicalBeat, seconds: number): Swing & { readonly segment: Segment; readonly inside: number } {
  const time = Math.min(Math.max(seconds, 0), beat.seconds);
  const segment = beat.segments.filter(({ from }) => from <= time).at(-1);
  if (segment === undefined) throw new Error('区間がありません');
  const inside = time - segment.from;
  return { segment, inside, ...swingAfter(escapementIn(movement, beat), segment, segment.torque, inside) };
}

/** ビートの初めから seconds 秒の姿。区間の境目では、後の区間とする。範囲の外は、端に合わせる。 */
export function poseAt(movement: MechanicalMovement, beat: MechanicalBeat, seconds: number): MechanicalPose;
export function poseAt(movement: QuartzMovement, beat: QuartzBeat, seconds: number): QuartzPose;
export function poseAt(movement: Movement, beat: Beat, seconds: number): Pose;
export function poseAt(movement: Movement, beat: Beat, seconds: number): Pose {
  if (movement.kind === 'quartz' || beat.kind === 'quartz') {
    if (movement.kind === 'quartz' && beat.kind === 'quartz') return quartzPose(movement, beat, seconds);
    throw new Error('機構とビートの種類が違います');
  }
  const { start, spin } = beat;
  const { escapement, offset } = worksOf(movement, start.faults);
  const { segment, inside, angle, velocity } = swingAt(movement, beat, seconds);
  const balance = degrees(angle);
  const relative = balance - degrees(offset);

  const free = spin === null ? null : spinAt(movement, spin, inside);
  const progress = free?.progress ?? progressAt(escapement, beat.direction, segment.phase, relative, inside / segment.seconds);
  const turned = partsTurned(free?.beat ?? start.beat, progress);
  return {
    kind: 'mechanical',
    phase: segment.phase,
    balance,
    balanceVelocity: degrees(velocity),
    fork: forkAt(escapement, relative),
    progress,
    turned,
    spinning: (free?.speed ?? 0) / (2 * Math.PI),
    bodies: bodyAngles(movement, start, turned),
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

export function energyOf(movement: MechanicalMovement, beat: MechanicalBeat): BeatEnergy {
  const { start, segments, next } = beat;
  const escapement = escapementIn(movement, beat);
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
