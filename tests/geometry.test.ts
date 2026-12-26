import { describe, expect, it } from 'vitest';
import { beatFrom, initialState, inspect, type MechanicalMovement, poseAt, type State } from '../src/engine';
import { BALANCE_RADIUS, escapementShape, escapeWheelPath, extentOf, gearPath, hairspringPath, mainspringPath, polar, SCALE, toothPhases } from '../src/ui/model/geometry';
import { bodyWith, compiled, gear, mesh, sample } from './helpers';

const small = compiled(sample('small-second')).movement;
const sweep = compiled(sample('sweep-second')).movement;
/** 噛み合いを逆の順に書き、2 つの歯車と噛み合う歯車を足し、ガンギ車を大きくした見本。 */
const changed = (() => {
  const json = sample('small-second');
  for (const link of json.connections) if (link.type === 'mesh') Object.assign(link, { parts: link.parts.reverse(), angle: (link.angle + 180) % 360 });
  const part = (id: string) => json.parts.find((found: { id: string }) => found.id === id);
  json.parts.push(gear('more', 31, part('barrel').module));
  json.connections.push(mesh('more', 'barrel', 200));
  part('escape-wheel').diameter = 20;
  return compiled(json).movement;
})();
const DEG = Math.PI / 180;

/** 線の文字列に出てくる点。円弧は、終わりの点だけを数える。 */
const pointsOf = (path: string): [number, number][] =>
  [...path.replace(/A[\d. ]+? 0 0 [01] /g, 'L').matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
const radii = (path: string) => pointsOf(path).map(([x, y]) => Math.hypot(x, y));

const next = (movement: MechanicalMovement, state: State): State => {
  const beat = beatFrom(movement, state);
  if (typeof beat === 'string') throw new Error(beat);
  return beat.next;
};

describe('歯車の線（UI-03）', () => {
  it('歯の数と、歯先の円。歯先はモジュール 1 つぶん、噛み合いの円より外に出る（MOV-06）', () => {
    const path = gearPath(gear('a', 72, 0.12), false);
    expect(pointsOf(path)).toHaveLength(72 * 4);
    expect(Math.max(...radii(path))).toBeCloseTo(((72 * 0.12) / 2 + 0.12) * SCALE, 1);
    expect(gearPath(gear('a', 72, 0.12), true).match(/Z/g)).toHaveLength(6); // 輪郭と、5 つの窓
    // 1 つ目の歯は 12 時を向く
    const [, left, right] = pointsOf(path);
    expect([left![0] + right![0], Math.sign(left![1])]).toEqual([expect.closeTo(0, 9), -1]);
  });

  it.each([['small-second', small], ['sweep-second', sweep], ['逆の順', changed]] as const)('%s: 動いても、噛み合うところで歯と谷がそろう', (_name, movement) => {
    const phases = toothPhases(movement);
    let state = initialState(movement);
    const check = (bodies: readonly number[]) => {
      for (const { gears, bodies: [a, b], angle } of movement.meshes) {
        // 接点の側の、歯の中心からのずれ（歯の間隔を 1 とする）。2 つの歯車は逆に回るので、和が一定になる
        const [first, second] = [
          ((angle - phases.get(gears[0].id)! - bodies[a]!) * gears[0].teeth) / 360,
          ((angle + 180 - phases.get(gears[1].id)! - bodies[b]!) * gears[1].teeth) / 360,
        ];
        const off = first + second - 0.5;
        expect(Math.abs(off - Math.round(off))).toBeLessThan(1e-6);
      }
    };
    for (let i = 0; i < 50; i += 1) {
      check(inspect(movement, state).bodies.map(({ angle }) => angle));
      const beat = beatFrom(movement, state);
      if (typeof beat === 'string') throw new Error(beat);
      check(poseAt(movement, beat, beat.segments[2]!.from + beat.segments[2]!.seconds * 0.4).bodies);
      state = beat.next;
    }
    expect(phases.size).toBe(movement.bodies.flatMap(({ parts }) => parts).filter(({ type }) => type === 'gear').length);
  });

  it('図の広さは、いちばん遠い歯先とテンプの円を含む', () => {
    for (const movement of [small, sweep, changed]) {
      const extent = extentOf(movement);
      let far = 0;
      for (const { position, parts } of movement.bodies) {
        for (const part of parts) if (part.type === 'gear') far = Math.max(far, Math.hypot(position!.x, position!.y) * SCALE + Math.max(...radii(gearPath(part, false))));
      }
      expect(extent).toBeGreaterThanOrEqual(far - 0.02);
      const wheel = bodyWith(movement, 'escape-wheel').position!;
      const ratio = movement.escapement.wheel.diameter / 2 / 100;
      const [x, y] = polar(-escapementShape(movement.escapement).balanceY * ratio, movement.escapement.direction);
      expect(extent).toBeGreaterThanOrEqual((Math.hypot(wheel.x + x, wheel.y + y) + BALANCE_RADIUS * ratio) * SCALE - 0.02);
    }
  });
});

describe('脱進機の線（UI-03・ESC-01）', () => {
  const turned = ([x, y]: [number, number], degrees: number): [number, number] => [
    x * Math.cos(degrees * DEG) - y * Math.sin(degrees * DEG),
    x * Math.sin(degrees * DEG) + y * Math.cos(degrees * DEG),
  ];
  /** 点が多角形の中にあるか。 */
  const inside = ([x, y]: [number, number], polygon: [number, number][]): boolean => {
    let odd = false;
    for (const [i, [ax, ay]] of polygon.entries()) {
      const [bx, by] = polygon.at(i - 1)!;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
    }
    return odd;
  };

  it.each([['small-second', small], ['sweep-second', sweep]] as const)('%s: 止まっている間は、歯がツメに受けられ、歯とツメは重ならない', (_name, movement) => {
    const { wheel, fork } = movement.escapement;
    const shape = escapementShape(movement.escapement);
    const body = bodyWith(movement, 'escape-wheel');
    const sense = body.rate.num > 0n ? 1 : -1;
    const teeth = Array.from({ length: wheel.teeth }, (_, i) => (360 / wheel.teeth) * i);
    let state = initialState(movement);
    for (let i = 0; i < 6; i += 1) {
      const beat = beatFrom(movement, state);
      if (typeof beat === 'string') throw new Error(beat);
      for (const [at, { from, seconds, phase }] of beat.segments.entries()) {
        for (const part of [0.02, 0.5, 0.98]) {
          const pose = poseAt(movement, beat, from + seconds * part);
          const turn = shape.wheelStart + sense * pose.bodies[body.index]!;
          // アンクルの角度は、ガンギ車の回る向きが正。図の中では時計回りが正
          const pallets = shape.pallets.map(({ path }) => pointsOf(path).map((point): [number, number] => {
            const [x, y] = turned(point, pose.fork);
            return [x, y + shape.forkY];
          }));
          const tips = teeth.map((tooth): [number, number] => [...polar(100, tooth + turn)] as [number, number]);
          // 歯先は、ツメの中へ深く入らない（0.6 は、ガンギ車の半径の 0.6%）
          for (const [px, py] of tips) {
            const shrunk = pallets.map((pallet) => {
              const [cx, cy] = [pallet.reduce((sum, [x]) => sum + x, 0) / 4, pallet.reduce((sum, [, y]) => sum + y, 0) / 4];
              return pallet.map(([x, y]): [number, number] => [x + (cx - x) * 0.15, y + (cy - y) * 0.15]);
            });
            expect([phase, part, shrunk.some((pallet) => inside([px, py], pallet))]).toEqual([phase, part, false]);
          }
          if (at === 0 || at === 4) {
            // 受けている側: 歯先から先（回る向き）へ 1° 進めば、ツメの中に入る
            const holding = tips.some((_, k) => {
              const [x, y] = polar(100, teeth[k]! + turn + 1);
              return pallets.some((pallet) => inside([x, y], pallet));
            });
            expect([i, phase, holding]).toEqual([i, phase, true]);
          }
        }
      }
      state = next(movement, state);
    }
    expect(fork.travel).toBe(10);
  });

  it('ガンギ車の歯の数。歯が少なくても、線に使えない数が出ない', () => {
    expect(radii(escapeWheelPath(20)).filter((radius) => Math.abs(radius - 100) < 0.01)).toHaveLength(20);
    for (const teeth of [1, 2, 3, 15, 20, 1000]) {
      const shape = escapementShape({ ...small.escapement, wheel: { ...small.escapement.wheel, teeth }, fork: { ...small.escapement.fork, drop: 36 / teeth } });
      expect(Math.abs(shape.balanceY)).toBeLessThan(1000);
      expect(shape.pallets.map(({ path }) => path).join('')).not.toMatch(/NaN|Infinity|e/);
      expect(escapeWheelPath(teeth)).not.toMatch(/NaN|Infinity|e/);
    }
  });

  it('ヒゲゼンマイの外の端は、テンプが振れても動かない', () => {
    const ends = [-300, 0, 250].map((balance) => pointsOf(hairspringPath(balance, -200)).at(-1));
    expect(ends).toEqual([ends[0], ends[0], ends[0]]);
    expect(pointsOf(hairspringPath(90, -200))[0]).toEqual([19, -200]);
    expect(pointsOf(mainspringPath(gear('a', 72, 0.12)))).toHaveLength(181);
  });
});
