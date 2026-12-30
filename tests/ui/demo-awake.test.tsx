import { cleanup, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TEXTS } from '../../src/text';
import { silent } from '../silent-sound';
import { arrive, enjoy, enter, isOn, model, names, run, startDemo, svg, t, tap, views } from './demo-page';
import { button, choose, openPage, pickFrom, press, visit } from './page';
import { frame, held, hide, letGo, waking } from './setup';

// デモの間の、消灯の防止（DEM-09、docs/architecture.md 5.23）。札の受け渡しの細かい順は tests/wake-lock.test.ts。

// 音のボタンも押すので、音の出ない部品を置く
beforeEach(() => {
  const { open } = silent(0.05, 4000);
  vi.stubGlobal('AudioContext', function Context() {
    return open();
  });
});

const notes = (): readonly string[] => [...document.querySelectorAll('main [role="status"] p')].map(({ textContent }) => textContent);
const start = async (): Promise<void> => {
  enter();
  startDemo();
  await arrive();
};
/** 頼んだ回数、持っている数、知らせ */
const state = (): readonly unknown[] => [waking.asked, held(), notes()];

describe('消灯の防止（DEM-09）', () => {
  it('デモの間だけ持つ。始める前と、始めずに眺めている間は、頼まない', async () => {
    enter();
    run(20);
    fireEvent.click(document.body);
    await arrive();
    expect(state()).toEqual([0, 0, []]);
    startDemo();
    await arrive();
    expect(state()).toEqual([1, 1, []]);
    press(enjoy.demo);
    await arrive();
    expect(state()).toEqual([1, 0, []]);
    press(enjoy.demo);
    await arrive();
    expect(state()).toEqual([2, 1, []]);
  });

  const stops: readonly (readonly [string, () => void])[] = [
    ['デモのボタン', () => press(enjoy.demo)],
    ['図を押す', () => tap(svg())],
    ['見え方を選ぶ', () => press(views.escapement)],
    ['モデルを選ぶ', () => choose('low-beat-1')],
    ['「学ぶ」へ移る', () => press(t.modes.learn)],
    ['共有 URL へ移る', () => visit('#x')],
    ['ページを閉じる', cleanup],
  ];
  it.each(stops)('%s: 止まったら返す', async (_, stop) => {
    await start();
    expect(held()).toBe(1);
    stop();
    await arrive();
    expect([held(), notes()]).toEqual([0, []]);
  });
  it.each(stops)('%s: 頼んでいる途中に止まっても、届いたら返す', async (_, stop) => {
    enter();
    startDemo();
    expect(waking.asked).toBe(1);
    stop();
    await arrive();
    expect([held(), notes()]).toEqual([0, []]);
  });

  it('持っている間は、場面やモデルが替わっても、音・全画面・間隔を押しても、頼み直さない', async () => {
    await start();
    for (let i = 0; i < 26; i += 1) {
      run(15, 750);
      await arrive();
      expect([i, ...state()]).toEqual([i, 1, 1, []]);
    }
    press(enjoy.sound);
    press(enjoy.fullscreen);
    pickFrom(enjoy.interval, '60');
    await arrive();
    expect([isOn(), ...state()]).toEqual([true, 1, 1, []]);
  });

  it('画面を隠すと返し、戻るとまた頼む。知らせは出ない', async () => {
    await start();
    for (let i = 1; i < 4; i += 1) {
      hide(true);
      await arrive();
      expect([i, ...state()]).toEqual([i, i, 0, []]);
      hide(false);
      await arrive();
      expect([i, isOn(), ...state()]).toEqual([i, true, i + 1, 1, []]);
    }
  });

  it('頼んでいる途中に画面を隠しても、届いたら返し、知らせない。戻ると、また頼む', async () => {
    enter();
    startDemo();
    hide(true);
    await arrive();
    expect(state()).toEqual([1, 0, []]);
    hide(false);
    await arrive();
    expect(state()).toEqual([2, 1, []]);
  });

  it('断られたら知らせる。すぐには頼み直さず、場面が替わるたびに頼み、持てたら消す', async () => {
    waking.allowed = false;
    await start();
    expect(state()).toEqual([1, 0, [enjoy.dimming]]);
    run(14);
    await arrive();
    expect(state()).toEqual([1, 0, [enjoy.dimming]]);
    run(1);
    await arrive();
    expect(state()).toEqual([2, 0, [enjoy.dimming]]);
    // 次のモデルへ移っても
    for (let i = 0; i < 4; i += 1) {
      run(15);
      await arrive();
    }
    expect([model(), ...state()]).toEqual([names[1], 6, 0, [enjoy.dimming]]);
    waking.allowed = true;
    run(15);
    await arrive();
    expect(state()).toEqual([7, 1, []]);
  });

  it('断られた後に止めたら、知らせは消える。始め直すと、また頼む', async () => {
    waking.allowed = false;
    await start();
    press(enjoy.demo);
    expect(notes()).toEqual([]);
    waking.allowed = true;
    press(enjoy.demo);
    await arrive();
    expect([held(), notes()]).toEqual([1, []]);
  });

  it.each([
    ['音を押す', () => press(enjoy.sound)],
    ['全画面を押す', () => press(enjoy.fullscreen)],
    ['キーを押す', () => void fireEvent.keyDown(document.body, { key: 'Shift' })],
  ])('人が押した直後だけ許すブラウザー（Safari）でも、%sと持てて、デモは続く', async (_, push) => {
    waking.allowed = false;
    openPage('/?demo=15');
    frame(0);
    await arrive();
    expect([held(), notes()]).toEqual([0, [enjoy.dimming]]);
    waking.allowed = true;
    push();
    await arrive();
    expect([isOn(), held(), notes()]).toEqual([true, 1, []]);
  });

  it.each(['click', 'keyDown'] as const)('そのブラウザーで、開いたときの頼みの返事が届く前に押しても（%s）、持てて、知らせは出ない', async (kind) => {
    waking.allowed = false;
    openPage('/?demo=15');
    const { asked } = waking;
    // 断る返事は、まだ届いていない
    waking.allowed = true;
    if (kind === 'click') fireEvent.click(button(enjoy.sound));
    else fireEvent.keyDown(document.body, { key: 'Shift' });
    expect(waking.asked).toBe(asked + 1);
    await arrive();
    expect([isOn(), held(), notes()]).toEqual([true, 1, []]);
  });

  it('見えているのにブラウザーが手放したら知らせ、次の場面で持ち直す', async () => {
    await start();
    letGo();
    await arrive();
    expect(state()).toEqual([1, 0, [enjoy.dimming]]);
    run(15);
    await arrive();
    expect(state()).toEqual([2, 1, []]);
  });

  it('`wakeLock` の無いブラウザーでは、デモの間、知らせを出す', async () => {
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined });
    await start();
    run(40);
    expect([isOn(), notes()]).toEqual([true, [enjoy.dimming]]);
    press(enjoy.demo);
    expect(notes()).toEqual([]);
  });

  it.each(['ja', 'en'] as const)('間隔の知らせと、消灯の知らせは、縦に並ぶ（%s）', async (language) => {
    const words = TEXTS[language].enjoy;
    waking.allowed = false;
    openPage('/?demo=1', language);
    await arrive();
    expect(notes()).toEqual([words.wrongInterval, words.dimming]);
    expect(button(words.demo).getAttribute('aria-pressed')).toBe('true');
    press(words.demo);
    expect(notes()).toEqual([]);
  });

  it('`?demo` で開いても、持つのは 1 枚だけ（StrictMode で 2 回始まっても）', async () => {
    openPage('/?demo');
    await arrive();
    expect([held(), notes()]).toEqual([1, []]);
    cleanup();
    await arrive();
    expect(held()).toBe(0);
  });
});
