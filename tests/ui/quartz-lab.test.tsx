import { act, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HELP_TEXTS, type Language, LANGUAGES, textsFor } from '../../src/text';
import { button, buttonNames, choose, press, settle, shared, show, slide, visit } from './page';
import { frame } from './setup';

// クオーツの「試す」の画面（QTZ-11〜16、docs/architecture.md 5.21）。解説・記録・線の計算は tests/quartz-lab.test.ts。

const languages = Object.keys(LANGUAGES) as Language[];
const texts = (language: Language = 'ja') => textsFor(language, 'quartz');
const all = (selector: string): readonly Element[] => [...document.querySelectorAll(selector)];
const page = (): string => document.body.textContent;
/** その名前の値。計測の帯と、パルスの記録に、同じ名前があれば、同じ値のはず */
const values = (label: string): readonly string[] => [...new Set(all('dt').filter((each) => each.textContent === label).map((each) => each.nextElementSibling!.textContent))];
const pressed = (name: string): boolean => button(name).getAttribute('aria-pressed') === 'true';
const dial = (name: 'battery' | 'load' | 'temperature'): HTMLInputElement => document.querySelector<HTMLInputElement>(`#trial-${name}`)!;
/** 記録の印。凡例は除く */
const marks = (): string =>
  all('[data-mark]').filter((each) => each.closest('[data-legend]') === null).map((each) => ({ turned: '●', missed: '×', resent: '▲' })[each.getAttribute('data-mark')!]).join('');
const step = (count = 1): void => {
  for (let i = 0; i < count; i += 1) {
    press(texts().controls.step);
    settle();
  }
};
const open = (language: Language = 'ja', layout: 'fit' | 'all' = 'fit'): void => {
  show({ language, layout });
  choose('quartz-1');
  press(texts(language).modes.lab);
};

afterEach(() => vi.useRealTimers());

describe('「試す」の画面（QTZ-11・QTZ-14）', () => {
  it.each(languages.flatMap((language) => (['fit', 'all'] as const).map((layout) => [language, layout] as const)))('実験の欄とパルスの記録が出て、機械式の故障とタイムグラファーは出ない（%s・%s）', (language, layout) => {
    open(language, layout);
    const t = texts(language);
    expect(pressed(t.modes.lab)).toBe(true);
    const titles = all('section[aria-label]').map((each) => each.getAttribute('aria-label'));
    expect([t.trial.title, t.record.title].filter((name) => !titles.includes(name))).toEqual([]);
    expect([t.lab.faults, t.timegrapher.title].filter((name) => titles.includes(name))).toEqual([]);
    for (const names of [t.trial.drives, t.trial.alternates, t.trial.snags]) for (const name of Object.values(names)) expect(buttonNames()).toContain(name);
    expect([pressed(t.trial.drives.wide), pressed(t.trial.alternates.on), pressed(t.trial.snags.light), pressed(t.trial.snags.strong)]).toEqual([true, true, false, false]);
    expect([dial('battery').value, dial('load').value, dial('temperature').value]).toEqual(['0', '0', '25']);
    expect([dial('temperature').min, dial('temperature').max, dial('temperature').step]).toEqual(['-10', '60', '5']);
    expect(button(t.trial.reset).disabled).toBe(true);
    expect(page()).toContain(t.trial.provisional);
    // 機械式の「試す」に替えても、そのまま「試す」
    choose('small-second-1');
    expect(pressed(t.modes.lab)).toBe(true);
    expect(all('#trial-battery')).toEqual([]);
    expect(all('#fault-trainOil')).toHaveLength(1);
    choose('quartz-1');
    expect(all('#trial-battery')).toHaveLength(1);
    // ストップウォッチでは、選べないわけを出して「学ぶ」になる
    choose('stopwatch-1');
    expect([pressed(t.modes.learn), page().includes(t.lab.barred)]).toEqual([true, true]);
  });

  it('値の欄は、パルスの記録・電気の使い道・部品の値から選べる', () => {
    open();
    const t = texts();
    expect([t.lab.valueNames.sound, t.lab.valueNames.energy]).toEqual([t.record.title, t.fit.valueNames.energy]);
    press(t.lab.valueNames.energy);
    expect([page().includes(t.energy.copper), marks()]).toEqual([true, '']);
    press(t.lab.valueNames.part);
    expect(page()).toContain(t.part.hint);
    press(t.lab.valueNames.sound);
    step();
    expect(marks()).toBe('●');
  });

  it('記録の印は、色のほかに形でも分ける。凡例に、同じ形と言葉を書く（UI-06）', () => {
    open();
    const t = texts();
    press(t.trial.snags.strong);
    step(3);
    press(t.trial.drives.checked);
    press(t.trial.snags.light);
    step();
    expect(marks()).toBe('××●▲');
    const shape = (mark: Element): string => mark.tagName + (mark.getAttribute('d') ?? '');
    const shapes = (which: string): readonly string[] => [...new Set(all(`[data-mark="${which}"]`).map(shape))];
    const kinds = ['turned', 'missed', 'resent'] as const;
    expect(kinds.map((kind) => shapes(kind).length)).toEqual([1, 1, 1]);
    expect(new Set(kinds.flatMap(shapes)).size).toBe(3);
    const legend = all('[data-legend]')[0]!;
    expect([...legend.querySelectorAll('[data-mark]')].map((mark) => mark.getAttribute('data-mark'))).toEqual(kinds);
    expect([...legend.querySelectorAll('text')].map((each) => each.textContent)).toEqual(kinds.map((kind) => t.record.marks[kind]));
  });

  it('「1 画面」では、段階を、前と次の後の行に並べる。ほかの並べ方と機械式は、いままでどおり', () => {
    const t = texts();
    const names = (): readonly string[] => buttonNames(all(`section[aria-label="${t.stage.title}"]`)[0]!);
    const quartz = ['count', 'drive', 'settle'] as const;
    open();
    expect(names().slice(0, 5)).toEqual([t.stage.previous, t.stage.next, ...quartz.map((phase) => t.stage.names[phase])]);
    choose('small-second-1');
    expect([names()[0], names().at(-1)]).toEqual([t.stage.previous, t.stage.next]);
    choose('quartz-1');
    press(t.layouts.all);
    expect([names()[0], names().at(-1)]).toEqual([t.stage.previous, t.stage.next]);
  });

  it('計測の帯は、針の遅れも出て 8 つになったら、字を小さくする', () => {
    open();
    const t = texts();
    const strip = () => all(`section[aria-label="${t.meters.title}"]`)[0]!;
    const shown = () => [[...strip().querySelectorAll('dt')].map((each) => each.textContent), strip().querySelector('dd')!.className.includes('wide:text-base')] as const;
    expect([shown()[0].length, shown()[1]]).toEqual([6, true]);
    press(t.trial.snags.strong);
    step();
    expect([shown()[0].at(-1), shown()[0].length, shown()[1]]).toEqual([t.meters.lost, 7, true]);
    press(t.trial.drives.narrow);
    expect([shown()[0].slice(-2), shown()[0].length, shown()[1]]).toEqual([[t.meters.trial, t.meters.lost], 8, false]);
  });

  it('つまみを動かすと、値・色・解説・計測・線が変わり、「ふつうに戻す」で戻る', () => {
    open('ja', 'all');
    const t = texts();
    const solid = () => all('[data-wave="solid"]')[0]!.getAttribute('d');
    const first = solid();
    expect(page()).toContain(t.motor.dashed);
    slide('trial-battery', 4);
    expect([dial('battery').getAttribute('aria-valuetext'), dial('battery').className.includes('accent-changed')]).toEqual([t.lab.valueText(4, '1.25 V'), true]);
    expect([values(t.meters.voltage), values(t.meters.average), values(t.meters.trial)]).toEqual([['1.25 V'], ['1.82 µA'], [t.meters.faultsText(1)]]);
    // 変えたことを、いまの段階より先に書く
    expect(all('[aria-live]').find((each) => each.textContent.includes(t.stage.names.count))!.textContent.startsWith(t.trial.told.battery('4', '1.25 V', '1.55 V'))).toBe(true);
    expect(page()).toContain(t.trial.compare(['2.48 µA', '1.3 年'], ['1.82 µA', '1.8 年']));
    expect([solid() === first, page().includes(t.motor.dashedUsual), page().includes(t.motor.dashed)]).toEqual([false, true, false]);
    // 続けて動かした記録は 1 件にまとまる。1 回戻すと、初めに戻る
    slide('trial-battery', 7);
    press(t.controls.stepBack);
    settle();
    expect([dial('battery').value, solid() === first]).toEqual(['0', true]);
    slide('trial-load', 3);
    slide('trial-temperature', 10);
    expect([values(t.meters.rate), values(t.meters.trial)]).toEqual([['-0.66 秒/日'], [t.meters.faultsText(2)]]);
    press(t.trial.reset);
    expect([dial('load').value, dial('temperature').value, button(t.trial.reset).disabled, values(t.meters.trial)]).toEqual(['0', '25', true, []]);
    expect(page()).toContain(t.trial.told.reset);
  });

  it('強く引っかけると 2 秒遅れ、記録に × が 2 つ並ぶ。段階の「押し直す」は、送り直すビートだけに出る', () => {
    open();
    const t = texts();
    press(t.trial.snags.strong);
    expect(pressed(t.trial.snags.strong)).toBe(true);
    press(t.trial.snags.strong); // もう一度押すと、取りやめ
    expect([pressed(t.trial.snags.strong), button(t.trial.reset).disabled]).toEqual([false, true]);
    press(t.trial.snags.strong);
    step();
    expect([pressed(t.trial.snags.strong), marks(), values(t.meters.lost), page().includes('（空振り）')]).toEqual([false, '×', ['1 秒'], true]);
    step(2);
    expect([marks(), values(t.meters.lost)]).toEqual(['××●', ['2 秒']]);
    expect(buttonNames()).not.toContain(t.stage.names.redrive);
    press(t.trial.drives.checked);
    press(t.trial.snags.light);
    press(t.stage.names.redrive);
    settle();
    expect(page()).toContain(t.pulse.redrive(true));
    expect([all('[data-again]').length, all('[data-watched]').length, page().includes('62.5 ms') || page().includes('63 ms')]).toEqual([1, 1, true]);
    // 何の線かの字は、押し直しの影より左に書く
    const solid = all('text').find((each) => each.textContent === t.motor.solid)!;
    expect(Number(solid.getAttribute('x'))).toBeLessThan(Number(all('[data-again] rect')[0]!.getAttribute('x')));
    // 段階の途中では、まだ記録に加わらない
    expect(marks()).toBe('××●');
    press(t.stage.names.rest);
    settle();
    expect([marks(), values(t.record.resent)]).toEqual(['××●▲', ['1 回']]);
    step(2);
    expect([all('[data-again]').length, all('[data-watched]').length, marks()]).toEqual([0, 1, '××●▲●']);
  });

  it('針の遅れは、「待つ」に入ると、計測の帯とパルスの記録で一緒に増える（QTZ-12・QTZ-14）', () => {
    open();
    const t = texts();
    press(t.trial.snags.strong);
    press(t.stage.names.settle);
    settle();
    const places = (): number => all('dt').filter((each) => each.textContent === t.meters.lost).length;
    expect([values(t.meters.lost), places()]).toEqual([['0 秒'], 1]); // 0 のときは、計測には出さない。記録だけ
    press(t.stage.names.rest);
    settle();
    expect([values(t.meters.lost), places()]).toEqual([['1 秒'], 2]);
    step();
    press(t.stage.names.rest);
    settle();
    expect([values(t.meters.lost), places(), marks()]).toEqual([['2 秒'], 2, '××']);
  });

  it('パルスの途中で変えると、いまのビートはそのままで、「次のビートから」と出る。数えるところへ戻っても残り、次のビートで効く', () => {
    open();
    const t = texts();
    press(t.stage.names.settle);
    settle();
    const before = [page().includes(t.motor.dashed), values(t.meters.voltage)[0]];
    slide('trial-battery', 10);
    expect([page().includes(t.trial.later), page().includes(t.trial.told.later), dial('battery').value]).toEqual([true, true, '10']);
    expect([page().includes(t.motor.dashed), values(t.meters.voltage)[0]]).toEqual(before);
    press(t.stage.names.count);
    settle();
    expect([page().includes(t.trial.later), dial('battery').value, values(t.meters.voltage)[0]]).toEqual([true, '10', before[1]]);
    step();
    expect([page().includes(t.trial.later), values(t.meters.voltage)[0], page().includes(t.motor.dashedUsual)]).toEqual([false, '0.81 V', true]);
  });

  it('動いている間も変えられて、止まらない。「実時間」で、遅れが 0 に戻る。追い付く間は動かせない', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 26, 9, 30, 15, 400) });
    open();
    const t = texts();
    press('Run');
    for (let i = 0; i < 10; i += 1) frame();
    slide('trial-battery', 10);
    for (let i = 0; i < 2000; i += 1) frame();
    expect([button('Pause').disabled, Number.parseInt(values(t.meters.lost)[0]!, 10) > 2]).toEqual([false, true]);
    press('Pause');
    press(t.trial.reset);
    press(t.controls.sync);
    settle200();
    expect([values(t.meters.time)[0]!.startsWith('09:30:'), values(t.meters.lost)]).toEqual([true, ['0 秒']]);
    press('Pause');
  });
});
/** 針の動きが終わるまで進める。実時間は動き続けるので、`settle` は使えない */
const settle200 = (): void => {
  for (let i = 0; i < 200; i += 1) frame();
};

describe('ほかの表示と URL（QTZ-15）', () => {
  it('「学ぶ」と「眺める」でも実験は続く。「眺める」の知らせを押すと、「試す」に移る', () => {
    open();
    const t = texts();
    press(t.trial.drives.narrow);
    press(t.modes.learn);
    expect([all('#trial-battery').length, values(t.meters.average), values(t.meters.trial)]).toEqual([0, ['1.1 µA'], [t.meters.faultsText(1)]]);
    press(t.modes.enjoy);
    const notice = t.trial.notice(t.trial.names.drives.narrow);
    expect(all('[data-wave]')).toEqual([]);
    press(notice);
    expect([pressed(t.modes.lab), pressed(t.trial.drives.narrow)]).toEqual([true, true]);
  });

  it('URL から、設定・遅れ・表示が同じに開く。待っている設定も入る', async () => {
    open();
    const t = texts();
    press(t.trial.snags.strong);
    step(3);
    press(t.stage.names.settle);
    settle();
    press(t.trial.drives.checked);
    slide('trial-load', 2);
    const url = await shared();
    expect(url).toMatch(/^#v=8&m=quartz-1&/);
    visit('#v=1&m=small-second-1');
    expect(all('#trial-battery')).toEqual([]);
    visit(url);
    expect([pressed(t.modes.lab), pressed(t.trial.drives.checked), dial('load').value, page().includes(t.trial.later), values(t.meters.lost), marks()]).toEqual([true, true, '2', true, ['2 秒'], '']);
    expect(await shared()).toBe(url);
  });
});

describe('案内の手順（HLP-07）', () => {
  it.each(languages)('「クオーツを試す」の手順を、書いたとおりに押すと、書いたとおりになる（%s）', (language) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 26, 9, 30, 15, 400) });
    open(language);
    const t = texts(language);
    const { steps } = HELP_TEXTS[language].start;
    const told = steps.quartzLab;
    expect(told).toHaveLength(8);
    /** 手順の中の `[名前]` を、出た順に。押すものだけ */
    const names = (index: number): readonly string[] => [...told[index]![0].matchAll(/\[([^\]]+)\]/g)].map(([, name]) => name!);
    const has = (index: number, ...parts: readonly string[]): void => expect(parts.filter((part) => !told[index]![1].includes(part))).toEqual([]);
    const beat = (count: number): void => {
      for (let i = 0; i < count; i += 1) {
        press(t.controls.step);
        settle();
      }
    };
    const lost = (): string => values(t.meters.lost)[0]!;

    expect(names(0)).toEqual([t.trial.snag, t.trial.snags.strong, t.controls.step]);
    press(t.trial.snags.strong);
    beat(3);
    expect([marks(), lost()]).toEqual(['××●', t.meters.lostText('2')]);
    has(0, '×', '●', lost());

    expect(names(1)).toEqual([t.trial.drive, t.trial.drives.narrow]);
    const before = values(t.meters.average)[0]!;
    press(t.trial.drives.narrow);
    has(1, before, values(t.meters.average)[0]!, '1.3', values(t.meters.life)[0]!);

    expect(names(2)).toEqual([t.trial.snags.light, t.controls.step]);
    press(t.trial.snags.light);
    beat(3);
    expect([marks(), lost()]).toEqual(['××●××●', t.meters.lostText('4')]);
    has(2, lost());

    expect(names(3)).toEqual([t.trial.drives.checked, t.trial.snags.light, t.controls.step]);
    press(t.trial.drives.checked);
    press(t.trial.snags.light);
    beat(1);
    expect([marks(), lost()]).toEqual(['××●××●▲', t.meters.lostText('4')]);

    expect(names(4)).toEqual([t.trial.snags.light, t.stage.names.redrive, t.stage.title].sort((a, b) => told[4]![0].indexOf(`[${a}]`) - told[4]![0].indexOf(`[${b}]`)));
    press(t.trial.snags.light);
    press(t.stage.names.redrive);
    settle();
    expect([page().includes(t.motor.wave), page().includes(t.motor.dashedUsual), all('[data-again]').length]).toEqual([true, true, 1]);

    expect(names(5)).toEqual([t.trial.reset, t.trial.dials.battery]);
    press(t.trial.reset);
    slide('trial-battery', 9);
    expect(page()).toContain(t.trial.told.outlook.turns);
    slide('trial-battery', 10);
    expect(page()).toContain(t.trial.told.outlook.never('1'));
    has(5, '9', '10');

    expect(names(6)).toEqual([t.trial.reset, t.trial.dials.temperature]);
    press(t.trial.reset);
    for (const celsius of [0, 40]) {
      slide('trial-temperature', celsius);
      expect(page()).toContain(t.trial.told.warm('25'));
    }

    expect(names(7)).toEqual([t.controls.sync]);
    press(t.controls.sync);
    act(() => {});
    settle200();
    expect(lost()).toBe(t.meters.lostText('0'));
    has(7, lost());
    fireEvent.click(button('Pause'));
  });
});
