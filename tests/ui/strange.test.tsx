import { act, cleanup, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { sampleJson } from '../../src/samples';
import { BUILD_TEXTS, TEXTS } from '../../src/text';
import { savedText } from '../../src/ui/model/draft';
import { examine } from '../../src/ui/model/examine';
import { laidOut } from '../../src/ui/model/json-text';
import { type Arrival, fresh } from '../../src/ui/model/shared-look';
import { gear, type Json, loosen, mesh, part, without } from '../helpers';
import { button, buttonNames, press, settle, show } from './page';
import { frame } from './setup';

// 変わった機構を、画面のすべての表示で開く（BLD-08、docs/architecture.md 5.22・付録 C.32・B.36）。
// 例外と、数でない値と、React の知らせ（setup.ts が見る）が無いことを確かめる。値の正しさは、ほかのテストで見る。

const { ja } = TEXTS;
const t = BUILD_TEXTS.ja;
const made = (name: 'small-second' | 'sweep-second' | 'stopwatch' | 'quartz', change: (json: Json) => void): (() => Json) => () => {
  const json = structuredClone(sampleJson(`${name}-1`)) as Json;
  change(json);
  return json;
};
const small = (change: (json: Json) => void): (() => Json) => made('small-second', change);
const gears = (json: Json): readonly Json[] => json.parts.filter(({ type }: Json) => type === 'gear');
const axisOf = (json: Json, id: string): Json => json.connections.find(({ type, parts }: Json) => type === 'fixed' && parts.includes(id));
/** ID を付け替える */
const renamed = (json: Json, names: Readonly<Record<string, string>>): void => {
  for (const each of json.parts) each.id = names[each.id] ?? each.id;
  for (const link of json.connections) link.parts = link.parts.map((id: string) => names[id] ?? id);
};

/** 動かせる機構 */
const ABLE: Readonly<Record<string, () => Json>> = {
  もとのまま: made('sweep-second', () => {}),
  分針だけ: small((json) => without(json, 'second-hand', 'hour-hand')),
  秒針なし: small((json) => without(json, 'second-hand')),
  時針なし: small((json) => without(json, 'hour-hand')),
  遊び車を三番車に: small((json) => {
    json.parts.push(gear('idle', 20, part(json, 'third-wheel').module));
    json.connections.push(mesh('third-wheel', 'idle', 20));
  }),
  届かない歯車: small((json) => {
    json.parts.push(gear('far-a', 20), gear('far-b', 30));
    json.connections.push(mesh('far-a', 'far-b', 20));
  }),
  比の違う秒針: small((json) => (part(json, 'third-wheel').teeth -= 1)),
  比の違う分針: small((json) => (part(json, 'center-wheel').teeth -= 3)),
  弱いゼンマイ: small((json) => Object.assign(part(json, 'spring'), { torqueFull: 1e-6, torqueEmpty: 1e-6 })),
  トルク逆: small((json) => Object.assign(part(json, 'spring'), { torqueFull: 0.001, torqueEmpty: 0.008 })),
  '振り角 334°': small((json) => (part(json, 'balance').amplitude = 334)),
  'Q が大きい': small((json) => (part(json, 'balance').quality = 5000)),
  'ガンギ車が 1 歯': small((json) => (part(json, 'escape-wheel').teeth = 1)),
  モジュール大: small((json) => {
    for (const each of json.parts) if (each.module !== undefined) each.module *= 5000;
  }),
  名前なし: small((json) => {
    for (const link of json.connections) delete link.name;
  }),
  同じ名前: small((json) => {
    for (const link of json.connections) if (link.name !== undefined) link.name = '車';
  }),
  '機構の名前が 40 文字で HTML のよう': small((json) => (json.name = '<img src=x onerror=alert(1)>&amp;"\'𠮷野𠮷野'.slice(0, 40))),
  '角穴車が 1 歯': small((json) => (part(json, 'ratchet-wheel').teeth = 1)),
  '1 歯の歯車（B.36 A-C1）': small((json) => (part(json, 'escape-pinion').teeth = 1)),
  '軽い歯車（B.36 A-M6）': small((json) => (part(json, 'escape-wheel').inertia = 1e-13)),
  'ID の区切り（B.36 A-M7・B-05）': small((json) => renamed(json, { 'third-wheel': 'a, b', 'third-pinion': 'c', 'fourth-wheel': 'a', 'fourth-pinion': 'b, c', 'center-wheel': 'x/y', 'center-pinion': '__proto__' })),
  '歯車の輪で、歯がずれる（B.36 A-C6）': small((json) => {
    json.parts.push(gear('one', 30), gear('two', 30), gear('far', 10));
    json.connections.push(mesh('cannon-pinion', 'one', 130), mesh('one', 'far', 222.25), mesh('cannon-pinion', 'two', 222.25), mesh('two', 'far', 130));
  }),
  '1 つの軸に針を 3 本': small((json) => {
    without(json, 'second-hand', 'hour-hand');
    json.parts.push({ id: 'h2', type: 'hand', kind: 'hour' }, { id: 's2', type: 'hand', kind: 'second' });
    axisOf(json, 'minute-hand').parts.push('h2', 's2');
  }),
  'クオーツ: 歯数違い': made('quartz', (json) => (gears(json)[1].teeth += 1)),
  'クオーツ: 分針だけ': made('quartz', (json) => without(json, ...json.parts.filter(({ type, kind }: Json) => type === 'hand' && kind !== 'minute').map(({ id }: Json) => id))),
  'クオーツ: 電圧と抵抗が大きい（B.36 A-C2）': made('quartz', (json) => {
    part(json, json.parts.find(({ type }: Json) => type === 'coil').id).resistance *= 1.4;
  }),
};
/** 動かせない機構。「作る」の画面だけで開く */
const UNABLE: Readonly<Record<string, () => Json>> = {
  針なし: small((json) => without(json, 'second-hand', 'minute-hand', 'hour-hand')),
  時針だけ: small((json) => without(json, 'second-hand', 'minute-hand')),
  秒針だけ: small((json) => without(json, 'minute-hand', 'hour-hand')),
  '分針に力が届かない（B.36 A-M1）': small((json) => loosen(json, 'minute-hand')),
  部品の抜けた接続: small((json) => json.connections.push({ type: 'mesh', parts: ['third-wheel'], angle: 1 }, { type: 'mesh' }, { type: 'x', parts: 3 }, null, 1, { type: 'fixed', parts: ['nobody', 'third-wheel', null] })),
  知らない部品: small((json) => json.parts.push({ id: 'z', type: 'cam', size: 3 }, null, [], 'a', { type: 'gear' }, { id: 5, type: 7 }, { id: '', type: 'gear', teeth: '7', module: null })),
  '同じ ID': small((json) => json.parts.push({ ...part(json, 'third-wheel') })),
  知らない項目: small((json) => Object.assign(json, { extra: 1, parts: json.parts.map((each: Json) => ({ ...each, colour: 'red' })) })),
  数の代わりの文字: small((json) => Object.assign(part(json, 'balance'), { inertia: '1e-9', quality: true, amplitude: [] })),
  部品が配列でない: () => ({ format: 'watch-lens-movement', version: 1, parts: 5, connections: {} }),
  空: () => ({}),
  配列: () => [],
  数: () => 5,
  ストップウォッチ: made('stopwatch', () => {}),
};

/** 図の値と、画面の文に、数でない値が無い */
function clean(where: string): void {
  const bad = [...document.querySelectorAll('svg *')].flatMap((element) => [...element.attributes].filter(({ value }) => /NaN|Infinity|undefined/.test(value)).map(({ name, value }) => `${element.tagName} ${name}=${value}`));
  expect([where, bad.slice(0, 3), /NaN|Infinity|undefined|\[object/.exec(document.body.textContent)?.[0]]).toEqual([where, [], undefined]);
}
const given = (json: Json): Arrival | null => {
  const text = laidOut(json);
  const movement = examine(text).made?.movement;
  if (movement === undefined) return null;
  const { opening, look, problem } = fresh('both');
  return { machine: { source: { kind: 'own' }, movement, json: text, against: null, serial: 1, packed: '1.AA' }, opening, look, problem };
};
/** 「作る」で開き、どの部品も選んで、JSON も見る */
function visitBuild(json: Json): void {
  localStorage.setItem('watch-lens-draft', savedText({ draft: { against: 'small-second-1', text: laidOut(json) }, turn: 1 }));
  press(ja.modes.build);
  expect(document.querySelectorAll('[role="status"], [role="alert"]').length).toBeGreaterThan(0);
  clean('作る');
  const list = document.querySelector(`[aria-label="${t.parts.choose}"]`)!;
  for (const [index, name] of buttonNames(list).entries()) {
    fireEvent.click(list.querySelectorAll('button')[index]!);
    clean(`作る・${name}`);
  }
  // 検査の知らせを押すと、その欄か JSON へ移る
  const count = document.querySelectorAll(`ul[aria-label="${t.check.list}"] > li`).length;
  for (let index = 0; index < Math.min(count, 12); index += 1) {
    const [first] = document.querySelectorAll(`ul[aria-label="${t.check.list}"] > li`)[index]!.querySelectorAll('button');
    if (first !== undefined) fireEvent.click(first);
    clean(`作る・知らせ ${index}`);
  }
  press(t.tabs.json);
  clean('作る・JSON');
}

describe('変わった機構（BLD-08）', () => {
  it.each(Object.entries(ABLE))('%s: どの表示でも動く', (_name, make) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const arrival = given(make());
    if (arrival === null) throw new Error(JSON.stringify(examine(laidOut(make())).found.filter(({ severity }) => severity !== 'warning')));
    show({ layout: 'all' }, arrival);
    clean('学ぶ');
    for (const stance of ['solid', 'spread', 'front'] as const) {
      press(ja.watch.stances[stance]);
      clean(stance);
    }
    for (let i = 0; i < 2; i += 1) {
      if (!button('Step').disabled) press('Step');
      settle();
      clean('Step');
    }
    // 動き出さない機構では、「実時間」は、針を合わせるだけ
    press(ja.controls.sync);
    for (let i = 0; i < 10; i += 1) frame(100);
    clean('実時間');
    if (buttonNames().includes('Pause') && !button('Pause').disabled) press('Pause');
    press(ja.modes.lab);
    clean('試す');
    const { movement } = arrival.machine;
    if (movement.kind === 'mechanical') {
      if (!button(ja.lab.remove.fork).disabled) press(ja.lab.remove.fork);
      if (!button('Step').disabled) press('Step');
      settle();
      clean('アンクルなし');
    }
    press(ja.modes.enjoy);
    for (let i = 0; i < 10; i += 1) frame(100);
    clean('眺める');
    visitBuild(make());
    act(() => void vi.advanceTimersByTime(1000));
    clean('作る・見通し');
    cleanup();
    vi.useRealTimers();
  });

  it.each(Object.entries(UNABLE))('%s: 「作る」で開けて、動かせないわけが出る', (_name, make) => {
    expect(given(make())).toBeNull();
    show();
    visitBuild(make());
    expect(button('この機構を動かす').disabled).toBe(true);
    press(t.why);
    clean('わけ');
  });
});
