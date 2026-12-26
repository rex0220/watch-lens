import { describe, expect, it } from 'vitest';
import { centerDistance, compileMovement, type Diagnostic, initialState, inspect, type MechanicalMovement, parseMovement, type Ratio, ratio, toNumber } from '../src/engine';
import { tellProblem } from '../src/text';
import { bodyWith, compiled, fixed, gear, machine, mesh, problemsOf, randomNumbers, rejected, sample, shuffled } from './helpers';

/** 噛み合いのすべてで、歯の送られる量がつり合い、向きが逆になっているか: Za·ra + Zb·rb = 0。 */
function expectMeshed(movement: MechanicalMovement): void {
  for (const { gears, bodies } of movement.meshes) {
    const [a, b] = bodies.map((index) => movement.bodies[index]!.rate) as [Ratio, Ratio];
    expect(a.num).not.toBe(0n);
    expect(BigInt(gears[0].teeth) * a.num * b.den + BigInt(gears[1].teeth) * b.num * a.den).toBe(0n);
  }
}
/** ゼンマイ → a（60 歯） → b（10 歯） → ガンギ車。 */
const simple = (parts: unknown[] = [], connections: unknown[] = []) =>
  machine([gear('a', 60), gear('b', 10), ...parts], [fixed('spring', 'a'), mesh('a', 'b'), fixed('b', 'escape'), ...connections]);

describe('回転の伝わり方（MOV-04）', () => {
  it('60 歯が 1 回転すると、10 歯は逆向きに 6 回転する', () => {
    const { movement } = compiled(simple());
    const a = bodyWith(movement, 'a').rate;
    const b = bodyWith(movement, 'b').rate;
    expect(b).toEqual(ratio(1, 30)); // ガンギ車は 1 ビートに半歯
    expect(ratio(b.num * a.den, b.den * a.num)).toEqual(ratio(-6));
  });

  it('遊び車を挟むと、比は同じで、向きが戻る', () => {
    const { movement } = compiled(
      machine(
        [gear('a', 60), gear('idler', 23), gear('b', 10)],
        [fixed('spring', 'a'), mesh('a', 'idler'), mesh('idler', 'b'), fixed('b', 'escape')],
      ),
    );
    expectMeshed(movement);
    expect(bodyWith(movement, 'a').rate).toEqual(ratio(1, 180));
    expect(bodyWith(movement, 'b').rate).toEqual(ratio(1, 30));
  });

  it.each(['small-second', 'sweep-second'] as const)('%s は、設計書 3.2 の表の値で回る', (name) => {
    const { movement, warnings } = compiled(sample(name));
    expect(warnings).toEqual([]);
    expectMeshed(movement);
    const perSecond = movement.beatsPerHour / 3600;
    const period = (part: string) => {
      const { num, den } = bodyWith(movement, part).rate;
      return toNumber(ratio(den, num * BigInt(perSecond)));
    };
    expect(['escape-wheel', 'second-hand', 'minute-hand', 'hour-hand', 'barrel'].map(period)).toEqual([-5, 60, 3600, 43200, -21600]);
  });

  it('全体の向きは、分針 → 秒針 → ガンギ車の順に見て、時計回りに決める', () => {
    const second = { id: 'second', type: 'hand', kind: 'second' };
    const minute = { id: 'minute', type: 'hand', kind: 'minute' };
    const sign = (json: unknown, part: string) => Math.sign(toNumber(bodyWith(compiled(json).movement, part).rate));
    expect(sign(simple(), 'escape')).toBe(1);
    expect(sign(simple([second], [fixed('a', 'second')]), 'a')).toBe(1);
    expect(sign(simple([second, minute], [fixed('a', 'second'), fixed('b', 'minute')]), 'b')).toBe(1);
    expect(sign(simple([second, minute], [fixed('b', 'second'), fixed('a', 'minute')]), 'a')).toBe(1);
  });
});

describe('トルク（MOV-05）', () => {
  it('効率 1 なら、力の道のどの軸でも、仕事（トルク × 回転）が同じ', () => {
    const { movement } = compiled(sample('small-second'));
    const work = movement.path.map((index) => {
      const body = movement.bodies[index]!;
      return body.torqueRatio! * Math.abs(toNumber(body.rate));
    });
    expect(movement.path.map((index) => movement.bodies[index]!.name)).toEqual(['香箱', '二番車', '三番車', '四番車', 'ガンギ車']);
    for (const value of work) expect(value / work[0]!).toBeCloseTo(1, 14);
    expect(bodyWith(movement, 'escape-wheel').torqueRatio).toBeCloseTo((12 / 72) * (10 / 80) * (10 / 75) * (7 / 84), 18);
  });

  it('効率 0.95 の 4 段では、仕事が 0.95⁴ になる', () => {
    const json = sample('small-second');
    for (const connection of json.connections.slice(0, 9)) if (connection.type === 'mesh') connection.efficiency = 0.95;
    const escape = bodyWith(compiled(json).movement, 'escape-wheel');
    const lossless = bodyWith(compiled(sample('small-second')).movement, 'escape-wheel');
    expect(escape.torqueRatio! / lossless.torqueRatio!).toBeCloseTo(0.95 ** 4, 14);
  });

  it('力の道の外の軸には、トルクが無い', () => {
    const { movement } = compiled(sample('small-second'));
    expect(['minute-wheel', 'hour-hand'].map((part) => bodyWith(movement, part).torqueRatio)).toEqual([null, null]);
  });
});

describe('回らない機構（MOV-07）', () => {
  it('3 枚が互いに噛み合う輪', () => {
    const found = problemsOf(simple([gear('c', 20)], [mesh('b', 'c', 0), mesh('a', 'c', 0)]));
    expect(found).toContain('locked a, c');
  });

  it('比の合わない 2 本の道', () => {
    const found = rejected(
      simple([gear('a2', 30), gear('b2', 10)], [fixed('a', 'a2'), fixed('b', 'b2'), mesh('a2', 'b2')]),
    );
    expect(found.filter(({ code }) => code === 'locked')).toHaveLength(1);
  });

  it('ガンギ車から離れたまとまりの矛盾も見つける', () => {
    const found = problemsOf(
      simple([gear('x', 20), gear('y', 20), gear('z', 20)], [mesh('x', 'y', 90), mesh('x', 'z', 30), mesh('y', 'z', 330)]), // 正三角形に並べる
    );
    expect(found).toEqual(['locked y, z', 'unreached x, y, z']);
  });

  it('同じ軸の中の歯車どうしの噛み合い', () => {
    const found = problemsOf(simple([gear('x', 20), gear('y', 20)], [fixed('a', 'x', 'y'), mesh('x', 'y')]));
    expect(found).toEqual(['locked x, y']);
  });

  it('比と位置の合う輪は通す', () => {
    // b から出て、同じ歯数の 4 枚が四角に並ぶ輪
    const square = [mesh('b', 'c', 0), mesh('c', 'd', 90), mesh('d', 'e', 180), mesh('e', 'b', 270)];
    const { movement } = compiled(simple([gear('c', 10), gear('d', 10), gear('e', 10)], square));
    expectMeshed(movement);
    expect(bodyWith(movement, 'd').rate).toEqual(bodyWith(movement, 'b').rate);
  });
});

describe('力の道（MOV-09）と、つながり', () => {
  // 比も位置も同じ 2 本の道。効率だけが違う
  const twoPaths = (p: number, q: number) =>
    machine(
      [gear('a', 30), gear('p', 30), gear('q', 30), gear('b', 30)],
      [fixed('spring', 'a'), mesh('a', 'p', 0, p), mesh('p', 'b', 90, p), mesh('a', 'q', 90, q), mesh('q', 'b', 0, q), fixed('b', 'escape')],
    );

  it('効率の違う 2 本の道は、「回らない機構」でなく「未対応」にする', () => {
    const found = rejected(twoPaths(0.95, 0.9));
    expect(found.map(({ severity, code }) => [severity, code])).toEqual([['unsupported', 'multiple-paths']]);
    expect(rejected(twoPaths(1, 1))[0]?.code).toBe('multiple-paths');
  });

  it('道の途中だけが 2 本に分かれていても見つける', () => {
    const json = twoPaths(1, 1);
    json.parts.push(gear('last', 10), gear('b2', 60));
    json.connections[5] = fixed('b', 'b2');
    json.connections.push(mesh('b2', 'last'), fixed('last', 'escape'));
    expect(rejected(json)[0]?.code).toBe('multiple-paths');
  });

  it('ゼンマイとガンギ車がつながらない', () => {
    const found = problemsOf(machine([gear('a', 60), gear('b', 10)], [fixed('spring', 'a'), fixed('b', 'escape')]));
    expect(found).toEqual(['not-driven spring, escape']);
  });

  it('力の届かない部品は注意にして、回さない', () => {
    const json = simple([gear('x', 20), gear('y', 10)], [mesh('x', 'y')]);
    const { movement, warnings } = compiled(json);
    expect(problemsOf(json)).toEqual(['unreached x, y']);
    expect(warnings[0]?.severity).toBe('warning');
    expect(bodyWith(movement, 'y')).toMatchObject({ rate: ratio(0), torqueRatio: null, position: null });
  });

  it('ゼンマイとガンギ車を直につないでもよい', () => {
    const { movement } = compiled(machine([], [fixed('spring', 'escape')]));
    expect(movement.path).toEqual([movement.springBody]);
    expect(movement.bodies[0]?.torqueRatio).toBe(1);
  });
});

describe('軸の位置（MOV-06・MOV-11）と名前（MOV-10）', () => {
  it('中心距離は m(Z1 + Z2) / 2', () => {
    const { movement } = compiled(sample('small-second'));
    const between = (a: string, b: string) =>
      movement.meshes.find(({ gears }) => gears.some(({ id }) => id === a) && gears.some(({ id }) => id === b))?.distance;
    expect(between('barrel', 'center-pinion')).toBeCloseTo(4.2, 12);
    expect(between('minute-wheel', 'cannon-pinion')).toBeCloseTo(2, 12);
    expect(centerDistance({ id: 'x', type: 'gear', teeth: 9, module: 0.2 }, { id: 'y', type: 'gear', teeth: 12, module: 0.2 })).toBeCloseTo(2.1, 12);
  });

  it('向きは 12 時が 0°、時計回り。逆にたどっても同じ', () => {
    // 原点はガンギ車の軸（b）
    const position = (link: unknown) =>
      bodyWith(compiled(machine([gear('a', 60), gear('b', 10)], [fixed('spring', 'a'), link, fixed('b', 'escape')])).movement, 'a').position!;
    const near = (x: number, y: number) => ({ x: expect.closeTo(x, 12), y: expect.closeTo(y, 12) });
    expect(position(mesh('b', 'a', 0))).toEqual(near(0, -3.5)); // b から見て 12 時の側
    expect(position(mesh('b', 'a', 90))).toEqual(near(3.5, 0)); // 3 時の側
    expect(position(mesh('a', 'b', 0))).toEqual(near(0, 3.5));
    expect(position(mesh('a', 'b', 90))).toEqual(near(-3.5, 0));
  });

  it('スモールセコンドの四番車は 6 時側、中三針の四番車は中心に来る。筒車はどちらも中心', () => {
    const small = compiled(sample('small-second')).movement;
    const sweep = compiled(sample('sweep-second')).movement;
    expect(bodyWith(small, 'minute-hand').position).toEqual({ x: 0, y: 0 });
    const fourth = bodyWith(small, 'second-hand').position!;
    expect(Math.abs(fourth.x)).toBeLessThan(0.01);
    expect(fourth.y).toBeGreaterThan(4);
    for (const body of [bodyWith(sweep, 'second-hand'), bodyWith(sweep, 'hour-hand'), bodyWith(small, 'hour-hand')]) {
      expect(Math.hypot(body.position!.x, body.position!.y)).toBeLessThan(1e-9);
    }
  });

  it('アンクルとテンプは軸に数えず、置く向きを持つ', () => {
    const { movement } = compiled(sample('sweep-second'));
    expect(movement.escapement).toMatchObject({ direction: 330, wheel: { id: 'escape-wheel' }, fork: { id: 'pallet-fork' }, balance: { id: 'balance' } });
    expect(movement.bodies.flatMap(({ parts }) => parts.map(({ type }) => type))).not.toContain('balance');
    expect(movement.bodies).toHaveLength(7);
  });

  it('向きの閉じない輪は、位置が合わないエラーにする', () => {
    const parts = [gear('c', 10), gear('d', 10), gear('e', 10)];
    const loop = (last: number) => simple(parts, [mesh('b', 'c', 0), mesh('c', 'd', 90), mesh('d', 'e', 180), mesh('e', 'b', last)]);
    expect(rejected(loop(280)).map(({ code }) => code)).toEqual(['misplaced']);
    expect(compiled(loop(270.1)).warnings).toEqual([]); // 0.002 mm のずれ
  });

  it('許すずれは 0.01 mm ちょうどまで', () => {
    // a と b を、中心距離 1 mm と、それより少し長い 2 組の歯車で、同じ向きにつなぐ
    const pair = (distance: number) =>
      machine(
        [gear('a', 10), gear('b', 10), gear('a2', 10, distance / 10), gear('b2', 10, distance / 10)],
        [fixed('spring', 'escape', 'a', 'a2'), fixed('b', 'b2'), mesh('a', 'b'), mesh('a2', 'b2')],
      );
    expect(compiled(pair(1.0099)).warnings).toEqual([]);
    expect(compiled(pair(1.01)).warnings).toEqual([]);
    const [over] = rejected(pair(1.0101));
    expect(over?.code).toBe('misplaced');
    // 0.0101 と 0.01 の違いが読める
    expect(tellProblem(over!, 'ja')).toContain('0.00010 mm 超え');
    expect(tellProblem(over!, 'en')).toContain('by 0.00010 mm more');
  });

  it('原点から遠くても、許すずれは変わらない', () => {
    // いちばん大きな歯車を 68 段つないだ先で、上と同じ 2 組をつなぐ
    const far = (distance: number) => {
      const chain = Array.from({ length: 69 }, (_, i) => `w${i}`);
      return machine(
        [...chain.map((id) => gear(id, 1000, 1000)), gear('a', 10), gear('b', 10), gear('a2', 10, distance / 10), gear('b2', 10, distance / 10)],
        [
          fixed('spring', 'escape', 'w0'),
          ...chain.slice(1).map((id, i) => mesh(`w${i}`, id)),
          fixed('w68', 'a', 'a2'),
          fixed('b', 'b2'),
          mesh('a', 'b'),
          mesh('a2', 'b2'),
        ],
      );
    };
    expect(compiled(far(1.01)).warnings).toEqual([]);
    expect(rejected(far(1.0101)).map(({ code }) => code)).toEqual(['misplaced']);
  });

  it('力の届かない輪でも、位置の矛盾を見つける', () => {
    const parts = ['c', 'd', 'e', 'f'].map((id) => gear(id, 10));
    const loop = (last: number) => simple(parts, [mesh('c', 'd', 0), mesh('d', 'e', 90), mesh('e', 'f', 180), mesh('f', 'c', last)]);
    expect(rejected(loop(90)).map(({ code }) => code).sort()).toEqual(['misplaced', 'unreached']);
    const { movement, warnings } = compiled(loop(270));
    expect(warnings.map(({ code }) => code)).toEqual(['unreached']);
    expect(bodyWith(movement, 'd').position).toBeNull();
  });

  it('上限いっぱいの輪列でも、値が有限に収まる', () => {
    // 1,000 歯と 1 歯を交互につなぎ、部品を 200 個にする
    const stages = Array.from({ length: 97 }, (_, i) => i);
    for (const [first, second] of [[1000, 1], [1, 1000]] as const) {
      const json = machine(
        stages.flatMap((i) => [gear(`p${i}`, second, 1000), gear(`w${i}`, first, 1000)]),
        stages.flatMap((i) => [fixed(`p${i}`, `w${i}`), i === 0 ? fixed('spring', 'p0') : mesh(`w${i - 1}`, `p${i}`)]),
      );
      json.connections.push(fixed('w96', 'escape'));
      const { movement } = compiled(json);
      const reading = inspect(movement, initialState(movement));
      const values = [
        ...movement.meshes.map(({ distance }) => distance),
        ...movement.bodies.flatMap(({ position, torqueRatio }) => [position!.x, position!.y, torqueRatio!]),
        ...reading.bodies.flatMap(({ angle, torque, turnsPerSecond }) => [angle, torque!, turnsPerSecond]),
      ];
      expect(values.every(Number.isFinite)).toBe(true);
    }
  });

  it('軸の名前。省けば、ID の順が先の部品の ID で呼ぶ', () => {
    const json = simple();
    json.connections[0].name = '香箱';
    const { movement } = compiled(json);
    expect([bodyWith(movement, 'a').name, bodyWith(movement, 'escape').name]).toEqual(['香箱', 'b']);
    json.connections.push({ type: 'fixed', name: '別名', parts: ['a', 'x'] });
    json.parts.push(gear('x', 8));
    expect(problemsOf(json)).toEqual(['two-names a, spring, x']);
  });
});

describe('巻き上げ（MOV-12・5.2）', () => {
  it('角穴車とコハゼは、輪列の軸に入れず、別に持つ', () => {
    const json = simple();
    json.connections.at(-1).angle = 123;
    const { movement, warnings } = compiled(json);
    expect(warnings).toEqual([]); // 「力の届かない部品」に数えない
    expect(movement.bodies.flatMap(({ parts }) => parts.map(({ id }) => id)).sort()).toEqual(['a', 'b', 'escape', 'spring']);
    expect(movement.winding).toEqual({
      ratchet: { id: 'ratchet', type: 'gear', teeth: 9, module: 0.1 },
      click: { id: 'click', type: 'click' },
      direction: 123,
      sense: -1, // 分針が無いので、ガンギ車が時計回り。香箱はその逆
      fullTeeth: 90,
      teethPerBeat: ratio(9, 180),
    });
  });
});

describe('書いた順（ENG-06）', () => {
  // 場所は書いた番号なので、書いた順で変わる。指している部品と接続で比べる
  const spots = (json: { parts: { id: string }[]; connections: { type: string; parts: string[] }[] }, { where, ...found }: Diagnostic) => ({
    ...found,
    where: where.map(([list, index]) => (list === 'parts' ? json.parts[Number(index)]?.id : json.connections[Number(index)]?.parts.slice().sort())),
  });
  const result = (json: Parameters<typeof spots>[0]) => {
    const parsed = parseMovement(json);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const compiled = compileMovement(parsed.definition);
    return compiled.ok ? compiled : { ok: false, diagnostics: compiled.diagnostics.map((found) => spots(json, found)) };
  };
  const cases = {
    中三針: sample('sweep-second'),
    回らない機構: simple([gear('c', 20), gear('x', 9), gear('y', 7)], [mesh('b', 'c', 0), mesh('a', 'c', 0), mesh('x', 'y')]),
  };

  it.each(Object.entries(cases))('%s: 部品と接続の順を変えても、結果と診断が同じ', (_, json) => {
    const random = randomNumbers(1);
    const expected = result(json);
    for (let i = 0; i < 50; i += 1) {
      const connections = shuffled(json.connections as { type: string; parts: string[] }[], random).map((connection) =>
        connection.type === 'fixed' ? { ...connection, parts: shuffled(connection.parts, random) } : connection,
      );
      expect(result({ ...json, parts: shuffled(json.parts, random), connections })).toEqual(expected);
    }
  });
});
