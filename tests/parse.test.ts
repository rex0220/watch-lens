import { describe, expect, it } from 'vitest';
import { parseMovement } from '../src/engine';
import { fixed, gear, machine, mesh, sample } from './helpers';

/** 診断を「コード 場所」にして返す。通れば空。 */
const problems = (json: unknown): string[] => {
  const result = parseMovement(json);
  return result.ok ? [] : result.diagnostics.map(({ code, where }) => `${code} ${where}`);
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

  it.each([0, -1, 2.5, '72', null, Number.NaN, 2 ** 53])('歯数 %j は使えない', (teeth) => {
    expect(broken((json) => (json.parts[1].teeth = teeth))).toEqual(['out-of-range parts[1].teeth']);
  });

  it.each([0, -0.1, '0.1', Number.POSITIVE_INFINITY])('モジュール %j は使えない（MOV-06）', (module) => {
    expect(broken((json) => (json.parts[1].module = module))).toEqual(['out-of-range parts[1].module']);
  });

  it('違うモジュールの歯車は噛み合わせられない（MOV-06）', () => {
    expect(broken((json) => (json.parts[1].module = 0.12))).toEqual(['module-mismatch connections[1].parts']);
  });

  it.each([-1, 360, Number.NaN, '90'])('向き %j は使えない（MOV-10）', (angle) => {
    expect(broken((json) => (json.connections[1].angle = angle))).toEqual(['out-of-range connections[1].angle']);
  });

  it.each([0, 1.01, -0.5, undefined])('効率 %j は使えない', (efficiency) => {
    expect(broken((json) => (json.connections[1].efficiency = efficiency))).toEqual(['out-of-range connections[1].efficiency']);
  });

  it.each(['10:08', '24:00:00', '10:60:00', '10:08:60', '1:02:03', 36480])('初めの時刻 %j は使えない（MOV-10）', (start) => {
    expect(broken((json) => (json.start = start))).toEqual(['out-of-range start']);
  });

  it('知らない型・項目と、Phase 0 で使わない部品をエラーにする', () => {
    expect(broken((json) => json.parts.push({ id: 'x', type: 'balance' }))).toEqual(['unknown-type parts[17].type']);
    expect(broken((json) => (json.connections[0].type = 'slip'))).toEqual(['unknown-type connections[0].type']);
    expect(broken((json) => (json.parts[1].color = 'red'))).toEqual(['unknown-field parts[1].color']);
    expect(problems(JSON.parse(JSON.stringify(sample('small-second')).replace('{', '{"__proto__":{},')))).toEqual(['unknown-field __proto__']);
  });

  it('欠けた項目を、二重に知らせない', () => {
    expect(broken((json) => delete json.parts[1].type)).toContain('missing-field parts[1].type');
    expect(broken((json) => json.parts.push({ type: 'gear', teeth: 8, module: 0.1 }))).toEqual(['missing-field parts[17].id']);
    expect(broken((json) => delete json.name)).toEqual(['missing-field name']);
    expect(broken((json) => delete json.parts)).toContain('missing-field parts');
  });

  it('ID・針の種類・噛み合いの重なり（MOV-10）', () => {
    expect(broken((json) => json.parts.push(gear('barrel', 8)))).toEqual(['duplicate parts[17].id']);
    expect(broken((json) => json.parts.push({ id: 'x', type: 'hand', kind: 'hour' }))).toEqual(['duplicate parts[17].kind']);
    expect(broken((json) => json.connections.push(mesh('center-pinion', 'barrel')))).toEqual(['duplicate connections[13].parts']);
    expect(broken((json) => (json.connections[0].parts = ['barrel', 'barrel']))).toEqual(['duplicate connections[0].parts']);
  });

  it('部品の数と種類が合わない接続', () => {
    expect(broken((json) => (json.connections[0].parts = ['barrel']))).toEqual(['out-of-range connections[0].parts']);
    expect(broken((json) => (json.connections[1].parts = ['barrel', 'center-pinion', 'third-pinion']))).toEqual(['out-of-range connections[1].parts']);
    expect(broken((json) => (json.connections[1].parts = ['spring', 'center-pinion']))).toEqual(['not-a-gear connections[1].parts']);
    expect(broken((json) => (json.connections[1].parts = 'barrel'))).toEqual(['wrong-type connections[1].parts']);
  });

  it('ゼンマイとガンギ車は 1 つずつ', () => {
    const json = machine([gear('a', 60), gear('b', 10)], [fixed('spring', 'a'), mesh('a', 'b'), fixed('b', 'escape')]);
    expect(problems(json)).toEqual([]);
    expect(problems({ ...json, parts: json.parts.slice(2), connections: [mesh('a', 'b')] })).toEqual(['wrong-count parts', 'wrong-count parts']);
    expect(problems({ ...json, parts: [...json.parts, { ...json.parts[0], id: 'spring-2' }] })).toEqual(['wrong-count parts']);
  });
});
