import { describe, expect, it } from 'vitest';
import { type Path } from '../src/engine';
import { SAMPLE_IDS, type SampleId, sampleJson, sampleMovement } from '../src/samples';
import { buildOf, chosenOf, groupOf, idsOf, keyOf, linksOf, moduleEdits, modulePaths, numberText } from '../src/ui/model/build';
import { centeringOf } from '../src/ui/model/center';
import { examine } from '../src/ui/model/examine';
import { laidOut, nodeAt, readJson, rewritten, valueAt } from '../src/ui/model/json-text';
import { partKeys } from '../src/ui/model/parts';
import { fixed, gear, type Json, mesh, part, randomNumbers, sample, without } from './helpers';

const CLOCKS = SAMPLE_IDS.filter((id) => id !== 'stopwatch-1');
const rootOf = (text: string) => {
  const read = readJson(text);
  if (!read.ok) throw new Error(JSON.stringify(read.trouble));
  return read.root;
};
const madeOf = (json: Json) => {
  const examined = examine(laidOut(json));
  if (examined.made === null) throw new Error(JSON.stringify(examined.found));
  return { examined, ...examined.made };
};

describe('「作る」の部品の一覧（BLD-03）', () => {
  it('モデルのどの部品も、1 つの組に 1 回ずつ入る。軸の名前は、計算した機構と同じ', () => {
    for (const id of SAMPLE_IDS) {
      const { parts, groups } = buildOf(sampleJson(id));
      expect(groups.flatMap((group) => group.parts.map(({ index }) => index)).sort((a, b) => a - b)).toEqual(parts.map(({ index }) => index));
      for (const { name, parts: inside } of sampleMovement(id).bodies) {
        expect(groups.filter((group) => group.parts.some((each) => inside.some((other) => other.id === each.id))).map((group) => [group.name, group.parts.length])).toEqual([[name, inside.length]]);
      }
    }
  });

  it('図で選べる部品と、一覧の組が、どちらからも行き来できる', () => {
    for (const id of SAMPLE_IDS) {
      const movement = sampleMovement(id);
      const build = buildOf(sampleJson(id));
      const { parts } = sampleJson(id) as Json;
      for (const key of partKeys(movement)) {
        if (key === 'column' || key === 'hammer' || key === 'lever') continue; // ストップウォッチは、まだ作れない
        const ids = idsOf(movement, parts, key);
        expect([key, ids.length > 0]).toEqual([key, true]);
        for (const each of ids) expect(keyOf(movement, parts, each)).toBe(key);
        const [group] = ids.map((each) => groupOf(build, { id: each, index: -1 }));
        expect(group?.parts.map((each) => each.id)).toEqual(expect.arrayContaining([...ids]));
      }
    }
  });

  it('モデルにあるどの向きと効率も、どこかの組の欄に出る。値は、読めるところをすべて変えられる', () => {
    for (const id of CLOCKS) {
      const json = sampleJson(id) as Json;
      const build = buildOf(json);
      const shown = new Set(build.groups.flatMap((group) => linksOf(build, group).map(({ index }) => index)));
      expect([...shown].sort((a, b) => a - b)).toEqual(json.connections.flatMap((link: Json, index: number) => ('angle' in link ? [index] : [])));
    }
  });

  it('形の違う JSON でも、例外を出さず、読めるところだけを並べる', () => {
    for (const json of [null, 1, [], {}, { parts: 1 }, { parts: [null, 3, { id: 5 }], connections: [null, { type: 'fixed' }, { type: 'mesh', parts: ['a', 7, {}] }] }]) {
      const build = buildOf(json);
      for (const group of build.groups) linksOf(build, group);
      expect(build.groups.length).toBe(build.parts.length);
    }
  });

  it('選んだ部品は ID で覚え、同じ ID が 2 つあるときだけ、番号で見分ける。消えたら、選んでいないことにする', () => {
    const json = sample('small-second');
    const find = (id: string, index: number, from: Json = json) => groupOf(buildOf(from), { id, index })?.name ?? null;
    const at = json.parts.findIndex((each: Json) => each.id === 'third-wheel');
    expect(find('third-wheel', at)).toBe('三番車');
    json.parts.unshift({ id: 'new', type: 'click' });
    expect(find('third-wheel', at)).toBe('三番車'); // 前に部品が増えても、同じ部品
    json.parts.push({ id: 'third-wheel', type: 'gear', teeth: 8, module: 0.1 });
    const last = json.parts.length - 1;
    expect([find('third-wheel', at + 1), find('third-wheel', last)]).toEqual(['三番車', null]);
    expect(chosenOf(groupOf(buildOf(json), { id: 'third-wheel', index: last })!)).toEqual({ id: 'third-wheel', index: last });
    json.parts = json.parts.filter((each: Json) => each.id !== 'third-wheel');
    expect(groupOf(buildOf(json), { id: 'third-wheel', index: at })).toBeNull();
  });
});

describe('モジュールは、噛み合う歯車を一緒に変える（BLD-03）', () => {
  it('ID に `, ` や `/` が入っていても、噛み合いでつながる歯車だけが変わる', () => {
    const json = sample('small-second');
    const renamed: Json = JSON.parse(JSON.stringify(json).replaceAll('"minute-wheel"', '"a, b"').replaceAll('"cannon-pinion"', '"a"').replaceAll('"minute-pinion"', '"a/b"'));
    const build = buildOf(renamed);
    const names = (id: string): readonly string[] => modulePaths(build, renamed.parts.findIndex((each: Json) => each.id === id)).map(([, index]) => renamed.parts[Number(index)].id);
    expect([names('a'), names('a, b'), names('a/b'), names('ratchet-wheel')]).toEqual([['a', 'a, b'], ['a, b', 'a'], ['a/b', 'hour-wheel'], ['ratchet-wheel']]);
    const text = laidOut(renamed);
    const edits = moduleEdits(build, rootOf(text), renamed.parts.findIndex((each: Json) => each.id === 'a, b'), '0.2');
    const { value } = readJson(rewritten(text, rootOf(text), edits!)!) as { value: Json };
    expect(value.parts.filter((each: Json) => each.module === 0.2).map((each: Json) => each.id)).toEqual(['a, b', 'a'].reverse());
  });

  it('どの歯車のモジュールを変えても、噛み合いの検査を通る', () => {
    for (const id of CLOCKS) {
      const text = laidOut(sampleJson(id));
      const build = buildOf(sampleJson(id));
      for (const { index, type } of build.parts) {
        if (type !== 'gear') continue;
        const changed = rewritten(text, rootOf(text), moduleEdits(build, rootOf(text), index, '0.123')!)!;
        expect(examine(changed).found.filter(({ code }) => code === 'module-mismatch')).toEqual([]);
        expect(valueAt((readJson(changed) as { value: unknown }).value, ['parts', index, 'module'])).toBe(0.123);
      }
    }
  });

  it('読めない所があれば、どれも変えない', () => {
    const json = sample('small-second');
    delete part(json, 'minute-wheel').module;
    const build = buildOf(json);
    expect(moduleEdits(build, rootOf(laidOut(json)), json.parts.findIndex((each: Json) => each.id === 'cannon-pinion'), '1')).toBeNull();
  });
});

describe('欄に打つ数（BLD-03）', () => {
  it('打ったとおりの書き方で残し、JSON に書けないものだけ書き直す。途中の文字は、数にしない', () => {
    expect(['0.10', '1e-9', '-3', ' 80 ', '０．１', '−5', '.5', '+7', '007', '1E+3'].map(numberText)).toEqual(['0.10', '1e-9', '-3', '80', '0.1', '-5', '0.5', '7', '7', '1E+3']);
    expect(['', ' ', '-', '0.', '1e', '1e-', 'abc', '1,5', '0x10', '1e999', '1 2', 'NaN'].map(numberText)).toEqual(Array.from({ length: 12 }, () => null));
    for (const written of ['0.10', '.5', '007', '1E+3']) expect(JSON.parse(numberText(written)!)).toBe(Number(written));
  });
});

describe('中心にそろえる（BLD-10）', () => {
  const distance = (text: string, hand: 'hour' | 'second'): number => {
    const { made } = examine(text);
    const body = made!.movement.bodies.find(({ parts }) => parts.some((each) => each.type === 'hand' && each.kind === hand))!;
    return Math.hypot(body.position!.x, body.position!.y);
  };

  it('中三針の三番車を 74 歯にすると、秒針がずれる。そろえると、モデルと同じ決まりのモジュールになる', () => {
    const json = sample('sweep-second');
    part(json, 'third-wheel').teeth = 74;
    const { examined, definition } = madeOf(json);
    const found = centeringOf(examined, 'second')!;
    expect(found).toMatchObject({ hand: 'second', angle: { from: found.angle.to } });
    expect([distance(examined.text, 'second') > 0.01, distance(found.text, 'second') < 1e-9]).toEqual([true, true]);
    const teeth = (id: string): number => part(json, id).teeth;
    expect(found.module.to).toBeCloseTo((part(json, 'center-wheel').module * (teeth('center-wheel') + teeth('third-pinion'))) / (74 + teeth('fourth-pinion')), 12);
    expect(found.module.gears.map((index) => definition.parts[index]!.id).sort()).toEqual(['fourth-pinion', 'third-wheel']);
    // 変えたのは、2 つのモジュールだけ（向きは、もう逆）
    const changed = JSON.parse(found.text) as Json;
    for (const id of ['third-wheel', 'fourth-pinion']) part(changed, id).module = part(json, id).module;
    expect(changed).toEqual(json);
  });

  it('そろっているモデルと、離れた小さな文字盤の秒針と、分針の軸に付いた針では、案を出さない', () => {
    for (const id of CLOCKS) {
      const examined = examine(laidOut(sampleJson(id as SampleId)));
      expect(centeringOf(examined, 'hour')).toBeNull();
    }
    expect(centeringOf(examine('{'), 'hour')).toBeNull();
  });

  it('同じ歯車を 2 組で使う遊び車では、そろわないので出さない', () => {
    const json = sample('small-second');
    json.parts = json.parts.filter((each: Json) => each.id !== 'minute-pinion');
    part(json, 'cannon-pinion').teeth = 10;
    part(json, 'hour-wheel').teeth = 11;
    json.connections = json.connections.flatMap((link: Json) => {
      if (link.parts.includes('minute-pinion')) return link.type === 'mesh' ? [{ type: 'mesh', parts: ['minute-wheel', 'hour-wheel'], angle: 240 }] : [{ ...link, parts: ['minute-wheel'] }];
      return [link];
    });
    const { examined } = madeOf(json);
    expect(distance(examined.text, 'hour')).toBeCloseTo(0.05, 6);
    expect(centeringOf(examined, 'hour')).toBeNull();
  });

  it('そろえると、ほかの針がずれる機構では出さない', () => {
    const json = sample('small-second');
    without(json, 'second-hand');
    // 筒車と同じ歯数・同じ向きで、日の裏のカナに噛み合う、秒針の歯車。筒車の歯数を変えると、モジュールが違えば、どちらかしか中心に来ない
    const { angle } = json.connections.find(({ type, parts }: Json) => type === 'mesh' && parts.includes('hour-wheel'));
    json.parts.push(gear('other', part(json, 'hour-wheel').teeth, part(json, 'hour-wheel').module), { id: 'other-hand', type: 'hand', kind: 'second' });
    json.connections.push(mesh('minute-pinion', 'other', angle), fixed('other', 'other-hand'));
    part(json, 'hour-wheel').teeth += 3;
    const { examined } = madeOf(json);
    expect([distance(examined.text, 'hour') > 0.01, distance(examined.text, 'second') < 1e-9]).toEqual([true, true]);
    expect(centeringOf(examined, 'hour')).toBeNull();
  });

  it('でたらめな歯数とつなぎ方で、案が出たら、ずれは 0.01 mm 以下で、検査を通り、注意が増えない', () => {
    const next = randomNumbers(41);
    const whole = (least: number, most: number): number => least + Math.floor(next() * (most - least + 1));
    let offered = 0;
    for (let i = 0; i < 160; i += 1) {
      const json = sample(i % 2 === 0 ? 'small-second' : 'sweep-second');
      const works: Path = ['cannon-pinion', 'minute-wheel', 'minute-pinion', 'hour-wheel'];
      for (const id of works) part(json, String(id)).teeth = whole(7, 60);
      if (i % 4 === 1) for (const id of ['third-wheel', 'fourth-pinion']) part(json, id).teeth = whole(8, 90);
      const link = json.connections.find((each: Json) => each.type === 'mesh' && each.parts.includes('minute-pinion'));
      if (next() < 0.5) Object.assign(link, { parts: [...link.parts].reverse(), angle: 60 });
      if (next() < 0.3) link.angle = whole(0, 359);
      const examined = examine(laidOut(json));
      if (examined.made === null) continue;
      for (const hand of ['hour', 'second'] as const) {
        const found = centeringOf(examined, hand);
        if (found === null) continue;
        offered += 1;
        const after = examine(found.text);
        expect([distance(found.text, hand) <= 0.01, after.made !== null, after.found.length <= examined.found.length]).toEqual([true, true, true]);
        expect(nodeAt(rootOf(found.text), ['connections', found.angle.link, 'angle'])).not.toBeNull();
      }
    }
    expect(offered).toBeGreaterThan(60);
  });
});
