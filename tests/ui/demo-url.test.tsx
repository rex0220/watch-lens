/// <reference types="vite/client" />
import { act, cleanup, fireEvent } from '@testing-library/react';
import type * as Client from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { TEXTS } from '../../src/text';
import { DEMO_IDS } from '../../src/ui/model/demo';
import { FIRST_SAMPLE } from '../../src/ui/model/shared-look';
import machines from '../data/own-urls.json';
import { silent } from '../silent-sound';
import { angleOf, arrive, chosen, drawing, enjoy, enter, FADE, finger, front, ghost, isOn, minuteAt, model, names, place, run, scenesOf, stances, startDemo, svg, t, until, views } from './demo-page';
import { background, button, choose, openPage, pickFrom, press, settle, shared, show, visit } from './page';
import { copied, frame, hide, resetClock } from './setup';

// `?demo` で開いたページと、コピーする URL（DEM-10、docs/architecture.md 5.23）。書き方の読み取りは tests/demo.test.ts。

const interval = (): string => chosen(enjoy.interval);
const notes = (): readonly string[] => [...document.querySelectorAll('main [role="status"] p')].map(({ textContent }) => textContent);
/** 「眺める」ではない画面（初めは「学ぶ」）にいるか */
const isLearning = (): boolean => document.querySelector(`main[aria-label="${enjoy.label}"]`) === null;
/** 「学ぶ」へ移って、いまの状態の URL を写す。`#` から後ろを返す */
const copy = async (): Promise<string> => {
  if (!isLearning()) press(t.modes.learn);
  return shared();
};
/** 図の全部。自動で付く ID は、出た順に付け直してある */
const figures = (): readonly string[] => [...background().matchAll(/<svg.*?<\/svg>/g)].map(([each]) => each);
const [own] = machines;
const OWN = `#${own!.text}`;

describe('`?demo` で開く（DEM-10）', () => {
  it('初めから「眺める」の文字盤で、デモが動いている。残像は無く、針はいまの時刻を指す', () => {
    expect(FIRST_SAMPLE).toBe(DEMO_IDS[0]);
    openPage('/?demo');
    expect([isLearning(), isOn(), place(), ghost(), notes()]).toEqual([false, true, [names[0], views.dial, stances.front], null, []]);
    expect(front().style.opacity).toBe('');
    for (const each of ['hour', 'minute'] as const) expect(Math.abs(angleOf(each) - (each === 'minute' ? minuteAt(0) : 304))).toBeLessThan(0.06);
  });

  it('ボタンで始めたデモと、同じ時に同じ図になり、同じ時に替わる', () => {
    const watch = (): readonly string[] => {
      const seen: string[] = [];
      for (let i = 0; i < 7; i += 1) {
        run(i === 0 ? 5 : 15);
        seen.push(`${place().join()} ${drawing()}`);
      }
      return seen;
    };
    enter();
    startDemo();
    const kept = watch();
    cleanup();
    resetClock();
    openPage('/?demo=15');
    frame(0);
    const seen = watch();
    expect(seen.map((each, i) => each === kept[i])).toEqual(kept.map(() => true));
    expect(new Set(seen).size).toBe(7);
  });

  it('画面を隠した後の追い付き方も、止めてからストップウォッチを選んだときの計り方も、ボタンで始めたときと同じ', () => {
    const after = (): readonly unknown[] => {
      run(5);
      hide(true);
      frame(600_000);
      hide(false);
      for (let i = 0; i < 40; i += 1) frame(16);
      const caught = Math.abs(angleOf('minute') - minuteAt(605.64));
      choose('stopwatch-1');
      press(t.button.actions.start);
      run(5);
      return [caught < 0.2, isOn(), drawing()];
    };
    enter();
    startDemo();
    const kept = after();
    expect(kept.slice(0, 2)).toEqual([true, false]);
    cleanup();
    resetClock();
    openPage('/?demo=15');
    frame(0);
    expect(after()).toEqual(kept);
  });

  it.each([
    ['?demo', null, 30],
    ['?demo', '60', 60],
    ['?demo=', '15', 15],
    ['?demo=15', '60', 15],
    ['?demo=30', '60', 30],
    ['?demo=60', null, 60],
    ['?x=1&demo=15&y', null, 15],
    ['?demo=45', '60', 30],
    ['?demo&demo', '15', 30],
  ])('%s（覚えている間隔は %s）: %i 秒おきに替わる。URL の間隔は覚えない', (search, saved, seconds) => {
    if (saved !== null) localStorage.setItem('watch-lens-demo', saved);
    openPage(`/${search}`);
    frame(0);
    expect(interval()).toBe(enjoy.intervals[seconds as 15 | 30 | 60]);
    run(seconds - 0.25);
    expect(place()[1]).toBe(views.dial);
    run(0.25);
    expect([place()[1], localStorage.getItem('watch-lens-demo')]).toEqual([views.skeleton, saved]);
    // 選べば、覚える
    pickFrom(enjoy.interval, '60');
    expect([isOn(), localStorage.getItem('watch-lens-demo')]).toEqual([true, '60']);
  });

  it.each(['ja', 'en'] as const)('間隔の書き方が違えば、デモが止まるまで知らせる（%s）', (language) => {
    const words = TEXTS[language].enjoy;
    openPage('/?demo=20', language);
    frame(0);
    for (let i = 0; i < 6; i += 1) {
      expect([i, notes()]).toEqual([i, [words.wrongInterval]]);
      run(30, 750);
    }
    pickFrom(words.interval, '15');
    expect(notes()).toEqual([words.wrongInterval]);
    press(words.demo);
    expect(notes()).toEqual([]);
    press(words.demo);
    expect(notes()).toEqual([]);
  });

  it.each(['/', '/?demos', '/?Demo=15', '/?x=demo'])('%s では、始まらない', (address) => {
    openPage(address);
    expect([isLearning(), model()]).toEqual([true, names[0]]);
  });

  it('`#` の後ろに何かあれば、共有 URL として開き、始めない。読めない URL でも。`#` だけなら始める', async () => {
    show();
    choose('low-beat-1');
    press('Step');
    settle();
    const url = await shared();
    cleanup();
    openPage(`/?demo=15${url}`);
    expect([isLearning(), model(), await shared()]).toEqual([true, names[2], url]);
    press(t.modes.enjoy);
    run(20);
    expect([isOn(), place()]).toEqual([false, [names[2], views.skeleton, stances.front]]);
    cleanup();
    openPage('/?demo#x');
    expect([isLearning(), document.body.textContent.includes(t.share.problems.unreadable)]).toEqual([true, true]);
    cleanup();
    openPage('/?demo#');
    expect([isLearning(), isOn()]).toEqual([false, true]);
  });

  it('機構の入った URL の展開を待つ間に `#` が消えても、デモは始めない', async () => {
    openPage(`/?demo${OWN}`);
    expect(document.querySelector('main')).toBeNull();
    history.replaceState(null, '', '/?demo');
    await until(() => document.querySelector('main') !== null);
    expect([isLearning(), model()]).toEqual([true, names[0]]);
  });

  it('開いた後に `#` の後ろが変わっても、`?demo` は見ない。共有 URL から戻っても、始まらない', async () => {
    show();
    const a = await shared();
    choose('low-beat-1');
    const b = await shared();
    cleanup();
    openPage(`/?demo=15${a}`);
    for (const hash of ['', a, b, a, '', a]) {
      visit(`?demo=15${hash}`);
      expect([hash, isLearning(), model()]).toEqual([hash, true, names[hash === b ? 2 : 0]]);
    }
    cleanup();
    // デモの間に、共有 URL へ移って戻る
    openPage('/?demo=15');
    frame(0);
    run(20);
    visit(`?demo=15${b}`);
    expect([isLearning(), model()]).toEqual([true, names[2]]);
    visit('?demo=15');
    expect([isLearning(), model()]).toEqual([true, names[0]]);
    press(t.modes.enjoy);
    expect(isOn()).toBe(false);
  });

  it('機構の入った URL を展開して始めた後に、もう一度は読まない。開いてすぐの操作が、戻されない', async () => {
    openPage(`/${OWN}`);
    await until(() => document.querySelector('main') !== null);
    press(t.modes.enjoy);
    const name = model();
    for (let i = 0; i < 200; i += 1) await arrive();
    expect([isLearning(), model()]).toEqual([false, name]);
  });

  it('画面が聞き始める前に `#` の後ろが変わっても、いまのアドレスの状態になる。始まりかけたデモは止まる', async () => {
    show();
    const a = await shared();
    choose('low-beat-1');
    const b = await shared();
    cleanup();
    for (const [first, then, at] of [['', b, 2], [a, b, 2], [b, '', 0], [OWN, b, 2]] as const) {
      openPage(`/?demo${first}`, 'ja', () => visit(`?demo${then}`));
      await until(() => document.querySelector('main') !== null);
      await arrive();
      expect([first, then, isLearning(), model(), location.hash]).toEqual([first, then, true, names[at], then]);
      frame(0);
      run(40, 1000);
      // 聞き直しは 1 度だけ。その後の移動も、いつもどおり聞く
      expect([first, then, isLearning(), model()]).toEqual([first, then, true, names[at]]);
      visit(`?demo${a}`);
      expect([first, then, model()]).toEqual([first, then, names[0]]);
      cleanup();
    }
    // 機構の入った URL へ移ったときは、展開し終えたら開く
    openPage('/?demo', 'ja', () => visit(`?demo${OWN}`));
    expect(isOn()).toBe(false);
    await until(() => isLearning());
    expect(names).not.toContain(model());
  });

  it('読んだ後に、同じ移動の知らせが遅れて届いても、もう一度は読まない。その間の操作が、戻されない', async () => {
    show();
    choose('low-beat-1');
    const hash = await shared();
    cleanup();
    openPage('/?demo', 'ja', () => history.replaceState(null, '', `/?demo${hash}`));
    expect([isLearning(), model()]).toEqual([true, names[2]]);
    press(t.modes.enjoy);
    visit(`?demo${hash}`);
    expect([isLearning(), model()]).toEqual([false, names[2]]);
    // ほかのモデルを選んで、アドレスから消えた後も同じ。それから同じ URL へ移れば、また読む
    choose('small-second-1');
    visit('?demo');
    expect([isLearning(), model()]).toEqual([false, names[0]]);
    visit(`?demo${hash}`);
    expect([isLearning(), model()]).toEqual([true, names[2]]);
  });

  it('止めても、モデルを選んでも、アドレスの `?demo` は残る。前に開いた `#` の後ろだけを消す', async () => {
    openPage('/?a=1&demo=15');
    frame(0);
    press(enjoy.demo);
    expect(isOn()).toBe(false);
    choose('low-beat-1');
    expect([location.search, location.hash]).toEqual(['?a=1&demo=15', '']);
    const url = await copy();
    cleanup();
    openPage(`/?a=1&demo=15${url}`);
    choose('small-second-1');
    expect([location.search, location.hash]).toEqual(['?a=1&demo=15', '']);
  });

  // `?` を付けると、main.tsx だけを、もう一度読み込める
  it.each([
    ['同じように始める', '../../src/ui/main', ''],
    ['画面が聞き始める前に `#` の後ろが変わったら、読み直す', '../../src/ui/main?again', '#v=1&m=small-second-1&beat=8'],
  ])('main.tsx も、%s', async (_, entry, then) => {
    const roots: Root[] = [];
    vi.doMock('react-dom/client', async (actual) => {
      const client = await actual<typeof Client>();
      const createRoot: typeof Client.createRoot = (...given) => {
        const root = client.createRoot(...given);
        roots.push(root);
        if (then !== '') visit(`?demo=60${then}`);
        return root;
      };
      return { ...client, createRoot };
    });
    const box = document.body.appendChild(document.createElement('div'));
    box.id = 'root';
    localStorage.setItem('watch-lens-language', 'ja');
    history.replaceState(null, '', '/?demo=60');
    try {
      await act(async () => void (await import(/* @vite-ignore */ entry)));
      expect([roots.length, isLearning()]).toEqual([1, then !== '']);
      if (then === '') expect([isOn(), interval()]).toEqual([true, enjoy.intervals[60]]);
    } finally {
      act(() => roots.forEach((root) => root.unmount()));
      box.remove();
      vi.doUnmock('react-dom/client');
    }
  });
});

describe('コピーする URL（DEM-10）', () => {
  it('`demo` だけを除き、ほかの指定は変えない。開くと、デモなしで、同じ状態になる', async () => {
    openPage('/?a=%E3%81%82&demo=15&b=c+d&%64emo');
    frame(0);
    run(FADE + 20);
    press(t.modes.learn);
    press('Pause'); // 共有 URL は、止まったところから始まる
    settle();
    const url = await shared();
    const whole = copied.at(-1)!;
    expect(whole).toBe(`${location.origin}/?a=%E3%81%82&b=c+d${url}`);
    const seen = figures();
    expect(location.search).toBe('?a=%E3%81%82&demo=15&b=c+d&%64emo');
    cleanup();
    openPage(whole.slice(location.origin.length));
    expect(isLearning()).toBe(true);
    expect(await shared()).toBe(url);
    expect(seen.length).toBeGreaterThan(1);
    expect(figures().map((each, i) => each === seen[i])).toEqual(seen.map(() => true));
    expect(copied.at(-1)).toBe(whole);
  });

  it.each([['/?demo', '/'], ['/?demo=15&x=?', '/?x=?'], ['/?', '/?'], ['/', '/'], ['/?x&&y=%', '/?x&&y=%']])('%s で開いたページでは、%s に「#」を続ける', async (address, page) => {
    openPage(address);
    const url = await copy();
    expect(copied.at(-1)).toBe(`${location.origin}${page}${url}`);
  });

  it('自分の機構の URL からも、`demo` だけを除く', async () => {
    openPage(`/?demo&x=1${OWN}`);
    await until(() => document.querySelector('main') !== null);
    const url = await shared();
    expect([url.includes('m=own'), copied.at(-1)]).toEqual([true, `${location.origin}/?x=1${url}`]);
  });
});

describe('`?demo` の音（DEM-10）', () => {
  /** 音を入れておいた人として開く */
  const open = (address: string): ReturnType<typeof silent>['log'] => {
    const box = silent(0.05, 4000);
    vi.stubGlobal('AudioContext', function Context() {
      return box.open();
    });
    localStorage.setItem('watch-lens-sound', 'on');
    openPage(address);
    frame(0);
    return box.log;
  };
  const play = (log: ReturnType<typeof silent>['log'], seconds: number): void => {
    for (let i = 0; i < Math.round(seconds * 10); i += 1) {
      log.now += 0.1;
      frame(100);
    }
  };
  const presses: readonly (readonly [string, () => void])[] = [
    ['音のボタンでないところを押す', () => void fireEvent.click(document.body)],
    ['キーを押す', () => void fireEvent.keyDown(document.body, { key: 'Shift' })],
    ['間隔の欄を押す', () => void fireEvent.click(document.querySelector(`select[aria-label="${enjoy.interval}"]`)!)],
  ];

  it.each(presses)('前に音を入れていても、初めに%sまでは、音の部品も作らない。モデルが替わっても待ち、押すと鳴り始める', (_, push) => {
    const log = open('/?demo=15');
    expect(button(enjoy.sound).getAttribute('aria-pressed')).toBe('true');
    play(log, 80);
    expect([model(), log.made, log.booked.length]).toEqual([names[1], 0, 0]);
    push();
    play(log, 2);
    expect([log.made, log.booked.length > 5]).toEqual([1, true]);
    // その後は、モデルが替わっても鳴り続ける
    play(log, 75);
    const before = log.booked.length;
    play(log, 2);
    expect([model(), log.made, log.booked.length > before]).toEqual([names[2], 1, true]);
  });

  it('図に触れてデモが止まっても、離して click が届くまでは待つ', () => {
    const log = open('/?demo=15');
    play(log, 1);
    finger('pointerDown', svg());
    expect(isOn()).toBe(false);
    play(log, 3);
    expect(log.made).toBe(0);
    finger('pointerUp', svg());
    fireEvent.click(svg());
    play(log, 1);
    expect([log.made, log.booked.length > 0]).toEqual([1, true]);
  });

  it('音のボタンが初めの操作なら、切るだけで、鳴らさない。もう 1 度押すと鳴る', () => {
    const log = open('/?demo=15');
    play(log, 1);
    press(enjoy.sound);
    play(log, 1);
    expect([isOn(), button(enjoy.sound).getAttribute('aria-pressed'), log.booked.filter(({ stopped }) => !stopped).length]).toEqual([true, 'false', 0]);
    press(enjoy.sound);
    play(log, 1);
    expect([isOn(), log.booked.some(({ stopped }) => !stopped)]).toEqual([true, true]);
  });

  it('`?demo` でなければ、これまでどおり、「眺める」に入ったときに、鳴らそうとする', () => {
    const log = open('/');
    expect(log.made).toBe(0);
    press(t.modes.enjoy);
    play(log, 1);
    expect([log.made - log.closed, log.booked.length > 0]).toEqual([1, true]);
  });

  it('聞き手は、初めの操作の後に残らない', async () => {
    const heard = new Set<unknown>();
    const [add, remove] = [document.addEventListener.bind(document), document.removeEventListener.bind(document)];
    vi.spyOn(document, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      if (options === true && (type === 'click' || type === 'keydown')) heard.add(`${type} ${listener.toString().includes('quiet')}`);
      add(type, listener, options);
    });
    vi.spyOn(document, 'removeEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => {
      if (options === true) heard.delete(`${type} ${listener.toString().includes('quiet')}`);
      remove(type, listener, options);
    });
    openPage('/?demo');
    await arrive();
    expect([...heard].filter((each) => String(each).endsWith('true'))).toHaveLength(2);
    fireEvent.click(document.body);
    expect([...heard].filter((each) => String(each).endsWith('true'))).toHaveLength(0);
  });
});

it('場面の並びは、ボタンで始めたときと同じで、ひと回りする（DEM-02・DEM-10）', () => {
  openPage('/?demo=15');
  frame(0);
  const seen: (readonly string[])[] = [];
  for (let i = 0; i < 26; i += 1) {
    seen.push(place());
    run(15, 750);
  }
  expect(seen).toEqual([...names, names[0]!].flatMap(scenesOf).slice(0, 26));
});
