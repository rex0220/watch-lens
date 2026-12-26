import { describe, expect, it } from 'vitest';
import type { MechanicalMovement } from '../src/engine';
import { MECHANICAL_IDS, sampleMovement } from '../src/samples';
import { LANGUAGES, type Language, TEXTS } from '../src/text';
import { type Box, clipped, placeCallouts } from '../src/ui/model/callouts';
import { dimensionsOf } from '../src/ui/model/dimensions';
import { balanceCenter, bodyCenter, type Point, widthOf } from '../src/ui/model/geometry';
import { INITIAL_LAYERS, type Layers, SPREAD_LAYERS } from '../src/ui/model/look';
import { forceRoute, frameOf, letteringOf, namedDiscs, routePaths, type Size, sizeLines } from '../src/ui/model/marks';
import { bounded, FACING, FIRST_ORBITS, type Frame, GAPS, type Lens, lensOf, LIMIT, type Orbit, project } from '../src/ui/model/orbit';
import { partKeys, type PartKey, partName } from '../src/ui/model/parts';
import { floorsOf, stackOf } from '../src/ui/model/stack';
import { createTurntable, FRONT, PULL, SETTLE, SWING, type Turntable } from '../src/ui/model/turntable';
import { randomNumbers } from './helpers';

// 図の向きの操作と、図に重ねる力の道・寸法・名前（UI-12・5.15）

const MOVEMENTS = MECHANICAL_IDS.map((id) => [id, sampleMovement(id)] as const);
const { solid, spread } = FIRST_ORBITS;
/** 描画のたびに each を呼びながら、seconds 秒進める */
function run(table: Turntable, seconds: number, each = (): void => {}): void {
  for (let i = 0; i < Math.round(seconds * 60); i += 1) {
    table.advance(1 / 60);
    each();
  }
}
const entered = (stance: 'solid' | 'spread'): Turntable => {
  const table = createTurntable();
  table.enter(stance, false);
  return table;
};

describe('図の向き（UI-12）', () => {
  it('初めは正面。切り替えると、およそ 0.4 秒で、初めの向きに着く', () => {
    const table = createTurntable();
    expect(table.shown).toMatchObject({ stance: 'front', back: false, orbit: FACING, turning: false });
    table.enter('solid', true);
    expect(table.shown).toMatchObject({ stance: 'solid', orbit: FACING, turning: true });
    const seen: Orbit[] = [];
    run(table, SWING - 0.05, () => seen.push(table.shown.orbit));
    for (const [i, orbit] of seen.entries()) {
      expect(bounded(orbit)).toEqual(orbit);
      expect(orbit.yaw).toBeGreaterThan(seen[i - 1]?.yaw ?? 0);
      expect(orbit.yaw).toBeLessThan(solid.yaw);
    }
    run(table, 0.1);
    expect(table.shown.orbit).toEqual(solid);
    // 止まったら、時間を進めなくてよい
    run(table, SETTLE);
    expect([table.shown.turning, table.moving]).toEqual([false, false]);
    const { shown } = table;
    table.advance(1);
    expect(table.shown).toBe(shown);
  });

  it('動きを減らす設定では、すぐに切り替わる。正面へは、いつもすぐに戻る', () => {
    const table = createTurntable();
    table.enter('spread', false);
    expect(table.shown).toMatchObject({ stance: 'spread', orbit: spread, turning: false });
    table.enter('front', true);
    expect(table.shown).toMatchObject({ stance: 'front', orbit: FACING, turning: false });
  });

  it('引いた向きに回る。真横に近くなるときは、上下を戻す', () => {
    for (const back of [false, true]) {
      const table = entered('solid');
      if (back) table.flip();
      // 手前の側の点が、引いた向きに動く
      const near = (): Point => project(table.shown.lens, [0, 0], (back ? -1 : 1) * 50);
      for (const [right, down] of [[10, 0], [-10, 0], [0, 10], [0, -10]] as const) {
        const before = near();
        const { yaw, pitch } = table.shown.orbit;
        table.drag(right, down);
        expect([table.shown.orbit.yaw - yaw, table.shown.orbit.pitch - pitch]).toEqual([expect.closeTo(PULL * right), expect.closeTo(-PULL * down)]);
        const after = near();
        expect(Math.sign(Math.round((right === 0 ? after[1] - before[1] : after[0] - before[0]) * 1e6))).toBe(Math.sign(right + down));
      }
    }
    const table = entered('solid');
    table.turn({ pitch: 200 });
    expect(table.shown.orbit).toMatchObject({ yaw: solid.yaw, pitch: expect.closeTo(69.7, 1) });
    table.turn({ yaw: 200 });
    expect(table.shown.orbit).toMatchObject({ yaw: LIMIT, pitch: expect.closeTo(28.7, 1) });
    table.turn({ gap: 1000 });
    expect(table.shown.orbit.gap).toBe(GAPS.most);
  });

  it('切り替えの途中で引いても、向きが跳ばず、層の間だけが動き終わるまで続く', () => {
    const table = entered('solid');
    table.enter('spread', true);
    run(table, SWING / 2);
    const { yaw, pitch, gap } = table.shown.orbit;
    expect(yaw).toBeGreaterThan(solid.yaw + 5);
    table.drag(5, 0);
    expect(table.shown.orbit).toEqual({ yaw: expect.closeTo(yaw + PULL * 5), pitch: expect.closeTo(pitch), gap: expect.closeTo(gap) });
    run(table, SWING);
    expect(table.shown.orbit).toEqual({ yaw: expect.closeTo(yaw + PULL * 5), pitch: expect.closeTo(pitch), gap: spread.gap });
    // 「左右」のつまみだけを動かしても、上下は、いまのところから跳ばない
    const slid = entered('solid');
    slid.enter('spread', true);
    run(slid, SWING / 2);
    const halfway = slid.shown.orbit;
    slid.turn({ yaw: 10 });
    expect(slid.shown.orbit).toEqual({ yaw: 10, pitch: expect.closeTo(halfway.pitch), gap: expect.closeTo(halfway.gap) });
    // 「離す」だけを動かしたら、角度は動き終わるまで続く
    const other = entered('solid');
    other.enter('spread', true);
    run(other, SWING / 2);
    const middle = other.shown.orbit;
    other.turn({ gap: 30 });
    expect(other.shown.orbit).toEqual({ yaw: expect.closeTo(middle.yaw), pitch: expect.closeTo(middle.pitch), gap: 30 });
    run(other, SWING);
    expect(other.shown.orbit).toEqual({ ...spread, gap: 30 });
  });

  it('立体と分解は、それぞれの向きを覚える。裏からは共通で、すぐに切り替わる。向きを戻すと、初めの向きと表の側に戻る', () => {
    const table = entered('solid');
    table.drag(20, 0);
    const turned = table.shown.orbit;
    table.enter('spread', false);
    expect(table.shown.orbit).toEqual(spread);
    table.flip();
    expect(table.shown).toMatchObject({ back: true, orbit: spread, turning: false });
    expect(table.shown.lens).toEqual(lensOf(spread, true));
    table.enter('front', false);
    table.enter('solid', false);
    expect(table.shown).toMatchObject({ back: true, orbit: turned });
    table.restore(false);
    expect(table.shown).toMatchObject({ back: false, orbit: solid, turning: false });
    // 正面では、回さない
    table.enter('front', false);
    for (const change of [() => table.drag(50, 50), () => table.turn({ gap: 30 }), () => table.restore(true)]) {
      change();
      expect(table.shown).toMatchObject({ stance: 'front', orbit: FACING, turning: false });
    }
  });

  it('決めた姿に、動きを付けずに替わる。使っていない見方の向きは、初めに戻る。行き先の姿は、切り替えの途中でも読める（SHR-03）', () => {
    const table = entered('solid');
    table.drag(20, 0);
    table.flip();
    table.enter('spread', true);
    run(table, SWING / 2);
    expect([table.facing, table.shown.turning]).toEqual([{ stance: 'spread', back: true, orbit: spread }, true]);
    const facing = { stance: 'spread', back: false, orbit: { yaw: 45.1, pitch: -25, gap: 28 } } as const;
    table.face(facing);
    expect([table.facing, table.shown, table.moving]).toEqual([facing, { ...facing, lens: lensOf(facing.orbit, false), turning: false }, false]);
    table.enter('solid', false);
    expect(table.shown.orbit).toEqual(solid);
    table.face(FRONT);
    expect([table.facing, table.shown.orbit]).toEqual([FRONT, FACING]);
    table.enter('spread', false);
    expect(table.shown).toMatchObject({ back: false, orbit: spread });
    // 初めの向きの値は、書き換えない
    table.drag(30, 30);
    expect(createTurntable().facing).toEqual(FRONT);
    expect(entered('spread').shown.orbit).toEqual({ yaw: 60, pitch: 20, gap: 24 });
  });

  it('引いている間は回っている印が付き、手を止めると消える', () => {
    const table = entered('solid');
    table.drag(5, 5);
    run(table, SETTLE - 0.03, () => expect(table.shown.turning).toBe(true));
    table.drag(5, 5);
    run(table, SETTLE - 0.03, () => expect(table.shown.turning).toBe(true));
    run(table, 0.1);
    expect(table.shown.turning).toBe(false);
  });
});

/** 初めの向き 4 通り: 立体と分解を、表と裏から */
const VIEWS = (['solid', 'spread'] as const).flatMap((stance) =>
  [false, true].map((back) => ({ stance, back, orbit: FIRST_ORBITS[stance], lens: lensOf(FIRST_ORBITS[stance], back), layers: stance === 'solid' ? INITIAL_LAYERS : SPREAD_LAYERS })),
);
const within = ({ at: [x, y], width, height }: Box, frame: Frame): boolean =>
  x - width / 2 >= frame.x && x + width / 2 <= frame.x + frame.width && y - height / 2 >= frame.y && y + height / 2 <= frame.y + frame.height;
const apart = (p: Box, q: Box): boolean => Math.abs(p.at[0] - q.at[0]) >= (p.width + q.width) / 2 || Math.abs(p.at[1] - q.at[1]) >= (p.height + q.height) / 2;

describe('図に重ねるもの（UI-12）', () => {
  it.each(MOVEMENTS)('%s: 力の道は、噛み合う層の上と、軸に沿ったところだけを通る', (_, movement) => {
    const stack = stackOf(movement);
    const route = forceRoute(movement, stack);
    expect(route[0]).toEqual({ at: bodyCenter(movement, movement.springBody), level: 0 });
    expect(route.at(-1)).toEqual({ at: balanceCenter(movement), level: stack.balance });
    let [across, along] = [0, 0];
    for (const [i, to] of route.slice(1).entries()) {
      const from = route[i]!;
      const moved = Math.hypot(to.at[0] - from.at[0], to.at[1] - from.at[1]) > 1e-9;
      // 1 度に、横か奥のどちらかだけへ進む
      expect(moved).toBe(to.level === from.level);
      if (moved) across += 1;
      else along += 1;
      expect(to.level).toBeLessThanOrEqual(from.level);
    }
    // 噛み合いの数と、ガンギ車からテンプまでの 1 つ
    expect(across).toBe(movement.path.length);
    expect(along).toBe(movement.path.length);
    const { line, arrows } = routePaths(route, lensOf(spread, false), spread.gap, 1);
    expect(line.split('L')).toHaveLength(route.length);
    expect(arrows.split('Z').length - 1).toBeGreaterThan(movement.path.length);
    // 真正面では、軸に沿った道は見えないので、矢印を付けない
    expect(routePaths(route, lensOf(FACING, false), GAPS.least, 1).arrows.split('Z').length - 1).toBe(across);
  });

  it.each(MOVEMENTS)('%s: 寸法は、その歯車と噛み合いの層に描き、直径の線は縮まない', (_, movement) => {
    const stack = stackOf(movement);
    let count = 0;
    for (const { orbit, lens } of VIEWS) {
      const frame = frameOf(movement, stack, true, lens, orbit.gap);
      for (const key of partKeys(movement)) {
        const dimensions = dimensionsOf(movement, key, SPREAD_LAYERS);
        const lines = sizeLines(dimensions, stack, lens, orbit.gap, frame, 5);
        expect(lines).toHaveLength((dimensions.diameter === null ? 0 : 1) + dimensions.distances.length);
        if (dimensions.diameter !== null) {
          const { center, radius, wheel } = dimensions.diameter;
          const { from, to } = lines[0]!;
          expect(Math.hypot(to[0] - from[0], to[1] - from[1])).toBeCloseTo(2 * radius, 8);
          const middle = project(lens, center, stack.wheels.get(wheel)! * orbit.gap);
          expect((from[0] + to[0]) / 2).toBeCloseTo(middle[0], 8);
          expect((from[1] + to[1]) / 2).toBeCloseTo(middle[1], 8);
        }
        for (const { wheel, from, to } of dimensions.distances) {
          const { gears } = movement.meshes.find(({ gears: pair }) => pair.some(({ id }) => id === wheel) && pair.some((gear) => stack.wheels.get(gear.id) === stack.wheels.get(wheel)))!;
          expect(stack.wheels.get(gears[0].id)).toBe(stack.wheels.get(gears[1].id));
          const z = stack.wheels.get(wheel)! * orbit.gap;
          expect(lines.some((line) => String(line.from) === String(project(lens, from, z)) && String(line.to) === String(project(lens, to, z)))).toBe(true);
          count += 1;
        }
        // 寸法の文字どうしは重ならない
        for (const [i, p] of lines.entries()) for (const q of lines.slice(i + 1)) expect([key, p.text, q.text, apart(p, q)]).toEqual([key, p.text, q.text, true]);
      }
    }
    expect(count).toBe(4 * 2 * movement.meshes.length);
  });

  it.each(MOVEMENTS)('%s: どの向きでも、寸法の文字は重ならず、枠からはみ出さない', (_, movement) => {
    const stack = stackOf(movement);
    const next = randomNumbers(17);
    const extremes = [-LIMIT, 0, LIMIT].flatMap((yaw) => [-LIMIT, 0, LIMIT].flatMap((pitch) => [GAPS.least, GAPS.most].map((gap) => ({ yaw, pitch, gap }))));
    const others = Array.from({ length: 300 }, () => ({ yaw: (next() * 2 - 1) * 90, pitch: (next() * 2 - 1) * 90, gap: GAPS.least + next() * (GAPS.most - GAPS.least) }));
    const problems: string[] = [];
    for (const [i, orbit] of [{ yaw: 30, pitch: -40, gap: 24 }, ...extremes, ...others].map(bounded).entries()) {
      const lens = lensOf(orbit, i % 2 === 1);
      for (const size of SIZES) {
        const { seen, letter } = letteringOf(movement, frameOf(movement, stack, true, lens, orbit.gap), size);
        for (const key of partKeys(movement)) {
          const lines = sizeLines(dimensionsOf(movement, key, SPREAD_LAYERS), stack, lens, orbit.gap, seen, letter);
          const where = `${key} ${JSON.stringify(orbit)} ${lens.back} ${size.width}×${size.height}`;
          for (const [k, p] of lines.entries()) {
            if (!within(p, seen)) problems.push(`${where}: ${p.text} が枠の外`);
            for (const q of lines.slice(k + 1)) if (!apart(p, q)) problems.push(`${where}: ${p.text} と ${q.text}`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  /** 図を置く場所の大きさ: 「1 画面」（1440 × 900、1280 × 720）、「全部並べる」、スマートフォン（390 × 844、390 × 667） */
  const SIZES: readonly Size[] = [{ width: 885, height: 572 }, { width: 737, height: 380 }, { width: 655, height: 655 }, { width: 340, height: 340 }, { width: 340, height: 230 }];
  const named = (movement: MechanicalMovement, view: { orbit: Orbit; lens: Lens; layers: Layers }, language: Language, size: Size, selected: PartKey | null = null) => {
    const stack = stackOf(movement);
    const { gap } = view.orbit;
    const floors = floorsOf(movement, stack, view.layers, true);
    const { seen, letter } = letteringOf(movement, frameOf(movement, stack, true, view.lens, gap), size);
    const taken = selected === null ? [] : sizeLines(dimensionsOf(movement, selected, view.layers), stack, view.lens, gap, seen, letter);
    const { tags, discs } = namedDiscs(movement, floors, gap, (part) => partName(movement, part, TEXTS[language]));
    return { callouts: placeCallouts(tags, discs, { lens: view.lens, frame: seen, size: letter, taken }), tags, discs, seen, letter, taken };
  };

  it.each(MOVEMENTS)('%s: 初めの向きで、名前が重ならず、枠からはみ出さず、部品の縁を指す', (_, movement) => {
    const problems: string[] = [];
    for (const view of VIEWS) {
      for (const language of Object.keys(LANGUAGES) as Language[]) {
        for (const size of SIZES) {
          const { callouts, tags, discs, seen } = named(movement, view, language, size);
          expect(callouts).toHaveLength(tags.length);
          const where = `${view.stance}${view.back ? '・裏' : ''} ${language} ${size.width}×${size.height}`;
          for (const [i, p] of callouts.entries()) {
            expect(p.text).not.toContain('…');
            if (!within(p, seen)) problems.push(`${where}: ${p.text} が枠の外`);
            for (const q of callouts.slice(i + 1)) if (!apart(p, q)) problems.push(`${where}: ${p.text} と ${q.text} が重なる`);
            const disc = discs.find(({ key }) => key === p.key)!;
            const reach = Math.hypot(p.rim[0] - project(view.lens, disc.center, disc.z)[0], p.rim[1] - project(view.lens, disc.center, disc.z)[1]);
            expect(reach).toBeLessThanOrEqual(disc.radius + 1e-9);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it.each(MOVEMENTS)('%s: 部品を選んでも、名前が寸法の文字に重ならない', (_, movement) => {
    const problems: string[] = [];
    for (const view of VIEWS) {
      for (const size of SIZES.slice(0, 4)) {
        for (const key of partKeys(movement)) {
          const { callouts, taken } = named(movement, view, 'ja', size, key);
          for (const p of callouts) for (const q of taken) if (!apart(p, q)) problems.push(`${view.stance}${view.back ? '・裏' : ''} ${size.width}×${size.height}: ${p.text} と ${q.text}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('長い名前は、途中で切って枠に収める', () => {
    expect(clipped('香箱', 2)).toBe('香箱');
    expect(clipped('あいうえお', 4)).toBe('あいう…');
    expect(clipped('Center wheel', 4)).toBe('Cente…');
    const movement = sampleMovement('small-second-1');
    const long = { ...movement, bodies: movement.bodies.map((body) => ({ ...body, name: `${'長い名前'.repeat(8)}${body.index}` })) };
    for (const view of VIEWS) {
      for (const size of SIZES) {
        const { callouts, seen, letter } = named(long, view, 'ja', size);
        for (const callout of callouts) {
          expect(callout.width).toBeCloseTo(widthOf(callout.text) * letter);
          expect([callout.text, within(callout, seen)]).toEqual([callout.text, true]);
        }
        expect(callouts.filter(({ text }) => text.endsWith('…')).length).toBeGreaterThan(4);
      }
    }
  });

  it('名前は、図に出している部品だけに付ける。字は、画面の上で 11〜18 ピクセル', () => {
    const movement = sampleMovement('small-second-1');
    const texts = (layers: Layers) => named(movement, { ...VIEWS[2]!, layers }, 'ja', SIZES[0]!).tags.map(({ text }) => text);
    expect(texts(SPREAD_LAYERS)).toEqual(expect.arrayContaining(['香箱', 'ガンギ車', 'アンクル', 'テンプ', '角穴車', '筒車']));
    expect(texts(INITIAL_LAYERS)).not.toContain('筒車');
    expect(texts({ ...SPREAD_LAYERS, main: false, escapement: false })).toEqual(['二番車', '筒車', '日の裏車', '角穴車']);
    for (const size of [...SIZES, { width: 2400, height: 1300 }]) {
      const { orbit, lens } = VIEWS[0]!;
      const frame = frameOf(movement, stackOf(movement), true, lens, orbit.gap);
      const { letter } = letteringOf(movement, frame, size);
      const pixels = letter * Math.min(size.width / frame.width, size.height / frame.height);
      expect(pixels).toBeGreaterThanOrEqual(11 - 1e-9);
      expect(pixels).toBeLessThanOrEqual(18 + 1e-9);
    }
  });
});
