import { describe, expect, it } from 'vitest';
import { type MechanicalBeat, beatFrom, inspect, type MechanicalMovement, poseAt, ratchetAngle, toNumber } from '../src/engine';
import { MECHANICAL_IDS, type MechanicalId, sampleMovement } from '../src/samples';
import { TEXTS } from '../src/text';
import { span } from '../src/text/format';
import { dialOf, handAngle } from '../src/ui/model/dial';
import { dimensionsOf } from '../src/ui/model/dimensions';
import { clickLift, clickShape, extentOf, type Point, ratchetPath, SCALE } from '../src/ui/model/geometry';
import { INITIAL_LAYERS, type Layers, revealing, SPREAD_LAYERS } from '../src/ui/model/look';
import { fastest, partDetails } from '../src/ui/model/part-details';
import { bodyKey, bodyOf, CONTROL_KEYS, type PartKey, partColor, partKeys, partName, slippingBodies } from '../src/ui/model/parts';
import { createPlayer } from '../src/ui/model/player';
import { CLOCK_IDS, compiled, sample, startedState } from './helpers';

const { ja, en } = TEXTS;
const small = sampleMovement('small-second-1');
const keyNamed = (movement: MechanicalMovement, name: string): PartKey => bodyKey(movement.bodies.find((body) => body.name === name)!.index);
const details = (key: PartKey, text = ja, movement = small, beat = 0) => {
  const start = createPlayer(movement);
  const player = beat === 0 ? start : createPlayer(movement, { opening: { state: { ...start.record.state, beat }, place: { stage: 0, part: 0 } } });
  return partDetails(player, inspect(movement, player.record.state), key, text);
};
const facts = (key: PartKey, text = ja, movement = small, beat = 0) =>
  Object.fromEntries(details(key, text, movement, beat).facts.map(({ label, value }) => [label, value]));

describe('文字盤と針（UI-09）', () => {
  it.each(CLOCK_IDS)('%s: 針と小さな秒の目盛りは、針の付いた軸の上にある', (id) => {
    const movement = sampleMovement(id);
    const { hands, small: dial, radius } = dialOf(movement);
    expect(hands.map(({ kind }) => kind)).toEqual(['hour', 'minute', 'second']);
    for (const { kind, body, center } of hands) {
      const { position, parts } = movement.bodies[body]!;
      expect(parts.some((part) => part.type === 'hand' && part.kind === kind)).toBe(true);
      expect(center).toEqual([position!.x * SCALE, position!.y * SCALE]);
    }
    // 時針と分針は、文字盤の中心から出る
    for (const { center } of hands.slice(0, 2)) expect(Math.hypot(...center)).toBeLessThan(0.1);
    if (id === 'sweep-second-1') {
      expect(dial).toBeNull();
      expect(Math.hypot(...hands[2]!.center)).toBeLessThan(0.1);
      expect(hands[2]!.length).toBeGreaterThan(radius * 0.8);
      return;
    }
    // 小さな秒は 6 時の位置。文字盤からも、中心の軸からも、はみ出さない
    expect(dial!.center).toEqual(hands[2]!.center);
    expect(Math.abs(dial!.center[0]) / SCALE).toBeLessThan(0.01);
    expect(dial!.center[1]).toBeGreaterThan(dial!.radius);
    expect(dial!.center[1] + dial!.radius).toBeLessThan(radius);
    expect(hands[2]!.length).toBeLessThan(dial!.radius);
    expect(radius).toBe(extentOf(movement));
  });

  it.each(CLOCK_IDS)('%s: ビートの初めの針の角度は、計測の値と同じ。針だけを進めたぶんも入る', (id) => {
    const movement = sampleMovement(id);
    const player = createPlayer(movement);
    player.setAnimated(false);
    for (let i = 0; i < 40; i += 1) player.step();
    player.sync(3 * 3600 * 1000 + 25 * 60 * 1000 + 17_250);
    player.pause();
    const { state } = player.record;
    expect(state.hands).toBeGreaterThan(0);
    const { hands } = inspect(movement, state);
    expect(hands).toHaveLength(3);
    for (const { kind, body, angle } of hands) {
      const shown = handAngle(movement, kind, state.hands, player.pose.bodies[body]!);
      expect(Math.abs(((shown - angle + 540) % 360) - 180)).toBeLessThan(1e-9);
    }
  });
});

describe('小さな秒の目盛りの大きさ', () => {
  it('秒針の軸が、中心や縁に近くても、重ならない大きさにする', () => {
    const second = small.bodies.find(({ parts }) => parts.some((part) => part.type === 'hand' && part.kind === 'second'))!;
    const moved = (y: number) => dialOf({ ...small, bodies: small.bodies.map((body) => (body === second ? { ...body, position: { x: 0, y } } : body)) });
    for (const y of [1, 2, 4.4, 7]) {
      const { small: dial, radius } = moved(y);
      expect(dial!.radius).toBeGreaterThan(0);
      expect(dial!.radius).toBeLessThan(y * SCALE);
      expect(y * SCALE + dial!.radius).toBeLessThan(radius);
    }
  });
});

describe('巻く動き（MOV-12）', () => {
  /** 図の線を、輪郭の点に直す。内側を抜く線は除く */
  const pointsOf = (path: string): Point[] => path.slice(1, path.indexOf('Z')).split('L').map((point) => point.split(' ').map(Number) as unknown as Point);
  const turn = ([x, y]: Point, degrees: number): Point => {
    const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
    return [x * cos - y * sin, x * sin + y * cos];
  };
  /** 点から輪郭までの距離。中にあれば負 */
  const outside = ([x, y]: Point, shape: readonly Point[]): number => {
    let [near, inside] = [Infinity, false];
    for (const [i, [bx, by]] of shape.entries()) {
      const [ax, ay] = shape.at(i - 1)!;
      if (ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) inside = !inside;
      const along = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      near = Math.min(near, Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay)));
    }
    return inside ? -near : near;
  };

  it('コハゼは、巻く間も角穴車の歯に食い込まず、先は歯に触れたまま', () => {
    const { winding } = small;
    const windings = [12, 24, 48, 100, 200].flatMap((teeth) => ([1, -1] as const).map((sense) => ({ ...winding, sense, ratchet: { ...winding.ratchet, teeth } })));
    for (const each of [...MECHANICAL_IDS.map((id) => sampleMovement(id).winding), ...windings]) {
      const { teeth, module } = each.ratchet;
      const wheel = pointsOf(ratchetPath(each));
      const { pivot, path, head } = clickShape(each);
      const click = pointsOf(path);
      // 先は、谷に落ちているときに、角穴車の中心にいちばん近い点
      const reach = ([x, y]: Point): number => Math.hypot(x + pivot[0], y + pivot[1]);
      const nose = click.reduce((best, point) => (reach(point) < reach(best) ? point : best));
      const radius = (teeth * module * SCALE) / 2;
      // 線の座標の丸めと、歯の斜面を弧でなく直線で描くぶん
      const loose = 0.004 + 1 - Math.cos(Math.PI / teeth);
      for (let part = 0; part < 1; part += 1 / 64) {
        const lift = clickLift(each, 336 + part);
        /** コハゼの点を、角穴車から見た位置に直す */
        const place = (point: Point): Point => {
          const [x, y] = turn(point, lift);
          return turn([x + pivot[0], y + pivot[1]], (-each.sense * 360 * part) / teeth);
        };
        const gaps = click.flatMap(([x, y], i) => {
          const [fromX, fromY] = click.at(i - 1)!;
          return Array.from({ length: 24 }, (_, k) => outside(place([fromX + ((x - fromX) * k) / 24, fromY + ((y - fromY) * k) / 24]), wheel));
        });
        expect(Math.min(...gaps)).toBeGreaterThan(-0.002 * radius);
        expect(outside(place(nose), wheel)).toBeLessThan(loose * radius);
      }
      // 支点の丸も、歯先の外にある
      expect(Math.hypot(...pivot) - head).toBeGreaterThan(radius);
    }
  });

  it('コハゼは、歯の途中で押し上げられ、歯の数が整数のところで谷に落ちている', () => {
    for (const id of ['small-second-1', 'eight-day-1'] as const) {
      const { winding } = sampleMovement(id);
      expect([336, 337, 400].map((wound) => Math.abs(clickLift(winding, wound)))).toEqual([0, 0, 0]);
      const lifts = [0.25, 0.5, 0.9, 0.99].map((part) => -winding.sense * clickLift(winding, 336 + part));
      expect(lifts[0]).toBeGreaterThan(0);
      expect(lifts[1]).toBeCloseTo(2 * lifts[0]!, 10);
      expect(lifts[2]).toBeGreaterThan(lifts[1]!);
      expect(lifts[2]).toBeLessThan(15);
      expect(lifts[3]).toBeLessThan(lifts[0]!); // 登り切ったら、次の谷へ落ちる
    }
  });

  it('巻く間、図の角穴車は香箱と同じ向きに 1 回転する', () => {
    for (const id of MECHANICAL_IDS) {
      const movement = sampleMovement(id);
      const player = createPlayer(movement, { opening: { state: { ...createPlayer(movement).record.state, beat: 700_000 }, place: { stage: 0, part: 0 } } });
      player.wind();
      let turned = 0;
      let before = ratchetAngle(movement, player.woundShown);
      while (player.moving) {
        player.advance(0.01, () => true);
        const now = ratchetAngle(movement, player.woundShown);
        turned += ((now - before + 540) % 360) - 180;
        before = now;
      }
      const barrel = toNumber(movement.bodies[movement.springBody]!.rate);
      expect(turned / 360).toBeCloseTo(Math.sign(barrel), 9);
    }
  });
});

describe('部品を選ぶ（UI-08）', () => {
  it('一覧は、巻き上げからテンプまで力の通る順で、その後に日の裏', () => {
    expect(partKeys(small).map((key) => partName(small, key, ja))).toEqual(
      ['角穴車', 'コハゼ', '香箱', '二番車', '三番車', '四番車', 'ガンギ車', 'アンクル', 'テンプ', '日の裏車', '筒車'],
    );
    expect(partKeys(sampleMovement('eight-day-1')).map((key) => partName(sampleMovement('eight-day-1'), key, en)).slice(2, 5)).toEqual(['Barrel', 'Intermediate wheel', 'Center wheel']);
    expect(bodyOf(small, 'fork')).toBeNull();
    expect(bodyOf(small, keyNamed(small, '三番車'))?.name).toBe('三番車');
  });

  it('力の道の部品は、色が重ならない', () => {
    for (const id of MECHANICAL_IDS) {
      const movement = sampleMovement(id);
      const colors = movement.path.map((index) => partColor(movement, bodyKey(index)));
      expect(new Set(colors).size).toBe(movement.path.length);
      // 四番車は、どの見本でも同じ色
      expect(partColor(movement, keyNamed(movement, '四番車'))).toBe('var(--color-fourth)');
      expect(partColor(movement, keyNamed(movement, movement.control === null ? '筒車' : '分計車'))).toBe('var(--color-motion)');
    }
  });

  it('選んだ部品の層を出す。ほかの層は変えない', () => {
    const hidden = { ...INITIAL_LAYERS, main: false, escapement: false, motion: false, winding: false };
    const shown = (key: PartKey, layers = hidden) => Object.entries(revealing(small, { usual: layers, spread: SPREAD_LAYERS }, 'solid', key).usual).filter(([layer, on]) => on !== layers[layer as keyof typeof layers]).map(([layer]) => layer);
    expect((['ratchet', 'click', 'fork', 'balance'] as const).map((key) => shown(key))).toEqual([['winding'], ['winding'], ['escapement'], ['escapement']]);
    expect(['香箱', '四番車', 'ガンギ車', '日の裏車'].map((name) => shown(keyNamed(small, name)))).toEqual([['main'], ['main'], ['main', 'escapement'], ['motion']]);
    // ガンギ車は、カナだけが見えていても、本体の層を出す
    expect(shown(keyNamed(small, 'ガンギ車'), { ...INITIAL_LAYERS, escapement: false })).toEqual(['escapement']);
    // 「分解」と、ほかの見方とで、別に持つ。変えるのは、いま見ている側だけ（UI-12）
    const none: Layers = { ...hidden };
    const sets = { usual: none, spread: none };
    expect(revealing(small, sets, 'spread', keyNamed(small, '日の裏車'))).toEqual({ usual: none, spread: { ...none, motion: true } });
    for (const stance of ['front', 'solid'] as const) expect(revealing(small, sets, stance, keyNamed(small, '日の裏車'))).toEqual({ usual: { ...none, motion: true }, spread: none });
    const initial = { usual: INITIAL_LAYERS, spread: SPREAD_LAYERS };
    expect(revealing(small, initial, 'front', 'ratchet')).toBe(initial);
  });
});

describe('選んだ部品の値（UI-08）', () => {
  // 期待する値は、見本の歯数から手で計算した
  it('三番車: 1 回転の時間、向き、噛み合う相手、中心距離', () => {
    const key = keyNamed(small, '三番車');
    expect(facts(key)).toMatchObject({ '1 回転': '7.5 分（反時計回り）', 平均の速さ: '-0.133 回転/分', トルク: '167 µN·m' });
    expect(details(key).gears).toEqual([
      { key: '["third-pinion","center-wheel"]', teeth: '10 歯', module: '0.1 mm', diameter: '1 mm', partner: { name: '二番車（80 歯）', ratio: '1 : 8', distance: '4.5 mm' } },
      { key: '["third-wheel","fourth-pinion"]', teeth: '75 歯', module: '0.1 mm', diameter: '7.5 mm', partner: { name: '四番車（10 歯）', ratio: '15 : 2', distance: '4.25 mm' } },
    ]);
  });

  it('香箱: 満巻きの時間と、残り', () => {
    const key = keyNamed(small, '香箱');
    expect(facts(key)).toMatchObject({ '1 回転': '6 時間（反時計回り）', 満巻き: '7 巻き（42 時間）', 残り: '7.000 巻き（42 時間）' });
    // 6 時間 = 172,800 ビートで 1 巻きほどける
    expect(facts(key, ja, small, 172_800)).toMatchObject({ 残り: '6.000 巻き（36 時間）' });
    const eight = sampleMovement('eight-day-1');
    expect(facts(keyNamed(eight, '香箱'), en, eight)).toMatchObject({ 'One turn': '24 h (clockwise)', 'Fully wound': '8 turns (8 days)' });
  });

  it('角穴車とコハゼ: 1 歯ぶんの時間、向き、トルク。切れたらトルクは 0', () => {
    expect(facts('ratchet')).toEqual({ 巻くときの向き: '反時計回り', '1 歯巻くと動く時間': '7.5 分', トルク: '8 mN·m' });
    expect(facts('ratchet', ja, small, 1_209_600)).toMatchObject({ トルク: '0 N·m' });
    expect(facts('click')).toEqual({ 止めている向き: '時計回り' });
    const eight = sampleMovement('eight-day-1');
    expect(facts('ratchet', ja, eight)).toMatchObject({ 巻くときの向き: '時計回り', '1 歯巻くと動く時間': '30 分' });
    expect(facts('click', ja, eight)).toEqual({ 止めている向き: '反時計回り' });
  });

  it('ガンギ車・アンクル・テンプ・針の付いた軸', () => {
    expect(facts(keyNamed(small, 'ガンギ車'))).toMatchObject({ '1 回転': '5 秒（反時計回り）', 歯: '20 歯、歯先の直径 4.4 mm', '1 ビートに回る角度': '9°', そのうち落下の角度: '2°' });
    expect(facts('fork')).toEqual({ 振れる角度: '10°', 解放の間のテンプの角度: '6°', 衝撃の間のテンプの角度: '46°', 衝撃の効率: '50%' });
    // k = 慣性 × (2π × 4 Hz)² = 1e-9 × 631.65
    expect(facts('balance')).toMatchObject({ 振動数: '28,800 振動/時（4 Hz）', 振り角: '284.0°', 慣性モーメント: '10 mg·cm²', 'Q 値': '250', ヒゲゼンマイの強さ: '632 nN·m/rad' });
    expect(facts(keyNamed(small, '四番車'))).toMatchObject({ '1 回転': '1 分（時計回り）', 付いている針: '秒針' });
    expect(facts(keyNamed(small, '筒車'))).toMatchObject({ '1 回転': '12 時間（時計回り）', 付いている針: '時針', トルク: '—' });
    const low = sampleMovement('low-beat-1');
    expect(facts('balance', ja, low)).toMatchObject({ 振動数: '18,000 振動/時（2.5 Hz）', 慣性モーメント: '40 mg·cm²' });
  });

  it('テンプのいちばん速いときの速さは、細かく調べた値と同じ', () => {
    for (const id of MECHANICAL_IDS) {
      const movement = sampleMovement(id);
      const beat = beatFrom(movement, startedState(movement)) as MechanicalBeat;
      let most = 0;
      for (let i = 0; i <= 20_000; i += 1) most = Math.max(most, Math.abs(poseAt(movement, beat, (beat.seconds * i) / 20_000).balanceVelocity));
      expect(fastest(movement, beat) / most).toBeGreaterThan(1 - 5e-5);
      expect(fastest(movement, beat)).toBeLessThanOrEqual(most * (1 + 1e-9));
      // 止まるところから止まるところまで振れるので、平均の速さより速い。ストップウォッチの初めは、はじかれて 182° まで
      expect(most).toBeGreaterThan((movement.control === null ? 2 * 284 : 150 + 182) / beat.seconds);
    }
  });

  it('止まった時計でも、どの部品の値も出せる', () => {
    const json = sample('small-second');
    json.parts.find(({ id }: { id: string }) => id === 'balance').amplitude = 10;
    const { movement } = compiled(json);
    for (const text of [ja, en]) {
      for (const key of partKeys(movement)) {
        const found = details(key, text, movement);
        expect(found.facts.length).toBeGreaterThan(0);
        for (const { label, value } of found.facts) expect(`${label}${value}`).not.toMatch(/NaN|undefined|Infinity/);
      }
    }
    expect(facts('balance', ja, movement)).toMatchObject({ いちばん速いとき: '—' });
  });

  it.each(MECHANICAL_IDS)('%s: 歯車の値と図の寸法は、機構の値から計算したものと同じ', (id: MechanicalId) => {
    const movement = sampleMovement(id);
    const all = { ...INITIAL_LAYERS, motion: true };
    /** 歯車の付いていない部品。ストップウォッチの針の軸には、歯車が無い */
    const plain = new Set<PartKey>(['click', 'fork', 'balance', ...CONTROL_KEYS, ...slippingBodies(movement).map(bodyKey)]);
    let pairs = 0;
    for (const key of partKeys(movement)) {
      const { gears } = details(key, ja, movement);
      const { diameter, distances } = dimensionsOf(movement, key, all);
      const body = bodyOf(movement, key);
      expect(distances).toHaveLength(gears.filter(({ partner }) => partner !== null).length);
      for (const { from, to, text } of distances) {
        expect(from).toEqual([body!.position!.x * SCALE, body!.position!.y * SCALE]);
        expect(Math.hypot(to[0] - from[0], to[1] - from[1]) / SCALE).toBeCloseTo(Number.parseFloat(text), 1);
        pairs += 1;
      }
      if (body === null || plain.has(key)) continue;
      const largest = Math.max(...body.parts.map((part) => (part.type === 'gear' ? part.teeth * part.module : part.type === 'escapement_wheel' ? part.diameter : 0)));
      expect(diameter!.radius).toBeCloseTo((largest * SCALE) / 2, 10);
    }
    expect(pairs).toBe(2 * movement.meshes.length);
    expect(dimensionsOf(movement, 'ratchet', all).diameter!.text).toBe('⌀ 3.84 mm');
    for (const key of partKeys(movement).filter((each) => plain.has(each))) {
      // コラムホイールは、直径だけを書く
      const diameter = key === 'column' ? expect.objectContaining({ radius: 12, text: '⌀ 2.4 mm' }) : null;
      expect([key, dimensionsOf(movement, key, all)]).toEqual([key, { diameter, distances: [] }]);
    }
    // 図に出していない部品の寸法は書かない
    const none = { diameter: null, distances: [] };
    const center = keyNamed(movement, '二番車');
    if (movement.control === null) expect(dimensionsOf(movement, center, INITIAL_LAYERS).distances).toHaveLength(dimensionsOf(movement, center, all).distances.length - 1);
    expect(dimensionsOf(movement, center, { ...INITIAL_LAYERS, main: false })).toEqual(none);
    expect(dimensionsOf(movement, 'ratchet', { ...all, winding: false })).toEqual(none);
    const escape = keyNamed(movement, 'ガンギ車');
    const [wheel, pinion] = [all, { ...all, escapement: false }].map((layers) => dimensionsOf(movement, escape, layers).diameter!.radius);
    expect(wheel).toBeCloseTo((movement.escapement.wheel.diameter * SCALE) / 2, 10);
    expect(pinion).toBeLessThan(wheel! / 2);
  });

  it('時間の長さは、大きさに合った単位で書く', () => {
    expect([5, 59.5, 60, 450, 3600, 151_200, 259_200, 691_200].map((seconds) => span(seconds, ja.span))).toEqual(
      ['5 秒', '59.5 秒', '1 分', '7.5 分', '1 時間', '42 時間', '72 時間', '8 日'],
    );
  });
});
