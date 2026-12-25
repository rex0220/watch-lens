import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toNumber } from '../src/engine';
import { SAMPLE_IDS, sampleMovement } from '../src/samples';
import { HELP_TEXTS, type HelpTopic, type Language, LANGUAGES, type ScreenRow, type Text, TEXTS } from '../src/text';
import { CLOSED_HELP, HELP_TABS, helpParts, helpPlace, helpTop, README_URLS, screenRows, tabAfterKey, topicOf } from '../src/ui/model/help';
import { LAYOUTS, MODES } from '../src/ui/model/look';
import { partKeys, partName } from '../src/ui/model/parts';

// 使い方の案内の文と決まり（HLP-02・03・06・08、docs/architecture.md 5.18）。ダイアログは tests/ui/help-dialog.test.tsx。

const languages = Object.keys(LANGUAGES) as Language[];
const JAPANESE = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/;
/** ボタンの頭の印は、案内では省く */
const bare = (text: string): string => text.replace(/^[▶⏸] /, '');

/** 文字だけを、鍵の道と組にして並べる */
function stringsOf(value: unknown, path = ''): (readonly [path: string, text: string])[] {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) => stringsOf(inner, path === '' ? key : `${path}.${key}`));
}
const namesIn = (text: string): readonly string[] => helpParts(text).flatMap(({ kind, text: part }) => (kind === 'name' ? [part] : []));

/** 画面にある名前と、その鍵。部品とモデルの名前は、機構に書いた名前を鍵にする。同じ文字の鍵は、いくつもある */
function screenNames(language: Language): ReadonlyMap<string, ReadonlySet<string>> {
  const text: Text = TEXTS[language];
  const movements = SAMPLE_IDS.map(sampleMovement);
  const entries: readonly (readonly [key: string, name: string])[] = [
    ...stringsOf(text).map(([key, name]) => [key, bare(name)] as const),
    ...stringsOf(HELP_TEXTS[language].tabs).map(([key, name]) => [`help.${key}`, name] as const),
    ...movements.flatMap(({ name, bodies }) => [name, ...bodies.map((body) => body.name)]).map((name) => [`name.${name}`, text.name(name)] as const),
  ];
  const names = new Map<string, Set<string>>();
  for (const [key, name] of entries) names.set(name, (names.get(name) ?? new Set()).add(key));
  return names;
}
const NAMES: Readonly<Record<Language, ReadonlyMap<string, ReadonlySet<string>>>> = { ja: screenNames('ja'), en: screenNames('en') };

/** 案内の、すべての「はじめに」と「画面の見かた」の画面。「眺める」に、配置は無い */
const SCREENS = [false, true].flatMap((timing) =>
  MODES.filter((mode) => !(timing && mode === 'lab')).flatMap((mode) => (mode === 'enjoy' ? (['fit'] as const) : LAYOUTS).map((layout) => ({ mode, timing, layout }))),
);

describe('案内の文（HLP-06）', () => {
  it('日本語と英語で、鍵と、行と手順の数がそろい、空の文が無い', () => {
    const [ja, en] = languages.map((language) => stringsOf(HELP_TEXTS[language]));
    expect(en!.map(([path]) => path)).toEqual(ja!.map(([path]) => path));
    expect([...ja!, ...en!].filter(([, text]) => text.trim() === '')).toEqual([]);
    expect(ja!.length).toBeGreaterThan(200);
  });

  it.each(languages)('%s: [名前] は、どれも画面にある', (language) => {
    const missing = stringsOf(HELP_TEXTS[language]).flatMap(([path, text]) => namesIn(text).filter((name) => !NAMES[language].has(name)).map((name) => `${path}: ${name}`));
    expect(missing).toEqual([]);
  });

  it('対になる文は、同じ項目を漏れなく指す', () => {
    const [ja, en] = languages.map((language) => stringsOf(HELP_TEXTS[language]).map(([path, text]) => ({ path, marks: namesIn(text).map((name) => ({ name, keys: NAMES[language].get(name)! })) })));
    type Mark = (typeof ja & object)[number]['marks'][number];
    const alone = (from: readonly Mark[], others: readonly Mark[]): readonly string[] => from.filter(({ keys }) => !others.some((other) => [...keys].some((key) => other.keys.has(key)))).map(({ name }) => name);
    const wrong = ja!.flatMap(({ path, marks }, i) => [...alone(marks, en![i]!.marks), ...alone(en![i]!.marks, marks)].map((name) => `${path}: ${name}`));
    expect(wrong).toEqual([]);
  });

  it('印は閉じていて、見出しと題には無い。英語の文に、日本語が残っていない', () => {
    for (const language of languages) {
      const all = stringsOf(HELP_TEXTS[language]);
      expect(all.filter(([, text]) => helpParts(text).some(({ kind, text: part }) => kind === 'text' && /[`[\]{}]/.test(part)))).toEqual([]);
      const plain = all.filter(([path]) => /^(?:open|close|tabList|titles|tabs|links)\b|\.heading$/.test(path));
      expect(plain.length).toBeGreaterThan(25);
      expect(plain.filter(([, text]) => helpParts(text).some(({ kind }) => kind !== 'text'))).toEqual([]);
    }
    expect(stringsOf(HELP_TEXTS.en).filter(([, text]) => JAPANESE.test(text))).toEqual([]);
  });

  it('並べて描くときに見分ける文が、重ならない', () => {
    for (const language of languages) {
      const { start, time, models, parts, words } = HELP_TEXTS[language];
      const lists: readonly (readonly string[])[] = [
        ...Object.values(start.steps).map((steps) => steps.map(([action]) => action)),
        start.notes,
        ...[time, models, parts, words].flatMap((sections) => [sections.map(({ heading }) => heading), ...sections.map(({ rows }) => rows.map(([name]) => name))]),
      ];
      for (const list of lists) expect(new Set(list).size).toBe(list.length);
    }
  });
});

describe('案内の中身（HLP-02・HLP-03）', () => {
  it('モデルの特長は、選ぶ欄の 5 つと同じ順で、どれにも見どころがある', () => {
    for (const language of languages) {
      const { rows } = HELP_TEXTS[language].models[0]!;
      expect(rows.map(([name]) => name)).toEqual(SAMPLE_IDS.map((id) => `[${TEXTS[language].name(sampleMovement(id).name)}]`));
      expect(rows.filter((row) => row[2] === undefined)).toEqual([]);
    }
  });

  it('モデルの特長の数は、機構の値と同じ', () => {
    const movements = SAMPLE_IDS.map(sampleMovement);
    const [small, , low, eight, stopwatch] = movements;
    const texts = languages.map((language) => HELP_TEXTS[language].models[0]!.rows.map(([, text]) => text));
    const beats = movements.map(({ beatsPerHour }) => beatsPerHour / 3600);
    expect(beats).toEqual([8, 8, 5, 8, 5]);
    for (const index of [0, 2, 3, 4]) {
      expect(texts[0]![index]).toContain(`1 秒に ${beats[index]} ビート`);
      expect(texts[1]![index]).toContain(`${beats[index]} beats per second`);
    }
    expect([small!.escapement.wheel.teeth, low!.escapement.wheel.teeth]).toEqual([20, 15]);
    expect(low!.escapement.balance.inertia / small!.escapement.balance.inertia).toBeCloseTo(4, 9);
    /** 香箱が 1 回転する時間（時） */
    const barrelHours = ({ springBody, bodies, beatsPerHour }: (typeof movements)[number]): number => 1 / Math.abs(toNumber(bodies[springBody]!.rate)) / beatsPerHour;
    expect([small!, low!, eight!, stopwatch!].map(barrelHours).map((hours) => Math.round(hours * 1e6) / 1e6)).toEqual([6, 6, 24, 6]);
  });

  it('どのモデルで選べる部品も、すべて「部品の役割」にある', () => {
    for (const language of languages) {
      const told = new Set(HELP_TEXTS[language].parts.flatMap(({ rows }) => rows.flatMap(([name]) => namesIn(name))));
      const parts = SAMPLE_IDS.map(sampleMovement).flatMap((movement) => partKeys(movement).map((key) => partName(movement, key, TEXTS[language])));
      expect(new Set(parts).size).toBeGreaterThan(17);
      expect([...new Set(parts)].filter((name) => !told.has(name))).toEqual([]);
    }
  });

  it('「画面の見かた」の行は、表示と配置で決まる', () => {
    const drawings = 'views stances layers';
    expect(SCREENS.map(({ mode, timing, layout }) => [mode, timing, layout, screenRows(mode, timing, layout).join(' ')])).toEqual([
      ['learn', false, 'fit', `stage figures ${drawings} clock meters part force energy layout`],
      ['learn', false, 'all', `stage ${drawings} clock meters part force energy layout`],
      ['lab', false, 'fit', `faults timegrapher jumps stage figures ${drawings} clock meters energy part layout`],
      ['lab', false, 'all', `faults timegrapher jumps stage ${drawings} clock meters energy part force layout`],
      ['enjoy', false, 'fit', 'enjoyViews stances sound fullscreen notice'],
      ['learn', true, 'fit', `button stage figures ${drawings} timing meters part force energy layout`],
      ['learn', true, 'all', `button stage ${drawings} timing meters part force energy layout`],
      ['enjoy', true, 'fit', 'button enjoyViews stances sound fullscreen'],
    ]);
    // どの行も、どこかの画面で出る
    const used = new Set<ScreenRow>(SCREENS.flatMap(({ mode, timing, layout }) => screenRows(mode, timing, layout)));
    expect([...used].sort()).toEqual(Object.keys(HELP_TEXTS.ja.screen.rows).sort());
  });

  it('「はじめに」は、ストップウォッチなら、表示によらずその手順', () => {
    expect(SCREENS.map(({ mode, timing }) => topicOf(mode, timing))).toEqual(['learn', 'learn', 'lab', 'lab', 'enjoy', 'stopwatch', 'stopwatch', 'stopwatch'] satisfies HelpTopic[]);
  });

  it('くわしい説明は、画面の言語の README', () => {
    for (const language of languages) {
      const name = README_URLS[language].replace('https://github.com/rex0220/watch-lens/blob/main/', '');
      expect(existsSync(new URL(`../${name}`, import.meta.url))).toBe(true);
      expect(name).toBe(language === 'ja' ? 'README.ja.md' : 'README.md');
    }
  });
});

describe('案内の決まり（HLP-05）', () => {
  it('← → は端で回り、Home と End は端へ。ほかのキーでは移らない', () => {
    const [first, last] = [HELP_TABS[0], HELP_TABS.at(-1)!];
    expect(HELP_TABS.map((tab) => tabAfterKey(tab, 'ArrowRight'))).toEqual([...HELP_TABS.slice(1), first]);
    expect(HELP_TABS.map((tab) => tabAfterKey(tab, 'ArrowLeft'))).toEqual([last, ...HELP_TABS.slice(0, -1)]);
    expect([tabAfterKey('time', 'Home'), tabAfterKey('time', 'End'), tabAfterKey('time', 'ArrowDown'), tabAfterKey('time', 'constructor')]).toEqual([first, last, null, null]);
  });

  it('モデル・表示・配置・言語・タブのどれか 1 つでも違えば、頭から', () => {
    const place = helpPlace('stopwatch-1', 'learn', 'fit', 'ja', 'start');
    const view = { ...CLOSED_HELP, place, top: 120 };
    expect(helpTop(view, place)).toBe(120);
    const others = [
      helpPlace('small-second-1', 'learn', 'fit', 'ja', 'start'),
      helpPlace('stopwatch-1', 'enjoy', 'fit', 'ja', 'start'),
      helpPlace('stopwatch-1', 'learn', 'all', 'ja', 'start'),
      helpPlace('stopwatch-1', 'learn', 'fit', 'en', 'start'),
      helpPlace('stopwatch-1', 'learn', 'fit', 'ja', 'words'),
    ];
    expect(others.map((other) => helpTop(view, other))).toEqual([0, 0, 0, 0, 0]);
    expect(helpTop(CLOSED_HELP, place)).toBe(0);
  });

  it('文を、印で部品に分ける。閉じていない印と、HTML の形は、ただの文字', () => {
    expect(helpParts('まず [Step]、次に {Esc}。`a[0]{b}` を打つ')).toEqual([
      { kind: 'text', text: 'まず ' },
      { kind: 'name', text: 'Step' },
      { kind: 'text', text: '、次に ' },
      { kind: 'key', text: 'Esc' },
      { kind: 'text', text: '。' },
      { kind: 'code', text: 'a[0]{b}' },
      { kind: 'text', text: ' を打つ' },
    ]);
    expect(helpParts('[名前')).toEqual([{ kind: 'text', text: '[名前' }]);
    expect(helpParts('<b>&amp;</b>')).toEqual([{ kind: 'text', text: '<b>&amp;</b>' }]);
    expect(helpParts('')).toEqual([]);
  });
});

describe('「見本」から「モデル」へ（HLP-08）', () => {
  /** 辞書の文字と、文を作る関数の返す文 */
  const written = (value: unknown, path = ''): (readonly [string, string])[] => {
    if (typeof value === 'function') return [[path, String((value as (...args: unknown[]) => unknown)(...Array.from({ length: value.length }, (_, i) => `<${i}>`)))]];
    if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, inner]) => written(inner, path === '' ? key : `${path}.${key}`));
    return [[path, String(value)]];
  };

  it('画面の文と案内と README に、「見本」「sample」が無い（README のパスは除く）', () => {
    const readme = (name: string): string => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8').replaceAll('[`src/samples/`](src/samples/)', '');
    const texts = [...languages.flatMap((language) => [...written(TEXTS[language]), ...stringsOf(HELP_TEXTS[language])]), ...['README.md', 'README.ja.md'].map((name) => [name, readme(name)] as const)];
    expect(texts.filter(([, text]) => /見本|sample/i.test(text)).map(([path]) => path)).toEqual([]);
  });

  it('画面の「モデル」は、選ぶ時計だけを指す', () => {
    const uses = ['button.notes.zero', 'controls.timing.reset', 'lab.barred', 'lab.renewNote', 'sample', 'share.problems.unknown-sample'];
    for (const language of languages) expect(written(TEXTS[language]).filter(([, text]) => /モデル|\bmodels?\b/i.test(text)).map(([path]) => path).sort()).toEqual(uses);
  });
});
