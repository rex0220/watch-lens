import { cleanup, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleMovement } from '../../src/samples';
import { HELP_TEXTS, type HelpSection, type Language, LANGUAGES, TEXTS } from '../../src/text';
import { DEMO_IDS } from '../../src/ui/model/demo';
import machines from '../data/own-urls.json';
import { silent } from '../silent-sound';
import { FADE, run, tap } from './demo-page';
import { button, buttonNames, choose, dialog, dialogOrNull, openHelp, openPage, pickFrom, press, settle, show, showShared } from './page';
import { frame, fullscreen, resetClock } from './setup';

// 案内のデモの文を、書いたとおりに動かす（HLP-07・DEM-11、docs/architecture.md 5.23）。手順と行の並びは tests/help.test.ts。

const languages = Object.keys(LANGUAGES) as Language[];
/** 文の中の `[名前]` と、`` `文字` `` */
const namesIn = (text: string): readonly string[] => [...text.matchAll(/\[([^\]]+)\]/g)].map(([, name]) => name!);
const codesIn = (text: string): readonly string[] => [...text.matchAll(/`([^`]+)`/g)].map(([, code]) => code!);
const rowOf = (sections: readonly HelpSection[], name: string): string => sections.flatMap(({ rows }) => rows).find(([each]) => each === name)![1];

const chosen = (name: string): string => {
  const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`)!;
  return select.options[select.selectedIndex]!.textContent;
};
const model = (): string => [...document.querySelectorAll<HTMLOptionElement>('header select option')].find(({ selected }) => selected)!.textContent;
const isOn = (language: Language): boolean => button(TEXTS[language].enjoy.demo).getAttribute('aria-pressed') === 'true';
/** いまの場面を、画面の名前で。立体と分解は、その名前で呼ぶ */
function scene(language: Language): string {
  const { watch } = TEXTS[language];
  const stance = chosen(watch.stance);
  return stance === watch.stances.front ? chosen(watch.view) : stance;
}

let log: ReturnType<typeof silent>['log'];
beforeEach(() => {
  const box = silent(0.05, 4000);
  ({ log } = box);
  vi.stubGlobal('AudioContext', function Context() {
    return box.open();
  });
});

describe('「はじめに」のデモの手順（HLP-07）', () => {
  const starts: readonly (readonly [string, (language: Language) => void | Promise<void>, first: number])[] = [
    ['スモールセコンド', (language) => show({ language }), 0],
    ['8 日巻き', (language) => (show({ language }), choose('eight-day-1')), 3],
    ['クオーツ', (language) => (show({ language }), choose('quartz-1')), 4],
    ['ストップウォッチ', (language) => (show({ language }), choose('stopwatch-1')), 0],
    ['共有された機構', (language) => showShared({ language, hash: `#${machines[0]!.text}` }), 0],
  ];

  it.each(starts.flatMap(([name, reach, first]) => languages.map((language) => [`${name}・${language}`, reach, first, language] as const)))('%s: 書いたとおりに押すと、書いたとおりになる', async (_name, reach, first, language) => {
    const { enjoy, watch, name: nameOf, modes } = TEXTS[language];
    const { start, screen } = HELP_TEXTS[language];
    const [action, result] = start.demo;
    const [, row] = screen.rows.demo;
    await reach(language);
    const before = model();

    // 「[眺める] で、[デモ] を押す」
    const [mode, demo] = namesIn(action);
    expect([mode, demo]).toEqual([modes.enjoy, enjoy.demo]);
    press(mode!);
    settleFor(language);
    // 替える間隔は、となりの欄で選べる
    expect(button(demo!).nextElementSibling?.getAttribute('aria-label')).toBe(enjoy.interval);
    pickFrom(enjoy.interval, '15');
    press(demo!);
    frame(0);

    // 「見え方が順に替わり、ひと回りすると、次のモデルに替わる」。順は、「画面の見かた」に書いたとおり
    const models = DEMO_IDS.map((id) => nameOf(sampleMovement(id).name));
    expect(model()).toBe(models[first]);
    if (first === 0 && before !== models[0]) expect(models).not.toContain(before); // デモに出ない機構を見ていたら、一覧の初めのモデルから
    const [dial, overlay, escapement, motor, solid, spread] = namesIn(row);
    expect([solid, spread]).toEqual([watch.stances.solid, watch.stances.spread]);
    for (let i = 0; i < 6; i += 1) {
      const at = (first + Math.floor(i / 5)) % models.length;
      const names = [dial, overlay, DEMO_IDS[at] === 'quartz-1' ? motor : escapement, solid, spread];
      expect([i, model(), scene(language)]).toEqual([i, models[at], names[i % 5]]);
      run(15, 750);
    }

    // 「もう一度押すか、図やほかのボタンを押すと、止まる」。「この案内を開いても、止まる」
    const stops: readonly (() => void)[] = [
      () => press(demo!),
      () => tap(document.querySelector('main svg')!),
      () => press('Pause'),
      () => (tap(button(HELP_TEXTS[language].open)), press(HELP_TEXTS[language].close, dialog())),
    ];
    expect(isOn(language)).toBe(true);
    for (const [i, stop] of stops.entries()) {
      if (i > 0) press(demo!);
      expect([i, isOn(language)]).toEqual([i, true]);
      stop();
      expect([i, isOn(language), dialogOrNull()]).toEqual([i, false, null]);
    }

    // 「[♪ 音] と音の種類、[全画面]、切り替えの間隔は、続けたまま変えられる」
    press(demo!);
    const [sound, full] = namesIn(result);
    expect([sound, full]).toEqual([enjoy.sound, enjoy.fullscreen]);
    press(sound!);
    pickFrom(enjoy.voice, 'wall');
    press(full!);
    pickFrom(enjoy.interval, '60');
    expect([isOn(language), button(sound!).getAttribute('aria-pressed'), chosen(enjoy.voice), fullscreen.element !== null, chosen(enjoy.interval)]).toEqual([true, 'true', enjoy.voices.wall, true, enjoy.intervals[60]]);
  });

  /** 「眺める」に入ると針が合うまで動くので、デモを始められるところまで進める */
  function settleFor(language: Language): void {
    for (let i = 0; i < 200 && button(TEXTS[language].enjoy.demo).getAttribute('aria-disabled') === 'true'; i += 1) frame();
  }

  it.each(languages)('「画面の見かた」のとおり、入れた故障は消える（%s）', (language) => {
    const { modes, controls, enjoy } = TEXTS[language];
    show({ language });
    press(modes.lab);
    press(controls.step);
    settle();
    press({ ja: 'アンクルを外す', en: 'Remove fork' }[language]);
    press(modes.enjoy);
    settleFor(language);
    expect(document.body.textContent).toContain(TEXTS[language].meters.faults);
    press(enjoy.demo);
    press(enjoy.demo);
    press(modes.learn);
    press('Pause');
    settle();
    expect(document.body.textContent).not.toContain(TEXTS[language].meters.faults);
    expect(buttonNames()).toContain(controls.step);
  });
});

describe('「モデルと共有」のデモの URL（HLP-07・DEM-10）', () => {
  const heading: Readonly<Record<Language, string>> = { ja: 'デモの URL', en: 'The demo URL' };

  it.each(languages)('書いてある URL を開くと、デモから始まる。書いてある間隔は、どれも使える（%s）', (language) => {
    const text = rowOf(HELP_TEXTS[language].models, heading[language]);
    const [whole, timed, ...others] = codesIn(text);
    expect(others).toEqual([]);
    const { origin, pathname, search } = new URL(whole!);
    expect([origin, pathname, search]).toEqual(['https://rex0220.github.io', '/watch-lens/', '?demo']);
    // 文に書いた間隔が、選ぶ欄の間隔の全部
    const seconds = /[（(](\d+)(?:・|, )(\d+)(?:・| or )(\d+)/.exec(text)!.slice(1);
    expect(seconds.map((each) => TEXTS[language].enjoy.intervals[Number(each) as 15 | 30 | 60])).toEqual(Object.values(TEXTS[language].enjoy.intervals));
    expect(timed).toBe('?demo=15');
    for (const query of [search, ...seconds.map((each) => timed!.replace('15', each))]) {
      openPage(`/${query}`, language);
      expect([query, isOn(language), chosen(TEXTS[language].enjoy.interval), document.querySelectorAll('main [role="status"] p').length]).toEqual([query, true, TEXTS[language].enjoy.intervals[(Number(query.split('=')[1] ?? 30)) as 15 | 30 | 60], 0]);
      cleanup();
      resetClock();
    }
    // 「URL で決めた間隔は、覚えません」
    expect(localStorage.getItem('watch-lens-demo')).toBeNull();
  });

  it.each([
    ['クリックする', () => void fireEvent.click(document.body)],
    ['キーを押す', () => void fireEvent.keyDown(document.body, { key: 'a' })],
  ])('開いただけでは、鳴らず、全画面にもならない。音を入れてあれば、ページのどこかを%sと鳴る。[全画面] は、押すと画面いっぱいになる', (_, push) => {
    localStorage.setItem('watch-lens-sound', 'on');
    openPage('/?demo');
    frame(0);
    const play = (seconds: number): void => {
      for (let i = 0; i < seconds * 10; i += 1) {
        log.now += 0.1;
        frame(100);
      }
    };
    play(5);
    expect([log.made, fullscreen.element]).toEqual([0, null]);
    push();
    play(2);
    expect(log.booked.length).toBeGreaterThan(5);
    const row = rowOf(HELP_TEXTS.ja.models, heading.ja);
    expect(namesIn(row)).toEqual([TEXTS.ja.enjoy.fullscreen]);
    press(TEXTS.ja.enjoy.fullscreen);
    expect(fullscreen.element).not.toBeNull();
  });
});

describe('読んでいる案内と、止まったデモ（HLP-04）', () => {
  it('デモの間に案内を開くと、いまのモデルの「眺める」の文が出て、読んでいる間に替わらない', () => {
    openPage('/?demo=15');
    frame(0);
    run(FADE + 15 * 20, 750); // クオーツへ替わったところ
    expect(model()).toBe(TEXTS.ja.name(sampleMovement('quartz-1').name));
    tap(button(HELP_TEXTS.ja.open));
    const text = dialog().textContent;
    expect(text).toContain(HELP_TEXTS.ja.titles.quartz);
    expect([...dialog().querySelectorAll('ol > li')].at(-1)!.textContent).toContain('眺める で、デモ を押す');
    run(120, 750);
    expect([dialog().textContent === text, model()]).toEqual([true, TEXTS.ja.name(sampleMovement('quartz-1').name)]);
    press(HELP_TEXTS.ja.close, dialog());
    expect(openHelp().textContent).toBe(text);
  });
});
