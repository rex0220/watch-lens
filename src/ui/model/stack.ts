import type { Gear, HandKind, Movement } from '../../engine';
import { controlShape } from './control';
import { dialOf } from './dial';
import { balanceCenter, bodyCenter, type Point } from './geometry';
import { layerOfGear, type Layers } from './look';
import { bodyKey, carriesForce, type ControlKey, gearsOf, type PartKey } from './parts';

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
/** 文字盤から 1 本目の針までと、針と針の間 */
const HAND = 0.3;

/** 部品ごとの層。大きいほど文字盤に近い。力の道の初めの噛み合いが 0 */
export interface Stack {
  /** 歯車・ガンギ車・角穴車・コラムホイールの ID から、層 */
  readonly wheels: ReadonlyMap<string, number>;
  /** アンクルと、振り石の先。ガンギ車と同じ */
  readonly fork: number;
  readonly roller: number;
  readonly balance: number;
  readonly hairspring: number;
  /** ボタンのしくみとハートカム。無ければ null */
  readonly control: number | null;
  readonly dial: number;
  readonly hands: ReadonlyMap<HandKind, number>;
}

export function stackOf(movement: Movement): Stack {
  const { path, bodies, meshes, winding, escapement } = movement;
  const wheels = new Map<string, number>();
  /** 噛み合う 2 つの歯車を、同じ層に置く。片方の層が決まっていれば（遊び車）、それに合わせる */
  const settle = (gears: readonly Gear[], fresh: number): number => {
    const known = gears.map(({ id }) => wheels.get(id)).find((level) => level !== undefined);
    const level = known ?? fresh;
    for (const { id } of gears) if (!wheels.has(id)) wheels.set(id, level);
    return level;
  };

  // 力の道は、噛み合い 1 つごとに 1 段ずつ奥へ
  let deepest = 1;
  for (const [i, to] of path.slice(1).entries()) {
    const mesh = meshes.find(({ bodies: ends }) => ends.includes(path[i] ?? -1) && ends.includes(to));
    if (mesh !== undefined) deepest = Math.min(deepest, settle(mesh.gears, deepest - 1));
  }
  deepest = Math.min(deepest, 0);
  // 日の裏と 30 分計は、力の道から近い順に、1 段ずつ手前へ
  let nearest = 0;
  const reached = new Set(path);
  for (const from of reached) {
    for (const { gears, bodies: ends } of meshes) {
      if (!ends.includes(from)) continue;
      for (const end of ends) reached.add(end);
      if (gears.some(({ id }) => !wheels.has(id))) nearest = Math.max(nearest, settle(gears, nearest + 1));
    }
  }
  // どこにも噛み合わない歯車
  for (const gear of bodies.flatMap(gearsOf)) if (!wheels.has(gear.id)) nearest = settle([gear], nearest + 1);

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

/** 平たい部品 1 つ */
export interface Slab {
  readonly key: string;
  readonly level: number;
  readonly shape:
    | { readonly kind: 'gear'; readonly gear: Gear; readonly body: number; readonly main: boolean; readonly spring: boolean }
    | { readonly kind: 'escape-wheel' | 'ratchet' | 'fork' | 'jewel' | 'roller' | 'balance' | 'hairspring' | 'dial' }
    | { readonly kind: 'hand'; readonly hand: HandKind }
    | { readonly kind: 'heart'; readonly which: 0 | 1; readonly body: number }
    | { readonly kind: ControlKey | 'pusher' };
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

/** 図に出す層だけを、奥から手前の順に並べる。faced は、文字盤と針を出すか。 */
export function floorsOf(movement: Movement, stack: Stack, layers: Layers, faced: boolean): readonly Floor[] {
  const { bodies, springBody, escapeBody, escapement, winding } = movement;
  const slabs: Slab[] = [];
  /** 軸ごとの、付いている部品の層 */
  const spans = new Map<PartKey, { readonly at: Point; readonly levels: number[] }>();
  const attach = (part: PartKey, at: Point | null, level: number): void => {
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
  const barrel = bodyCenter(movement, springBody);
  const ratchet = stack.wheels.get(winding.ratchet.id);
  if (layers.winding && barrel !== null && ratchet !== undefined) {
    slabs.push({ key: winding.ratchet.id, level: ratchet, shape: { kind: 'ratchet' } });
    attach(bodyKey(springBody), barrel, ratchet);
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
      const carrier = bodies[body]?.slipsOn;
      if (typeof carrier === 'number' && spans.has(bodyKey(carrier))) attach(bodyKey(carrier), center, level);
    }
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
export function reachOf({ wheels, hairspring, dial, hands }: Stack, faced: boolean): readonly [low: number, high: number] {
  return [hairspring, faced ? Math.max(dial, ...hands.values()) : Math.max(...wheels.values())];
}
