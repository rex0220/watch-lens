import { describe, expect, it } from 'vitest';
import type { MechanicalMovement } from '../src/engine';
import { MECHANICAL_IDS, sampleMovement } from '../src/samples';
import { dialOf } from '../src/ui/model/dial';
import { balanceCenter, BALANCE_RADIUS, bodyCenter, clickLift, clickShape, escapementScale, escapementShape, extentOf, JEWEL_RADIUS, jewelCenter, type Point, ROLLER_JEWEL, SCALE, senseOf } from '../src/ui/model/geometry';
import { INITIAL_LAYERS, type Layers } from '../src/ui/model/look';
import { between, bounded, discFrame, FACING, FIRST_ORBITS, GAPS, lensOf, LIMIT, type Orbit, planeAt, project, sweptFrame, THICKNESS, THINNEST } from '../src/ui/model/orbit';
import { bodyKey } from '../src/ui/model/parts';
import { type Floor, floorsOf, reachOf, type Slab, stackOf } from '../src/ui/model/stack';
import { compiled, fixed, gear, machine, mesh } from './helpers';

// 立体と分解（UI-12・5.15）

const ALL: Layers = { ...INITIAL_LAYERS, motion: true };
const MOVEMENTS = MECHANICAL_IDS.map((id) => [id, sampleMovement(id)] as const);
const DEG = Math.PI / 180;

/** でたらめな数。種が同じなら、いつも同じ */
function dice(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}
const orbits = (count: number, seed = 7): readonly (readonly [Orbit, boolean])[] => {
  const next = dice(seed);
  return Array.from({ length: count }, () => [bounded({ yaw: (next() * 2 - 1) * 90, pitch: (next() * 2 - 1) * 90, gap: next() * 40 }), next() < 0.5]);
};
/** 3 次元の回転を、軸ごとに順に行う。手前が正の奥行きも返す */
function rotated([x, y, z]: readonly [number, number, number], { yaw, pitch }: Orbit, back: boolean): readonly [number, number, number] {
  const [s, c] = [Math.sin((yaw + (back ? 180 : 0)) * DEG), Math.cos((yaw + (back ? 180 : 0)) * DEG)];
  const [x1, z1] = [x * c + z * s, z * c - x * s];
  const [t, d] = [Math.sin(pitch * DEG), Math.cos(pitch * DEG)];
  return [x1, y * d - z1 * t, y * t + z1 * d];
}
/** 部品を囲む円と、歯の高さ。針は、先の通る円とする。アンクルと文字盤は、円で表せないので null */
function discOf(movement: MechanicalMovement, { shape }: Slab): { readonly at: Point; readonly radius: number; readonly body: number; readonly tooth: number } | null {
  const { escapement, escapeBody, springBody, winding } = movement;
  const outer = (teeth: number, module: number) => (teeth / 2 + 1) * module * SCALE;
  if (shape.kind === 'gear') return { at: bodyCenter(movement, shape.body)!, radius: outer(shape.gear.teeth, shape.gear.module), body: shape.body, tooth: shape.gear.module * SCALE };
  if (shape.kind === 'escape-wheel') return { at: bodyCenter(movement, escapeBody)!, radius: (escapement.wheel.diameter * SCALE) / 2, body: escapeBody, tooth: 0 };
  if (shape.kind === 'ratchet') return { at: bodyCenter(movement, springBody)!, radius: outer(winding.ratchet.teeth, winding.ratchet.module), body: springBody, tooth: 0 };
  if (shape.kind === 'balance') return { at: balanceCenter(movement)!, radius: BALANCE_RADIUS * escapementScale(escapement), body: -1, tooth: 0 };
  const hand = shape.kind === 'hand' ? dialOf(movement).hands.find(({ kind }) => kind === shape.hand) : undefined;
  return hand === undefined ? null : { at: hand.center, radius: hand.length, body: hand.body, tooth: 0 };
}
const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const everything = (movement: MechanicalMovement): readonly Floor[] => floorsOf(movement, stackOf(movement), ALL, true);

describe('部品の層（UI-12・AD-22）', () => {
  it.each(MOVEMENTS)('%s: 噛み合う歯車は同じ層にあり、力の道は 1 つずつ奥へ進む', (_, movement) => {
    const { wheels, fork, roller, balance, hairspring, dial, hands } = stackOf(movement);
    const descending = [fork, roller, balance, hairspring];
    for (const { gears } of movement.meshes) expect(wheels.get(gears[0].id)).toBe(wheels.get(gears[1].id));
    const steps = movement.path.slice(1).map((to, i) => {
      const { gears } = movement.meshes.find(({ bodies }) => bodies.includes(to) && bodies.includes(movement.path[i]!))!;
      return wheels.get(gears[0].id);
    });
    expect(steps).toEqual(steps.map((_step, i) => 0 - i));
    const escape = wheels.get(movement.escapement.wheel.id)!;
    expect(escape).toBe(steps.at(-1)! - 1);
    // ツメはガンギ車の歯に触れるので、同じ層。そこから、振り座、テンプ、ヒゲゼンマイの順に奥へ。文字盤と針は、どの歯車よりも手前
    expect(fork).toBe(escape);
    expect(descending).toEqual([...descending].sort((a, b) => b - a));
    expect(dial).toBeGreaterThan(Math.max(...wheels.values()));
    const order = [...hands].sort((a, b) => a[1] - b[1]).map(([kind]) => kind);
    // 小さな文字盤の針は、中心の針の下を通る
    expect(order).toEqual({ 中三針: ['hour', 'minute', 'second'], ストップウォッチ: ['minute', 'second'] }[movement.name] ?? ['second', 'hour', 'minute']);
    expect(Math.min(...hands.values())).toBeGreaterThan(dial);
  });

  it.each(MOVEMENTS)('%s: いちばん狭い間でも、部品の厚みが重ならない', (_, movement) => {
    const floors = everything(movement);
    for (const [i, { level }] of floors.entries()) {
      const below = floors[i - 1];
      // 針は薄いので、厚みを付けない
      if (below !== undefined && floors[i]!.slabs.every(({ shape }) => shape.kind !== 'hand')) expect((level - below.level) * GAPS.least).toBeGreaterThan(THICKNESS - 1e-9);
    }
  });

  it.each(MOVEMENTS)('%s: 同じ層の部品は重ならず、軸はほかの部品を突き抜けない', (_, movement) => {
    let [pairs, crossings] = [0, 0];
    for (const { slabs, rods } of everything(movement)) {
      const discs = slabs.flatMap((slab) => discOf(movement, slab) ?? []);
      for (const [i, p] of discs.entries()) {
        for (const q of discs.slice(i + 1)) {
          pairs += 1;
          const meshed = movement.meshes.some(({ bodies }) => bodies.includes(p.body) && bodies.includes(q.body));
          // 噛み合う 2 つは、互いの歯の高さまで重なる
          expect(distance(p.at, q.at)).toBeGreaterThan(p.radius + q.radius - (meshed ? p.tooth + q.tooth + 0.01 : 0));
        }
        for (const { at } of rods) {
          const apart = distance(p.at, at);
          if (apart < 0.1) continue; // 同じ中心は、同じ軸か、中を通る軸
          crossings += 1;
          expect(apart).toBeGreaterThan(p.radius + 1.1); // 軸の太さの半分
        }
      }
    }
    expect(pairs).toBeGreaterThan(4);
    expect(crossings).toBeGreaterThan(8);
  });

  it.each(MOVEMENTS)('%s: 軸は、いちばん奥の部品からいちばん手前の部品まで、切れ目なくつながる', (_, movement) => {
    const floors = everything(movement);
    const levels = floors.map(({ level }) => level);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
    for (const { index } of movement.bodies) {
      const own = floors.flatMap(({ level, slabs }) => (slabs.some(({ shape }) => (shape.kind === 'gear' && shape.body === index) || (shape.kind === 'hand' && stackHand(movement, shape.hand) === index)) ? [level] : []));
      const extra = [index === movement.escapeBody ? stackOf(movement).wheels.get(movement.escapement.wheel.id)! : [], index === movement.springBody ? stackOf(movement).wheels.get(movement.winding.ratchet.id)! : []].flat();
      // ハートカムと、摩擦ではまっている元の軸は、ボタンのしくみの層まで伸びる（5.16）
      const hearts = movement.control?.hearts.filter(({ body }) => body === index || movement.bodies[body]!.slipsOn === index) ?? [];
      if (hearts.length > 0) extra.push(stackOf(movement).control!);
      const [low, high] = [Math.min(...own, ...extra), Math.max(...own, ...extra)];
      const pieces = floors.flatMap(({ above }) => above.filter(({ part }) => part === bodyKey(index)));
      expect(pieces[0]!.from).toBe(low);
      expect(pieces.at(-1)!.to).toBe(high);
      for (const [i, piece] of pieces.slice(1).entries()) expect(piece.from).toBe(pieces[i]!.to);
    }
  });
  const stackHand = (movement: MechanicalMovement, kind: string): number => movement.bodies.find(({ parts }) => parts.some((part) => part.type === 'hand' && part.kind === kind))!.index;

  it('出していない層の部品と、それだけが付く軸は描かない', () => {
    const movement = sampleMovement('small-second-1');
    const stack = stackOf(movement);
    const kinds = (layers: Layers, faced: boolean) => new Set(floorsOf(movement, stack, layers, faced).flatMap(({ slabs }) => slabs.map(({ shape }) => shape.kind)));
    expect([...kinds(ALL, true)].sort()).toEqual(['balance', 'dial', 'escape-wheel', 'fork', 'gear', 'hairspring', 'hand', 'jewel', 'ratchet', 'roller']);
    expect([...kinds({ ...ALL, escapement: false, winding: false }, false)]).toEqual(['gear']);
    const hour = bodyKey(stackHand(movement, 'hour'));
    const rods = (layers: Layers) => floorsOf(movement, stack, layers, true).flatMap(({ above }) => above.filter(({ part }) => part === hour));
    expect(rods(ALL).length).toBeGreaterThan(0);
    expect(rods(INITIAL_LAYERS)).toEqual([]);
    expect(floorsOf(movement, stack, { ...ALL, main: false, motion: false, escapement: false, winding: false }, false)).toEqual([]);
    // 枠は、出す層を替えても変わらない
    expect(reachOf(stack, true)[1]).toBeGreaterThan(reachOf(stack, false)[1]);
  });

  it('見本に無い形の機構でも、層が決まる', () => {
    // 遊び車: 1 つの歯車が前後の 2 つと噛み合うので、3 つとも同じ層
    const idler = compiled(
      machine([gear('barrel', 60), gear('idler', 20), gear('pinion', 10)], [fixed('spring', 'barrel'), mesh('barrel', 'idler'), mesh('idler', 'pinion'), fixed('pinion', 'escape')]),
    ).movement;
    const level = (movement: MechanicalMovement, ...ids: string[]) => ids.map((id) => stackOf(movement).wheels.get(id));
    expect(level(idler, 'barrel', 'idler', 'pinion', 'escape')).toEqual([0, 0, 0, -1]);
    // ゼンマイとガンギ車が同じ軸で、噛み合いも針も無い
    const direct = compiled(machine([], [fixed('spring', 'escape')])).movement;
    expect(level(direct, 'escape', 'ratchet')).toEqual([-1, 0.55]);
    expect(everything(direct).length).toBeGreaterThan(5);
    // 噛み合わない歯車も、層を持つ
    const spare = compiled(machine([gear('spare', 12)], [fixed('spring', 'escape', 'spare')])).movement;
    expect(level(spare, 'spare')).toEqual([1]);
  });
});

describe('斜めから見る向き（UI-12・AD-21）', () => {
  it('左右・上下とも 0 なら、正面の図と同じところに写る', () => {
    const lens = lensOf(FACING, false);
    for (const z of [-50, 0, 30]) {
      const [x, y] = project(lens, [12, -34], z);
      expect(x).toBeCloseTo(12, 12);
      expect(y).toBeCloseTo(-34, 12);
    }
    expect(planeAt(lens, 0).replaceAll('-0.00000', '0.00000')).toBe('matrix(1.00000 0.00000 0.00000 1.00000 0.00000 0.00000)');
    expect(lens.back).toBe(false);
    // 裏から見ると、左右だけが逆になる
    const [x, y] = project(lensOf(FACING, true), [12, -34], 0);
    expect(x).toBeCloseTo(-12, 12);
    expect(y).toBeCloseTo(-34, 12);
  });

  it('写す式が、3 次元の回転を軸ごとに行った結果と合う。12 時はいつも上', () => {
    const next = dice(3);
    for (const [orbit, back] of orbits(500)) {
      const lens = lensOf(orbit, back);
      const [x, y, z] = [next() * 200 - 100, next() * 200 - 100, next() * 300 - 150];
      const [u, v] = rotated([x, y, z], orbit, back);
      const at = project(lens, [x, y], z);
      expect(at[0]).toBeCloseTo(u, 9);
      expect(at[1]).toBeCloseTo(v, 9);
      const [a, b, c, d, e, f] = planeAt(lens, z).match(/-?[\d.]+/g)!.map(Number) as [number, number, number, number, number, number];
      expect(a * x + c * y + e).toBeCloseTo(u, 1);
      expect(b * x + d * y + f).toBeCloseTo(v, 1);
      const noon = project(lens, [0, -1], 0);
      expect(noon[0]).toBeCloseTo(0, 12);
      expect(noon[1]).toBeLessThan(0);
      // 縮まない向き
      expect(Math.hypot(...lens.level)).toBeCloseTo(1, 12);
      expect(Math.hypot(...project(lens, lens.level, 0))).toBeCloseTo(1, 9);
    }
  });

  it('奥から描く: 画面で同じところに来る 2 つの層は、後で描くほうが手前にある', () => {
    const next = dice(11);
    for (const [orbit, back] of orbits(400, 5)) {
      const lens = lensOf(orbit, back);
      const [low, high] = [next() * 100 - 50, 51 + next() * 100];
      const [x, y] = [next() * 100 - 50, next() * 100 - 50];
      const [u, v] = project(lens, [x, y], high);
      // low の面で、画面の同じ点に来るところ
      const px = (u - lens.e * low) / lens.a;
      const py = (v - lens.f * low - lens.b * px) / lens.d;
      const [near, far] = [rotated([x, y, high], orbit, back), rotated([px, py, low], orbit, back)];
      expect(near[0]).toBeCloseTo(far[0], 6);
      expect(near[1]).toBeCloseTo(far[1], 6);
      expect(near[2] > far[2]).toBe(!lens.back);
    }
  });

  it('動かせる範囲から出ない', () => {
    for (const [{ yaw, pitch, gap }] of orbits(500, 23)) {
      expect(Math.abs(yaw)).toBeLessThanOrEqual(LIMIT);
      expect(Math.abs(pitch)).toBeLessThanOrEqual(LIMIT);
      expect(Math.cos(yaw * DEG) * Math.cos(pitch * DEG)).toBeGreaterThan(THINNEST - 1e-9);
      expect(gap).toBeGreaterThanOrEqual(GAPS.least);
      expect(gap).toBeLessThanOrEqual(GAPS.most);
    }
    // 初めの向きは範囲の中にあり、途中の向きも範囲の中を通る
    for (const orbit of Object.values(FIRST_ORBITS)) expect(bounded(orbit)).toEqual(orbit);
    for (let share = 0; share <= 1; share += 0.1) {
      const middle = between(FIRST_ORBITS.solid, FIRST_ORBITS.spread, share);
      expect(bounded(middle)).toEqual(middle);
    }
    expect(between(FACING, FIRST_ORBITS.spread, 1)).toEqual(FIRST_ORBITS.spread);
  });

  it.each(MOVEMENTS)('%s: 枠に、すべての部品が入る', (_, movement) => {
    const stack = stackOf(movement);
    const [low, high] = reachOf(stack, true);
    const floors = everything(movement);
    for (const [orbit, back] of [...orbits(40, 31), ...Object.values(FIRST_ORBITS).flatMap((orbit) => [[orbit, false] as const, [orbit, true] as const])]) {
      const lens = lensOf(orbit, back);
      const frame = sweptFrame(lens, extentOf(movement) * 1.05, low * orbit.gap - THICKNESS, high * orbit.gap);
      for (const slab of floors.flatMap(({ slabs }) => slabs)) {
        const disc = discOf(movement, slab);
        if (disc === null) continue;
        const own = discFrame(lens, disc.at, disc.radius, slab.level * orbit.gap);
        expect(own.x).toBeGreaterThan(frame.x);
        expect(own.y).toBeGreaterThan(frame.y);
        expect(own.x + own.width).toBeLessThan(frame.x + frame.width);
        expect(own.y + own.height).toBeLessThan(frame.y + frame.height);
      }
    }
  });

  it('角穴車が大きい機構でも、角穴車とコハゼが枠に入る。見本の図の大きさは変わらない', () => {
    const extents = MECHANICAL_IDS.map((id) => extentOf(sampleMovement(id)));
    for (const [i, id] of MECHANICAL_IDS.entries()) {
      const movement = sampleMovement(id);
      const { ratchet } = movement.winding;
      const smaller = { ...movement, winding: { ...movement.winding, ratchet: { ...ratchet, teeth: 8 } } };
      expect(extentOf(smaller)).toBe(extents[i]); // 見本では、角穴車が図の大きさを決めていない
      // コハゼの置く向きによって、いちばん遠いところが、角穴車・支点・先のどれかに替わる
      for (const [teeth, direction] of [60, 120, 240].flatMap((count) => Array.from({ length: 12 }, (_, k) => [count, k * 30] as const))) {
        const large = { ...movement, winding: { ...movement.winding, direction, ratchet: { ...ratchet, teeth } } };
        const extent = extentOf(large);
        const barrel = bodyCenter(large, large.springBody)!;
        expect(extent).toBeGreaterThanOrEqual(Math.hypot(...barrel) + (teeth * ratchet.module * SCALE) / 2);
        const { pivot, points, head } = clickShape(large.winding);
        const turn = ([x, y]: Point, degrees: number): Point => [x * Math.cos(degrees * DEG) - y * Math.sin(degrees * DEG), x * Math.sin(degrees * DEG) + y * Math.cos(degrees * DEG)];
        const reach = (x: number, y: number): number => {
          const [across, down] = turn([x, y], direction);
          return Math.hypot(barrel[0] + across, barrel[1] + down);
        };
        expect(extent).toBeGreaterThanOrEqual(reach(...pivot) + head);
        for (let wound = 0; wound < 1; wound += 1 / 32) {
          for (const point of points) {
            const [x, y] = turn(point, clickLift(large.winding, wound));
            expect(extent * 1.0001).toBeGreaterThan(reach(pivot[0] + x, pivot[1] + y));
          }
        }
      }
    }
  });

  it.each(MOVEMENTS)('%s: 振り石は、テンプの振れに合わせて動き、アンクルの箱の中を通る', (_, movement) => {
    const { escapement } = movement;
    const scale = escapementScale(escapement);
    const { balanceY } = escapementShape(escapement);
    const center = balanceCenter(movement)!;
    const escape = bodyCenter(movement, movement.escapeBody)!;
    expect(balanceY).toBeLessThan(0);
    for (const angle of [-200, -20, 0, 20, 90, 200]) {
      const jewel = jewelCenter(movement, angle)!;
      expect(distance(jewel, center)).toBeCloseTo(ROLLER_JEWEL * scale, 9);
      // 0 度では、テンプからガンギ車へ向かう線の上にある
      const toward = Math.atan2(jewel[1] - center[1], jewel[0] - center[0]) - Math.atan2(escape[1] - center[1], escape[0] - center[0]);
      expect(Math.cos(toward - senseOf(movement) * angle * DEG)).toBeCloseTo(1, 9);
    }
    expect(JEWEL_RADIUS).toBeLessThan(5);
  });
});
