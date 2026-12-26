import { act, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { sampleMovement } from '../../src/samples';
import { type Language, LANGUAGES, textsFor } from '../../src/text';
import { partKeys, partName } from '../../src/ui/model/parts';
import { button, buttonNames, choose, press, settle, shared, show, slide, visit } from './page';
import { copied, frame } from './setup';

// クオーツの画面（QTZ-06〜10、docs/architecture.md 5.21）。値と図の計算は tests/quartz-view.test.ts。

const languages = Object.keys(LANGUAGES) as Language[];
const texts = (language: Language = 'ja') => textsFor(language, 'quartz');
const all = (selector: string): readonly Element[] => [...document.querySelectorAll(selector)];
const lamps = (): readonly (string | null)[] => all('[data-lamp]').map((each) => each.getAttribute('data-lamp'));
const meter = (label: string): string => {
  const name = all('dt').find((each) => each.textContent === label);
  if (name === undefined) throw new Error(`「${label}」がありません`);
  return name.nextElementSibling!.textContent;
};
const speed = (): HTMLSelectElement => all('select').find((each) => [...(each as HTMLSelectElement).options].some(({ value }) => value === '1' || value === 'stretch')) as HTMLSelectElement;
/** いまの段階か */
const here = (name: string): boolean => button(name).getAttribute('aria-current') === 'step';
const numbers = (element: Element): readonly number[] => element.getAttribute('transform')!.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number);
/** 「押す」段階の真ん中へ */
const middle = (): void => {
  press(texts().stage.names.drive);
  slide('within', 500);
  settle();
};
/** 図の中の文字 */
const figures = (): string => all('svg').map(({ textContent }) => textContent).join('\n');

describe('クオーツの画面（QTZ-06・QTZ-10）', () => {
  it.each(languages)('モデルの一覧は「機械式」と「クオーツ」に分かれ、選ぶと、図・段階・計測・部品が替わる（%s）', (language) => {
    show({ language });
    const t = texts(language);
    const groups = all('optgroup').map((group) => [group.getAttribute('label'), [...group.querySelectorAll('option')].map(({ value }) => value)]);
    expect(groups).toEqual([
      [t.sampleKinds.mechanical, ['small-second-1', 'sweep-second-1', 'low-beat-1', 'eight-day-1', 'stopwatch-1']],
      [t.sampleKinds.quartz, ['quartz-1']],
    ]);
    expect(lamps()).toEqual([]);
    choose('quartz-1');
    expect(lamps()).toHaveLength(15);
    // 段階のボタンは 4 つ。「押し直す」は出さない
    const { names } = t.stage;
    const shown = buttonNames();
    expect([names.count, names.drive, names.settle, names.rest].filter((name) => !shown.includes(name))).toEqual([]);
    expect(shown).not.toContain(names.redrive);
    expect(shown).toContain(t.fit.figureNames.escapement);
    expect([meter(t.meters.time), meter(t.meters.voltage)]).toEqual(['10:08:00', '1.55 V']);
    expect([meter(t.meters.average), meter(t.meters.life)]).toEqual(['2.48 µA', t.meters.lifeText('1.3')]);
    // 機械式だけの値と操作は、無い
    expect(all('dt').map(({ textContent }) => textContent)).not.toContain(t.meters.amplitude);
    expect(shown).not.toContain(t.controls.wind);
    // 機械式に戻すと、元の画面
    choose('small-second-1');
    expect(lamps()).toEqual([]);
    expect(buttonNames()).toContain(t.controls.wind);
  });

  it('段階を進めると、灯り・矢印・電流の線・解説が、その位置に合う', () => {
    show();
    choose('quartz-1');
    const t = texts();
    expect(all('[data-wave]').map((each) => each.getAttribute('data-wave'))).toEqual(['dashed', 'solid']);
    const field = (): number => Number(all('[data-field]')[0]!.getAttribute('opacity'));
    // 4,096 = 2¹² なので、数え始めは、13 段めだけが点いている
    expect(lamps()).toEqual(Array.from({ length: 15 }, (_, stage) => (stage === 12 ? 'on' : 'off')));
    expect([field(), document.body.textContent.includes(t.stage.nearlyReal)]).toEqual([0, true]);
    press(t.stage.names.drive);
    expect(lamps()).toEqual(Array.from({ length: 15 }, () => 'off'));
    expect(document.body.textContent).toContain('コイルに 7.8 ミリ秒だけ電圧をかけ');
    expect(document.body.textContent).toContain(t.stage.stretched('170'));
    press(t.stage.names.settle);
    expect(field()).toBeGreaterThan(0.4);
    expect(figures()).toContain(t.motor.names.stator);
    press(t.stage.next);
    expect([here(t.stage.names.rest), here(t.stage.names.settle)]).toEqual([true, false]);
    press(t.stage.next);
    expect(document.body.textContent).toContain('回路が、水晶の振動を数えています');
    press(t.stage.previous);
    expect(document.body.textContent).toContain('ローターは止まりました');
  });

  it('拡大図の灯り・字・矢印・電流の点は、いまの姿のとおり。次のビートでは、磁石と電流の向きが逆になる', () => {
    show();
    choose('quartz-1');
    const t = texts();
    press(t.fit.figureNames.escapement);
    // 灯りは、点いている段だけを塗る
    const filled = (): readonly boolean[] => all('[data-lamp]').map((each) => each.children[1]!.getAttribute('display') === 'inline');
    expect(filled()).toEqual(lamps().map((lamp) => lamp === 'on'));
    expect(filled()).toContain(true);
    // 破線は、向きの合わないパルスの線なので、実線と違う
    const waves = all('[data-wave]').map((each) => each.getAttribute('d'));
    expect(waves[0]).not.toBe(waves[1]);
    const seen = () => {
      const poles = ['N', 'S'].map((pole) => numbers(all('svg text').find(({ textContent }) => textContent === pole)!.parentElement!));
      const [arrow] = all('[data-field] > g').map((each) => numbers(each).at(-1));
      const dot = all('svg circle').find((each) => each.getAttribute('fill') === 'var(--color-ink)' && each.hasAttribute('cy'))!;
      return { poles, arrow, dot: [dot.getAttribute('display'), Number(dot.getAttribute('cx')), Number(dot.getAttribute('cy'))], text: figures() };
    };
    const magnet = (): number => numbers(all('path').find((each) => each.getAttribute('fill') === 'var(--color-north)')!.closest('[transform]')!).at(-1)!;
    const rest = magnet();
    middle();
    expect(Math.abs(magnet() - rest)).toBeCloseTo(139, 0);
    const first = seen();
    expect([first.text.includes(t.motor.current('300 µA')), first.text.includes(t.motor.turned('139'))]).toEqual([true, true]);
    press('Step');
    settle();
    middle();
    const second = seen();
    expect([second.text.includes(t.motor.current('-300 µA')), second.text.includes(t.motor.turned('139'))]).toEqual([true, true]);
    // N と S は、中心をはさんで反対にあり、次のビートでは入れ替わる
    const close = (values: readonly number[]): readonly unknown[] => values.map((value) => expect.closeTo(value, 6));
    const [[n, s], [nextN, nextS]] = [first.poles, second.poles] as unknown as [[number[], number[]], [number[], number[]]];
    expect(n![0]! + s![0]!).toBeCloseTo(0, 6);
    expect(Math.abs(n![0]! - s![0]!)).toBeGreaterThan(20);
    expect([nextN, nextS]).toEqual([close(s!), close(n!)]);
    // 数字と線の、正の向きの違いは、図にも書く
    expect(first.text).toContain(t.motor.waveUp);
    // 矢印は逆になる。線は、パルスの向きを上に描くので、点は同じ所にある
    expect(second.arrow).toBe(-first.arrow!);
    expect([first.dot[0], second.dot]).toEqual(['inline', first.dot]);
  });

  it.each(['正面', '立体'] as const)('時計の図: 磁石は回り、層ごとに出し入れでき、選んだ部品に印が付く。電気の道と力の道は、分けて描く（%s）', async (stance) => {
    // 立体の図は、大きさが測れてから、名前と力の道を描く。happy-dom は測らないので、決めた大きさを知らせる
    vi.stubGlobal('ResizeObserver', class { constructor(private readonly tell: () => void) {} observe(): void { queueMicrotask(() => act(this.tell)); } disconnect(): void {} });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 700, 700));
    show({ layout: 'all' });
    choose('quartz-1');
    const t = texts();
    press(stance);
    await act(async () => settle());
    const watch = (): Element => document.querySelector(stance === '正面' ? `svg[aria-label="${t.watch.labels.skeleton}"]` : 'svg.cursor-grab')!;
    const has = (selector: string): boolean => watch().querySelector(selector) !== null;
    const names = (): readonly string[] => [...watch().querySelectorAll('text')].map(({ textContent }) => textContent);
    const layer = (name: string): void => {
      fireEvent.click(all('label').find(({ textContent }) => textContent === name)!.querySelector('input')!);
    };
    const north = (): Element => [...watch().querySelectorAll('path')].find((each) => each.getAttribute('fill') === 'var(--color-north)')!;
    const magnet = (): number => numbers(north().closest('[transform*=rotate]')!).at(-1)!;
    // N 極の側の白い丸は、磁石と一緒に回り、半回転すると、中心の反対側に来る。色が見分けられなくても分かる（UI-06）
    const dot = (): readonly [number, number] => {
      const mark = watch().querySelector('[data-north]')!;
      expect(mark.closest('[transform*=rotate]')).toBe(north().closest('[transform*=rotate]'));
      const [far, turn] = [Number(mark.getAttribute('cx')), (magnet() * Math.PI) / 180];
      return [far * Math.cos(turn), far * Math.sin(turn)];
    };
    expect(watch().querySelectorAll('[data-north]')).toHaveLength(1);
    // 印は白く、N 極の半円（回す前の図の右側。弧を時計回りに描く）の中に収まる
    const mark = watch().querySelector('[data-north]')!;
    const half = /^M0 -([\d.]+)A\1 \1 0 0 1 0 \1Z$/.exec(north().getAttribute('d')!);
    expect(mark.getAttribute('fill')).toBe('var(--color-ink)');
    const [cx, r] = [Number(mark.getAttribute('cx')), Number(mark.getAttribute('r'))];
    expect([r > 1, cx - r > 0, cx + r < Number(half?.[1]), mark.getAttribute('cy') ?? '0']).toEqual([true, true, true, '0']);
    const [rest, [x, y]] = [magnet(), dot()];
    middle();
    expect(magnet() - rest).toBeCloseTo(139, 0); // 時計回り
    press(t.stage.names.rest);
    press(t.stage.next); // 次のビートの初めで、ちょうど止まる向きになる
    expect(dot()).toEqual([expect.closeTo(-x, 6), expect.closeTo(-y, 6)]);
    // 力の道と、電気の道
    const routes = (): readonly boolean[] => (stance === '正面' ? ['[data-flow="force"]', '[data-flow="current"]'] : ['[data-force=""]', '[data-force="current"]']).map(has);
    expect(routes()).toEqual([true, true]);
    expect([t.motor.names.coil, t.motor.names.battery, 'ローター'].filter((name) => !names().includes(name))).toEqual([]);
    // 選ぶと、縁が明るくなる
    const marked = (): number => watch().querySelectorAll('[stroke="var(--color-ink)"]').length;
    for (const name of [t.motor.names.coil, 'ローター']) {
      const plain = marked();
      press(name);
      expect([name, marked() > plain]).toEqual([name, true]);
      // ローターは、カナだけでなく、磁石にも印が付く
      if (name === 'ローター' && stance === '正面') expect(north().parentElement!.querySelectorAll('circle')).toHaveLength(3);
      press(name);
      expect(marked()).toBe(plain);
    }
    const parts = (): readonly boolean[] => ['coil', 'stator', 'battery', 'crystal', 'circuit'].map((key) => has(`[data-part="${key}"]`));
    layer(t.watch.layers.motor);
    expect(parts()).toEqual([false, false, true, true, true]);
    layer(t.watch.layers.power);
    expect([parts(), names().includes(t.motor.names.battery)]).toEqual([[false, false, false, false, false], false]);
    layer(t.watch.layers.force);
    expect(routes()).toEqual([false, false]);
  });

  it.each(languages)('段階の名前の隣に、いまの動きの倍率を出す。実際より速いときも、そう書く（%s）', (language) => {
    show({ language });
    choose('quartz-1');
    const { stage: t } = texts(language);
    const says = (phase: 'count' | 'drive' | 'settle' | 'rest', text: string): void => expect(document.body.textContent).toContain(`${t.names[phase]} ${text}`);
    says('count', t.nearlyReal);
    press('Run');
    for (let i = 0; i < 20; i += 1) frame();
    says('count', t.nearlyReal);
    press('Pause');
    press('Reset');
    // Step は、いまの段階をたどる間ずっと同じ倍率
    press('Step');
    frame(0);
    frame(100);
    frame(0);
    says('count', t.hurried('1.8'));
    frame(100);
    for (let i = 0; i < 40; i += 1) frame();
    says('drive', t.stretched('100'));
    settle();
    press('Step Back');
    frame(0);
    frame(50);
    frame(0);
    says('rest', t.stretched('1.7'));
    for (let i = 0; i < 78; i += 1) frame();
    says('count', t.hurried('2.7'));
    settle();
    says('count', t.nearlyReal);
    expect(t.hurried('1.8')).toBe(language === 'ja' ? '実際の約 1.8 倍の速さで表示' : 'Shown at about 1.8× real speed');
  });

  it('Step の途中で、端末の設定を「動きを減らす」に変えたら、すぐ終わり、ボタンと図も合う', () => {
    const { matchMedia } = window;
    const heard = new Set<() => void>();
    const calm = { matches: false, addEventListener: (_: string, listen: () => void) => heard.add(listen), removeEventListener: (_: string, listen: () => void) => heard.delete(listen) };
    vi.stubGlobal('matchMedia', (query: string) => (query.includes('reduced-motion') ? calm : matchMedia(query)));
    show();
    choose('quartz-1');
    press('Step');
    frame(0);
    frame(300);
    expect([meter(texts().meters.time), here(texts().stage.names.count)]).toEqual(['10:08:00', true]);
    calm.matches = true;
    act(() => heard.forEach((listen) => listen()));
    expect([meter(texts().meters.time), here(texts().stage.names.count), document.body.textContent.includes('1 ビート終わりました')]).toEqual(['10:08:01', true, true]);
    settle();
    expect(meter(texts().meters.time)).toBe('10:08:01');
  });

  it('Step で 1 秒進み、Step Back で戻る', async () => {
    show();
    choose('quartz-1');
    const start = await shared();
    press('Step');
    settle();
    expect([meter(texts().meters.time), document.body.textContent.includes('1 ビート終わりました')]).toEqual(['10:08:01', true]);
    press('Step Back');
    settle();
    expect(await shared()).toBe(start);
  });

  it('速さは、実際と「引き伸ばす」だけ。モデルの種類を替えたら、初めの速さに戻る', () => {
    show();
    const values = (): readonly string[] => [...speed().options].map(({ value }) => value);
    expect(speed().value).toBe('0.1');
    fireEvent.change(speed(), { target: { value: '0.02' } });
    choose('quartz-1');
    expect([values(), speed().value]).toEqual([expect.arrayContaining(['1', 'stretch']), 'stretch']);
    expect(values()).toHaveLength(2);
    expect(document.body.textContent).toContain(texts().stage.nearlyReal);
    fireEvent.change(speed(), { target: { value: '1' } });
    // どの段階でも、延ばしていない
    for (const name of ['count', 'drive', 'rest'] as const) {
      press(texts().stage.names[name]);
      expect([document.body.textContent.includes(`${texts().stage.names[name]} ${texts().stage.real}`), document.body.textContent.includes(texts().stage.nearlyReal)]).toEqual([true, false]);
    }
    choose('low-beat-1');
    expect([values().length, speed().value]).toEqual([3, '0.1']);
    // 同じ種類の間では、保つ
    fireEvent.change(speed(), { target: { value: '0.02' } });
    choose('eight-day-1');
    expect(speed().value).toBe('0.02');
  });

  it.each(languages)('どの部品も選べて、値と注が出る（%s）', (language) => {
    show({ language, layout: 'all' });
    choose('quartz-1');
    const movement = sampleMovement('quartz-1');
    for (const key of partKeys(movement)) {
      const name = partName(movement, key, texts(language));
      const target = all(`[data-part="${key}"]`)[0] ?? all('button').find(({ textContent }) => textContent === name);
      if (target === undefined) throw new Error(`「${name}」を選ぶところがありません`);
      fireEvent.click(target);
      expect(all('h3, h4, h2, p, dt').some(({ textContent }) => textContent === name)).toBe(true);
    }
  });
});

describe('表示・実時間・URL（QTZ-08・QTZ-09）', () => {
  it('「試す」は押しても「学ぶ」のままで、わけが出る。「試す」からクオーツに替えても「学ぶ」になる', () => {
    show();
    const t = texts();
    choose('quartz-1');
    expect(button(t.modes.lab).title).toBe(t.lab.barred);
    press(t.modes.lab);
    expect([button(t.modes.learn).getAttribute('aria-pressed'), document.body.textContent.includes(t.lab.barred)]).toEqual(['true', true]);
    choose('small-second-1');
    press(t.modes.lab);
    expect(button(t.modes.lab).getAttribute('aria-pressed')).toBe('true');
    choose('quartz-1');
    expect(button(t.modes.learn).getAttribute('aria-pressed')).toBe('true');
  });

  it('「眺める」では、実際の速さで動く。モーターの見え方があり、巻く・数値・電流の線・倍率は出ない', () => {
    show();
    const t = texts();
    choose('quartz-1');
    press(t.modes.enjoy);
    expect(speed().value).toBe('1');
    const names = buttonNames();
    expect([t.watch.views.escapement, t.watch.views.both].filter((name) => !names.includes(name))).toEqual([]);
    expect(names).not.toContain(t.controls.wind);
    press(t.watch.views.escapement);
    for (let i = 0; i < 20; i += 1) frame();
    expect([lamps().length, all('[data-wave]').length, figures().includes('µA')]).toEqual([15, 0, false]);
    expect(lamps().filter((lamp) => lamp === 'blurred').length).toBeGreaterThan(8);
    expect(document.body.textContent).not.toMatch(/延ばして表示|実際の速さで表示/);
  });

  it('「実時間」で、いまの時刻に合い、秒が、いまの秒の変わり目に進む', () => {
    show();
    const t = texts();
    choose('quartz-1');
    // 10:08:00.000 のちょうど。次のパルスは 1 秒後
    press(t.controls.sync);
    frame(900);
    expect(document.body.textContent).toContain('回路に、秒を数え直させました');
    expect(meter(t.meters.time)).toBe('10:08:00');
    frame(50);
    expect(here(t.stage.names.count)).toBe(true);
    for (let i = 0; i < 10; i += 1) frame(16);
    press('Pause');
    expect(meter(t.meters.time)).toBe('10:08:01');
  });

  it('経過した時間が大きすぎれば、URL をコピーせず、そう知らせる', async () => {
    show({ hash: '#v=7&m=quartz-1&beat=0&hands=0&elapsed=2000000000&from=0&stage=0&part=0' });
    const [t, count] = [texts(), copied.length];
    press(t.share.copy);
    await act(async () => {});
    expect([copied.length, document.body.textContent.includes(t.share.copied)]).toEqual([count + 1, true]);
    press('Step');
    settle();
    press(t.share.copy);
    await act(async () => {});
    expect([copied.length, document.body.textContent.includes(t.share.tooFar)]).toEqual([count + 1, true]);
  });

  it('コピーした URL を開くと、同じ時計・同じ見え方になる。機械式の URL を開くと、機械式の画面に戻る', async () => {
    show();
    const t = texts();
    const mechanical = await shared();
    choose('quartz-1');
    press('Step');
    settle();
    press(t.stage.names.drive);
    press(t.fit.figureNames.escapement);
    const url = await shared();
    expect(url).toMatch(/^#v=7&m=quartz-1&beat=1&hands=0&elapsed=1&from=0&stage=1&part=0&.*figure=escapement/);
    visit(mechanical);
    expect(lamps()).toEqual([]);
    visit(url);
    expect(lamps()).toHaveLength(15);
    expect(await shared()).toBe(url);
    visit('#v=8&m=quartz-1');
    expect(document.body.textContent).toContain(t.share.problems.newer);
  });
});
