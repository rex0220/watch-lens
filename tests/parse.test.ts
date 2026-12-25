import { describe, expect, it } from 'vitest';
import { parseMovement } from '../src/engine';
import { fixed, gear, machine, mesh, sample } from './helpers';

/** 診断を「コード 場所」にして返す。通れば空。 */
const problems = (json: unknown): string[] => {
  const result = parseMovement(json);
  if (result.ok) return [];
  for (const { message } of result.diagnostics) expect(message).not.toBe(''); // 理由も示す（MOV-03）
  return result.diagnostics.map(({ code, where }) => `${code} ${where}`);
};
/** 見本を書き換えて、診断を返す。 */
// oxlint-disable-next-line typescript/no-explicit-any -- JSON をわざと壊すため
const broken = (change: (json: any) => void): string[] => {
  const json = sample('small-second');
  change(json);
  return problems(json);
};

describe('機構 JSON の検査（MOV-01・MOV-02・MOV-03）', () => {
  it('見本を読める', () => {
    expect(problems(sample('small-second'))).toEqual([]);
    expect(problems(sample('sweep-second'))).toEqual([]);
    const result = parseMovement(sample('small-second'));
    expect(result.ok && result.definition).toMatchObject({ name: 'スモールセコンド', beatsPerHour: 28800, startSeconds: 36480 });
  });

  it.each([[null], ['x'], [[]], [undefined]])('オブジェクトでない値 %j', (value) => {
    expect(problems(value)).toEqual(['wrong-type ']);
  });

  it('形式と版が違えば、ほかは調べない', () => {
    expect(problems({ ...sample('small-second'), format: 'other', parts: 0 })).toEqual(['wrong-format format']);
    expect(problems({ ...sample('small-second'), version: 2, parts: 0 })).toEqual(['wrong-version version']);
    expect(problems({ ...sample('small-second'), version: '1' })).toEqual(['wrong-version version']);
  });

  it('離れたところの誤りを、1 回でまとめて返す', () => {
    const found = broken((json) => {
      json.beatsPerHour = 0;
      json.extra = 1;
      json.parts[1].teeth = 1.5;
      json.parts[2].module = -1;
      json.connections[1].parts[1] = 'nowhere';
      delete json.connections[3].angle;
    });
    expect(found.sort()).toEqual(
      [
        'unknown-field extra',
        'out-of-range beatsPerHour',
        'out-of-range parts[1].teeth',
        'out-of-range parts[2].module',
        'unknown-part connections[1].parts[1]',
        'missing-field connections[3].angle',
      ].sort(),
    );
  });

  it.each([0, -1, 2.5, '72', null, Number.NaN, 1001, 2 ** 53])('歯数 %j は使えない', (teeth) => {
    expect(broken((json) => (json.parts[1].teeth = teeth))).toEqual(['out-of-range parts[1].teeth']);
  });

  it.each([0, -0.1, '0.1', 0.0009, 1001, 3e306, Number.POSITIVE_INFINITY])('モジュール %j は使えない（MOV-06）', (module) => {
    expect(broken((json) => (json.parts[1].module = module))).toEqual(['out-of-range parts[1].module']);
  });

  it('違うモジュールの歯車は噛み合わせられない（MOV-06）', () => {
    expect(broken((json) => (json.parts[1].module = 0.12))).toEqual(['module-mismatch connections[1].parts']);
  });

  it('ガンギ車の直径を読み、使えない値は断る（MOV-10）', () => {
    const result = parseMovement(sample('small-second'));
    expect(result.ok && result.definition.parts.find(({ id }) => id === 'escape-wheel')).toMatchObject({ teeth: 20, diameter: 4.4 });
    const index = sample('small-second').parts.findIndex(({ id }: { id: string }) => id === 'escape-wheel');
    for (const diameter of [0, -1, '4', 1001]) {
      expect(broken((json) => (json.parts[index].diameter = diameter))).toEqual([`out-of-range parts[${index}].diameter`]);
    }
  });

  it('ほかの数と、部品・接続の数の上限', () => {
    expect(broken((json) => (json.beatsPerHour = 1_000_001))).toEqual(['out-of-range beatsPerHour']);
    expect(broken((json) => (json.parts[0].turns = 1001))).toEqual(['out-of-range parts[0].turns']);
    for (const torque of [0, 1e-13, 1001]) {
      expect(broken((json) => (json.parts[0].torqueFull = torque))).toEqual(['out-of-range parts[0].torqueFull']);
    }
    const spare = (count: number) => Array.from({ length: count }, (_, i) => gear(`spare-${i}`, 8));
    expect(broken((json) => json.parts.push(...spare(179)))).toEqual([]); // 21 個と合わせて 200
    expect(broken((json) => json.parts.push(...spare(180)))).toEqual(['out-of-range parts']);
    const more = (count: number) => Array.from({ length: count }, () => fixed('spring', 'barrel'));
    expect(broken((json) => json.connections.push(...more(385)))).toEqual([]); // 15 個と合わせて 400
    expect(broken((json) => json.connections.push(...more(386)))).toEqual(['out-of-range connections']);
  });

  it.each([-1, 360, Number.NaN, '90'])('向き %j は使えない（MOV-10）', (angle) => {
    expect(broken((json) => (json.connections[1].angle = angle))).toEqual(['out-of-range connections[1].angle']);
  });

  it.each([0, 0.0009, 1.01, -0.5, undefined])('効率 %j は使えない', (efficiency) => {
    expect(broken((json) => (json.connections[1].efficiency = efficiency))).toEqual(['out-of-range connections[1].efficiency']);
  });

  it.each(['10:08', '24:00:00', '10:60:00', '10:08:60', '1:02:03', 36480])('初めの時刻 %j は使えない（MOV-10）', (start) => {
    expect(broken((json) => (json.start = start))).toEqual(['out-of-range start']);
  });

  it('知らない型・項目をエラーにする', () => {
    expect(broken((json) => json.parts.push({ id: 'x', type: 'cam' }))).toEqual(['unknown-type parts[21].type']);
    expect(broken((json) => (json.connections[0].type = 'belt'))).toEqual(['unknown-type connections[0].type']);
    expect(broken((json) => (json.parts[1].color = 'red'))).toEqual(['unknown-field parts[1].color']);
    expect(problems(JSON.parse(JSON.stringify(sample('small-second')).replace('{', '{"__proto__":{},')))).toEqual(['unknown-field __proto__']);
  });

  it('欠けた項目を、二重に知らせない', () => {
    expect(broken((json) => delete json.parts[1].type)).toEqual(['missing-field parts[1].type']);
    expect(broken((json) => (json.parts[1].type = 'cam'))).toEqual(['unknown-type parts[1].type']);
    expect(broken((json) => json.parts.push({ type: 'gear', teeth: 8, module: 0.1 }))).toEqual(['missing-field parts[21].id']);
    expect(broken((json) => delete json.name)).toEqual(['missing-field name']);
    // 型の分からない部品が、足りないゼンマイかもしれないうちは、数の不足を知らせない
    expect(broken((json) => delete json.parts[0].type)).toEqual(['missing-field parts[0].type']);
    expect(broken((json) => (json.parts[0] = null))).toContain('wrong-type parts[0]');
    expect(broken((json) => (json.parts[0] = null))).not.toContain('wrong-count parts');
    const two = broken((json) => {
      delete json.parts[1].type;
      json.parts.push({ ...json.parts[0], id: 'spring-2' });
    });
    expect(two).toEqual(['missing-field parts[1].type', 'wrong-count parts']);
    expect(broken((json) => delete json.parts)).toEqual(['missing-field parts']);
    const both = broken((json) => {
      json.connections = {};
      json.parts[1].teeth = 0;
    });
    expect(both).toEqual(['wrong-type connections', 'out-of-range parts[1].teeth']);
    // 部品を読めなくても、接続そのものの誤りは知らせる
    const alone = broken((json) => {
      delete json.parts;
      json.connections[1].angle = -1;
      json.connections[2].parts = [];
    });
    expect(alone).toEqual(['missing-field parts', 'out-of-range connections[1].angle', 'out-of-range connections[2].parts']);
  });

  it('接続の片方に誤りがあっても、もう片方の誤りを知らせる', () => {
    const ends = (...parts: unknown[]) => broken((json) => (json.connections[1].parts = parts));
    expect(ends(null, 'nowhere')).toEqual(['wrong-type connections[1].parts[0]', 'unknown-part connections[1].parts[1]']);
    expect(ends('spring', 'nowhere')).toEqual(['unknown-part connections[1].parts[1]', 'not-a-gear connections[1].parts[0]']);
    const found = broken((json) => {
      json.parts[1].teeth = 0;
      json.parts[2].module = 0.2;
    });
    expect(found).toEqual(['out-of-range parts[1].teeth', 'module-mismatch connections[1].parts']);
  });

  it('ID の重なった部品の型は決まらないので、書いた順で診断が変わらない', () => {
    const json = sample('small-second');
    json.parts.find(({ id }: { id: string }) => id === 'hour-hand').id = 'barrel';
    json.connections = json.connections.filter(({ name }: { name?: string }) => name !== '筒車');
    const found = (value: unknown) => problems(value).map((text) => text.split(' ')[0]);
    expect(found(json)).toEqual(['duplicate']);
    expect(found({ ...json, parts: [...json.parts].reverse() })).toEqual(['duplicate']);
  });

  it('ID・針の種類・噛み合いの重なり（MOV-10）', () => {
    expect(broken((json) => json.parts.push(gear('barrel', 8)))).toEqual(['duplicate parts[21].id']);
    expect(broken((json) => json.parts.push({ id: 'x', type: 'hand', kind: 'hour' }))).toEqual(['duplicate parts[21].kind']);
    expect(broken((json) => json.connections.push(mesh('center-pinion', 'barrel')))).toEqual(['duplicate connections[15].parts']);
    expect(broken((json) => (json.connections[0].parts = ['barrel', 'barrel']))).toEqual(['duplicate connections[0].parts']);
  });

  it('部品の数と種類が合わない接続', () => {
    expect(broken((json) => (json.connections[0].parts = []))).toEqual(['out-of-range connections[0].parts']);
    // 1 つだけの軸は、名前を付けるためにだけ書ける（5.16）
    expect(broken((json) => json.connections.push({ type: 'fixed', name: '名前', parts: ['barrel'] }))).toEqual([]);
    expect(broken((json) => json.connections.push({ type: 'fixed', parts: ['barrel'] }))).toEqual(['out-of-range connections[15].parts']);
    expect(broken((json) => (json.connections[1].parts = ['barrel', 'center-pinion', 'third-pinion']))).toEqual(['out-of-range connections[1].parts']);
    expect(broken((json) => (json.connections[1].parts = ['spring', 'center-pinion']))).toEqual(['not-a-gear connections[1].parts[0]']);
    expect(broken((json) => (json.connections[1].parts = 'barrel'))).toEqual(['wrong-type connections[1].parts']);
  });

  it('脱進機の値の範囲（MOV-02・4.2 の表）', () => {
    const index = (id: string) => sample('small-second').parts.findIndex((part: { id: string }) => part.id === id);
    const [wheel, fork, balance] = ['escape-wheel', 'pallet-fork', 'balance'].map(index) as [number, number, number];
    const cases: [number, string, unknown[], unknown[]][] = [
      [wheel, 'inertia', [1e-18, 1], [0, 9e-19, 1.1, '1']],
      [fork, 'liftAngle', [7, 152], [1.9, 6.9, 180.1, null]], // 振り角 284° は、152 / 2 = 76° を引いた残りちょうど
      [fork, 'unlockAngle', [1, 51], [0.9, 51.1, 60, -1]],
      [fork, 'unlockRatio', [0, 10], [-0.1, 10.1]],
      [fork, 'drop', [0.01, 8.99], [0, 0.009, 9, 181]], // 半歯は 9°
      [fork, 'efficiency', [0.001, 1], [0, 0.0009, 1.1]],
      [fork, 'travel', [0.1, 45], [0, 46]],
      [balance, 'inertia', [1e-18, 1], [0, 2]],
      [balance, 'quality', [1, 1e6], [0.9, 1.1e6, Number.NaN]],
      [balance, 'amplitude', [0.1, 334], [0, 334.1, 361]],
    ];
    for (const [part, key, good, bad] of cases) {
      for (const value of good) expect([key, value, broken((json) => (json.parts[part][key] = value))]).toEqual([key, value, []]);
      for (const value of bad) {
        // liftAngle が小さすぎると、相手の unlockAngle の誤りとして出る
        const where = key === 'liftAngle' && value === 6.9 ? 'unlockAngle' : key;
        expect([key, value, broken((json) => (json.parts[part][key] = value))]).toEqual([key, value, [`out-of-range parts[${part}].${where}`]]);
      }
      expect(broken((json) => delete json.parts[part][key])).toEqual([`missing-field parts[${part}].${key}`]);
    }
    expect(broken((json) => (json.parts[fork].liftAngle = 153))).toEqual([`out-of-range parts[${balance}].amplitude`]);
  });

  it('部品をまたぐ範囲は、関係のない項目に誤りがあっても調べ、相手が 1 つに決まらなければ調べない', () => {
    // oxlint-disable-next-line typescript/no-explicit-any -- 同上
    const part = (json: any, id: string) => json.parts.find((found: { id: string }) => found.id === id);
    const [wheel, fork, balance] = ['escape-wheel', 'pallet-fork', 'balance'].map((id) => sample('small-second').parts.findIndex((found: { id: string }) => found.id === id));
    const found = broken((json) => {
      delete part(json, 'pallet-fork').travel;
      part(json, 'pallet-fork').drop = 9;
      delete part(json, 'escape-wheel').inertia;
      part(json, 'balance').amplitude = 335;
      part(json, 'balance').quality = 0;
    });
    expect(found.sort()).toEqual(
      [
        `missing-field parts[${wheel}].inertia`,
        `missing-field parts[${fork}].travel`,
        `out-of-range parts[${fork}].drop`,
        `out-of-range parts[${balance}].amplitude`,
        `out-of-range parts[${balance}].quality`,
      ].sort(),
    );
    for (const [id, change] of [['pallet-fork', { liftAngle: 160 }], ['pallet-fork', { drop: 9 }], ['escape-wheel', { teeth: 1000 }], ['balance', { amplitude: 335 }]] as const) {
      for (const add of ['push', 'unshift'] as const) {
        expect(broken((json) => json.parts[add]({ ...part(json, id), id: 'more', ...change }))).toEqual(['wrong-count parts']);
      }
    }
  });

  it('ガンギ車・アンクル・テンプの組', () => {
    const at = 13;
    const link = (change: object) => broken((json) => Object.assign(json.connections[at], change));
    expect(link({ parts: ['pallet-fork', 'escape-wheel', 'balance'] })).toEqual([`wrong-part connections[${at}].parts[0]`, `wrong-part connections[${at}].parts[1]`]);
    expect(link({ parts: ['escape-wheel', 'pallet-fork', 'barrel'] })).toEqual([`wrong-part connections[${at}].parts[2]`]);
    expect(link({ parts: ['escape-wheel', 'pallet-fork'] })).toEqual([`out-of-range connections[${at}].parts`]);
    expect(link({ parts: ['escape-wheel', 'pallet-fork', 'nowhere'] })).toEqual([`unknown-part connections[${at}].parts[2]`]);
    for (const key of ['angle', 'parts']) expect(broken((json) => delete json.connections[at][key])).toEqual([`missing-field connections[${at}].${key}`]);
    expect(link({ angle: 360 })).toEqual([`out-of-range connections[${at}].angle`]);
    expect(link({ efficiency: 1 })).toEqual([`unknown-field connections[${at}].efficiency`]);
    expect(broken((json) => json.connections.push(json.connections[at]))).toEqual(['wrong-count connections']);
    expect(broken((json) => json.connections.splice(at, 1))).toEqual(['wrong-count connections']);
    // 型の分からない接続が、足りない組かもしれないうちは、数の不足を知らせない
    expect(broken((json) => delete json.connections[at].type)).toEqual([`missing-field connections[${at}].type`]);
    expect(broken((json) => (json.connections[at] = null))).toEqual([`wrong-type connections[${at}]`]);
    // 軸に留めることも、噛み合わせることもできない
    for (const id of ['balance', 'pallet-fork']) expect(broken((json) => json.connections[0].parts.push(id))).toEqual(['wrong-part connections[0].parts[2]']);
    expect(broken((json) => json.connections.push(mesh('barrel', 'pallet-fork')))).toEqual(['not-a-gear connections[15].parts[1]']);
  });

  it('ゼンマイ・角穴車・コハゼの組（MOV-12・5.2）', () => {
    const at = 14;
    const link = (change: object) => broken((json) => Object.assign(json.connections[at], change));
    expect(link({ parts: ['spring', 'click', 'ratchet-wheel'] })).toEqual([`wrong-part connections[${at}].parts[1]`, `wrong-part connections[${at}].parts[2]`]);
    expect(link({ parts: ['barrel', 'ratchet-wheel', 'click'] })).toEqual([`wrong-part connections[${at}].parts[0]`]);
    expect(link({ parts: ['spring', 'ratchet-wheel'] })).toEqual([`out-of-range connections[${at}].parts`]);
    expect(link({ parts: ['spring', 'escape-wheel', 'click'] })).toEqual([`wrong-part connections[${at}].parts[1]`]);
    for (const key of ['angle', 'parts']) expect(broken((json) => delete json.connections[at][key])).toEqual([`missing-field connections[${at}].${key}`]);
    expect(broken((json) => json.connections.push(json.connections[at]))).toEqual(['wrong-count connections']);
    expect(broken((json) => json.connections.pop())).toEqual(['wrong-count connections']);
    expect(broken((json) => (json.connections[at] = null))).toEqual([`wrong-type connections[${at}]`]);
    // 角穴車は、輪列とは別に回る。どちらを先に書いても見つける
    expect(broken((json) => json.connections[0].parts.push('ratchet-wheel'))).toEqual(['wrong-part connections[0].parts[2]']);
    expect(broken((json) => json.connections.push(mesh('barrel', 'ratchet-wheel')))).toContain('wrong-part connections[15].parts[1]');
    expect(link({ parts: ['spring', 'barrel', 'click'] })).toEqual(['wrong-part connections[0].parts[1]', 'wrong-part connections[1].parts[0]']);
    expect(broken((json) => json.connections[0].parts.push('click'))).toEqual(['wrong-part connections[0].parts[2]']);
    expect(broken((json) => (json.parts.at(-1).teeth = 48))).toEqual(['unknown-field parts[20].teeth']);
  });

  it('ゼンマイ・ガンギ車・アンクル・テンプ・コハゼは 1 つずつ', () => {
    const json = machine([gear('a', 60), gear('b', 10)], [fixed('spring', 'a'), mesh('a', 'b'), fixed('b', 'escape')]);
    expect(problems(json)).toEqual([]);
    expect(problems({ ...json, parts: json.parts.slice(2, 4), connections: [mesh('a', 'b')] })).toEqual([...Array(5).fill('wrong-count parts'), ...Array(2).fill('wrong-count connections')]);
    for (const at of [0, 1, 4, 5, 7]) expect(problems({ ...json, parts: [...json.parts, { ...json.parts[at], id: 'more' }] })).toEqual(['wrong-count parts']);
  });
});
