import { cleanup, fireEvent, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initialState } from '../../src/engine';
import { MECHANICAL_IDS, sampleMovement } from '../../src/samples';
import { encodeShare } from '../../src/share';
import { HELP_TEXTS, type HelpSection, type HelpTab, type Language, LANGUAGES, TEXTS, textsFor } from '../../src/text';
import type * as help from '../../src/ui/model/help';
import { HELP_TABS, type HelpModel, helpParts, README_URLS, screenRows, topicOf } from '../../src/ui/model/help';
import type { Layout, Mode } from '../../src/ui/model/look';
import { createPlayer } from '../../src/ui/model/player';
import { HelpDialog } from '../../src/ui/panels/HelpDialog';
import { background, button, buttonNames, choose, dialog, dialogOrNull, openHelp, press, pressEscape, settle, shared, show, slide, visit } from './page';
import { deliverClose, frame, fullscreen, resetClock } from './setup';

// 使い方の案内のボタンとダイアログ（HLP-01〜05、docs/architecture.md 5.18）。文は tests/help.test.ts。

// 描き直した回数を数えるために、印を読む関数に見張りを付ける
vi.mock('../../src/ui/model/help', async (original) => {
  const actual = await original<typeof help>();
  return { ...actual, helpParts: vi.fn(actual.helpParts) };
});

const languages = Object.keys(LANGUAGES) as Language[];
interface Screen {
  readonly mode: Mode;
  readonly model: HelpModel;
  readonly layout: Layout;
}
/** 案内の中身が違う画面。「作る」と「眺める」に、配置は無い */
const SCREENS: readonly Screen[] = [
  { mode: 'learn', model: 'clock', layout: 'fit' },
  { mode: 'learn', model: 'clock', layout: 'all' },
  { mode: 'lab', model: 'clock', layout: 'fit' },
  { mode: 'lab', model: 'clock', layout: 'all' },
  { mode: 'build', model: 'clock', layout: 'fit' },
  { mode: 'enjoy', model: 'clock', layout: 'fit' },
  { mode: 'learn', model: 'stopwatch', layout: 'fit' },
  { mode: 'learn', model: 'stopwatch', layout: 'all' },
  { mode: 'enjoy', model: 'stopwatch', layout: 'fit' },
  { mode: 'learn', model: 'quartz', layout: 'fit' },
  { mode: 'learn', model: 'quartz', layout: 'all' },
  { mode: 'lab', model: 'quartz', layout: 'fit' },
  { mode: 'lab', model: 'quartz', layout: 'all' },
  { mode: 'build', model: 'quartz', layout: 'fit' },
  { mode: 'enjoy', model: 'quartz', layout: 'fit' },
];
const MODEL_NAMES = { clock: '', stopwatch: '（ストップウォッチ）', quartz: '（クオーツ）' } as const satisfies Readonly<Record<HelpModel, string>>;
const CASES = SCREENS.flatMap((screen) => languages.map((language) => [`${screen.mode}${MODEL_NAMES[screen.model]}・${screen.layout}・${language}`, { ...screen, language }] as const));

function showScreen({ mode, model, layout, language }: Screen & { readonly language: Language }): void {
  show({ language, layout });
  if (model !== 'clock') choose(model === 'quartz' ? 'quartz-1' : 'stopwatch-1');
  if (mode !== 'learn') press(TEXTS[language].modes[mode]);
}
const plain = (text: string): string => helpParts(text).map((part) => part.text).join('');
/** 見出しと表の文を、出る順に並べる */
const told = (sections: readonly HelpSection[]): readonly string[] => sections.flatMap(({ heading, rows, note = '' }) => [heading, ...rows.flatMap(([name, text, look = '']) => [name, text, look]), note]);
const content = (): HTMLElement => dialog().querySelector<HTMLElement>('[role="tabpanel"]')!;
const title = (): string => document.getElementById(dialog().getAttribute('aria-labelledby')!)!.textContent;
const tab = (id: HelpTab, language: Language = 'ja'): HTMLButtonElement => button(HELP_TEXTS[language].tabs[id], dialog());
const chosen = (): readonly string[] => [...dialog().querySelectorAll('[role="tab"][aria-selected="true"]')].map(({ textContent }) => textContent);
function scrollTo(top: number): void {
  content().scrollTop = top;
  fireEvent.scroll(content());
}
/** 選んだタブと、送った量 */
const reading = (): readonly [string, number] => [chosen().join(), content().scrollTop];

const RECT = new DOMRect(100, 50, 400, 300);
beforeEach(() => {
  vi.spyOn(HTMLDialogElement.prototype, 'getBoundingClientRect').mockReturnValue(RECT);
  vi.spyOn(HTMLDialogElement.prototype, 'showModal');
});

describe('`?` のボタン（HLP-01）', () => {
  it.each(CASES)('%s: 題名の帯の最後にあり、初めは閉じている。押すと開く', (_name, screen) => {
    const { mode, model, layout, language } = screen;
    const texts = HELP_TEXTS[language];
    showScreen(screen);
    const mark = button(texts.open);
    expect([mark.textContent, mark.title, mark.getAttribute('aria-haspopup')]).toEqual(['?', texts.open, 'dialog']);
    expect(mark.nextElementSibling).toBeNull();
    expect(mark.previousElementSibling?.getAttribute('aria-label')).toBe(TEXTS[language].language);
    expect(mark.closest('header')).not.toBeNull();
    expect(dialogOrNull()).toBeNull();

    openHelp(language);
    // 後ろを操作できない開き方で、1 回だけ（StrictMode が、処理を 2 回行っても）
    expect(vi.mocked(HTMLDialogElement.prototype.showModal).mock.contexts).toEqual([dialog()]);
    expect(title()).toBe(texts.titles[topicOf(mode, model)]);
    expect(buttonNames(dialog().querySelector('[role="tablist"]')!)).toEqual(HELP_TABS.map((id) => texts.tabs[id]));
    expect(document.activeElement).toBe(tab('start', language));
    // 「はじめに」は、この表示の手順（HLP-03）
    // デモの手順は、「眺める」のときだけ。機械式の時計では、終わりの手順の前に出る（DEM-11）
    const steps = [...texts.start.steps[topicOf(mode, model)]];
    if (mode === 'enjoy') steps.splice({ clock: 4, stopwatch: 5, quartz: 9 }[model], 0, texts.start.demo);
    expect([...content().querySelectorAll('ol > li')].map((each) => each.textContent)).toEqual(steps.map(([action, result], i) => `${i + 1}${plain(action)}${plain(result)}`));
    // 「画面の見かた」は、この表示と配置の行
    fireEvent.click(tab('screen', language));
    const rows = screenRows(mode, model, layout).map((id) => texts.screen.rows[id]);
    expect([...content().querySelectorAll('dt')].map((each) => each.textContent)).toEqual(rows.map(([name]) => plain(typeof name === 'string' ? name : name[layout])));
    // どのタブにも、辞書の文が、漏れなく、この順で出る。印は、文字として残らない
    const { start, time, models, parts, words } = texts;
    const topic = topicOf(mode, model);
    const written: Readonly<Record<HelpTab, readonly string[]>> = {
      start: [start.intro[topic], ...(topic === 'enjoy' ? [] : [start.before[topic]]), ...steps.flatMap(([action, result], i) => [`${i + 1}`, action, result]), ...start.notes],
      screen: [texts.screen.intro, ...rows.flatMap(([name, text]) => [typeof name === 'string' ? name : name[layout], text])],
      time: told(time),
      models: told(models),
      parts: told(parts),
      words: told(words),
    };
    for (const id of HELP_TABS) {
      fireEvent.click(tab(id, language));
      expect(content().textContent).toBe(written[id].map(plain).join(''));
      expect(content().textContent).not.toMatch(/[`[\]{}]/);
    }
    const link = dialog().querySelector('a')!;
    expect([link.href, link.target, link.rel]).toEqual([README_URLS[language], '_blank', 'noopener noreferrer']);
  });

  it.each(CASES)('%s: 「画面の見かた」の名前が、どれも、その画面にある', (_name, screen) => {
    const { mode, model, layout, language } = screen;
    const t = textsFor(language, model === 'quartz' ? 'quartz' : 'mechanical');
    showScreen(screen);
    // 「実時間との差」は、実時間で動いている間だけ出る
    if (mode !== 'enjoy' && mode !== 'build' && model !== 'stopwatch') press(t.controls.sync);
    if (mode === 'lab' && layout === 'fit') press(t.lab.valueNames.sound);
    const seen = new Set(
      [...document.querySelectorAll('button, dt, h2, h3, th, span, label, p, legend')].flatMap((element) => [element.textContent.trim(), element.getAttribute('aria-label') ?? '']).map((name) => name.replace(/^[▶⏸] /, '')),
    );
    const names = screenRows(mode, model, layout).flatMap((id) => {
      const [name] = HELP_TEXTS[language].screen.rows[id];
      const marks = helpParts(typeof name === 'string' ? name : name[layout]).filter(({ kind }) => kind === 'name');
      // ストップウォッチのボタンは 1 つなので、出ているのは、いま押せる名前だけ
      return id === 'button' ? marks.slice(0, 1) : marks;
    });
    expect(names.length).toBeGreaterThan(5);
    expect(names.map((part) => part.text).filter((name) => !seen.has(name))).toEqual([]);
  });

  it('全画面を使えないブラウザーでは、そのボタンが無い。案内は、そう書いている', () => {
    fullscreen.allowed = false;
    show();
    press('眺める');
    expect(buttonNames()).not.toContain(TEXTS.ja.enjoy.fullscreen);
    openHelp();
    expect(content().textContent).toContain('使えないブラウザーでは、このボタンは出ません');
  });
});

describe('「始める前に」（HLP-07）', () => {
  const FIRST = 'small-second-1';
  const { beatsPerHour } = sampleMovement(FIRST);
  /** 共有 URL の `#` から後ろ。ゼンマイが切れているか、アンクルが外れている */
  const hashOf = (broken: boolean): string => {
    const player = createPlayer(sampleMovement(FIRST), { opening: { state: { ...initialState(sampleMovement(FIRST)), beat: broken ? 0 : 42 * beatsPerHour }, place: { stage: 0, part: 0 } } });
    if (broken) player.setFault({ type: 'remove', part: 'fork' });
    return `#${encodeShare({ sample: FIRST, state: player.record.state, place: player.place })}`;
  };
  const breakFork = (): void => {
    press('試す');
    press('Step');
    settle();
    press('アンクルを外す');
  };
  /** 始める前の画面。3 つ目は、共有 URL から開いたか */
  const states: readonly (readonly [name: string, reach: () => void, linked: boolean])[] = [
    ['故障を入れて動いている', () => (show(), breakFork(), press('Run')), false],
    ['「故障の前へ戻る」を押した後', () => (show(), breakFork(), press('故障の前へ戻る')), false],
    ['過去の位置で、先に故障の記録がある', () => (show(), breakFork(), slide('history', 0)), false],
    ['実時間で動いている', () => (show(), press('実時間')), false],
    ['故障のある共有 URL', () => show({ hash: hashOf(true) }), true],
    ['ゼンマイの切れた共有 URL', () => show({ hash: hashOf(false) }), true],
  ];

  it.each(states.flatMap(([name, reach, linked]) => (['learn', 'lab'] as const).map((mode) => [`${name}・${mode}`, reach, linked, mode] as const)))('%s: 書いたとおりにすれば、モデルを選んだすぐ後と同じに始められる', async (_name, reach, linked, mode) => {
    const chosenMode = TEXTS.ja.modes[mode];
    show();
    press(chosenMode);
    const fresh = await shared();
    cleanup();
    reach();
    if (button(chosenMode).getAttribute('aria-pressed') === 'false') press(chosenMode);
    for (let count = 0; count < 5; count += 1) frame();
    // 文の順: Pause → Reset。共有 URL なら、Reset の代わりに、モデルを選び直す
    expect(helpParts(HELP_TEXTS.ja.start.before[mode]).flatMap(({ kind, text }) => (kind === 'name' ? [text] : []))).toEqual(['Pause', 'Reset', 'Reset', 'モデル']);
    if (!button('Pause').disabled) press('Pause');
    if (linked) {
      choose('sweep-second-1');
      choose(FIRST);
    } else press('Reset');
    expect([await shared(), button('最新へ').disabled, button(chosenMode).getAttribute('aria-pressed')]).toEqual([fresh, true, 'true']);
    // 初めの手順（「試す」は Run、「学ぶ」は Step）で、故障の無い時計が動く
    press(mode === 'lab' ? 'Run' : 'Step');
    for (let count = 0; count < 200; count += 1) frame();
    expect(await shared()).toMatch(mode === 'lab' ? /^#v=4&.*&beat=[1-9].*&mode=lab$/ : /^#v=1&.*&beat=[1-9]/);
  });
});

describe('閉じる（HLP-05）', () => {
  type Point = readonly [x: number, y: number];
  const OUTSIDE: Point = [RECT.left - 10, 200];
  const INSIDE: Point = [300, 200];
  const at = ([x]: Point): Element => (x < RECT.left ? dialog() : content());
  /** 押して、離す。クリックは、押した所と離した所の、両方を含む要素に届く。captured は、指とペン: 離した出来事が、押した所の要素に届く */
  const drag = (from: Point, to: Point, captured = false, isPrimary = true): void => {
    const [down, up] = [at(from), at(to)];
    fireEvent.pointerDown(down, { isPrimary, clientX: from[0], clientY: from[1] });
    fireEvent.pointerUp(captured ? down : up, { isPrimary, clientX: to[0], clientY: to[1] });
    fireEvent.click(down === up ? down : dialog(), { clientX: to[0], clientY: to[1] });
  };
  const closeButtons = (): readonly HTMLButtonElement[] => [...dialog().querySelectorAll('button')].filter((each) => (each.getAttribute('aria-label') ?? each.textContent) === '閉じる');
  const ways: readonly (readonly [string, () => void])[] = [
    ['×', () => fireEvent.click(closeButtons()[0]!)],
    ['「閉じる」', () => fireEvent.click(closeButtons()[1]!)],
    ['外側のクリック', () => drag(OUTSIDE, OUTSIDE)],
    ['Esc', pressEscape],
    [
      'cancel の無い閉じ方',
      () => {
        dialog().close();
        deliverClose();
      },
    ],
  ];

  it.each(ways)('%s で閉じ、`?` にフォーカスが戻る。もう一度開ける', (_name, close) => {
    show();
    openHelp();
    expect(closeButtons().map(({ textContent }) => textContent)).toEqual(['×', '閉じる']);
    for (let count = 0; count < 2; count += 1) {
      close();
      expect(dialogOrNull()).toBeNull();
      expect(document.activeElement).toBe(button('使い方'));
      expect(openHelp().open).toBe(true);
      deliverClose(); // 前のダイアログの close が後から届いても、いまの案内は開いたまま
      expect(dialogOrNull()).not.toBeNull();
    }
  });

  it('閉じた知らせは 1 回だけ。送った直後で、scroll がまだ届いていなくても、いまの位置を渡す', () => {
    const onClose = vi.fn();
    render(<HelpDialog mode="learn" model="clock" layout="fit" language="ja" tab="start" place="a" startTop={30} onTab={vi.fn()} onClose={onClose} />);
    expect(content().scrollTop).toBe(30);
    scrollTo(140);
    content().scrollTop = 194;
    pressEscape();
    deliverClose();
    expect(onClose.mock.calls).toEqual([['a', 194]]);
  });

  it('cancel の無い閉じ方で、close が届く前に中身が替わっても、また開かない', () => {
    const onClose = vi.fn();
    const at = (place: string) => <HelpDialog mode="learn" model="clock" layout="fit" language="ja" tab="start" place={place} startTop={0} onTab={vi.fn()} onClose={onClose} />;
    const { rerender } = render(at('a'));
    dialog().close();
    rerender(at('b'));
    expect(dialog().open).toBe(false);
    deliverClose();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('中で押して外で離しても、外で押して中で離しても、中のクリックでも、閉じない（指でも）', () => {
    show();
    const element = openHelp();
    for (const captured of [false, true]) {
      drag(INSIDE, OUTSIDE, captured);
      drag(OUTSIDE, INSIDE, captured);
      drag(INSIDE, INSIDE, captured);
      expect([captured, element.open, dialogOrNull()]).toEqual([captured, true, element]);
    }
    // 中を押している間に、2 本目の指が外に触れても、初めの指だけで決める
    fireEvent.pointerDown(content(), { isPrimary: true, clientX: INSIDE[0], clientY: INSIDE[1] });
    drag(OUTSIDE, OUTSIDE, false, false);
    expect(dialogOrNull()).toBe(element);
    drag(OUTSIDE, OUTSIDE, true);
    expect(dialogOrNull()).toBeNull();
  });
});

describe('タブと、読んでいた位置（HLP-05）', () => {
  it('← → Home End で替わり、フォーカスも移る。ほかのキーと一緒なら、何もしない', () => {
    show();
    openHelp();
    const names = HELP_TABS.map((id) => HELP_TEXTS.ja.tabs[id]);
    for (const [key, index] of [['ArrowLeft', 5], ['ArrowRight', 0], ['ArrowRight', 1], ['End', 5], ['ArrowLeft', 4], ['Home', 0]] as const) {
      expect([key, fireEvent.keyDown(document.activeElement!, { key })]).toEqual([key, false]);
      expect([key, chosen(), document.activeElement?.textContent]).toEqual([key, [names[index]], names[index]]);
      expect([...dialog().querySelectorAll<HTMLElement>('[role="tab"]')].map(({ tabIndex }) => tabIndex)).toEqual(names.map((_, i) => (i === index ? 0 : -1)));
      expect([content().getAttribute('aria-labelledby'), tab(HELP_TABS[index]!).getAttribute('aria-controls'), content().tabIndex]).toEqual([tab(HELP_TABS[index]!).id, content().id, 0]);
    }
    for (const more of [{ ctrlKey: true }, { altKey: true }, { shiftKey: true }, { metaKey: true }, { key: 'ArrowDown' }]) expect(fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight', ...more })).toBe(true);
    expect(chosen()).toEqual([names[0]]);
    // クリックではフォーカスが移らないブラウザーでも、続けてキーで替えられる
    fireEvent.click(tab('time'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(chosen()).toEqual([HELP_TEXTS.ja.tabs.models]);
  });

  it('閉じて開くと、同じタブの同じ位置。タブを替えると頭から', () => {
    show();
    openHelp();
    fireEvent.click(tab('words'));
    scrollTo(120);
    for (let count = 0; count < 2; count += 1) {
      pressEscape();
      openHelp();
      expect(reading()).toEqual([HELP_TEXTS.ja.tabs.words, 120]);
      expect(document.activeElement).toBe(tab('words'));
    }
    fireEvent.click(tab('words')); // 同じタブを押しても、動かない
    expect(reading()).toEqual([HELP_TEXTS.ja.tabs.words, 120]);
    fireEvent.click(tab('parts'));
    expect(reading()).toEqual([HELP_TEXTS.ja.tabs.parts, 0]);
    pressEscape();
    openHelp();
    expect(reading()).toEqual([HELP_TEXTS.ja.tabs.parts, 0]);
  });

  const changes: readonly (readonly [name: string, change: () => void, language: Language])[] = [
    ['時計どうしのモデル', () => choose('sweep-second-1'), 'ja'],
    ['表示', () => press('試す'), 'ja'],
    ['配置', () => press('全部並べる'), 'ja'],
    ['言語', () => press('EN'), 'en'],
  ];
  it.each(changes)('%s を替えると、同じタブを、頭から', (_name, change, language) => {
    show();
    openHelp();
    fireEvent.click(tab('screen'));
    scrollTo(90);
    pressEscape();
    change();
    openHelp(language);
    expect(reading()).toEqual([HELP_TEXTS[language].tabs.screen, 0]);
  });

  it('ストップウォッチの「学ぶ」と「眺める」は、同じ手順でも、別の中身として、頭から', () => {
    show();
    choose('stopwatch-1');
    openHelp();
    scrollTo(90);
    pressEscape();
    press('眺める');
    openHelp();
    expect([title(), ...reading()]).toEqual([HELP_TEXTS.ja.titles.stopwatch, HELP_TEXTS.ja.tabs.start, 0]);
  });

  it('開いたまま、共有 URL で画面が替わると、新しい表示の文を、頭から出す', () => {
    const hashOf = (id: (typeof MECHANICAL_IDS)[number], broken = false): string => {
      const player = createPlayer(sampleMovement(id));
      if (broken) player.setFault({ type: 'knob', knob: 'magnet', level: 3 });
      return `#${encodeShare({ sample: id, state: player.record.state, place: player.place })}`;
    };
    show();
    press('眺める');
    const element = openHelp();
    content().focus();
    scrollTo(80);
    visit(hashOf('small-second-1', true));
    expect([dialog() === element, element.open, title(), ...reading()]).toEqual([true, true, HELP_TEXTS.ja.titles.lab, HELP_TEXTS.ja.tabs.start, 0]);
    // フォーカスのあった欄が無くなっても、案内の中に残る
    expect(document.activeElement).toBe(tab('start'));
    // 前の中身に戻っても、覚えているのは、いまの位置
    visit(hashOf('stopwatch-1'));
    scrollTo(60);
    visit(hashOf('small-second-1'));
    visit(hashOf('stopwatch-1'));
    expect([title(), ...reading()]).toEqual([HELP_TEXTS.ja.titles.stopwatch, HELP_TEXTS.ja.tabs.start, 0]);
    pressEscape();
    expect(document.activeElement).toBe(button('使い方'));
    openHelp();
    expect(reading()).toEqual([HELP_TEXTS.ja.tabs.start, 0]);
  });
});

describe('時計は止めない（HLP-04）', () => {
  /** 案内を開き、読み、閉じ、また開いて閉じる。何回目の描画の前にするか */
  const using: Readonly<Record<number, () => void>> = {
    3: openHelp,
    5: () => fireEvent.click(tab('time')),
    7: () => scrollTo(70),
    9: () => void fireEvent.keyDown(document.activeElement!, { key: 'End' }),
    14: pressEscape,
    15: deliverClose,
    18: openHelp,
    24: () => fireEvent.click(button('閉じる', dialog())),
  };
  interface Scene {
    /** 案内を使う前の操作 */
    readonly before: () => void;
    /** 使った後の操作。1 つごとに、画面と状態を比べる */
    readonly after: readonly (() => void)[];
    /** 時刻を 1 回読むたびに過ぎる時間。計算に時間がかかるほど、まとめて進める途中が長くなる */
    readonly cost?: number;
    /** 案内を使い終わっても、まだ動いているか */
    readonly moving?: boolean;
  }
  const scenes: Readonly<Record<string, Scene>> = {
    '止まって、過去の位置にいる': {
      before: () => {
        for (const name of ['Step', '1 巻き巻く', 'Step', 'Step']) {
          press(name);
          settle();
        }
        slide('history', 2);
        slide('within', 400);
      },
      after: ['Step Back', 'Step Back', 'Step', '最新へ'].map((name) => () => {
        press(name);
        settle();
      }),
    },
    Run: { moving: true, before: () => press('Run'), after: [() => press('Pause'), () => press('Step Back')] },
    まとめて進める途中: { moving: true, before: () => press('1 時間'), after: [settle, () => press('Step Back')], cost: 1 },
    計っているストップウォッチ: {
      moving: true,
      before: () => {
        choose('stopwatch-1');
        press('眺める');
        press('スタート');
      },
      after: [
        () => {
          press('ストップ');
          for (let count = 0; count < 40; count += 1) frame();
          press('学ぶ');
        },
        () => press('Step Back'),
      ],
    },
  };
  const play = async ({ before, after, cost = 0, moving = false }: Scene, helped: boolean): Promise<readonly string[]> => {
    resetClock(cost);
    show();
    before();
    const start = background();
    for (let count = 0; count < 30; count += 1) {
      if (helped) using[count]?.();
      frame();
    }
    expect([dialogOrNull(), button('Pause').disabled]).toEqual([null, !moving]);
    const seen = [start];
    for (const operate of after) {
      operate();
      seen.push(background());
    }
    seen.push(await shared());
    cleanup();
    return seen;
  };

  it.each(Object.entries(scenes))('%s: 案内を使っても、使わないときと、同じ画面と状態になる', async (_name, scene) => {
    const [without, withHelp] = [await play(scene, false), await play(scene, true)];
    expect(without.at(-1)).toMatch(/^#v=/);
    expect(without.filter((page, i) => page === without[i - 1])).toEqual([]); // どの操作でも、画面が変わっている
    expect(withHelp).toEqual(without);
  });

  it('動いている間、後ろの表は描き直され、案内は描き直されない', () => {
    show();
    press('Run');
    openHelp();
    frame();
    const drawn = vi.mocked(helpParts);
    drawn.mockClear();
    const before = background();
    for (let count = 0; count < 30; count += 1) frame();
    expect(background()).not.toBe(before);
    expect(drawn).not.toHaveBeenCalled();
    fireEvent.click(tab('parts'));
    expect(drawn).toHaveBeenCalled();
  });
});
