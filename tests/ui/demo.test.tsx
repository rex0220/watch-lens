import { act, cleanup, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { initialState } from '../../src/engine';
import { SAMPLE_IDS, type SampleId, sampleMovement } from '../../src/samples';
import { HELP_TEXTS, type Language, TEXTS, textsFor } from '../../src/text';
import { arrivalOf, fresh } from '../../src/ui/model/shared-look';
import { VOICES } from '../../src/ui/sound/voices';
import machines from '../data/own-urls.json';
import { levelAt, silent } from '../silent-sound';
import { button, buttonNames, choose, dialogOrNull, pickFrom, press, settle, shared, show, showShared, slide, visit } from './page';
import { blending, bookings, frame, fullscreen, hide, resetClock, setCost } from './setup';

// 「眺める」のデモを、画面全体で動かす（DEM-01〜08・11、docs/architecture.md 5.23）。時間の細かい数え方は tests/demo.test.ts、音量の細かい動きは tests/ticker-handover.test.ts。
// テストの「いま」は、描画の時計が 0 のとき、10 時 8 分 0 秒。

const t = TEXTS.ja;
const { enjoy } = t;
const { views, stances } = t.watch;
/** 重なりの長さ（秒） */
const FADE = 1.5;

/** 図の層。残像があれば、先に来る */
const sheets = (): readonly HTMLElement[] => [...document.querySelector('main')!.firstElementChild!.children] as HTMLElement[];
const isGhost = (sheet: HTMLElement): boolean => sheet.hasAttribute('inert');
/** いまの図の層 */
function front(): HTMLElement {
  const found = sheets().filter((sheet) => !isGhost(sheet));
  expect(found).toHaveLength(1);
  return found[0]!;
}
/** 残像の層。無ければ null */
const ghost = (): HTMLElement | null => sheets().find(isGhost) ?? null;
/** 図の中身。自動で付く ID は、出た順に付け直す */
function drawing(sheet: HTMLElement = front()): string {
  const ids = new Map<string, string>();
  return sheet.innerHTML.replace(/_r_[0-9a-z]+_/g, (id) => ids.get(id) ?? ids.set(id, `_id${ids.size}_`).get(id)!);
}
/** 指で押せるもののうち、いま選んであるもの */
const chosen = (name: string): string => {
  const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`)!;
  return select.options[select.selectedIndex]!.textContent;
};
const header = (): HTMLSelectElement => document.querySelector<HTMLSelectElement>('header select')!;
const model = (): string => [...header().querySelectorAll('option')].find(({ selected }) => selected)!.textContent;
const place = (): readonly string[] => [model(), chosen(t.watch.view), chosen(t.watch.stance)];
const isOn = (): boolean => button(enjoy.demo).getAttribute('aria-pressed') === 'true';
/** seconds 秒、each ミリ秒おきの描画で進める */
const run = (seconds: number, each = 250): void => {
  for (let left = seconds * 1000; left > 0; left -= each) frame(Math.min(each, left));
};
/** 「眺める」を開き、15 秒おきにする */
const enter = (sample: SampleId | null = null, start: Parameters<typeof show>[0] = {}): void => {
  localStorage.setItem('watch-lens-demo', '15');
  show(start);
  if (sample !== null) choose(sample);
  press(t.modes.enjoy);
};
/** デモを始める。初めの描画は時刻を置くだけなので、すぐに 1 回描いて、そこから数えさせる */
const startDemo = (): void => {
  press(enjoy.demo);
  frame(0);
};
/** デモを始めて、始めの重なりを終える */
const begin = (sample: SampleId | null = null): void => {
  enter(sample);
  startDemo();
  run(FADE);
};
/** モデルの名前。日本語の画面では、機構の名前と同じ */
const nameOf = (sample: SampleId): string => sampleMovement(sample).name;
/** 動く時計のモデルの名前。一覧の順 */
const names = SAMPLE_IDS.filter((id) => id !== 'stopwatch-1').map(nameOf);
/** 1 つのモデルの場面。見え方と見方 */
const scenesOf = (name: string): readonly (readonly [string, string, string])[] => [
  [name, views.dial, stances.front],
  [name, views.skeleton, stances.front],
  [name, name === nameOf('quartz-1') ? textsFor('ja', 'quartz').watch.views.escapement : views.escapement, stances.front],
  [name, views.skeleton, stances.solid],
  [name, views.skeleton, stances.spread],
];
const finger = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', target: Element, more: object = {}): void =>
  void fireEvent[type](target, { pointerId: 1, isPrimary: true, button: 0, buttons: type === 'pointerUp' ? 0 : 1, clientX: 100, clientY: 100, ...more });
/** マウスで押す */
const tap = (target: Element): void => {
  finger('pointerDown', target);
  finger('pointerUp', target);
  fireEvent.click(target);
};
/** 図で、いちばん手前の svg */
const svg = (): Element => front().querySelector('svg')!;
const angleOf = (hand: 'hour' | 'minute' | 'second', sheet = front()): number => Number(/rotate\(([^)]*)\)/.exec(sheet.querySelector(`[data-hand="${hand}"]`)!.closest('g[transform*="rotate"]')!.getAttribute('transform')!)![1]);
/** 描画の時計で seconds 秒のときの、分針の向き（10 時 8 分から） */
const minuteAt = (seconds: number): number => (48 + seconds / 10) % 360;
/** 「動きを減らす」の設定。後から替えられる */
const calmly = (first: boolean): ((matches: boolean) => void) => {
  const { matchMedia } = window;
  const heard = new Set<() => void>();
  const calm = { matches: first, addEventListener: (_: string, listen: () => void) => heard.add(listen), removeEventListener: (_: string, listen: () => void) => heard.delete(listen) };
  vi.stubGlobal('matchMedia', (query: string) => (query.includes('reduced-motion') ? calm : matchMedia(query)));
  return (matches) => {
    calm.matches = matches;
    act(() => heard.forEach((listen) => listen()));
  };
};
const arrive = (): Promise<void> => act(async () => void (await new Promise((done) => setImmediate(done))));
/** 後から届く結果で、そうなるまで待つ */
async function until(done: () => boolean): Promise<void> {
  for (let count = 0; !done(); count += 1) {
    if (count > 5000) throw new Error('届きません');
    await arrive();
  }
}

describe('場面と順（DEM-01・DEM-02・DEM-05）', () => {
  it('25 の場面が決めた順に替わり、ひと回りして初めに戻る。モデルが替わった直後から、針はいまの時刻を指す', () => {
    begin();
    let clock = FADE;
    const seen: (readonly string[])[] = [];
    for (let i = 0; i < 26; i += 1) {
      seen.push(place());
      if (i % 5 === 0) for (const each of ['hour', 'minute'] as const) expect(Math.abs(angleOf(each) - (each === 'minute' ? minuteAt(clock) : 304 + clock / 120))).toBeLessThan(0.06);
      run(15);
      clock += 15;
    }
    expect(seen).toEqual([...names, names[0]!].flatMap(scenesOf).slice(0, 26));
    expect(isOn()).toBe(true);
  });

  it('午前 0 時をまたいで替わったモデルも、いまの時刻を指す', () => {
    const today = vi.mocked(Date.now).getMockImplementation()!;
    vi.mocked(Date.now).mockImplementation(() => today() + (13 * 60 + 51) * 60_000); // 23 時 59 分から
    begin();
    run(74 - FADE);
    expect([model(), Math.abs(angleOf('minute') - 360) < 4]).toEqual([names[0], true]);
    run(1);
    expect(model()).toBe(names[1]);
    // 0 時 0 分 15 秒
    expect([Math.abs((angleOf('minute') % 360) - 1.5) < 0.06, Math.abs((angleOf('hour') % 360) - 0.125) < 0.06]).toEqual([true, true]);
  });

  it.each(['sweep-second-1', 'quartz-1'] as const)('%s: どの場面も、モデルが替わった後の残像も、同じ時に自分で選んだときと、同じ図になる', (sample) => {
    begin(sample);
    const views5 = scenesOf(nameOf(sample));
    const seen: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      run(5);
      seen.push(drawing());
      run(i === 4 ? 9.5 : 10);
    }
    // 次のモデルに替わって 1 秒後の、薄れていく図。前の時計を聞き続ける
    expect(model()).not.toBe(nameOf(sample));
    seen.push(drawing(ghost()!));
    expect(new Set(seen).size).toBe(6);
    cleanup();
    // デモを始めたのは、描画の時計が 0 のとき
    resetClock();
    show();
    press(t.modes.enjoy);
    choose(sample);
    for (const [i, [, view, stance]] of views5.entries()) {
      press(view);
      if (view === views.skeleton) press(stance);
      run(i === 0 ? FADE + 5 : 5);
      expect([i, drawing() === seen[i]]).toEqual([i, true]);
      run(i === 4 ? 9.5 : 10);
    }
    expect(drawing() === seen[5]).toBe(true);
  });

  it.each(['small-second-1', 'quartz-1'] as const)('%s: 同じモデルの間は、履歴・位置・残量が、デモなしで同じだけ動かしたときと同じ', async (sample) => {
    const after = async (demo: boolean): Promise<string> => {
      resetClock();
      enter(sample);
      if (demo) startDemo();
      else {
        choose('low-beat-1');
        choose(sample);
      }
      run(70, 70);
      expect(model()).toBe(nameOf(sample));
      press(t.modes.learn);
      press('Pause');
      const address = await shared();
      cleanup();
      return address.replace(/&(view|stance|orbit|figure)=[^&]*/g, '').replace(/v=\d+/, ''); // 見え方だけは、デモで替わる
    };
    expect(await after(true)).toBe(await after(false));
  });
});

describe('重ねて替える（DEM-04）', () => {
  const opacity = (sheet: HTMLElement): number => Number(sheet.style.opacity);

  it.each([
    ['同じモデル', 15, 1],
    ['ちがうモデル', 75, 2],
  ] as const)('%s: 1.5 秒の間だけ 2 枚で、どちらも動き続ける。前の図は同じ要素のまま薄れて、終わると 1 枚になり、指定も残らない', (_, seconds, loops) => {
    begin();
    run(seconds - FADE - 0.05, 50);
    expect([sheets().length, bookings()]).toEqual([1, 1]);
    const [before, drawn] = [front(), svg()];
    const old = place();
    run(0.05, 50);
    expect(place()).not.toEqual(old);
    expect([sheets().length, ghost() === before, before.querySelector('svg') === drawn, before.getAttribute('aria-hidden'), front() === before]).toEqual([2, true, true, 'true', false]);
    expect([opacity(before), opacity(front()), front().style.mixBlendMode, before.style.mixBlendMode]).toEqual([1, 0, 'plus-lighter', '']);
    let last = 0;
    const moves = [new Set<string>(), new Set<string>()] as const;
    for (let i = 1; i < 30; i += 1) {
      frame(50);
      expect([i, bookings(), sheets().length]).toEqual([i, loops, 2]);
      moves[0].add(drawing(before));
      moves[1].add(drawing());
      const share = opacity(front());
      expect([i, share > last, Math.abs(share + opacity(before) - 1) < 1e-9]).toEqual([i, true, true]);
      last = share;
    }
    // 針は、1 ビートの中の一部でだけ動く。1.5 秒は、12 ビート
    for (const { size } of moves) expect(size).toBeGreaterThan(10);
    const after = front();
    frame(50);
    expect([sheets().length, front() === after, after.getAttribute('style') ?? '', after.getAttribute('aria-hidden'), bookings()]).toEqual([1, true, '', null, 1]);
  });

  it('前の時計の針も、いまの時刻を指したまま進む。2 つの輪が、同じ時計を 2 度進めない', () => {
    // 文字盤から文字盤へ。デモを、文字盤を見ているときに始める
    enter('quartz-1');
    press(views.dial);
    run(3);
    startDemo();
    for (let i = 1; i <= 5; i += 1) {
      frame(250);
      const at = minuteAt(3 + i / 4);
      expect([Math.abs(angleOf('minute', ghost()!) - at) < 0.11, Math.abs(angleOf('minute') - at) < 0.11]).toEqual([true, true]);
    }
  });

  it('立体と分解へ移っても、重なりの間の前の図は、元の向きのまま。向きを変えている途中に始めても、見えていた姿のまま薄れる', () => {
    enter();
    press(stances.spread);
    run(0.2, 50);
    const levels = (sheet: HTMLElement): readonly string[] => [sheet.querySelector('svg')!.getAttribute('viewBox')!, ...[...sheet.querySelectorAll('[data-layer="face"] > g')].map((each) => each.getAttribute('transform')!)];
    const [halfway, drawn] = [levels(front()), svg()];
    press(enjoy.demo);
    expect(levels(ghost()!)).toEqual(halfway);
    expect(ghost()!.querySelector('svg')).toBe(drawn);
    run(1, 50);
    expect(levels(ghost()!)).toEqual(halfway);
    // 開き切った姿とは違う
    cleanup();
    enter();
    press(stances.spread);
    run(3, 50);
    expect(levels(front())).not.toEqual(halfway);
  });

  it.each(['動きを減らす設定', '色を足して重ねられないブラウザー'])('%sでは、いつも 1 枚で、すぐに替わる', (why) => {
    const calm = why === '動きを減らす設定';
    blending.allowed = calm;
    calmly(calm);
    begin();
    run(15 - FADE);
    const seen: (readonly string[])[] = [];
    for (let i = 0; i < 6; i += 1) {
      seen.push(place());
      for (let j = 0; j < 30; j += 1) {
        expect([sheets().length, front().getAttribute('style') ?? '', bookings()]).toEqual([1, '', 1]);
        frame(500);
      }
    }
    expect(seen).toEqual([...scenesOf(names[0]!).slice(1), ...scenesOf(names[1]!).slice(0, 2)]);
  });

  it('追い付くのにかかった時間は、追い付き終わった描画のぶんまで、間隔に数えない', () => {
    begin();
    run(14 - FADE, 100);
    const now = place();
    const catching = (): boolean => document.body.textContent.includes(t.controls.catching);
    setCost(1);
    frame(4 * 3600 * 1000);
    expect(catching()).toBe(true);
    while (catching()) frame(900);
    setCost(0);
    expect(place()).toEqual(now);
    // 14 秒まで数えてある。終わりの描画で計算に使った時間（1 秒足らず）は、次の描画までの時間に入る
    run(0.2, 100);
    expect(place()).toEqual(now);
    run(1, 100);
    expect(place()).not.toEqual(now);
  });

  it('画面を隠している間は、間隔に数えない。隠れたまま描いたら、重ねずに替える', () => {
    begin();
    run(10 - FADE);
    const now = place();
    hide(true);
    hide(false);
    frame(600_000); // 1 回の描画で追い付く
    run(4.75);
    expect(place()).toEqual(now);
    hide(true);
    frame(0);
    run(0.25);
    expect([place(), sheets().length]).toEqual([scenesOf(names[0]!)[1], 1]);
  });

  it('重なりの途中で、動きを減らす設定にするか、画面を隠すと、その場で 1 枚になり、前の時計も止まる。デモは続く', () => {
    for (const how of ['calm', 'hide'] as const) {
      resetClock();
      const calm = calmly(false);
      begin();
      run(75 - FADE + 0.5, 50);
      expect([how, sheets().length, bookings()]).toEqual([how, 2, 2]);
      const now = place();
      if (how === 'calm') calm(true);
      else hide(true);
      expect([how, sheets().length, front().getAttribute('style') ?? '', bookings(), isOn()]).toEqual([how, 1, '', 1, true]);
      hide(false);
      run(5);
      expect([how, place(), sheets().length]).toEqual([how, now, 1]);
      run(11);
      expect([how, place()]).toEqual([how, scenesOf(names[1]!)[1]]);
      cleanup();
    }
  });
});

describe('間隔（DEM-03）', () => {
  const interval = (): HTMLSelectElement => document.querySelector(`select[aria-label="${enjoy.interval}"]`)!;
  const saved = (): string | null => localStorage.getItem('watch-lens-demo');

  it('初めは 30 秒ごと。選ぶと覚えて、開き直しても残る。デモが動いているかどうかは、覚えない', () => {
    show();
    press(t.modes.enjoy);
    expect([[...interval().options].map(({ textContent }) => textContent), interval().value, saved()]).toEqual([['15 秒ごと', '30 秒ごと', '60 秒ごと'], '30', null]);
    pickFrom(enjoy.interval, '60');
    expect([interval().value, saved(), isOn()]).toEqual(['60', '60', false]);
    startDemo();
    cleanup();
    show();
    press(t.modes.enjoy);
    expect([interval().value, isOn()]).toEqual(['60', false]);
    cleanup();
    localStorage.setItem('watch-lens-demo', '45');
    show();
    press(t.modes.enjoy);
    expect(interval().value).toBe('30');
  });

  it('デモの間に選んでも止まらず、いまの場面の初めから数え直す。重なりは、やり直さない', () => {
    begin();
    run(10);
    pickFrom(enjoy.interval, '30');
    expect(isOn()).toBe(true);
    run(29.5);
    expect(place()).toEqual(scenesOf(names[0]!)[0]);
    run(0.5);
    expect([place(), sheets().length]).toEqual([scenesOf(names[0]!)[1], 2]);
    run(1);
    const before = front().style.opacity;
    pickFrom(enjoy.interval, '15');
    expect(front().style.opacity).toBe(before);
    run(0.5);
    expect(sheets()).toHaveLength(1);
    run(14.25);
    expect(place()).toEqual(scenesOf(names[0]!)[1]);
    run(0.25);
    expect(place()).toEqual(scenesOf(names[0]!)[2]);
  });
});

describe('始める（DEM-07）', () => {
  const status = (): readonly string[] => [...document.querySelectorAll('[role="status"], [role="alert"]')].map(({ textContent }) => textContent).filter((text) => text !== '');
  /** 1 秒動かした後の、時計の状態。「学ぶ」へ移って読む */
  const state = async (): Promise<string> => {
    run(1);
    if (isOn()) press(enjoy.demo);
    press(t.modes.learn);
    press('Pause');
    return (await shared()).replace(/&(view|stance|orbit|figure|layers|value|pick)=[^&]*/g, '').replace(/v=\d+/, '');
  };
  const [first, last] = [names[0]!, names.at(-1)!];
  const starts: Readonly<Record<string, readonly [name: string, before: () => void | Promise<void>]>> = {
    '故障': [first, () => {
      show();
      press(t.modes.lab);
      slide('fault-magnet', 4);
      press('歯を 1 枚欠く');
      press(t.modes.enjoy);
      expect(buttonNames().some((name) => name.includes('歯'))).toBe(true);
    }],
    '止まった時計': [first, () => {
      // 42 時間のうち、残りが 75 秒の時計
      const state = { ...initialState(sampleMovement('small-second-1')), beat: 42 * 28_800 - 600 };
      show({}, arrivalOf({ ...fresh('both'), opening: { state, place: { stage: 0, part: 0 } } }));
      press(t.modes.enjoy);
      run(90, 1000);
      expect([status(), bookings()]).toEqual([[t.scene.stopped['mainspring-empty']], 0]);
    }],
    '実験': [last, () => {
      show();
      choose('quartz-1');
      press(t.modes.lab);
      slide('trial-battery', 5);
      press(t.modes.enjoy);
    }],
    '過去の位置': [first, () => {
      show();
      for (let i = 0; i < 3; i += 1) {
        press('Step');
        settle();
      }
      press(t.controls.stepBack);
      settle();
      press(t.modes.enjoy);
    }],
    '1/10 の速さ': [first, () => {
      enter();
      const speed = [...document.querySelectorAll('select')].find(({ options }) => [...options].some(({ value }) => value === '0.1'))!;
      fireEvent.change(speed, { target: { value: '0.1' } });
      run(3);
    }],
    '計っているストップウォッチ': [first, () => {
      enter('stopwatch-1');
      press('スタート');
      run(2);
    }],
    'ほかのモデル': [names[2]!, () => enter('low-beat-1')],
    '共有された機構': [first, async () => {
      await showShared({ hash: `#${machines[0]!.text}` });
      expect(model()).toContain(machines[0]!.name);
      press(t.modes.enjoy);
    }],
  };
  it.each(Object.entries(starts))('%sから始めても、初めの状態の時計が、いまの時刻から、実際の速さで動く。`#` の後ろは消える', async (_, [name, before]) => {
    await before();
    const from = Date.now();
    startDemo();
    expect([model(), status(), location.hash, isOn(), place()]).toEqual([name, [], '', true, scenesOf(name)[0]]);
    expect(buttonNames().filter((each) => each.includes(t.lab.notice('')) || each.includes('入って'))).toEqual([]);
    const made = await state();
    // 同じ時に、選び直しただけの時計と比べる
    cleanup();
    resetClock();
    show();
    frame(from - Date.now());
    press(t.modes.enjoy);
    const id = SAMPLE_IDS.find((each) => nameOf(each) === name)!;
    choose(id === 'eight-day-1' ? 'low-beat-1' : 'eight-day-1');
    choose(id);
    frame(0);
    expect(await state()).toBe(made);
  });

  it('自分の機構からも始められ、一覧には残る', async () => {
    show();
    press(t.modes.build);
    press('この機構を動かす');
    await until(() => !button(t.share.copy).disabled);
    expect(header().value).toBe('own');
    press(t.modes.enjoy);
    startDemo();
    expect([place(), [...header().options].some(({ value }) => value === 'own')]).toEqual([scenesOf(first)[0], true]);
  });

  it('同じボタンを続けて押すと、始まって止まる。「図の向き」のつまみは閉じて、立体の場面でも開かない', () => {
    enter();
    press(stances.solid);
    run(1);
    press(t.watch.orbit.open);
    const [demo, orbit] = [button(enjoy.demo), button(t.watch.orbit.open)];
    const panel = (): Element | null => document.querySelector(`[role="group"][aria-label="${t.watch.orbit.open}"]`);
    expect([panel() !== null, orbit.getAttribute('aria-expanded')]).toEqual([true, 'true']);
    tap(demo);
    expect([isOn(), panel(), button(enjoy.demo) === demo]).toEqual([true, null, true]);
    frame(0);
    run(FADE + 50);
    expect([place(), panel(), orbit.getAttribute('aria-expanded'), orbit.getAttribute('aria-disabled')]).toEqual([scenesOf(first)[3], null, 'false', null]);
    const now = place();
    tap(demo);
    expect([isOn(), place(), sheets().length, bookings()]).toEqual([false, now, 1, 1]);
    run(100, 1000);
    expect(place()).toEqual(now);
    // 開き方は、覚えていない
    expect(panel()).toBeNull();
  });

  it('時計が追い付いている間は、始められないが、フォーカスは受ける。始まっているデモは止められる', () => {
    resetClock(1);
    enter();
    frame(4 * 3600 * 1000);
    const demo = button(enjoy.demo);
    expect([document.body.textContent.includes(t.controls.catching), demo.disabled, demo.getAttribute('aria-disabled')]).toEqual([true, false, 'true']);
    tap(demo);
    expect(isOn()).toBe(false);
    for (let i = 0; demo.getAttribute('aria-disabled') !== null; i += 1) {
      if (i > 5000) throw new Error('追い付きません');
      frame();
    }
    tap(demo);
    frame(0);
    run(FADE + 1);
    const now = place();
    frame(4 * 3600 * 1000);
    frame();
    expect([document.body.textContent.includes(t.controls.catching), isOn(), demo.getAttribute('aria-disabled'), place()]).toEqual([true, true, null, now]);
    tap(demo);
    expect([isOn(), place(), sheets().length]).toEqual([false, now, 1]);
  });
});

describe('止める（DEM-08）', () => {
  /** 場面の途中と、同じモデルの重なりの途中と、モデルが替わる重なりの途中 */
  const moments = { 場面の途中: 0, 重なりの途中: 15 - FADE + 0.5, モデルが替わる途中: 75 - FADE + 0.5 } as const;
  const inGroup = (name: string, label: string): HTMLButtonElement => button(label, document.querySelector(`[role="group"][aria-label="${name}"]`)!);
  const control = (name: string): HTMLSelectElement => document.querySelector(`select[aria-label="${name}"]`)!;
  const speed = (): HTMLSelectElement => [...document.querySelectorAll('select')].find(({ options }) => [...options].some(({ value }) => value === '0.02'))!;
  /** 場所 [モデル, 見え方, 見方] が、操作でどう変わるか */
  type Place = readonly string[];
  const stops: Readonly<Record<string, readonly [act: () => void, after?: (now: Place) => Place, check?: () => boolean]>> = {
    図を押し始めただけ: [() => finger('pointerDown', svg())],
    図を引く: [() => {
      finger('pointerDown', svg());
      finger('pointerMove', svg(), { clientX: 160 });
      finger('pointerUp', svg(), { clientX: 160 });
    }],
    選ぶ欄を開いただけ: [() => finger('pointerDown', control(t.watch.view))],
    押せないボタン: [() => finger('pointerDown', button('Run'))],
    欄の余白: [() => finger('pointerDown', document.querySelector(`section[aria-label="${t.controls.title}"]`)!)],
    '見え方のボタン（キーボード）': [() => fireEvent.click(inGroup(t.watch.view, views.train)), ([name]) => [name!, views.train, '']],
    '見え方のボタン（マウス）': [() => tap(inGroup(t.watch.view, views.dial)), ([name]) => [name!, views.dial, stances.front]],
    見え方の選ぶ欄: [() => pickFrom(t.watch.view, 'dial'), ([name]) => [name!, views.dial, stances.front]],
    速さの選ぶ欄: [() => fireEvent.change(speed(), { target: { value: '0.02' } }), (now) => now, () => speed().value === '0.02'],
    Pause: [() => tap(button('Pause')), (now) => now, () => button('Pause').disabled],
    '1 巻き巻く': [() => tap(button(t.controls.wind))],
    言語: [() => fireEvent.click(button('EN')), (now) => now, () => document.documentElement.lang === 'en'],
    案内を開く: [() => tap(button(HELP_TEXTS.ja.open)), (now) => now, () => dialogOrNull() !== null],
    モデルを選ぶ: [() => choose('low-beat-1'), ([, view, stance]) => [names[2]!, view!, stance!]],
  };
  const cases = Object.entries(stops).flatMap(([name, stop]) => Object.entries(moments).map(([when, seconds]) => [name, when, seconds, stop] as const));

  it.each(cases)('%s（%s）: 自動の切り替えが止まり、時計は動き続け、操作がそのまま効く', (name, _, seconds, [operate, after = (now) => now, check = () => true]) => {
    begin();
    run(seconds);
    const now = place();
    expect([isOn(), sheets().length]).toEqual([true, seconds === 0 ? 1 : 2]);
    operate();
    const settled = (): void => {
      if (name === '言語') return expect(button(TEXTS.en.enjoy.demo).getAttribute('aria-pressed')).toBe('false');
      const [, view, stance] = after(now);
      expect([isOn(), model(), chosen(t.watch.view), stance === '' ? '' : chosen(t.watch.stance)]).toEqual([false, after(now)[0], view, stance]);
    };
    const one = (): readonly unknown[] => {
      const main = document.querySelector('main')!.firstElementChild!;
      return [main.children.length, main.firstElementChild!.getAttribute('style') ?? '', main.firstElementChild!.hasAttribute('inert')];
    };
    settled();
    expect([one(), check()]).toEqual([[1, '', false], true]);
    if (name === 'Pause') return;
    run(200, 2000);
    settled();
    expect([one(), bookings()]).toEqual([[1, '', false], 1]);
  });

  it('ほかの表示へ移っても止まり、戻っても始まらない', () => {
    for (const mode of [t.modes.learn, t.modes.lab, t.modes.build]) {
      begin();
      run(15);
      press(mode);
      press(t.modes.enjoy);
      expect([mode, isOn(), sheets().length]).toEqual([mode, false, 1]);
      const now = place();
      run(40, 1000);
      expect([mode, place()]).toEqual([mode, now]);
      cleanup();
    }
  });

  /** 全画面のボタン。名前は、いまの大きさで替わる */
  const fullButton = (): HTMLButtonElement => button(fullscreen.element === null ? enjoy.fullscreen : enjoy.leaveFullscreen);
  const goes: Readonly<Record<string, () => void>> = {
    右ボタン: () => finger('pointerDown', svg(), { button: 2, buttons: 2 }),
    '2 本目の指': () => finger('pointerDown', svg(), { pointerId: 2, isPrimary: false }),
    マウスの移動: () => finger('pointerMove', svg(), { buttons: 0 }),
    ホイール: () => void fireEvent.wheel(svg(), { deltaY: 100 }),
    'Tab キー': () => void fireEvent.keyDown(document.body, { key: 'Tab' }),
    窓の大きさ: () => act(() => void dispatchEvent(new Event('resize'))),
    音の入り切り: () => tap(button(enjoy.sound)),
    音の種類: () => {
      finger('pointerDown', control(enjoy.voice));
      pickFrom(enjoy.voice, VOICES[2]!);
    },
    全画面: () => tap(fullButton()),
    'Esc で全画面を出る': () => {
      if (fullscreen.element === null) press(enjoy.fullscreen);
      act(() => {
        fullscreen.element = null;
        document.dispatchEvent(new Event('fullscreenchange'));
      });
    },
    '間隔の欄を開いて、選ばずに閉じる': () => finger('pointerDown', control(enjoy.interval)),
  };
  it.each(Object.entries(goes))('%sでは止まらず、時間どおりに次へ替わる', (_, operate) => {
    vi.stubGlobal('AudioContext', function Context() {
      return silent(0, 4000).open();
    });
    begin();
    run(5);
    operate();
    expect(isOn()).toBe(true);
    run(8.25);
    expect(place()).toEqual(scenesOf(names[0]!)[0]);
    run(0.25);
    expect([place(), sheets().length]).toEqual([scenesOf(names[0]!)[1], 2]);
    operate();
    expect([isOn(), sheets().length]).toEqual([true, 2]);
  });

  it('音・全画面・間隔の欄は、押している間に場面やモデルが替わっても、同じ要素で終えられる', () => {
    begin();
    const kept = [button(enjoy.sound), control(enjoy.voice), button(enjoy.fullscreen), button(enjoy.demo), control(enjoy.interval)];
    run(160, 500);
    expect(model()).not.toBe(names[0]);
    expect([button(enjoy.sound), control(enjoy.voice), button(enjoy.fullscreen), button(enjoy.demo), control(enjoy.interval)].map((each, i) => each === kept[i])).toEqual([true, true, true, true, true]);
  });

  it('選べない「立体」や「図の向き」を押しても、止まるだけで、図の向きは変わらない', () => {
    for (const push of [() => press(stances.spread), () => pickFrom(t.watch.stance, 'solid'), () => press(t.watch.orbit.open)]) {
      begin();
      push();
      expect([isOn(), place()]).toEqual([false, scenesOf(names[0]!)[0]]);
      press(views.skeleton);
      expect(place()).toEqual(scenesOf(names[0]!)[1]);
      cleanup();
    }
  });

  it('アドレスの `#` が変わると、読む前に止まる。機構を展開している間にモデルの替わり目が来ても、開こうとした機構が開く', async () => {
    begin();
    run(74 - FADE);
    visit(`#${machines[2]!.text}`);
    expect([isOn(), place()]).toEqual([false, scenesOf(names[0]!)[4]]);
    run(5);
    expect(place()).toEqual(scenesOf(names[0]!)[4]);
    await until(() => header().value === 'shared');
    expect([model().includes(machines[2]!.name), location.hash]).toEqual([true, `#${machines[2]!.text}`]);
    // 機構の無い URL は、すぐに開く
    cleanup();
    begin();
    visit('');
    expect(document.querySelector('main[aria-label="時計を眺める"]')).toBeNull();
    run(100, 1000);
    expect(model()).toBe(names[0]);
  });
});

describe('キーボードと読み上げ（DEM-11）', () => {
  const targets: Readonly<Record<string, () => HTMLElement>> = {
    デモ: () => button(enjoy.demo),
    間隔: () => document.querySelector<HTMLElement>(`select[aria-label="${enjoy.interval}"]`)!,
    '「分解」': () => button(stances.spread),
    見方の選ぶ欄: () => document.querySelector<HTMLElement>(`select[aria-label="${t.watch.stance}"]`)!,
    図の向き: () => button(t.watch.orbit.open),
    '1 巻き巻く': () => button(t.controls.wind),
  };
  it.each(Object.entries(targets))('%sにあるフォーカスは、ひと回りの間も、止めた後も、同じ要素に残る', (_, find) => {
    begin();
    const target = find();
    act(() => target.focus());
    for (let i = 0; i < 25; i += 1) {
      expect([i, document.activeElement === target, find() === target, (target as HTMLButtonElement).disabled]).toEqual([i, true, true, false]);
      run(15, 750);
    }
    press(enjoy.demo);
    expect([isOn(), document.activeElement === target]).toEqual([false, true]);
  });

  it('クオーツの「1 巻き巻く」は、フォーカスがある間だけ、選べない見た目で残り、押しても巻かない。離れると、同じ幅の空きになる', () => {
    begin('eight-day-1');
    const wind = button(t.controls.wind);
    expect(wind.getAttribute('aria-disabled')).toBeNull();
    act(() => wind.focus());
    run(75);
    expect([model(), document.activeElement === wind, wind.getAttribute('aria-disabled')]).toEqual([nameOf('quartz-1'), true, 'true']);
    press(t.controls.wind);
    expect([isOn(), document.querySelector('main')!.parentElement!.querySelector('[role="status"]')!.textContent]).toEqual([false, '']);
    act(() => button(enjoy.demo).focus());
    expect([wind.isConnected, buttonNames().includes(t.controls.wind)]).toEqual([false, false]);
    expect([...document.querySelectorAll('[inert].invisible button')].map(({ textContent }) => textContent)).toContain(t.controls.wind);
    choose('small-second-1');
    expect(button(t.controls.wind).disabled).toBe(false);
  });

  it.each(['ja', 'en'] as const)('自動の切り替えだけでは、知らせの欄に文が出ない。残像と写しは、読み上げにも操作にも出ず、ID も名前も重ならない（%s）', (language: Language) => {
    localStorage.setItem('watch-lens-demo', '15');
    show({ language });
    press(TEXTS[language].modes.enjoy);
    press(TEXTS[language].enjoy.demo);
    frame(0);
    for (let i = 0; i < 5 * 25; i += 1) {
      run(3, 750);
      expect([i, [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')].map(({ textContent }) => textContent)]).toEqual([i, ['']]);
      const copies = [...document.querySelectorAll('.invisible')];
      expect([i, copies.length]).toEqual([i, copies.some((copy) => copy.textContent === TEXTS[language].controls.wind) ? 3 : 2]); // 見え方・速さと、クオーツの「1 巻き巻く」
      for (const hidden of [...copies, ...sheets().slice(0, -1)]) expect([i, hidden.hasAttribute('inert'), hidden.getAttribute('aria-hidden')]).toEqual([i, true, 'true']);
      for (const copy of copies) expect([i, copy.querySelectorAll('[id], [name], [aria-label], [title]').length]).toEqual([i, 0]);
      const ids = [...document.querySelectorAll('[id]')].map(({ id }) => id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});

describe('音（DEM-06）', () => {
  type Sound = ReturnType<typeof silent>;
  /** 音を入れておく。戻り値に、作った部品と予約が残る */
  const listen = (): Sound => {
    const box = silent(0.05, 4000);
    vi.stubGlobal('AudioContext', function Context() {
      return box.open();
    });
    localStorage.setItem('watch-lens-sound', 'on');
    return box;
  };
  /** 音の時計も一緒に進める。描画の間は 0.1 秒 */
  const play = ({ log }: Sound, seconds: number): void => {
    for (let i = 0; i < Math.round(seconds * 10); i += 1) {
      log.now += 0.1;
      frame(100);
    }
  };

  it.each(['small-second-1', 'quartz-1'] as const)('%s: 5 つの場面の間、鳴る音は、デモなしのときと同じ。取り消しも、聞き直しも、作り直しも無い', (sample) => {
    const sounds = (demo: boolean): readonly string[] => {
      resetClock();
      const box = listen();
      enter(sample);
      if (demo) startDemo();
      else {
        choose('low-beat-1');
        choose(sample);
        frame(0);
      }
      play(box, 1);
      const { log } = box;
      const [booked, volumes, made, closed] = [log.booked.length, log.volumes.length, log.made, log.closed];
      play(box, 73);
      const more = log.booked.slice(booked);
      expect([log.made - made, log.closed - closed, log.volumes.length - volumes, more.some(({ stopped }) => stopped), more.every(({ volume }) => volume.steps.length === 0)]).toEqual([0, 0, 0, false, true]);
      cleanup();
      expect(log.closed).toBe(log.made);
      return more.map(({ at, voice }) => `${at.toFixed(6)} ${voice}`);
    };
    const kept = sounds(false);
    expect(kept.length).toBeGreaterThan(70);
    expect(sounds(true)).toEqual(kept);
  });

  it('モデルが替わると、前の時計の音は、次の時計の最初の音までに消える。間は 2 つの 1 ビートの和まで。音の設定は変わらない', () => {
    const box = listen();
    enter();
    startDemo();
    const { log } = box;
    const { made, closed } = log;
    play(box, 75 * 5 + 10);
    const beats = SAMPLE_IDS.filter((id) => id !== 'stopwatch-1').map((id) => {
      const movement = sampleMovement(id);
      return movement.kind === 'quartz' ? 1 : 3600 / movement.beatsPerHour;
    });
    const clocks = log.volumes.filter((volume) => log.booked.some((entry) => entry.volume === volume)).slice(-6);
    expect(clocks).toHaveLength(6);
    for (const [i, next] of clocks.slice(1).entries()) {
      const before = clocks[i]!;
      const opens = Math.min(...log.booked.filter(({ volume, stopped }) => volume === next && !stopped).map(({ at }) => at));
      const last = Math.max(...log.booked.filter(({ volume, stopped, at }) => volume === before && !stopped && at < opens).map(({ at }) => at));
      expect([i, levelAt(before, opens), before.connected, next.connected]).toEqual([i, 0, false, i === 4]);
      expect(opens - last).toBeGreaterThan(0);
      expect(opens - last).toBeLessThanOrEqual(beats[i]! + beats[(i + 1) % 5]! + 1e-9);
    }
    expect([log.made - made, log.closed - closed, button(enjoy.sound).getAttribute('aria-pressed'), localStorage.getItem('watch-lens-sound')]).toEqual([0, 0, 'true', 'on']);
  });
});

describe('長く続けたとき（DEM-11）', () => {
  it('3 周しても、同じ場面の要素・聞き手・描画の予約の数は増えない', () => {
    // 文書・窓・「動きを減らす」設定に付けた聞き手の数
    let listeners = 0;
    for (const target of [document, window] as readonly EventTarget[]) {
      const [add, remove] = [target.addEventListener.bind(target), target.removeEventListener.bind(target)];
      vi.spyOn(target, 'addEventListener').mockImplementation((type, listener, options) => {
        listeners += 1;
        add(type, listener, options);
      });
      vi.spyOn(target, 'removeEventListener').mockImplementation((type, listener, options) => {
        listeners -= 1;
        remove(type, listener, options);
      });
    }
    const calm = { matches: false, addEventListener: () => void (listeners += 1), removeEventListener: () => void (listeners -= 1) };
    const { matchMedia } = window;
    vi.stubGlobal('matchMedia', (query: string) => (query.includes('reduced-motion') ? calm : matchMedia(query)));
    begin();
    const rounds: string[][] = [];
    for (let round = 0; round < 3; round += 1) {
      const seen: string[] = [];
      for (let i = 0; i < 25; i += 1) {
        run(12, 1000);
        seen.push([...place(), document.querySelectorAll('*').length, listeners, bookings(), sheets().length].join(' '));
        run(3, 1000);
      }
      rounds.push(seen);
    }
    expect(new Set(rounds[0]).size).toBe(25);
    expect([rounds[1], rounds[2]]).toEqual([rounds[0], rounds[0]]);
  });
});
