import type { Gear, HandKind, MechanicalMovement, Movement, QuartzMovement } from '../../engine';
import { controlShape } from './control';
import { dialOf } from './dial';
import { balanceCenter, bodyCenter, type Point } from './geometry';
import { layerOfGear, type Layers } from './look';
import { motorShape } from './motor';
import { bodyKey, carriesForce, type ControlKey, gearsOf, type PartKey, type PowerKey } from './parts';

// 部品の高さ（docs/architecture.md 5.15・AD-22）。DOM を使わない。
// 機構には高さが書かれていないので、噛み合いの順に 1 段ずつ置く。実物の高さではない。

/** 角穴車とコハゼ。香箱の手前 */
const RATCHET = 0.55;
/** 最後の噛み合いから、ガンギ車まで。ツメと振り石は歯とアンクルに触れるので、アンクルもガンギ車と同じ層に置く */
const ESCAPE = 1;
/** ガンギ車から、振り石の付く振り座、テンプ、ヒゲゼンマイまで */
const BEHIND_ESCAPE = { roller: 0.35, balance: 0.9, hairspring: 1.2 } as const;
/** ボタンのしくみ。触れ合う部品なので、いちばん手前の歯車の 1 つ手前の、同じ層に置く（5.16） */
const CONTROL = 1;
/** クオーツの、最初の噛み合いから、モーターと電気の部品まで。いちばん奥（5.21） */
const POWER = -1;
/** 文字盤から 1 本目の針までと、針と針の間 */
const HAND = 0.3;

/** 部品ごとの層。大きいほど文字盤に近い。力の道の初めの噛み合いが 0 */
export type Stack = MechanicalStack | QuartzStack;
interface CommonStack {
  /** 歯車・ガンギ車・角穴車・コラムホイールの ID から、層。クオーツでは、電池とローターの磁石も */
  readonly wheels: ReadonlyMap<string, number>;
  readonly dial: number;
  readonly hands: ReadonlyMap<HandKind, number>;
}
export interface QuartzStack extends CommonStack {
  readonly kind: 'quartz';
  /** 電池・水晶・回路・コイル・ステーターと、ローターの磁石 */
  readonly power: number;
}
export interface MechanicalStack extends CommonStack {
  readonly kind: 'mechanical';
  /** アンクルと、振り石の先。ガンギ車と同じ */
  readonly fork: number;
  readonly roller: number;
  readonly balance: number;
  readonly hairspring: number;
  /** ボタンのしくみとハートカム。無ければ null */
  readonly control: number | null;
}

export function stackOf(movement: MechanicalMovement): MechanicalStack;
export function stackOf(movement: Movement): Stack;
export function stackOf(movement: Movement): Stack {
  const { path, meshes } = movement;
  const wheels = new Map<string, number>();
  /** 噛み合う 2 つの歯車を、同じ層に置く。片方の層が決まっていれば（遊び車）、それに合わせる */
  const settle = (gears: readonly Gear[], fresh: number): number => {
    const known = gears.map(({ id }) => wheels.get(id)).find((level) => level !== undefined);
    const level = known ?? fresh;
    for (const { id } of gears) if (!wheels.has(id)) wheels.set(id, level);
    return level;
  };

  // 力の道は、噛み合い 1 つごとに 1 段ずつ奥へ。クオーツでは、ローターがいちばん奥で、1 段ずつ手前へ
  if (movement.kind === 'quartz') return quartzStack(movement, wheels, settle);
  const { winding, escapement } = movement;
  let deepest = 1;
  for (const [i, to] of path.slice(1).entries()) {
    const mesh = meshes.find(({ bodies: ends }) => ends.includes(path[i] ?? -1) && ends.includes(to));
    if (mesh !== undefined) deepest = Math.min(deepest, settle(mesh.gears, deepest - 1));
  }
  deepest = Math.min(deepest, 0);
  const nearest = settleOutside(movement, wheels, settle, 0);

  const escape = deepest - ESCAPE;
  wheels.set(escapement.wheel.id, escape);
  wheels.set(winding.ratchet.id, RATCHET);
  const control = movement.control === null ? null : nearest + CONTROL;
  if (movement.control !== null && control !== null) wheels.set(movement.control.columnWheel.id, control);
  const dial = (control ?? nearest) + 1;
  // 小さな文字盤の針は、中心の針の下を通る。時計では秒針、ストップウォッチでは分針で、dialOf が初めに並べる
  const { hands, small } = dialOf(movement);
  const order = small === null || control !== null ? hands : [...hands].sort((a, b) => Number(b.kind === 'second') - Number(a.kind === 'second'));
  return {
    kind: 'mechanical',
    wheels,
    fork: escape,
    roller: escape - BEHIND_ESCAPE.roller,
    balance: escape - BEHIND_ESCAPE.balance,
    hairspring: escape - BEHIND_ESCAPE.hairspring,
    control,
    dial,
    hands: new Map(order.map(({ kind }, i) => [kind, dial + HAND * (i + 1)])),
  };
}

type Settle = (gears: readonly Gear[], fresh: number) => number;

/** 日の裏と 30 分計を、力の道から近い順に、1 段ずつ手前へ置く。どこにも噛み合わない歯車は、その先に置く。いちばん手前の層を返す */
function settleOutside({ path, meshes, bodies }: Movement, wheels: ReadonlyMap<string, number>, settle: Settle, from: number): number {
  let nearest = from;
  const reached = new Set(path);
  for (const body of reached) {
    for (const { gears, bodies: ends } of meshes) {
      if (!ends.includes(body)) continue;
      for (const end of ends) reached.add(end);
      if (gears.some(({ id }) => !wheels.has(id))) nearest = Math.max(nearest, settle(gears, nearest + 1));
    }
  }
  for (const gear of bodies.flatMap(gearsOf)) if (!wheels.has(gear.id)) nearest = settle([gear], nearest + 1);
  return nearest;
}

/** クオーツの層（5.21）。電気の部品とモーターの上に、ローターから二番車へ、1 段ずつ手前に重ねる */
function quartzStack(movement: QuartzMovement, wheels: Map<string, number>, settle: Settle): QuartzStack {
  const { path, meshes, motor } = movement;
  let nearest = -1;
  for (const [i, to] of path.slice(1).entries()) {
    const mesh = meshes.find(({ bodies: ends }) => ends.includes(path[i] ?? -1) && ends.includes(to));
    if (mesh !== undefined) nearest = Math.max(nearest, settle(mesh.gears, nearest + 1));
  }
  nearest = settleOutside(movement, wheels, settle, nearest);
  for (const { id } of [motor.battery, motor.rotor]) wheels.set(id, POWER);
  const dial = nearest + 1;
  const { hands } = dialOf(movement);
  return { kind: 'quartz', wheels, power: POWER, dial, hands: new Map(hands.map(({ kind }, i) => [kind, dial + HAND * (i + 1)])) };
}

/** 平たい部品 1 つ */
export interface Slab {
  readonly key: string;
  readonly level: number;
  readonly shape:
    | { readonly kind: 'gear'; readonly gear: Gear; readonly body: number; readonly main: boolean; readonly spring: boolean }
    | { readonly kind: 'escape-wheel' | 'ratchet' | 'fork' | 'jewel' | 'roller' | 'balance' | 'hairspring' | 'dial' }
    | { readonly kind: 'hand'; readonly hand: HandKind }
    | { readonly kind: 'heart'; readonly which: 0 | 1; readonly body: number }
    | { readonly kind: ControlKey | 'pusher' }
    | { readonly kind: PowerKey | 'magnet' };
}

/** 軸の、層と層の間（from < to）か、層の厚みの中（from と to が同じ）の部分 */
export interface Rod {
  readonly key: string;
  /** 位置。レバーの先は、テンプを押さえた姿での位置で、レバーと一緒に動かす */
  readonly at: Point;
  readonly from: number;
  readonly to: number;
  /** 色を決める部品 */
  readonly part: PartKey;
}

/** 1 つの層。rods は層の厚みの中を通る軸、above は 1 つ手前の層までの軸 */
export interface Floor {
  readonly level: number;
  readonly slabs: readonly Slab[];
  readonly rods: readonly Rod[];
  readonly above: readonly Rod[];
}

/** 軸ごとの、付いている部品の層 */
type Spans = Map<PartKey, { readonly at: Point; readonly levels: number[] }>;
type Attach = (part: PartKey, at: Point | null, level: number) => void;

/** 脱進機・巻き上げ・ボタンのしくみを足す（機械式） */
function attachWorks(movement: MechanicalMovement, stack: MechanicalStack, layers: Layers, slabs: Slab[], spans: Spans, attach: Attach): void {
  const { escapeBody, escapement, winding } = movement;
  const escape = bodyCenter(movement, escapeBody);
  const balance = balanceCenter(movement);
  const wheel = stack.wheels.get(escapement.wheel.id);
  if (layers.escapement && escape !== null && wheel !== undefined) {
    slabs.push({ key: escapement.wheel.id, level: wheel, shape: { kind: 'escape-wheel' } });
    attach(bodyKey(escapeBody), escape, wheel);
    slabs.push({ key: 'part-jewel', level: stack.fork, shape: { kind: 'jewel' } });
    for (const kind of ['fork', 'roller', 'balance', 'hairspring'] as const) slabs.push({ key: `part-${kind}`, level: stack[kind], shape: { kind } });
    for (const kind of ['roller', 'balance', 'hairspring'] as const) attach('balance', balance, stack[kind]);
  }
  const barrel = bodyCenter(movement, movement.springBody);
  const ratchet = stack.wheels.get(winding.ratchet.id);
  if (layers.winding && barrel !== null && ratchet !== undefined) {
    slabs.push({ key: winding.ratchet.id, level: ratchet, shape: { kind: 'ratchet' } });
    attach(bodyKey(movement.springBody), barrel, ratchet);
  }
  if (layers.control && movement.control !== null && stack.control !== null) {
    const { control: level } = stack;
    slabs.push({ key: movement.control.columnWheel.id, level, shape: { kind: 'column' } });
    for (const kind of ['pusher', 'hammer', 'lever'] as const) slabs.push({ key: `part-${kind}`, level, shape: { kind } });
    // レバーの先は、テンプの層まで伸びて、縁に触れる
    const tip = controlShape(movement)?.lever.tip ?? null;
    if (layers.escapement) for (const each of [level, stack.balance]) attach('lever', tip, each);
    for (const [which, { heart, body }] of movement.control.hearts.entries()) {
      const center = bodyCenter(movement, body);
      slabs.push({ key: heart.id, level, shape: { kind: 'heart', which: which === 0 ? 0 : 1, body } });
      attach(bodyKey(body), center, level);
      // ハートは、元の軸に摩擦ではまっている。軸は、ハートのところまで伸びる
      const carrier = movement.bodies[body]?.slipsOn;
      if (typeof carrier === 'number' && spans.has(bodyKey(carrier))) attach(bodyKey(carrier), center, level);
    }
  }
}

/** 図に出す層だけを、奥から手前の順に並べる。faced は、文字盤と針を出すか。 */
export function floorsOf(movement: Movement, stack: Stack, layers: Layers, faced: boolean): readonly Floor[] {
  const { bodies } = movement;
  const springBody = movement.kind === 'quartz' ? null : movement.springBody;
  const slabs: Slab[] = [];
  const spans: Spans = new Map();
  const attach: Attach = (part, at, level) => {
    if (at === null) return;
    const known = spans.get(part);
    if (known === undefined) spans.set(part, { at, levels: [level] });
    else known.levels.push(level);
  };
  for (const body of bodies) {
    const center = bodyCenter(movement, body.index);
    if (center === null) continue;
    const gears = [...gearsOf(body)].sort((a, b) => b.teeth * b.module - a.teeth * a.module);
    for (const [order, gear] of gears.entries()) {
      const main = carriesForce(movement, gear);
      const level = stack.wheels.get(gear.id);
      if (level === undefined || !layers[layerOfGear(movement, gear)]) continue;
      slabs.push({ key: gear.id, level, shape: { kind: 'gear', gear, body: body.index, main, spring: body.index === springBody && order === 0 } });
      attach(bodyKey(body.index), center, level);
    }
  }
  if (movement.kind === 'quartz' && stack.kind === 'quartz') {
    const { power: level } = stack;
    if (layers.power) for (const kind of ['battery', 'crystal', 'circuit'] as const) slabs.push({ key: movement.motor[kind].id, level, shape: { kind } });
    if (layers.motor) {
      for (const kind of ['stator', 'coil'] as const) slabs.push({ key: movement.motor[kind].id, level, shape: { kind } });
      slabs.push({ key: movement.motor.rotor.id, level, shape: { kind: 'magnet' } });
      attach(bodyKey(movement.rotorBody), motorShape(movement).rotor.center, level);
    }
  } else if (movement.kind === 'mechanical' && stack.kind === 'mechanical') {
    attachWorks(movement, stack, layers, slabs, spans, attach);
  }
  if (faced) {
    slabs.push({ key: 'part-dial', level: stack.dial, shape: { kind: 'dial' } });
    for (const { kind, body, center } of dialOf(movement).hands) {
      const level = stack.hands.get(kind) ?? stack.dial;
      slabs.push({ key: `hand-${kind}`, level, shape: { kind: 'hand', hand: kind } });
      attach(bodyKey(body), center, level);
    }
  }

  const levels = [...new Set(slabs.map(({ level }) => level))].sort((a, b) => a - b);
  return levels.map((level, i) => {
    const next = levels[i + 1];
    const through = [...spans].flatMap(([part, { at, levels: own }]) => {
      const [low, high] = [Math.min(...own), Math.max(...own)];
      return low < high && low <= level && level <= high ? [{ part, at, high }] : [];
    });
    return {
      level,
      slabs: slabs.filter((slab) => slab.level === level),
      rods: through.map(({ part, at }) => ({ key: `${part}@${level}`, at, from: level, to: level, part })),
      above: next === undefined ? [] : through.filter(({ high }) => next <= high).map(({ part, at }) => ({ key: `${part}>${level}`, at, from: level, to: next, part })),
    };
  });
}

/** 図の枠を決める、いちばん奥といちばん手前の層。出す層を替えても変わらない。 */
export function reachOf(stack: Stack, faced: boolean): readonly [low: number, high: number] {
  const { wheels, dial, hands } = stack;
  return [stack.kind === 'quartz' ? stack.power : stack.hairspring, faced ? Math.max(dial, ...hands.values()) : Math.max(...wheels.values())];
}
