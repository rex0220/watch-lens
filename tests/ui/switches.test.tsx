import { cleanup, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TEXTS } from '../../src/text';
import { background, button, buttonNames, choose, press, settle, shared, show, slide } from './page';
import { frame, fullscreen, resetClock } from './setup';

// ボタンを実際に押すテスト（付録 B.24 の B-03 で見送ったもの）: 言語・表示・故障の切り替え。

const pressed = (name: string): string | null => button(name).getAttribute('aria-pressed');

describe('言語の切り替え（UI-04）', () => {
  it('「JA」「EN」。読み上げの名前は見える文字のまま、重ねると「日本語」「English」', async () => {
    show();
    const looks = ['JA', 'EN'].map((name) => button(name)).map((each) => [each.textContent, each.getAttribute('aria-label'), each.title, each.lang, each.getAttribute('aria-pressed')]);
    expect(looks).toEqual([
      ['JA', null, '日本語', 'ja', 'true'],
      ['EN', null, 'English', 'en', 'false'],
    ]);
    // 切り替えても、時計の状態は変わらない
    press('Step');
    settle();
    slide('within', 300);
    const before = await shared();
    press('EN');
    expect([pressed('JA'), pressed('EN'), document.documentElement.lang]).toEqual(['false', 'true', 'en']);
    expect(await shared('en')).toBe(before);
    press('JA');
    expect(await shared()).toBe(before);
  });

  const scenes: Readonly<Record<string, readonly [before: () => void, after: () => void, cost?: number]>> = {
    Run: [() => press('Run'), () => press('Pause')],
    まとめて進める途中: [() => press('1 時間'), settle, 1],
    計っているストップウォッチ: [
      () => {
        choose('stopwatch-1');
        press('スタート');
      },
      () => {
        press('ストップ');
        settle();
      },
    ],
  };
  it.each(Object.entries(scenes))('%s: 切り替えても動き続け、切り替えないときと、同じ画面と状態になる', async (_name, [before, after, cost]) => {
    const play = async (switching: boolean): Promise<readonly string[]> => {
      resetClock(cost);
      show();
      before();
      const start = background();
      for (let count = 0; count < 30; count += 1) {
        if (switching && (count === 5 || count === 20)) {
          press(count === 5 ? 'EN' : 'JA');
          expect([count, button('Pause').disabled]).toEqual([count, false]);
        }
        frame();
      }
      expect(button('Pause').disabled).toBe(false); // ここまで、ずっと動いていた
      const seen = [start, background()];
      after();
      seen.push(background(), await shared());
      cleanup();
      return seen;
    };
    const kept = await play(false);
    expect(new Set(kept).size).toBe(4); // 動いていて、止めると画面が変わる
    expect(await play(true)).toEqual(kept);
  });
});

describe('表示の切り替え（LAB-01・LAB-12）', () => {
  it('「学ぶ」「試す」「眺める」を替えられる。「眺める」は針を合わせて動き、「学ぶ」へ戻っても動いている', () => {
    show();
    press('試す');
    expect([pressed('試す'), buttonNames().includes('歯を 1 枚欠く')]).toEqual(['true', true]);
    press('眺める');
    expect([pressed('眺める'), buttonNames().includes('全画面'), buttonNames().includes('Step')]).toEqual(['true', true, false]);
    press('全画面');
    expect([fullscreen.element, buttonNames().includes('全画面をやめる')]).toEqual([document.documentElement, true]);
    frame();
    press('学ぶ');
    expect(fullscreen.element).toBeNull(); // 「眺める」から離れたら、全画面から抜ける
    expect([pressed('学ぶ'), button('Pause').disabled]).toEqual(['true', false]);
    expect(document.body.textContent).toContain('10:08:');
  });

  it('ストップウォッチの「試す」は、重ねるとわけが出る。押すと、わけを書いて「学ぶ」のまま', () => {
    show();
    choose('stopwatch-1');
    const { barred } = TEXTS.ja.lab;
    expect([button('試す').title, button('学ぶ').title]).toEqual([barred, '']);
    const told = (): boolean => [...document.querySelectorAll('[role="status"]')].some(({ textContent }) => textContent === barred);
    expect(told()).toBe(false);
    press('試す');
    expect([pressed('学ぶ'), told()]).toEqual(['true', true]);
  });
});

describe('故障の操作（LAB-02〜04）', () => {
  it('つまみ・部品を外す・歯を欠くで故障が入り、「戻す」と「故障の前へ戻る」で、入れる前に戻る', async () => {
    show();
    press('試す');
    press('Step');
    settle();
    const before = await shared();
    expect(button('故障の前へ戻る').disabled).toBe(true);
    slide('fault-magnet', 4);
    press('コハゼを外す');
    press('歯を 1 枚欠く');
    const broken = await shared();
    expect(broken).toMatch(/faults=[^&]*4/);
    expect(broken).toMatch(/tooth=/);
    press('コハゼを戻す');
    expect([buttonNames().includes('コハゼを外す'), (await shared()) === broken]).toEqual([true, false]);
    press('コハゼを外す');
    press('故障の前へ戻る');
    expect(await shared()).toBe(before);
  });

  it.each(['ja', 'en'] as const)('「外す」と「戻す」が、押すたびに替わる。Tab で届き、キーボードの位置と読み上げの名前は、同じボタンに付いている（%s）', async (language) => {
    show();
    if (language === 'en') press('EN');
    const { lab, modes } = TEXTS[language];
    press(modes.lab);
    const before = await shared(language);
    /** 読み上げの名前が、ちょうど name のボタン。Tab で届く */
    const spoken = (name: string): HTMLElement => {
      const found = within(screen.getByRole('group', { name: lab.parts })).getByRole('button', { name });
      expect([name, found.tabIndex, found.closest('[inert]')]).toEqual([name, 0, null]);
      return found;
    };
    for (const [out, back] of [[lab.remove.fork, lab.restore.fork], [lab.remove.click, lab.restore.click], [lab.breakTooth, lab.restore.tooth]] as const) {
      const pressing = button(out);
      pressing.focus();
      for (let i = 0; i < 2; i += 1) {
        expect(spoken(out)).toBe(pressing);
        press(out);
        expect([button(back) === pressing, spoken(back) === pressing, document.activeElement === pressing, buttonNames().includes(out)]).toEqual([true, true, true, false]);
        press(back);
        expect([button(out) === pressing, spoken(out) === pressing, document.activeElement === pressing, await shared(language)]).toEqual([true, true, true, before]);
      }
    }
  });

  it('故障のある URL から開くと「試す」になり、「戻す」も使える。故障の前の時計が書かれていなければ、「故障の無い時計を開く」で始め直せる', async () => {
    show();
    press('試す');
    const before = await shared();
    press('アンクルを外す');
    const broken = await shared();
    cleanup();
    show({ hash: broken });
    expect([pressed('試す'), buttonNames().includes('故障の無い時計を開く')]).toEqual(['true', false]);
    press('アンクルを戻す');
    expect(await shared()).toBe(before);
    cleanup();
    show({ hash: broken.replace('v=6', 'v=3').replace(/&before=[^&]*/, '') });
    expect([pressed('試す'), buttonNames().includes('故障の前へ戻る')]).toEqual(['true', false]);
    press('故障の無い時計を開く');
    expect([location.hash, buttonNames().includes('アンクルを外す'), buttonNames().includes('故障の前へ戻る')]).toEqual(['', true, true]);
  });
});
