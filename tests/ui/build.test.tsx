import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleJson } from '../../src/samples';
import { BUILD_TEXTS, type Language, TEXTS } from '../../src/text';
import { createDraftBox } from '../../src/ui/hooks/use-draft';
import { useForecast } from '../../src/ui/hooks/use-forecast';
import { addressOf, openAddress, readAddress } from '../../src/ui/hooks/use-shared';
import { examine } from '../../src/ui/model/examine';
import { laidOut } from '../../src/ui/model/json-text';
import { createPlayer } from '../../src/ui/model/player';
import type { Arrival } from '../../src/ui/model/shared-look';
import { modelMachine } from '../../src/ui/model/source';
import { type Json, part } from '../helpers';
import { button, buttonNames, choose, field, pickFrom, press, settle, shared, show, showShared, type, visit } from './page';
import { copied, frame, resetClock } from './setup';

// 「作る」の画面（BLD-01〜14、docs/architecture.md 5.22）。文と計算は tests/build-*.test.ts・tests/review.test.ts で見る。

const { ja } = TEXTS;
const t = BUILD_TEXTS.ja;
const KEY = 'watch-lens-draft';

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => void vi.useRealTimers());
/** 打つ手を止めて、見通しの計算が終わるまで待つ */
const wait = (milliseconds = 400): void => act(() => void vi.advanceTimersByTime(milliseconds));

const build = (language: Language = 'ja'): void => press(TEXTS[language].modes.build);
const jsonText = (): string => {
  press(t.tabs.json);
  return field(t.json.label).value;
};
const json = (): Json => JSON.parse(jsonText());
const write = (text: string): void => {
  press(t.tabs.json);
  type(t.json.label, text);
};
/** JSON を書き換えて、1 回の変更にする */
const rewrite = (change: (json: Json) => void): void => {
  const now = json();
  change(now);
  write(laidOut(now));
  act(() => field(t.json.label).blur());
};
/** 検査の一覧の文 */
const checks = (): readonly string[] => [...document.querySelectorAll(`ul[aria-label="${t.check.list}"] > li`)].map(({ textContent }) => textContent);
/** 機構の値の表。名前から、モデルの値、いまの値。違う値には ● が付く */
const figures = (): Readonly<Record<string, readonly string[]>> =>
  Object.fromEntries([...document.querySelectorAll('caption')].filter(({ textContent }) => textContent === t.spec.title).flatMap(({ parentElement }) => [...parentElement!.querySelectorAll('tbody tr')]).map((row) => [row.querySelector('th')!.textContent, [...row.querySelectorAll('td')].map(({ textContent }) => textContent.replace(t.spec.differs, ''))]));
const run = (): void => press('この機構を動かす');
const canRun = (): boolean => !button('この機構を動かす').disabled;
const status = (): readonly string[] => [...document.querySelectorAll('[role="status"], [role="alert"]')].map(({ textContent }) => textContent).filter((text) => text !== '');
const key = (name: string, options: object = {}): void => void fireEvent.keyDown(document.activeElement!, { key: name, ctrlKey: true, ...options });
/** ブラウザーと同じに、入れ方の種類を付けて、欄の文字を変える */
const enter = (input: HTMLInputElement | HTMLTextAreaElement, value: string, inputType: string, isComposing = false): void => {
  // React の知らないところで、ブラウザーが欄の文字を変える
  act(() => Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value));
  fireEvent(input, new InputEvent('input', { bubbles: true, inputType, isComposing }));
};
/** 後から届く結果（機構を縮める・展開する）を 1 つ待つ */
const arrive = (): Promise<void> => act(async () => void (await new Promise((done) => setImmediate(done))));
/** 後から届く結果で、そうなるまで待つ。ほかのテストと重なって遅い機械でも、回数で決めない */
async function until(done: () => boolean): Promise<void> {
  for (const end = Date.now() + 5000; !done() && Date.now() < end; ) await arrive();
}
/** 機構を縮め終わって、URL をコピーできるまで待つ */
async function packed(): Promise<void> {
  await until(() => !button(ja.share.copy).disabled);
  expect(button(ja.share.copy).disabled).toBe(false);
}
/** 書き換えてよい、スモールセコンドの写し */
const plain = (): Json => structuredClone(sampleJson('small-second-1'));
/** 読み終わる時を、こちらで決めるファイル */
const slow = (name: string, text = `{ "name": "${name}" }`): { readonly file: File; readonly done: () => Promise<void> } => {
  const file = new File([text], name);
  const whole = file.arrayBuffer();
  let done = (): void => {};
  const gate = new Promise<void>((open) => (done = open));
  Object.defineProperty(file, 'arrayBuffer', { value: () => gate.then(() => whole) });
  return { file, done: () => act(async () => (done(), void (await new Promise((next) => setImmediate(next))))) };
};
const pick = (file: File): void => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  fireEvent.change(input);
};
/** 検査の見出し。動かすボタンの説明でもある */
const verdict = (): string => document.getElementById(button('この機構を動かす').getAttribute('aria-describedby')!)!.textContent;
const chosenModel = (): string => [...document.querySelectorAll('header select option')].find((option) => (option as HTMLOptionElement).selected)!.textContent;

describe('入る・動かす（BLD-01・02・08）', () => {
  it('「作る」に入ると、いまのモデルを写したものから始まる。動いている時計は止まり、変えても変わらない', async () => {
    show();
    press('Step');
    settle();
    const before = await shared();
    press('Run');
    build();
    expect(document.querySelector('header label')!.className).toContain('hidden');
    expect(buttonNames(document.querySelector('header')!)).not.toContain(ja.share.copy);
    expect(json()).toEqual(sampleJson('small-second-1'));
    rewrite((now) => (part(now, 'third-wheel').teeth = 70));
    for (let i = 0; i < 5; i += 1) frame(200);
    press(ja.modes.learn);
    expect(buttonNames()).toContain('Run'); // 「作る」に入ったところで止めた
    expect(await shared()).toBe(before);
    expect(chosenModel()).toBe('スモールセコンド');
  });

  it('「この機構を動かす」で、初めの状態から「学ぶ」で開く。一覧に加わり、モデルと行き来できる', async () => {
    show();
    build();
    rewrite((now) => Object.assign(now, { name: '七十四', start: '09:00:00' }));
    run();
    expect([chosenModel(), button(ja.modes.learn).getAttribute('aria-pressed')]).toEqual([ja.machine.own('七十四'), 'true']);
    expect(document.body.textContent).toContain('09:00:00');
    // 縮め終わるまでは、押せない
    expect([button(ja.share.copy).disabled, status()]).toEqual([true, [ja.share.preparing]]);
    press('Step');
    settle();
    await packed();
    expect(await shared()).toMatch(/^#v=9&m=own&w=1\.[\w-]+&beat=1&/);
    choose('sweep-second-1');
    expect(chosenModel()).toBe('中三針');
    expect((await shared()).startsWith('#v=1&m=sweep-second-1&')).toBe(true);
    fireEvent.change(document.querySelector('header select')!, { target: { value: 'own' } });
    expect(chosenModel()).toBe(ja.machine.own('七十四'));
    await packed();
    expect(await shared()).toMatch(/^#v=9&m=own&w=1\.[\w-]+&beat=0&/);
    // 作りかけは、そのまま残っている
    build();
    expect(json().name).toBe('七十四');
  });

  it('ストップウォッチからは、スモールセコンドを写す。クオーツからはクオーツ。ストップウォッチは写せない', () => {
    show();
    choose('stopwatch-1');
    build();
    expect(json()).toEqual(sampleJson('small-second-1'));
    expect([...document.querySelector(`select[aria-label="${t.copyFrom}"]`)!.querySelectorAll('option')].map(({ value }) => value)).toEqual(['small-second-1', 'sweep-second-1', 'low-beat-1', 'eight-day-1', 'quartz-1']);
    cleanup();
    localStorage.clear();
    show();
    choose('quartz-1');
    build();
    expect(json()).toEqual(sampleJson('quartz-1'));
  });

  it('何も変えていなければ、次に入ったときに、そのときのモデルを写し直す。変えてあれば、残す', () => {
    show();
    build();
    press(ja.modes.learn);
    choose('eight-day-1');
    build();
    expect(json()).toEqual(sampleJson('eight-day-1'));
    rewrite((now) => (now.name = 'x'));
    press(ja.modes.learn);
    choose('low-beat-1');
    build();
    expect(json().name).toBe('x');
  });

  it('名前が同じで中身の違う機構に替えても、前の履歴・故障・選んだ部品は残らない', () => {
    show({ layout: 'all' });
    build();
    rewrite((now) => (now.name = '同じ名前'));
    run();
    press(ja.modes.lab);
    press(ja.lab.remove.fork);
    press('Step');
    settle();
    press('ガンギ車');
    expect([document.body.textContent.includes('故障あり') || document.body.textContent.includes(ja.meters.faults), button('ガンギ車').getAttribute('aria-pressed')]).toEqual([true, 'true']);
    build();
    rewrite((now) => (part(now, 'third-wheel').teeth = 60));
    run();
    expect(chosenModel()).toBe(ja.machine.own('同じ名前'));
    expect(button('Step Back').disabled).toBe(true);
    expect(document.body.textContent).not.toContain(ja.meters.faults);
    expect(document.body.textContent).toContain('10:08:00');
    expect([...document.querySelectorAll('main [aria-pressed="true"]')].map(({ textContent }) => textContent)).not.toContain('ガンギ車');
  });

  it('同じ「自分の機構」のまま中身を替えても、画面の部品が覚えている選択は、初めに戻る', () => {
    show();
    build();
    const gearToBreak = (): string => document.querySelector<HTMLSelectElement>(`select[aria-label="${ja.lab.gear}"]`)!.value;
    const labOf = (teeth: number): void => {
      rewrite((now) => (part(now, 'third-wheel').teeth = teeth));
      run();
      press(ja.modes.lab);
    };
    labOf(74);
    const usual = gearToBreak();
    pickFrom(ja.lab.gear, usual === '0' ? '1' : '0');
    expect(gearToBreak()).not.toBe(usual);
    build();
    labOf(73);
    expect(gearToBreak()).toBe(usual);
  });
});

describe('欄・JSON・図・検査の対応（BLD-03・04・05・12）', () => {
  it('歯車の歯を 1 枚減らすと、JSON と検査と値の表に出る。JSON を直すと、欄に出る。元に戻せる', () => {
    show();
    build();
    wait();
    press('三番車');
    const label = [...document.querySelectorAll('button')].map((each) => each.getAttribute('aria-label') ?? '').filter((name) => name.startsWith('歯を 1 枚減らす') || name.includes('減ら'));
    expect(label).toHaveLength(2);
    const before = figures();
    expect(Object.values(before).every(([model, now]) => model === now)).toBe(true);
    const written = jsonText();
    press(t.tabs.parts);
    press(label.find((name) => name.includes('third-wheel'))!);
    wait();
    // 変えた値のほかは、1 文字も変わらない
    expect(jsonText()).toBe(written.replace(/("id": "third-wheel".*?"teeth": )75/, '$174'));
    expect(checks().join()).toContain('19 分 28 秒');
    expect(Object.entries(figures()).filter(([, [, now]]) => now!.includes('●')).length).toBeGreaterThan(1);
    // 長く動かして求める値も、前の機構の結果のままにならない
    expect(figures()[t.spec.rows.amplitude]).toEqual(['283.8°', '285.7° ●']);
    expect(part(json(), 'third-wheel').teeth).toBe(74);
    rewrite((now) => (part(now, 'third-wheel').teeth = 80));
    press(t.tabs.parts);
    expect([...document.querySelectorAll<HTMLInputElement>('input[id$="-teeth"]')].map(({ value }) => value)).toContain('80');
    press(t.undo);
    press(t.undo);
    expect(json()).toEqual(sampleJson('small-second-1'));
    expect(button(t.undo).disabled).toBe(true);
    press(t.redo);
    expect(part(json(), 'third-wheel').teeth).toBe(74);
  });

  it('続けて打った文字は、欄を離れるまでを 1 回と数える。Ctrl+Z・Ctrl+Shift+Z・Ctrl+Y でも行き来する', () => {
    show();
    build();
    for (const text of ['2', '21', '216', '2160', '21600']) type(t.fields.beatsPerHour, text);
    act(() => field(t.fields.beatsPerHour).blur());
    type(t.fields.name, 'あ');
    type(t.fields.name, 'あい');
    expect(field(t.fields.name).value).toBe('あい');
    key('z');
    expect(field(t.fields.name).value).toBe('スモールセコンド');
    key('z');
    expect(field(t.fields.beatsPerHour).value).toBe('28800');
    expect(button(t.undo).disabled).toBe(true);
    key('Z', { shiftKey: true });
    expect(field(t.fields.beatsPerHour).value).toBe('21600');
    key('y');
    expect(field(t.fields.name).value).toBe('あい');
    // Mac では ⌘。⌘+Y は使わない
    key('z', { ctrlKey: false, metaKey: true });
    expect(field(t.fields.name).value).toBe('スモールセコンド');
    key('y', { ctrlKey: false, metaKey: true });
    expect(field(t.fields.name).value).toBe('スモールセコンド');
  });

  it('日本語の変換中の文字は、決まるまで JSON に書かない', () => {
    show();
    build();
    const written = jsonText();
    press(t.tabs.parts);
    const input = field(t.fields.name) as HTMLInputElement;
    act(() => input.focus());
    // React の知らないところで、ブラウザーが欄の文字を変える
    const put = (text: string): void => act(() => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text));
    put('とけい');
    fireEvent(input, new InputEvent('input', { bubbles: true, isComposing: true }));
    expect([input.value, input.getAttribute('aria-invalid'), canRun(), button(t.undo).disabled]).toEqual(['とけい', 'false', false, true]);
    put('時計');
    fireEvent.compositionEnd(input);
    expect([input.value, canRun(), button(t.undo).disabled]).toEqual(['時計', true, false]);
    expect(jsonText()).toBe(written.replace('スモールセコンド', '時計'));
  });

  it('JSON の欄でも、日本語の変換中は動かせない。欄を離れたら、残らない（付録 B.37 の C3）', () => {
    show();
    build();
    const written = jsonText();
    const area = field(t.json.label) as HTMLTextAreaElement;
    act(() => area.focus());
    enter(area, written.replace('スモールセコンド', 'とけい'), 'insertCompositionText', true);
    expect([canRun(), button(t.undo).disabled]).toEqual([false, true]);
    enter(area, written.replace('スモールセコンド', '時計'), 'insertCompositionText', true);
    fireEvent.compositionEnd(area);
    expect([canRun(), json().name]).toEqual([true, '時計']);
    // 変換中に、ほかの欄へ移った
    enter(area, written, 'insertCompositionText', true);
    expect(canRun()).toBe(false);
    press(t.tabs.parts);
    expect([canRun(), json().name]).toEqual([true, '時計']);
  });

  it('JSON の変換を取りやめたら、何も変えなかったことになる。CRLF も、そのまま（付録 B.38 の RB-1）', () => {
    for (const line of ['\r\n', '\r', '\n']) {
      localStorage.setItem(KEY, JSON.stringify({ v: 1, against: null, text: laidOut(sampleJson('small-second-1')).replaceAll('\n', line) }));
      show();
      build();
      rewrite((now) => (now.name = '一'));
      press(t.undo);
      const kept = (): string => JSON.parse(localStorage.getItem(KEY)!).text;
      const before = kept();
      const area = field(t.json.label) as HTMLTextAreaElement;
      const { value } = area;
      act(() => area.focus());
      enter(area, `と${value}`, 'insertCompositionText', true);
      enter(area, value, 'insertCompositionText', true);
      fireEvent.compositionEnd(area);
      expect([before.includes(line), kept() === before, button(t.undo).disabled, button(t.redo).disabled, canRun()]).toEqual([true, true, true, false, true]);
      cleanup();
    }
  });

  it('変換の終わりが届く前に、欄を離れたり、作りかけが替わったりしても、前の文字を書き戻さない（付録 B.38 の RB-2）', async () => {
    show();
    build();
    const area = (): HTMLTextAreaElement => field(t.json.label) as HTMLTextAreaElement;
    const { value } = (press(t.tabs.json), area());
    act(() => area().focus());
    enter(area(), `い${value}`, 'insertCompositionText', true);
    act(() => area().blur());
    expect([area().value === value, canRun(), verdict()]).toEqual([true, true, t.check.ok]);
    fireEvent.compositionEnd(area());
    expect([area().value === value, button(t.undo).disabled]).toEqual([true, true]);
    // 欄を離れずに、作りかけが替わる
    const { file, done } = slow('b.json');
    pick(file);
    act(() => area().focus());
    enter(area(), `い${value}`, 'insertCompositionText', true);
    expect(canRun()).toBe(false);
    await done();
    expect([area().value, verdict() === t.check.unfinished]).toEqual(['{ "name": "b.json" }', false]);
    fireEvent.compositionEnd(area());
    expect(json()).toEqual({ name: 'b.json' });
  });

  it('打ちかけの数の欄も、作りかけが替わったら、打ちかけではなくなる（付録 B.38 の RB-2）', async () => {
    show();
    build();
    const { file, done } = slow('b.json', laidOut({ ...plain(), beatsPerHour: 21600 }));
    pick(file);
    const input = field(t.fields.beatsPerHour);
    act(() => input.focus());
    fireEvent.change(input, { target: { value: '12,' } });
    expect([canRun(), verdict()]).toEqual([false, t.check.unfinished]);
    await done();
    expect([field(t.fields.beatsPerHour).value, canRun(), verdict()]).toEqual(['21600', true, t.check.warned(1)]);
  });

  it('入力の途中の見出しは、検査を通っているときだけ。読み上げは、1 秒続いたことだけ（付録 B.38 の RB-3・RB-7）', () => {
    show();
    build();
    const told = (): readonly string[] => status().filter((each) => Object.values(t.check).includes(each as never));
    type(t.fields.beatsPerHour, '0.');
    expect([verdict(), told()]).toEqual([t.check.unfinished, [t.check.able]]);
    wait(900);
    // 1 秒たつ前に替われば、何も読み上げない
    for (const text of ['2', '', '21', '2,']) {
      type(t.fields.beatsPerHour, text);
      wait(900);
      expect(told()).toEqual([t.check.able]);
    }
    wait(100);
    expect(told()).toEqual([t.check.waiting]);
    // 注意だけなら、入力の途中のほうを出す
    type(t.fields.beatsPerHour, '1');
    expect(verdict()).toBe(t.check.warned(2));
    type(t.fields.beatsPerHour, '1,');
    expect([verdict(), canRun()]).toEqual([t.check.unfinished, false]);
    // 検査で断られていれば、そちらを出す
    type(t.fields.beatsPerHour, '0');
    type(t.fields.beatsPerHour, '0,');
    expect([verdict(), canRun()]).toEqual([t.check.refused(1), false]);
    wait(1000);
    expect(told()).toEqual([t.check.unable]);
  });

  it('打ちかけの文字は JSON に書かず、その間は動かせない。離れると、前の値に戻る', () => {
    show();
    build();
    const { value } = field(t.fields.beatsPerHour);
    for (const text of ['', '-', '1e', '12,', 'abc']) {
      type(t.fields.beatsPerHour, text);
      expect([text, field(t.fields.beatsPerHour).value, field(t.fields.beatsPerHour).getAttribute('aria-invalid'), canRun()]).toEqual([text, text, 'true', false]);
    }
    // 打ちかけの間の Ctrl+Z は、打ちかけを捨てるだけ
    key('z');
    expect([field(t.fields.beatsPerHour).value, canRun(), button(t.undo).disabled]).toEqual([value, true, true]);
    type(t.fields.beatsPerHour, '');
    act(() => field(t.fields.beatsPerHour).blur());
    expect([field(t.fields.beatsPerHour).value, canRun()]).toEqual([value, true]);
    // 動かせないわけも、検査の見出しに出る（付録 B.37 の C3）
    type(t.fields.beatsPerHour, '0.');
    expect(verdict()).toBe(t.check.unfinished);
    act(() => field(t.fields.beatsPerHour).blur());
    expect(verdict()).toBe(t.check.ok);
    // ほかの部品を選んで欄が消えても、残らない
    type(t.fields.beatsPerHour, '');
    press('三番車');
    expect(canRun()).toBe(true);
    // 全角でも打てる
    press(t.parts.whole);
    type(t.fields.beatsPerHour, '２１６００');
    expect(json().beatsPerHour).toBe(21600);
  });

  it('範囲の外の数は、書いて、欄と検査で知らせる。「わけを見る」で、その欄へ移る', () => {
    show();
    build();
    type(t.fields.beatsPerHour, '0');
    expect([canRun(), field(t.fields.beatsPerHour).getAttribute('aria-invalid')]).toEqual([false, 'true']);
    expect(document.body.textContent).toContain(`${t.stale}${t.pick}`);
    press('四番車');
    press(t.why);
    expect(document.activeElement).toBe(field(t.fields.beatsPerHour));
    // 図は、通った最後の機構を出す。通れば、消える
    type(t.fields.beatsPerHour, '18000');
    expect(document.body.textContent).not.toContain(t.stale);
    expect(buttonNames()).not.toContain(t.why);
  });

  it('欄では直せないもの（決まった値、足りないモジュール）なら、「わけを見る」と検査の行は、JSON のその場所へ移る', () => {
    const area = (): HTMLTextAreaElement => field(t.json.label) as HTMLTextAreaElement;
    const picked = (): string => area().value.slice(area().selectionStart, area().selectionEnd);
    const reasons = (): readonly HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>(`ul[aria-label="${t.check.list}"] > li > button`)];
    show();
    build();
    rewrite((now) => delete part(now, 'third-wheel').module);
    for (const go of [() => press(t.why), () => fireEvent.click(reasons()[0]!)]) {
      press(t.tabs.parts);
      go();
      expect(document.activeElement).toBe(area());
      expect(JSON.parse(picked()).id).toBe('third-wheel');
    }
    cleanup();
    localStorage.clear();
    show();
    choose('quartz-1');
    build();
    for (const [change, spot] of [
      [(now) => (part(now, 'crystal').frequency = 32000), '32000'],
      [(now) => (now.beatsPerHour = 7200), '7200'],
      [(now) => (part(now, 'crystal').position = 5), '5'],
      [(now) => (part(now, 'crystal').position = [1]), '[1]'],
      [(now) => (part(now, 'crystal').position = [1, 2, 3]), '[1, 2, 3]'],
      [(now) => (part(now, 'crystal').position = { x: 1 }), '{ "x": 1 }'],
    ] satisfies readonly (readonly [(json: Json) => void, string])[]) {
      rewrite(change);
      press(t.tabs.parts);
      press(t.why);
      expect([document.activeElement === area(), picked()]).toEqual([true, spot]);
      // 欄からは、書けない
      press(t.tabs.parts);
      for (const at of [0, 1]) expect(document.querySelector<HTMLInputElement>(`#build-parts-1-position-${at}`)?.disabled ?? true).toBe(true);
      write(laidOut(sampleJson('quartz-1')));
    }
  });

  it('場所は、範囲の外にある、横か縦の欄へ移る。直すと、動かせる（付録 B.37 の C1）', () => {
    show();
    choose('quartz-1');
    build();
    for (const [spot, wrong] of [[[5000, 0], [0]], [[0, 5000], [1]], [[-5000, 'x'], [0, 1]]] as const) {
      rewrite((now) => (part(now, 'crystal').position = spot));
      const names = [t.fields.x, t.fields.y];
      expect(checks().map((each) => names.findIndex((name) => each.includes(name)))).toEqual(wrong);
      for (const at of wrong) {
        press(t.tabs.parts);
        press(t.why);
        const input = document.getElementById(`build-parts-1-position-${at}`)!;
        expect([document.activeElement === input, input.getAttribute('aria-invalid')]).toEqual([true, 'true']);
        fireEvent.change(input, { target: { value: '1.5' } });
      }
      expect(canRun()).toBe(true);
    }
  });

  it('モジュールが食い違うとき、いま書いてある値を打ち直しても、噛み合う歯車がそろう（付録 B.37 の C4）', () => {
    show();
    build();
    rewrite((now) => (part(now, 'fourth-pinion').module = 0.2));
    expect(canRun()).toBe(false);
    press(t.tabs.parts);
    press('三番車');
    const label = [...document.querySelectorAll('fieldset')].find(({ textContent }) => textContent.includes('third-wheel'))!;
    const input = field(t.fields.withUnit('モジュール', 'mm'), label) as HTMLInputElement;
    act(() => input.focus());
    expect(input.value).toBe('0.1');
    enter(input, '', 'deleteContentBackward');
    enter(input, '0.1', 'insertFromPaste');
    expect([part(json(), 'fourth-pinion').module, canRun()]).toEqual([0.1, true]);
  });

  it('欄への貼り付けは、前後に打った文字と分けて、それだけで 1 回と数える（付録 B.37 の C2）', () => {
    show();
    build();
    for (const [name, steps] of [[t.fields.name, ['A', 'AB', 'ABC']], [t.fields.beatsPerHour, ['2', '216', '21600']]] as const) {
      const input = field(name) as HTMLInputElement;
      act(() => input.focus());
      const first = input.value;
      steps.forEach((value, i) => enter(input, value, i === 1 ? 'insertFromPaste' : 'insertText'));
      const seen = [input.value];
      for (let i = 0; i < 3; i += 1) {
        key('z');
        seen.push(field(name).value);
      }
      expect(seen).toEqual([steps[2], steps[1], steps[0], first]);
    }
  });

  it('JSON を読めなければ、行と桁を出し、欄の代わりに、JSON を開くボタンを出す', () => {
    show();
    build();
    const text = jsonText();
    const at = text.indexOf('"parts"');
    write(`${text.slice(0, at)}x${text.slice(at)}`);
    expect(canRun()).toBe(false);
    expect(document.body.textContent).toContain(t.check.unread);
    press(t.tabs.parts);
    expect(document.body.textContent).toContain(t.fields.broken);
    press(t.why);
    const area = field(t.json.label) as HTMLTextAreaElement;
    expect([document.activeElement === area, area.selectionStart]).toEqual([true, at]);
    write('');
    expect(document.body.textContent).toContain(t.check.trouble.empty);
  });

  it('モジュールは、噛み合う歯車をまとめて変える', () => {
    show();
    build();
    press('三番車');
    const input = document.querySelector<HTMLInputElement>('input[id$="-module"]')!;
    const old = Number(input.value);
    act(() => input.focus());
    fireEvent.change(input, { target: { value: String(old * 2) } });
    const parts: readonly Json[] = json().parts.filter((each: Json, index: number) => each.module !== undefined && each.module !== (sampleJson('small-second-1') as Json).parts[index].module);
    expect(parts).toHaveLength(2);
    expect(canRun()).toBe(true);
    press(t.undo);
    expect(json()).toEqual(sampleJson('small-second-1'));
  });

  it('図の歯車を押すと、その部品の欄が開く', () => {
    show();
    build();
    press(t.tabs.json);
    const parts = document.querySelectorAll('svg [data-part^="body-"]');
    expect(parts.length).toBeGreaterThan(6);
    const seen = [...parts].map((target) => {
      fireEvent.click(target);
      const [chosen] = [...document.querySelectorAll(`[aria-label="${t.parts.choose}"] [aria-pressed="true"]`)].map(({ textContent }) => textContent);
      return chosen;
    });
    expect(seen).toContain('三番車');
    expect(new Set(seen).size).toBeGreaterThan(6);
    // 検査を通らない間は、前の機構の図なので、選べない
    press(t.parts.whole);
    type(t.fields.beatsPerHour, '0');
    fireEvent.click(document.querySelector('svg [data-part^="body-"]') ?? document.querySelector('svg')!);
    expect(button(t.parts.whole).getAttribute('aria-pressed')).toBe('true');
  });

  it('秒針の軸が中心からずれたら、そろえるボタンで直せる。元に戻せる', () => {
    show();
    choose('sweep-second-1');
    build();
    rewrite((now) => (part(now, 'third-wheel').teeth = 60));
    const name = t.check.center(t.parts.hands.second);
    expect(buttonNames()).toContain(name);
    press(name);
    expect(buttonNames()).not.toContain(name);
    expect(status().join()).toContain('秒針の軸を');
    press(t.undo);
    expect(buttonNames()).toContain(name);
  });

  it('知らせは 50 件まで出し、残りは数だけ', () => {
    show();
    build();
    rewrite((now) => {
      for (let i = 0; i < 70; i += 1) now.parts.push({ id: `x${i}`, type: 'gear', teeth: 0, module: 0.1 });
    });
    expect(checks()).toHaveLength(51);
    expect(checks().at(-1)).toMatch(/^ほか \d+ 件|ほか/);
  });
});

describe('写す・読む・書き出す（BLD-02・07・13）', () => {
  it('写すと、作りかけが替わり、比べる相手も替わる。元に戻すと、どちらも戻る', () => {
    show();
    build();
    rewrite((now) => (now.name = '私の'));
    pickFrom(t.copyFrom, 'quartz-1');
    press(t.copy);
    expect(json()).toEqual(sampleJson('quartz-1'));
    expect(status()).toContain(t.notices.copied('クオーツ'));
    expect(Object.values(figures()).every(([model, now]) => model === now)).toBe(true);
    press(t.undo);
    expect([json().name, status().includes(t.notices.copied('クオーツ'))]).toEqual(['私の', false]);
    expect(document.body.textContent).not.toContain(t.spec.otherKind('クオーツ'));
  });

  it('いまの作りかけと同じものを写したときは、「元に戻す」で戻せるとは言わない', () => {
    show();
    build();
    press(t.copy);
    expect(status()).toEqual([t.notices.same('スモールセコンド'), t.check.able]);
    expect(button(t.undo).disabled).toBe(true);
  });

  it('書き出したファイルを読むと、同じ作りかけになる。大きすぎるもの・文字でないものは、わけを出し、作りかけを変えない', async () => {
    const saved: { name: string; blob: Blob }[] = [];
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      saved.push({ name: '', blob: blob as Blob });
      return 'blob:x';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.at(-1)!.name = this.download;
    });
    show();
    build();
    rewrite((now) => (now.name = '私の/時計'));
    const text = jsonText();
    press(t.save);
    expect(create).toHaveBeenCalledTimes(1);
    expect([saved[0]!.name, await saved[0]!.blob.text()]).toEqual(['私の-時計.watch-lens.json', text]);
    const read = async (file: File): Promise<void> => {
      const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, 'files', { configurable: true, value: [file] });
      await act(async () => void fireEvent.change(input));
      await act(async () => {});
    };
    pickFrom(t.copyFrom, 'eight-day-1');
    press(t.copy);
    await read(new File([text], 'a.json'));
    expect([jsonText(), status().includes(t.notices.loaded('a.json'))]).toEqual([text, true]);
    await read(new File(['x'.repeat(65_537)], 'b.json'));
    expect([jsonText() === text, status()]).toEqual([true, [t.notices.tooLarge('64 KB'), expect.any(String)]]);
    await read(new File([new Uint8Array([0xff, 0xfe, 0x00])], 'c.json'));
    expect([jsonText() === text, status().includes(t.notices.notText)]).toEqual([true, true]);
    await read(new File(['こわれた JSON {'], 'd.json'));
    expect([jsonText(), canRun()]).toEqual(['こわれた JSON {', false]);
    press(t.undo);
    expect(jsonText()).toBe(text);
    // 改行や BOM も、書いてあるまま残す（付録 B.37 の B5）
    const odd = `\uFEFF${text.replaceAll('\n', '\r\n')}`;
    await read(new File([odd], 'e.json'));
    press(t.save);
    expect([await new Response(saved.at(-1)!.blob).arrayBuffer().then((bytes) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)), canRun()]).toEqual([odd, true]);
  });

  it('続けてファイルを選んだら、読み終わる順にかかわらず、終わりに選んだものになる（付録 B.37 の B3）', async () => {
    show();
    build();
    const [a, b] = [slow('a.json'), slow('b.json')];
    pick(a.file);
    pick(b.file);
    await b.done();
    await a.done();
    expect([json().name, status().includes(t.notices.loaded('b.json'))]).toEqual(['b.json', true]);
    press(t.undo);
    expect(json()).toEqual(sampleJson('small-second-1'));
  });

  it('画面を出入りしても、終わりに選んだファイルが残る。1 つだけなら、離れていても入る（付録 B.38 の RA-3）', async () => {
    show();
    build();
    const [a, b, c] = [slow('a.json'), slow('b.json'), slow('c.json')];
    pick(a.file);
    press(ja.modes.learn);
    build();
    pick(b.file);
    await b.done();
    await a.done();
    expect([json().name, JSON.parse(JSON.parse(localStorage.getItem(KEY)!).text).name]).toEqual(['b.json', 'b.json']);
    pick(c.file);
    press(ja.modes.learn);
    await c.done();
    build();
    expect(json().name).toBe('c.json');
  });
});

describe('AI に頼む（BLD-15・P59）', () => {
  it('説明をコピーできる。いまの機構と、検査の結果が入る。返ってきた JSON は、全部を選んだところへ貼る', async () => {
    show();
    build();
    rewrite((now) => Object.assign(now, { name: '頼む前', beatsPerHour: 0 }));
    press(t.tabs.ask);
    const text = field(t.ask.label).value;
    await act(async () => press(t.ask.copy));
    expect([copied.at(-1), status().includes(t.ask.copied)]).toEqual([text, true]);
    expect([text.includes('"name": "頼む前"'), text.includes('"beatsPerHour"）')]).toEqual([true, true]);
    wait(5000);
    expect(status()).not.toContain(t.ask.copied);
    press(t.ask.paste);
    const area = field(t.json.label) as HTMLTextAreaElement;
    expect([document.activeElement === area, area.selectionStart, area.selectionEnd]).toEqual([true, 0, area.value.length]);
    // 囲みの付いた答えを、そのまま貼っても読める
    fireEvent.change(area, { target: { value: `\`\`\`json\n${laidOut(sampleJson('quartz-1'))}\`\`\`\n` } });
    expect(canRun()).toBe(true);
    // 作りかけを変えたら、説明も替わる
    press(t.tabs.ask);
    expect(field(t.ask.label).value).not.toContain('頼む前');
  });

  it('コピーできなければ、文を選んで、わけを出す', async () => {
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('だめ'));
    show();
    build();
    press(t.tabs.ask);
    await act(async () => press(t.ask.copy));
    const area = field(t.ask.label) as HTMLTextAreaElement;
    expect([status().includes(t.ask.manual), document.activeElement === area, area.selectionEnd - area.selectionStart]).toEqual([true, true, area.value.length]);
  });
});

describe('保存（BLD-13・P57）', () => {
  it('変えるたびに保存し、開き直すと続きから。写しただけでは保存しない', () => {
    show();
    build();
    expect(localStorage.getItem(KEY)).toBeNull();
    rewrite((now) => (now.name = '続き'));
    cleanup();
    show();
    choose('quartz-1');
    build();
    expect(json().name).toBe('続き');
    // 比べる相手も覚えている
    expect(Object.keys(figures()).length).toBeGreaterThan(5);
    expect(document.body.textContent).not.toContain(t.spec.noBase);
  });

  it('検査を通らない作りかけも、保存する', () => {
    show();
    build();
    write('{ とちゅう');
    cleanup();
    show();
    build();
    expect(jsonText()).toBe('{ とちゅう');
  });

  it('保存したものを読めなければ、消さずに知らせ、変えたら置き換える', () => {
    for (const broken of ['{', '1', '{"version":99}', '']) {
      localStorage.setItem(KEY, broken);
      show();
      build();
      expect([broken, status().includes(t.notices.unreadable), localStorage.getItem(KEY)]).toEqual([broken, true, broken]);
      expect(json()).toEqual(sampleJson('small-second-1'));
      rewrite((now) => (now.name = '新しい'));
      expect([status().includes(t.notices.unreadable), localStorage.getItem(KEY)!.includes('新しい')]).toEqual([false, true]);
      cleanup();
    }
  });

  it('保存できなければ、知らせる。使い続けられる', () => {
    show();
    build();
    const real = localStorage;
    const full = vi.fn(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: full });
    rewrite((now) => (now.name = 'いっぱい'));
    expect([full.mock.calls.length > 0, status().includes(t.notices.failed), json().name]).toEqual([true, true, 'いっぱい']);
    vi.stubGlobal('localStorage', real);
    rewrite((now) => (now.name = '空いた'));
    expect([status().includes(t.notices.failed), localStorage.getItem(KEY)!.includes('空いた')]).toEqual([false, true]);
  });

  it('ほかのタブが書いたら、保存を止めて、どちらを残すか選ばせる', () => {
    const elsewhere = (name: string): void => {
      const saved = localStorage.getItem(KEY)!.replace(/（わたし）/g, name);
      localStorage.setItem(KEY, saved);
      act(() => void dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: saved })));
    };
    show();
    build();
    rewrite((now) => (now.name = '（わたし）'));
    elsewhere('（となり）');
    expect(status().join()).toContain(t.notices.elsewhere);
    rewrite((now) => (part(now, 'third-wheel').teeth = 70));
    expect(localStorage.getItem(KEY)).toContain('（となり）');
    press(t.notices.keep);
    expect([localStorage.getItem(KEY)!.includes('（わたし）'), status().join().includes(t.notices.elsewhere)]).toEqual([true, false]);
    elsewhere('（となり）');
    press(t.notices.adopt);
    expect([json().name, status().join().includes(t.notices.elsewhere)]).toEqual(['（となり）', false]);
    press(t.undo);
    expect(json().name).toBe('（わたし）');
  });

  it('ほかのタブの知らせが届く前に変えても、ほかのタブの作りかけを失わない（付録 B.37 の B1）', () => {
    const tell = (newValue: string): void => act(() => void dispatchEvent(new StorageEvent('storage', { key: KEY, newValue })));
    const named = (name: string): string => localStorage.getItem(KEY)!.replace(/\\"name\\": \\".*?\\"/, `\\"name\\": \\"${name}\\"`);
    show();
    build();
    rewrite((now) => (now.name = '一'));
    // 書いたことが、知らせより先に見えるブラウザー
    const two = named('二');
    localStorage.setItem(KEY, two);
    rewrite((now) => (now.name = '三'));
    expect([localStorage.getItem(KEY), status().join().includes(t.notices.elsewhere), json().name]).toEqual([two, true, '三']);
    tell(two);
    press(t.notices.adopt);
    expect([json().name, localStorage.getItem(KEY), status().join().includes(t.notices.elsewhere)]).toEqual(['二', two, false]);
    // 知らせと一緒に見えるブラウザーでは、上書きした後に知らせが届く
    const four = named('四').replace(/"turn":(\d+)/, (_, turn: string) => `"turn":${Number(turn) + 1}`);
    rewrite((now) => (now.name = '五'));
    expect(localStorage.getItem(KEY)).toContain('五');
    tell(four);
    expect(status().join()).toContain(t.notices.elsewhere);
    press(t.notices.adopt);
    expect([json().name, localStorage.getItem(KEY)!.includes('四'), status().join().includes(t.notices.elsewhere)]).toEqual(['四', true, false]);
    // その後は、ふつうに保存する
    rewrite((now) => (now.name = '六'));
    expect([localStorage.getItem(KEY)!.includes('六'), status().join().includes(t.notices.elsewhere)]).toEqual([true, false]);
  });

  it('CRLF の作りかけでも、わけを見ると、その文字へ移る（付録 B.37 の B4）', () => {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, against: null, text: '\uFEFF{\r\n  "name": "A",\r\n  "version": x\r\n}' }));
    show();
    build();
    press(t.why);
    const area = field(t.json.label) as HTMLTextAreaElement;
    expect([document.activeElement === area, area.value.includes('\r'), area.selectionStart]).toEqual([true, false, area.value.indexOf('x')]);
    expect(document.body.textContent).toContain(t.check.at(3, 14));
    // 見ただけでは、保存した文字は変わらない
    expect(JSON.parse(localStorage.getItem(KEY)!).text).toContain('\r\n');
  });
});

/**
 * 同じ保存を使う、いくつかのタブ。書いたことの知らせは、deliver するまで、ほかのタブに届かない。
 * 前のものが見えているだけの間（lag）は、書いたことも、知らせが届くまで、ほかのタブから見えない。
 */
function tabsOf(count: number, lag: boolean) {
  interface Writing {
    readonly at: number;
    readonly value: string;
  }
  let [now, written] = [0, 0];
  let saved: Writing | null = null;
  const seen: (Writing | null)[] = Array.from({ length: count }, () => null);
  const letters: Writing[][] = Array.from({ length: count }, () => []);
  const listeners: ((event: StorageEvent) => void)[] = [];
  vi.stubGlobal('localStorage', {
    getItem: () => (lag ? seen[now] : saved)?.value ?? null,
    setItem(_: string, value: string) {
      if ((lag ? seen[now] : saved)?.value === value) return;
      saved = seen[now] = { at: (written += 1), value };
      for (const [tab, waiting] of letters.entries()) if (tab !== now) waiting.push(saved);
    },
  });
  vi.stubGlobal('addEventListener', (_: string, listen: (event: StorageEvent) => void) => void listeners.push(listen));
  const boxes = Array.from({ length: count }, (_, tab) => {
    now = tab;
    const box = createDraftBox();
    box.listen();
    box.enter(modelMachine('small-second-1'));
    return box;
  });
  const textOf = (value: string | undefined): string | null => (value === undefined ? null : JSON.parse(value).text);
  return {
    boxes,
    /** そのタブで行う */
    at(tab: number, act: (box: (typeof boxes)[number]) => void): void {
      now = tab;
      act(boxes[tab]!);
    },
    /** 知らせを 1 つ届ける。無ければ false */
    deliver(tab: number): boolean {
      const letter = letters[tab]!.shift();
      if (letter === undefined) return false;
      now = tab;
      if (letter.at > (seen[tab]?.at ?? 0)) seen[tab] = letter; // 自分がその後に書いたなら、そのまま
      listeners[tab]!(new StorageEvent('storage', { key: KEY, newValue: letter.value }));
      return true;
    },
    saved: (): string | null => textOf(saved?.value),
    /** いま保存してあるものが、何番目に書いたものか */
    written: (): number => saved?.at ?? 0,
    text: (tab: number): string => boxes[tab]!.read().drafts.now.text,
    stopped: (tab: number): boolean => boxes[tab]!.read().stored === 'elsewhere',
  };
}

describe('いくつものタブ（BLD-13、付録 B.38 の RA-2）', () => {
  const edit = (tabs: ReturnType<typeof tabsOf>, tab: number, text: string): void => tabs.at(tab, (box) => box.change({ text, against: null }));

  it('読み込んだ後に、それより前の知らせが届いても、前のものには戻らない', () => {
    for (const choice of ['adopt', 'keep'] as const) {
      const tabs = tabsOf(2, false);
      edit(tabs, 0, 'x');
      edit(tabs, 0, 'y');
      edit(tabs, 1, 'b');
      expect([tabs.stopped(1), tabs.saved()]).toEqual([true, 'y']);
      tabs.at(1, (box) => box[choice]());
      const kept = choice === 'adopt' ? 'y' : 'b';
      expect([tabs.stopped(1), tabs.text(1), tabs.saved()]).toEqual([false, kept, kept]);
      while (tabs.deliver(1)) expect([tabs.stopped(1), tabs.saved()]).toEqual([false, kept]);
      // 読み込んだだけなら、書いたほうのタブには、何も知らせない
      tabs.deliver(0);
      expect(tabs.stopped(0)).toBe(choice === 'keep');
    }
  });

  it('知らせが届く前に、互いに上書きしても、どちらのタブにも知らせる。何度目でも', () => {
    const tabs = tabsOf(2, true);
    for (const round of [1, 2, 3]) {
      const name = (text: string): string => `${text}${round}`;
      edit(tabs, 0, name('x'));
      for (const text of ['b', 'c', 'd']) edit(tabs, 1, name(text)); // 0 が書いたことは、まだ見えない
      expect(tabs.saved()).toBe(name('d'));
      tabs.deliver(1);
      expect([round, tabs.stopped(1)]).toEqual([round, true]);
      tabs.at(1, (box) => box.adopt());
      expect([tabs.text(1), tabs.saved()]).toEqual([name('x'), name('x')]);
      while (tabs.deliver(0));
      expect([round, tabs.stopped(0), tabs.text(0)]).toEqual([round, true, name('x')]);
      tabs.at(0, (box) => box.adopt());
      while (tabs.deliver(1));
      expect([0, 1].map(tabs.stopped)).toEqual([false, false]);
    }
  });

  it('でたらめな順で、変える・読み込む・残す・知らせが届く。知らせが全部届けば、保存と違うタブは、必ずそのことを知らせている', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const lag = seed % 2 === 0;
      const tabs = tabsOf(3, lag);
      let random = seed * 7919;
      const next = (below: number): number => (random = (random * 48_271) % 2_147_483_647) % below;
      /** 変えたタブが、終わりに書いたか読み込んだものが、何番目に書いたものか */
      const known = new Map<number, number>();
      for (let i = 0; i < 300; i += 1) {
        const [tab, way] = [next(3), next(8)];
        const stopped = tabs.stopped(tab);
        if (way < 3) {
          edit(tabs, tab, `${tab}-${i}`);
          known.set(tab, tabs.stopped(tab) ? (known.get(tab) ?? 0) : tabs.written());
        } else if (way < 6) tabs.deliver(tab);
        else if (stopped) {
          tabs.at(tab, (box) => box[way === 6 ? 'adopt' : 'keep']());
          known.set(tab, tabs.written());
          // 書いたことがすぐ見えるなら、読み込むのは、いつも保存してあるもの
          if (!lag) expect([seed, i, tabs.text(tab), tabs.stopped(tab)]).toEqual([seed, i, tabs.saved(), false]);
        }
        // 書いたことがすぐ見えるなら、知らせるのは、その後に、ほかのタブが書いたときだけ
        if (!lag && !stopped && tabs.stopped(tab)) expect([seed, i, tabs.written() > (known.get(tab) ?? 0)]).toEqual([seed, i, true]);
      }
      for (const tab of [0, 1, 2]) while (tabs.deliver(tab));
      for (const tab of known.keys()) expect([seed, tab, tabs.stopped(tab) || tabs.text(tab) === tabs.saved()]).toEqual([seed, tab, true]);
    }
  });
});

describe('見通しの計算（BLD-04・P62）', () => {
  it('ほかの機構をいくつ計算しても、いま出している結果は消えない（付録 B.38 の RA-4）', () => {
    /** 1 ビートも動かないので、計算がすぐ終わる機構 */
    const still = (inertia: number) => {
      const json = plain();
      for (const id of ['barrel', 'center-wheel', 'third-wheel', 'fourth-wheel']) part(json, id).teeth = 1;
      part(json, 'balance').inertia = inertia;
      return examine(laidOut(json)).made;
    };
    const seen: unknown[] = [];
    function Pair({ made }: { readonly made: ReturnType<typeof still> }) {
      seen.splice(0, 2, useForecast(made, 0), useForecast(base, 0));
      return null;
    }
    const base = still(1e-9);
    const { rerender } = render(<Pair made={base} />);
    for (let i = 1; i <= 60; i += 1) {
      rerender(<Pair made={still(1e-9 * (1 + i / 100))} />);
      wait(1);
      expect([i, ...seen]).toEqual([i, expect.objectContaining({ after: 0 }), expect.objectContaining({ after: 0 })]);
    }
    // もう出していないものは、古い順に捨てる
    rerender(<Pair made={still(1e-9 * 1.01)} />);
    expect(seen).toEqual(['working', expect.objectContaining({ after: 0 })]);
  });

  it('同じ中身の機構を 2 つ頼まれても、計算は 1 回だけ（付録 B.37 の B8）', () => {
    const json = plain();
    json.beatsPerHour = 28_803; // ほかのテストで計算していない機構
    const [one, two] = [examine(laidOut(json)).made, examine(laidOut(json)).made];
    const seen: unknown[] = [];
    function Pair() {
      seen.splice(0, 2, useForecast(one, 300), useForecast(two, 0));
      return null;
    }
    resetClock(100); // 時刻を読むたびに時間切れになり、1 区切りごとに、次のタイマーを頼む
    const slices = vi.spyOn(window, 'setTimeout');
    const counted = (): number => slices.mock.calls.filter(([, delay]) => delay === 0).length;
    render(<Pair />);
    wait(200);
    expect(seen).toEqual([expect.objectContaining({ settled: true }), expect.objectContaining({ settled: true })]);
    const needed = counted();
    wait(1000);
    expect([needed > 5, counted()]).toEqual([true, needed]);
  });
});

describe('共有 URL（BLD-14・SHR-01〜03）', () => {
  /** 自分の機構を動かして、その URL を作る */
  const makeUrl = async (name: string, teeth: number, lab = false): Promise<string> => {
    localStorage.clear();
    show();
    build();
    rewrite((now) => {
      now.name = name;
      part(now, 'third-wheel').teeth = teeth;
    });
    run();
    if (lab) press(ja.modes.lab);
    press('Step');
    settle();
    await packed();
    const url = await shared();
    cleanup();
    localStorage.clear();
    return url;
  };

  it('開くと、共有された機構として動く。作りかけには写さず、「写す」で写せる', async () => {
    const url = await makeUrl('もらった', 74);
    await showShared({ hash: url });
    expect([chosenModel(), await shared()]).toEqual([ja.machine.shared('もらった'), url]);
    build();
    expect(json()).toEqual(sampleJson('small-second-1'));
    pickFrom(t.copyFrom, 'running');
    press(t.copy);
    expect([json().name, part(json(), 'third-wheel').teeth, jsonText()]).toEqual(['もらった', 74, laidOut(json())]);
    // 比べる相手は、分からない
    expect(document.body.textContent).toContain(t.spec.noBase);
  });

  it('開いた後に `#` が変わったら、展開を待ってから替わる。A → B → A と移っても、いちばん新しいものになる。壊れていれば、わけを出す', async () => {
    const [a, b] = [await makeUrl('え', 74), await makeUrl('び', 73)];
    show();
    visit(a);
    visit(b);
    visit(a);
    await until(() => chosenModel() === ja.machine.shared('え'));
    for (let i = 0; i < 20; i += 1) await arrive();
    expect(chosenModel()).toBe(ja.machine.shared('え'));
    visit(b.replace(/&w=1\./, '&w=1.A'));
    await until(() => chosenModel() === 'スモールセコンド');
    expect(status().join()).toContain(ja.share.problems.unreadable);
    expect(chosenModel()).toBe('スモールセコンド');
  });

  it('「試す」のまま、共有された機構がほかのものに替わっても、画面の部品が覚えている選択は、初めに戻る', async () => {
    const [a, b] = [await makeUrl('え', 74, true), await makeUrl('び', 73, true)];
    await showShared({ hash: a });
    const gearToBreak = (): string => document.querySelector<HTMLSelectElement>(`select[aria-label="${ja.lab.gear}"]`)!.value;
    const usual = gearToBreak();
    pickFrom(ja.lab.gear, usual === '0' ? '1' : '0');
    expect(gearToBreak()).not.toBe(usual);
    visit(b);
    await until(() => chosenModel() === ja.machine.shared('び'));
    expect([chosenModel(), gearToBreak()]).toEqual([ja.machine.shared('び'), usual]);
  });

  it('A → B → A と移って、初めの A が先に届いても、終わりの A まで待つ。後から届いた A で、もう一度初めに戻さない', async () => {
    const [a, b] = [await makeUrl('え', 74), await makeUrl('び', 73)];
    show();
    // 3 つ目だけ、展開を待たせる
    let open = (): void => {};
    const gate = new Promise<void>((done) => (open = done));
    let count = 0;
    const Real = DecompressionStream;
    vi.stubGlobal(
      'DecompressionStream',
      class {
        writable: unknown;
        readable: unknown;
        constructor() {
          const real = new Real('deflate-raw');
          const late = (count += 1) === 3;
          this.writable = real.writable;
          this.readable = real.readable.pipeThrough(new TransformStream({ flush: () => (late ? gate : undefined) }));
        }
      },
    );
    for (const url of [a, b, a]) visit(url);
    for (let i = 0; i < 20; i += 1) await arrive();
    expect([count, chosenModel()]).toEqual([3, 'スモールセコンド']);
    open();
    await until(() => chosenModel() !== 'スモールセコンド');
    expect(chosenModel()).toBe(ja.machine.shared('え'));
  });

  it('ページを開いて、展開を待つ間に `#` が変わったら、変わった後のものを開く', async () => {
    const [a, b] = [await makeUrl('え', 74), await makeUrl('び', 73)];
    const opened = vi.fn<(arrival: Arrival) => void>();
    history.replaceState(null, '', `/${a}`);
    openAddress(opened);
    history.replaceState(null, '', `/${b}`);
    await until(() => opened.mock.calls.length > 0);
    expect(opened.mock.calls.map(([{ machine }]) => machine.movement.name)).toEqual(['び']);
    // 機構の入っていない URL は、待たずに開く
    history.replaceState(null, '', '/');
    openAddress(opened);
    expect(opened).toHaveBeenCalledTimes(2);
  });

  it('展開を待つ間に、ほかのモデルを選んだら、後から届いたもので上書きしない', async () => {
    const url = await makeUrl('おそい', 74);
    show();
    visit(url);
    choose('eight-day-1');
    for (let i = 0; i < 20; i += 1) await arrive();
    expect([chosenModel(), location.hash]).toEqual(['8 日巻き', '']);
  });

  it('アドレスまで入れて 16,000 文字まで。超えたら、わけを返す（P60、付録 B.37 の B6）', async () => {
    await showShared({ hash: await makeUrl('え', 74) });
    const { machine, opening, look } = await readAddress();
    const player = createPlayer(machine.movement, { opening });
    const of = (text: string) => addressOf(machine, { state: 'ready', text }, player, look, 'fit');
    const made = of('1.A');
    if (typeof made === 'string') throw new Error(made);
    const room = 16_000 - made.address.length;
    expect([made.address.startsWith('http'), of(`1.A${'A'.repeat(room)}`), of(`1.A${'A'.repeat(room + 1)}`)]).toEqual([true, { address: expect.stringMatching(/^.{16000}$/) }, 'too-large']);
  });

  it('縮められないブラウザーでは、わけを出す。ほかは使える', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    show();
    build();
    rewrite((now) => (now.name = 'x'));
    run();
    await packed();
    await act(async () => press(ja.share.copy));
    expect(status()).toContain(ja.share.cannotPack);
  });
});

describe('日本語と英語（UI-08）', () => {
  it.each(['ja', 'en'] as const)('%s: どの部品の欄にも、数でない値や、抜けた文が無い', (language) => {
    const words = BUILD_TEXTS[language];
    for (const id of ['small-second-1', 'quartz-1'] as const) {
      localStorage.clear();
      show({ language });
      choose(id);
      build(language);
      wait();
      const list = document.querySelector(`[aria-label="${words.parts.choose}"]`)!;
      const names = buttonNames(list);
      expect(names.length).toBeGreaterThan(10);
      for (const [index, name] of names.entries()) {
        fireEvent.click(list.querySelectorAll('button')[index]!);
        const { textContent } = document.body;
        expect([name, /undefined|NaN|null|\[object|Infinity/.exec(textContent)?.[0]]).toEqual([name, undefined]);
        if (language === 'en') expect([name, /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]+/.exec(textContent.replace(/日本語/g, ''))?.[0]]).toEqual([name, undefined]);
        for (const input of document.querySelectorAll('input[type="text"]')) expect([name, document.querySelectorAll(`label[for="${input.id}"]`).length, document.querySelectorAll(`#${input.id}`).length]).toEqual([name, 1, 1]);
      }
      cleanup();
    }
  });

  it('言語を替えたら、出ている知らせの文も替わる（付録 B.37 の C10）', () => {
    show();
    build();
    press(t.copy);
    expect(status()).toContain(t.notices.same('スモールセコンド'));
    press('EN');
    expect(status()).toEqual([BUILD_TEXTS.en.notices.same('Small seconds'), BUILD_TEXTS.en.check.able]);
  });

  it('同じ ID の部品がいくつあっても、見分けられる名前で並べる（付録 B.37 の C9）', () => {
    show();
    build();
    rewrite((now) => now.parts.push({ ...part(now, 'third-wheel') }, { ...part(now, 'third-wheel') }));
    const list = checks();
    expect([list.length, new Set(list).size, list.every((each) => each.includes('ID "third-wheel" の部品が、2 つ以上あります。'))]).toEqual([2, 2, true]);
    press(t.tabs.parts);
    const names = buttonNames(document.querySelector(`[role="group"][aria-label="${t.parts.choose}"]`)!);
    expect(new Set(names).size).toBe(names.length);
  });

  it('歯車でない部品がいくつあっても、一覧と欄で見分けられる。ID が同じでも、違っても、空でも（付録 B.38 の RB-4）', () => {
    show();
    choose('quartz-1');
    build();
    const names = (): readonly string[] => buttonNames(document.querySelector(`[role="group"][aria-label="${t.parts.choose}"]`)!);
    press(t.tabs.parts);
    expect(names()).toEqual(expect.arrayContaining(['電池', '水晶']));
    rewrite((now) => {
      for (const id of ['battery', 'crystal', 'coil']) now.parts.push({ ...part(now, id) }, { ...part(now, id), id: `${id}-2` }, { ...part(now, id), id: '' });
    });
    press(t.tabs.parts);
    const list = names();
    expect(new Set(list).size).toBe(list.length);
    expect(list).toEqual(expect.arrayContaining(['電池〔battery、1 番目の部品〕', '電池〔battery-2〕', expect.stringMatching(/^電池〔\d+ 番目の部品〕$/)]));
    const at = json().parts.findLastIndex(({ id }: { id: string }) => id === 'battery') + 1;
    press(t.tabs.parts);
    press(`電池〔battery、${at} 番目の部品〕`);
    expect(document.querySelector('fieldset legend')!.textContent).toBe(`電池 battery、${at} 番目の部品`);
  });

  it('言語を替えても、作りかけと、開いている欄はそのまま', () => {
    show();
    build();
    press('三番車');
    press('EN');
    expect(button('Third wheel').getAttribute('aria-pressed')).toBe('true');
    expect(buttonNames()).toContain('Run this movement');
  });
});

describe('自分の機構の文（BLD-09・P56）', () => {
  it('変えたかもしれない値に、資料の出典を付けない', async () => {
    show({ layout: 'all' });
    choose('quartz-1');
    press('コイル');
    const model = document.body.textContent;
    press('コイル');
    build();
    rewrite((now) => (now.name = '私の'));
    run();
    press('コイル');
    expect([model.includes('（資料）'), model.includes('（見積もり）')]).toEqual([true, true]);
    expect(/（資料）|（見積もり）|（仮）|仮の値/.exec(document.body.textContent)).toBeNull();
  });
});
