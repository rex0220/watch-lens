import { cleanup, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HELP_TEXTS, TEXTS } from '../../src/text';
import { background, button, choose, openHelp, press, pressEscape, settle, shared, show, slide, visit } from './page';
import { frame, fullscreen, resetClock } from './setup';

// 共有 URL で、図の見え方も再現する（SHR-01・SHR-03、docs/architecture.md 5.19）。

const { fit, share, watch } = TEXTS.ja;
/** 「図の向き」のつまみ（左右・上下・離す） */
const orbit = (index: number, value: number): void => {
  const input = document.querySelectorAll<HTMLInputElement>(`[aria-label="${watch.orbit.open}"] input`)[index];
  fireEvent.change(input!, { target: { value: String(value) } });
};
const layer = (name: string): void => {
  const input = [...document.querySelectorAll('label')].find(({ textContent }) => textContent === name)?.querySelector('input');
  if (!input || input.disabled) throw new Error(`層「${name}」を選べません`);
  fireEvent.click(input);
};
const partOf = (key: string): Element => document.querySelector(`[data-part="${key}"]`)!;
const pickPart = (key: string): void => void fireEvent.click(partOf(key));
/** 立体と分解の図。引いて回せる */
const figure = (): Element => document.querySelector('svg.cursor-grab')!;
const finger = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', target: Element, clientX = 100, pointerId = 1): void =>
  void fireEvent[type](target, { pointerId, isPrimary: true, button: 0, buttons: type === 'pointerUp' ? 0 : 1, clientX, clientY: 100 });
const speed = (): HTMLSelectElement => [...document.querySelectorAll('select')].find(({ options }) => [...options].some(({ value }) => value === '0.02'))!;
/** 画面の全体。付けた順で変わらないように、属性を並べ直す */
const screen = (): string => {
  const page = document.createElement('div');
  page.innerHTML = background();
  for (const element of page.querySelectorAll('*')) {
    const attributes = [...element.attributes].map(({ name, value }) => [name, value] as const).sort(([a], [b]) => (a < b ? -1 : 1));
    for (const [name] of attributes) element.removeAttribute(name);
    for (const [name, value] of attributes) element.setAttribute(name, value);
  }
  return page.innerHTML;
};
/** 違うところの前後だけを比べて、読めるようにする */
const expectSame = (seen: string, wanted: string): void => {
  let at = 0;
  while (at < wanted.length && seen[at] === wanted[at]) at += 1;
  expect(seen.slice(Math.max(0, at - 200), at + 200)).toBe(wanted.slice(Math.max(0, at - 200), at + 200));
};
/** 図と、押してある選択と、チェックの付いた層 */
const looks = (): readonly unknown[] => {
  const page = document.createElement('div');
  page.innerHTML = screen();
  return [
    [...page.querySelectorAll('svg')].filter((figure) => figure.querySelector('[data-part]')).map(({ outerHTML }) => outerHTML.replace(/_id\d+_/g, '')),
    [...page.querySelectorAll('[aria-pressed="true"]')].map(({ textContent }) => textContent),
    [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(({ checked }) => checked),
  ];
};

/** 時計を動かし、故障を入れ、図の見え方を変える */
const scenes: Readonly<Record<string, readonly [version: string, prepare: () => void]>> = {
  '学ぶ: 立体・裏から・層・部品・計測': [
    'v=4',
    () => {
      press('Step');
      settle();
      press(watch.views.train);
      press(watch.stances.solid);
      settle();
      press(watch.layersLabel);
      orbit(0, 30);
      orbit(1, -12);
      press(watch.orbit.flip);
      layer(watch.layers.names);
      layer(watch.layers.force);
      pickPart('body-2');
      press(fit.valueNames.meters);
      press(fit.figureNames.watch);
    },
  ],
  '学ぶ: 文字盤': ['v=4', () => press(watch.views.dial)],
  '試す: 故障・分解・離す・エネルギー': [
    'v=6',
    () => {
      press('試す');
      press('Step');
      settle();
      slide('fault-magnet', 6);
      press('歯を 1 枚欠く');
      press('Step');
      settle();
      press('アンクルを外す');
      press(watch.stances.spread);
      settle();
      press(watch.layersLabel);
      orbit(0, -40);
      orbit(2, 30);
      layer(watch.layers.motion);
      press(TEXTS.ja.lab.valueNames.energy);
    },
  ],
  '試す: 故障だけ': [
    'v=6',
    () => {
      press('試す');
      press('コハゼを外す');
      settle(); // 巻きがほどける動きが終わるまで
    },
  ],
  ストップウォッチ: [
    'v=5',
    () => {
      choose('stopwatch-1');
      press('スタート');
      for (let count = 0; count < 10; count += 1) frame();
      press('ストップ');
      settle();
      press(watch.stances.spread);
      settle();
      press(watch.layersLabel);
      press(watch.orbit.flip);
      layer(watch.layers.control);
      pickPart('body-3');
      press(fit.valueNames.force);
    },
  ],
};

describe('コピーした URL で、同じ図が開く（SHR-03）', () => {
  it.each(Object.entries(scenes))('%s', async (_name, [version, prepare]) => {
    show();
    prepare();
    const hash = await shared();
    expect(hash.startsWith(`#${version}&`)).toBe(true);
    const seen = looks();
    cleanup();
    show({ hash });
    // 「図に出すもの」の欄を開いているかは、入れない（閉じた形で開く）
    if (seen[2] instanceof Array && seen[2].length > 0) press(watch.layersLabel);
    expect(looks()).toEqual(seen);
    expect(await shared()).toBe(hash);
  });

  it('コピーの知らせに、見え方も入ることと、入らないものを書く。部品の名前は、URL を開いた人の言語で出る', async () => {
    show();
    press(watch.views.train);
    const hash = await shared();
    expect(document.body.textContent).toContain(share.copied);
    cleanup();
    show({ hash, language: 'en' });
    expect([button('Gear train').getAttribute('aria-pressed'), document.documentElement.lang]).toEqual(['true', 'en']);
    expect(await shared('en')).toBe(hash);
  });

  it('「全部並べる」でも同じ図になる。見える図と値は、開いた人の配置で決まる', async () => {
    show({ layout: 'all' });
    press(watch.stances.solid);
    settle();
    orbit(0, 25);
    const hash = await shared();
    expect(hash).not.toMatch(/figure|value/);
    const seen = looks();
    cleanup();
    show({ hash, layout: 'all' });
    expect(looks()).toEqual(seen);
    cleanup();
    show({ hash });
    expect(['並べる', '立体', '部品の値'].map((name) => button(name).getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true']);
  });

  it('広い窓で図を 2 つ並べたままコピーすると、狭い窓では時計の図だけになる（P37）', async () => {
    show();
    press(watch.stances.spread);
    settle();
    const hash = await shared();
    cleanup();
    const { matchMedia } = window;
    vi.stubGlobal('matchMedia', (query: string) => (query.includes('min-width: 48rem') ? { ...matchMedia(query), matches: false } : matchMedia(query)));
    show({ hash });
    expect(['並べる', '時計', '分解'].map((name) => button(name).getAttribute('aria-pressed'))).toEqual(['false', 'true', 'true']);
    expect(await shared()).toBe(hash);
  });
});

describe('開いた後に `#` が変わったとき（SHR-01・SHR-03）', () => {
  /** 前の画面。URL を開くと、何も残らない */
  const others: Readonly<Record<string, () => void>> = {
    別の見え方: () => {
      press(watch.stances.spread);
      frame(); // 向きが替わっている途中
      press(watch.layersLabel);
      press(watch.orbit.flip);
      layer(watch.layers.sizes);
      press(watch.layersLabel);
      pickPart('body-1');
      press(fit.valueNames.energy);
      press(fit.figureNames.escapement);
    },
    眺める: () => {
      press('眺める');
      press('全画面');
      frame();
    },
    実時間: () => {
      press('実時間');
      frame();
    },
    まとめて進める途中: () => {
      resetClock(1);
      press('1 時間');
      frame();
      expect(button('Pause').disabled).toBe(false);
      resetClock();
    },
    故障のある時計: () => {
      press('試す');
      press('アンクルを外す');
      press('Run');
      frame();
    },
    ストップウォッチ: () => {
      if (![...document.querySelectorAll('select')].some(({ value }) => value === 'stopwatch-1')) choose('stopwatch-1');
      press('試す'); // 選べないわけが出る
      press('スタート');
      frame();
    },
    開けない: () => visit('#v=4&m=x'),
  };

  it.each(Object.entries(others))('%s: ページを開いたときと、同じ画面になり、止まっている', async (name, before) => {
    for (const [, prepare] of Object.values(scenes)) {
      show();
      prepare();
      const hash = await shared();
      cleanup();
      show({ hash });
      const fresh = screen();
      cleanup();
      show();
      before();
      visit(hash);
      expect([name, hash, fullscreen.element, button('Pause').disabled]).toEqual([name, hash, null, true]);
      expectSame(screen(), fresh);
      settle();
      expect(await shared()).toBe(hash);
      cleanup();
    }
  });

  it('言語・配置・速さは変えない。案内を開いていれば、開いたまま、新しい画面の案内になる', async () => {
    show();
    scenes['試す: 故障・分解・離す・エネルギー']![1]();
    const hash = await shared();
    cleanup();
    show({ language: 'en', layout: 'all' });
    fireEvent.change(speed(), { target: { value: '0.02' } });
    press('Run');
    frame();
    openHelp('en');
    visit(hash);
    expect(document.querySelector('dialog h2')!.textContent).toBe(HELP_TEXTS.en.titles.lab);
    expect(button('Pause').disabled).toBe(true);
    pressEscape();
    expect([document.documentElement.lang, speed().value, localStorage.getItem('watch-lens-layout')]).toEqual(['en', '0.02', 'all']);
    expect(['All panels', 'Exploded', 'Lab'].map((name) => button(name).getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true']);
  });

  it('「眺める」から開いたストップウォッチは、選んだ速さで動く。「眺める」の動かし方は残らない', async () => {
    show();
    choose('stopwatch-1');
    const hash = await shared();
    press('眺める');
    visit(hash);
    fireEvent.change(speed(), { target: { value: '0.02' } });
    press('スタート');
    frame();
    expect([speed().value, button('Pause').disabled]).toEqual(['0.02', false]);
    press('Pause');
  });

  describe('図を押している間に変わったら、前の画面で始めた操作は、そこで終わる', () => {
    /** 立体で、二番車を選んだ、小秒針の時計 */
    /** 並べ方だけが違う、同じ時計の URL。アドレスが変わらなければ、ブラウザーは知らせを出さない */
    const again = (hash: string): string => `#pick=body-2&${hash.slice(1).replace('&pick=body-2', '')}`;
    const small = async (): Promise<string> => {
      show();
      press(watch.stances.solid);
      settle();
      pickPart('body-2');
      const hash = await shared();
      expect(hash).toMatch(/^#v=4&m=small-second-1&.*stance=solid.*&pick=body-2/);
      cleanup();
      return hash;
    };
    const release = (target: Element): void => {
      finger('pointerUp', target);
      fireEvent.click(target);
    };

    it('押し始めた部品は、新しい時計では選ばない。離した所の部品も選ばない', async () => {
      const hash = await small();
      show();
      choose('stopwatch-1');
      press(watch.stances.spread);
      settle();
      finger('pointerDown', partOf('body-8')); // 小秒針の時計には無い
      visit(hash);
      const seen = screen();
      release(figure());
      expectSame(screen(), seen);
      finger('pointerDown', partOf('body-2'));
      visit(again(hash)); // 同じ時計を、もう一度開く
      release(partOf('body-2'));
      expectSame(screen(), seen);
      // 前の時計で、離し終えた部品も残らない（指やマウスを使わない押し方では、クリックだけが届く）
      choose('stopwatch-1');
      finger('pointerDown', partOf('body-8'));
      release(partOf('body-8'));
      visit(hash);
      fireEvent.click(figure());
      expectSame(screen(), seen);
      // 次に押した部品は、選べる
      finger('pointerDown', partOf('body-1'));
      release(partOf('body-1'));
      expect(await shared()).toContain('&pick=body-1');
    });

    it('引いている途中でも、新しい URL の向きのまま。次に引いたら回る', async () => {
      const hash = await small();
      show({ hash });
      finger('pointerDown', figure());
      finger('pointerMove', figure(), 130);
      const pulled = await shared();
      expect(pulled).not.toBe(hash);
      visit(again(hash));
      finger('pointerMove', figure(), 160);
      expect(await shared()).toBe(hash);
      release(figure());
      expect(await shared()).toBe(hash);
      finger('pointerDown', figure());
      finger('pointerMove', figure(), 130);
      expect(await shared()).toBe(pulled);
    });

    it.each([
      ['正面', watch.stances.front, watch.stances.solid],
      ['文字盤', watch.views.dial, watch.views.skeleton],
      ['眺める', '眺める', '学ぶ'],
    ])('引いている途中に、別の指で「%s」を押して図が消えても、次の指で引ける', async (_name, away, back) => {
      const hash = await small();
      show({ hash });
      finger('pointerDown', figure());
      finger('pointerMove', figure(), 130);
      press(away);
      press(back);
      if (!button('Pause').disabled) press('Pause'); // 「眺める」では動いている
      settle();
      const before = await shared();
      finger('pointerDown', figure(), 100, 2);
      finger('pointerMove', figure(), 130, 2);
      expect((await shared()).match(/orbit=[^&]*/)).not.toEqual(before.match(/orbit=[^&]*/));
    });

    it('別のモデルを選んだときも同じ', async () => {
      show();
      choose('stopwatch-1');
      press(watch.stances.spread);
      settle();
      finger('pointerDown', partOf('body-8'));
      choose('small-second-1');
      release(figure());
      expect(await shared()).not.toContain('pick=');
      // 図を押していなければ、次のクリックは捨てない
      choose('sweep-second-1');
      pickPart('body-1');
      expect(await shared()).toContain('&pick=body-1');
    });
  });

  it.each(Object.entries(others))('%s: `#` の後ろが無くなったら（ブラウザーの「戻る」など）、初めの画面になる。知らせも残らない', async (name, before) => {
    show();
    const first = screen();
    const hash = await shared();
    // モデルを選ぶと `#` の後ろは消えるので、ストップウォッチは、その URL から始める
    if (name === 'ストップウォッチ') choose('stopwatch-1');
    const from = await shared();
    cleanup();
    show({ hash: from });
    before();
    visit('');
    expect([location.hash, button('Pause').disabled, document.querySelector('[role="alert"]')]).toEqual(['', true, null]);
    expectSame(screen(), first);
    settle();
    expect(await shared()).toBe(hash);
  });

  it('開けない URL なら、わけを出して、初めのモデルを初めの見え方で見せる', () => {
    show();
    const first = screen();
    cleanup();
    show();
    scenes['学ぶ: 立体・裏から・層・部品・計測']![1]();
    press(watch.layersLabel);
    visit('#v=4&m=small-second-1&view=train');
    const alert = document.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain(share.problems.unreadable);
    press(share.close);
    expectSame(screen(), first);
  });
});

describe('見え方が残るとき（5.19）', () => {
  it('Reset は、見え方を変えない。モデルを選び直すと、`#` と故障の前の時計は消え、見え方は残る', async () => {
    show();
    scenes['試す: 故障・分解・離す・エネルギー']![1]();
    const hash = await shared();
    cleanup();
    show({ hash });
    const pressed = (): unknown => looks()[1];
    const seen = pressed();
    press('Reset');
    expect([pressed(), await shared()]).toEqual([seen, hash]);
    choose('sweep-second-1');
    expect([location.hash, pressed()]).toEqual(['', seen]);
    const next = await shared();
    expect(next).toMatch(/^#v=4&m=sweep-second-1&.*&mode=lab&.*stance=spread&orbit=-40,/);
    expect(next).not.toMatch(/before|faults|pick/);
  });
});
