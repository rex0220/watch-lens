import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { beatFrom, DEFAULT_HISTORY_LIMIT, initialState, inspect, type MechanicalMovement, type MechanicalReading, toNumber } from '../src/engine';
import { MECHANICAL_IDS, SAMPLE_IDS, sampleMovement } from '../src/samples';
import { BUILD_TEXTS, HELP_TEXTS, type HelpTopic, type Language, LANGUAGES, type ScreenRow, TEXTS, textsFor } from '../src/text';
import { CLOSED_HELP, HELP_TABS, type HelpModel, helpModel, helpParts, helpPlace, helpTop, README_URLS, screenRows, startSteps, tabAfterKey, topicOf } from '../src/ui/model/help';
import { LAYOUTS, MODES } from '../src/ui/model/look';
import { partKeys, partName } from '../src/ui/model/parts';
import { createPlayer } from '../src/ui/model/player';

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
  const text = TEXTS[language];
  const movements = SAMPLE_IDS.map((id) => sampleMovement(id));
  const entries: readonly (readonly [key: string, name: string])[] = [
    // クオーツのときだけ替わる文も、同じ鍵に入れる
    ...[text, textsFor(language, 'quartz')].flatMap((each) => stringsOf(each).map(([key, name]) => [key, bare(name)] as const)),
    ...stringsOf(BUILD_TEXTS[language]).map(([key, name]) => [`build.${key}`, bare(name)] as const),
    ...stringsOf(HELP_TEXTS[language].tabs).map(([key, name]) => [`help.${key}`, name] as const),
    ...movements.flatMap(({ name, bodies }) => [name, ...bodies.map((body) => body.name)]).map((name) => [`name.${name}`, text.name(name)] as const),
  ];
  const names = new Map<string, Set<string>>();
  for (const [key, name] of entries) names.set(name, (names.get(name) ?? new Set()).add(key));
  return names;
}
const NAMES: Readonly<Record<Language, ReadonlyMap<string, ReadonlySet<string>>>> = { ja: screenNames('ja'), en: screenNames('en') };

/** 案内の、すべての「はじめに」と「画面の見かた」の画面。「作る」と「眺める」に、配置は無い */
const SCREENS = (['clock', 'stopwatch', 'quartz'] as const satisfies readonly HelpModel[]).flatMap((model) =>
  MODES.filter((mode) => model !== 'stopwatch' || mode !== 'lab').flatMap((mode) => (mode === 'build' || mode === 'enjoy' ? (['fit'] as const) : LAYOUTS).map((layout) => ({ mode, model, layout }))),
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
        ...SCREENS.map(({ mode, model }) => startSteps(start, mode, model).map(([action]) => action)),
        start.notes,
        ...[time, models, parts, words].flatMap((sections) => [sections.map(({ heading }) => heading), ...sections.map(({ rows }) => rows.map(([name]) => name))]),
      ];
      for (const list of lists) expect(new Set(list).size).toBe(list.length);
    }
  });
});

describe('案内の中身（HLP-02・HLP-03）', () => {
  it('モデルの特長は、選ぶ欄の 6 つと同じ順で、どれにも見どころがある', () => {
    for (const language of languages) {
      const { rows } = HELP_TEXTS[language].models[0]!;
      expect(rows.map(([name]) => name)).toEqual(SAMPLE_IDS.map((id) => `[${TEXTS[language].name(sampleMovement(id).name)}]`));
      expect(rows.filter((row) => row[2] === undefined)).toEqual([]);
    }
  });

  /** 軸が 1 回転する時間（時） */
  const hoursOf = ({ bodies, beatsPerHour }: MechanicalMovement, index: number): number => 1 / Math.abs(toNumber(bodies[index]!.rate)) / beatsPerHour;

  it('モデルの特長と見どころの数は、機構から求めた値と同じ', () => {
    const [small, sweep, low, eight, stopwatch] = MECHANICAL_IDS.map(sampleMovement) as [MechanicalMovement, MechanicalMovement, MechanicalMovement, MechanicalMovement, MechanicalMovement];
    const beats = (movement: MechanicalMovement): number => movement.beatsPerHour / 3600;
    const barrel = (movement: MechanicalMovement): number => Math.round(hoursOf(movement, movement.springBody) * 1e6) / 1e6;
    const full = (movement: MechanicalMovement): MechanicalReading => inspect(movement, initialState(movement));
    /** 満巻きで動く時間（時） */
    const lasting = (movement: MechanicalMovement): number => toNumber(full(movement).remaining) * barrel(movement);
    /** 1 日動かした後の振り角（度）。落ち着くのは早いので、30 分前から動かす */
    const afterDay = (movement: MechanicalMovement): number => {
      const beat = 23.5 * movement.beatsPerHour;
      const player = createPlayer(movement, { opening: { state: { ...initialState(movement), beat }, place: { stage: 0, part: 0 } } });
      player.setAnimated(false);
      for (let count = 0; count < movement.beatsPerHour / 2; count += 1) player.step();
      return inspect(movement, player.record.state).amplitude;
    };
    // 文では「4 倍」「four」「1/5」と書いているもの
    const { escapement } = small;
    expect(low.escapement.balance.inertia / escapement.balance.inertia).toBeCloseTo(4, 9);
    expect([barrel(eight) / barrel(small), full(eight).springTorque / full(small).springTorque].map((times) => Math.round(times * 1e6) / 1e6)).toEqual([4, 4]);
    expect([low, stopwatch].map(beats)).toEqual([5, 5]);
    const day = lasting(eight) / 24;
    const [start, end, plain] = [full(eight).amplitude, afterDay(eight), afterDay(small)].map((angle) => angle.toFixed(0));
    const dial = (kind: string): number => hoursOf(stopwatch, full(stopwatch).hands.find((hand) => hand.kind === kind)!.body) * 60;
    const [seconds, minutes] = [Math.round(dial('second') * 60), Math.round(dial('minute'))];
    const numbers: Readonly<Record<Language, readonly (readonly string[])[]>> = {
      ja: [
        [`1 秒に ${beats(small)} ビート`, `満巻きで約 ${lasting(small)} 時間`],
        [],
        [`1 秒に ${beats(low)} ビート`, 'は 4 倍で', `${escapement.wheel.teeth} 枚でなく ${low.escapement.wheel.teeth} 枚`, `約 ${lasting(low)} 時間`, '1/5 秒ずつ'],
        [`満巻きで約 ${day} 日`, `4 倍ゆっくり、${barrel(eight)} 時間で 1 回転`, '4 倍強い', `1 秒に ${beats(eight)} ビート`, `${start}° から約 ${end}°`, `スモールセコンドは約 ${plain}°`],
        [`${seconds} 秒計と ${minutes} 分計`, `1 秒に ${beats(stopwatch)} ビート`, '1/5 秒きざみ'],
      ],
      en: [
        [`${beats(small)} beats per second`, `about ${lasting(small)} hours when fully wound`],
        [],
        [`${beats(low)} beats per second`, 'four times the moment of inertia', `${low.escapement.wheel.teeth} teeth instead of ${escapement.wheel.teeth}`, `about ${lasting(low)} hours`, 'steps of 1/5 second'],
        [`about ${day} days when fully wound`, `four times slower, once in ${barrel(eight)} hours`, 'four times stronger', `${beats(eight)} beats per second`, `from ${start}° to about ${end}°`, `small seconds model drops to about ${plain}°`],
        [`a ${seconds}-second dial and a ${minutes}-minute dial`, `${beats(stopwatch)} beats per second`, 'steps of 1/5 second'],
      ],
    };
    for (const language of languages) {
      const texts = HELP_TEXTS[language].models[0]!.rows.map(([, text, look]) => `${text}\n${look}`);
      expect(numbers[language].map((each, index) => each.filter((number) => !texts[index]!.includes(number)))).toEqual([[], [], [], [], []]);
    }
    // 中三針の「歯数と動きはスモールセコンドと同じで、違うのは置き方」
    const running = ({ meshes, bodies, beatsPerHour, spring, escapement }: MechanicalMovement): unknown => [meshes.map(({ gears }) => gears.map(({ teeth }) => teeth)), bodies.map(({ rate }) => rate), beatsPerHour, spring, { ...escapement, direction: 0 }];
    expect(running(sweep)).toEqual(running(small));
  });

  it('クオーツの特長・手順・部品の数は、機構と計算から求めた値と同じ（QTZ-10）', () => {
    const movement = sampleMovement('quartz-1');
    const { battery, crystal, coil } = movement.motor;
    const state = initialState(movement);
    const beat = beatFrom(movement, state);
    if (typeof beat === 'string') throw new Error(beat);
    const fifth = movement.bodies.findIndex(({ name }) => name === '五番車');
    const frequency = crystal.frequency.toLocaleString('en-US');
    // ローターの動く時間。揺れが収まるまでの、100 分の 1 秒まで
    const moving = beat.pulse.settledAt.toFixed(2);
    const longest = Number((1.36 / beat.segments[1]!.seconds).toPrecision(2)).toString();
    const day = 86_400;
    expect([1 / Math.abs(toNumber(movement.bodies[fifth]!.rate)), 2 ** 15, movement.beatsPerHour * 24, day < DEFAULT_HISTORY_LIMIT]).toEqual([12, crystal.frequency, day, true]);
    const rowOf = (language: Language, name: string): string => {
      const { models, parts, words, time, screen, start } = HELP_TEXTS[language];
      const rows = [...models, ...parts, ...words, ...time].flatMap(({ rows: list, note = '' }) => [...list.map((row) => row.join('\n')), note]);
      const found = [...rows, ...Object.values(screen.rows).map((row) => JSON.stringify(row)), ...start.steps.quartz.map((row) => row.join('\n'))].filter((text) => text.includes(name));
      return found.join('\n');
    };
    const told: readonly (readonly [language: Language, name: string, numbers: readonly string[]])[] = [
      ['ja', '[クオーツ]', [`1 秒に ${frequency} 回`]],
      ['en', '[Quartz]', [`${frequency} times a second`]],
      ['ja', '[電池]', [`${battery.voltage} V`]],
      ['en', '[Battery]', [`${battery.voltage} V`]],
      ['ja', '[コイル]', [`${coil.turns.toLocaleString('en-US')} 回`]],
      ['en', '[Coil]', [`${coil.turns.toLocaleString('en-US')} turns`]],
      ['ja', '[五番車]', ['12 秒で 1 回転']],
      ['en', '[Fifth wheel]', ['once in 12 seconds']],
      ['ja', '延ばして表示', [`約 ${longest} 倍`, `${moving} 秒ほど`]],
      ['en', 'longer than real', [`about ${longest}×`, `about ${moving} s`]],
      ['ja', '件で収まります', [`${day.toLocaleString('en-US')} 件`]],
      ['en', 'a whole day fits', [`${day.toLocaleString('en-US')} records`]],
    ];
    for (const [language, name, numbers] of told) expect([name, numbers.filter((number) => !rowOf(language, name).includes(number))]).toEqual([name, []]);
  });

  it('部品の回る時間と、残る記録の数も、機構と決まりの値と同じ', () => {
    const movements = MECHANICAL_IDS.map(sampleMovement);
    /** その名前の軸が 1 回転する時間（分）。どのモデルでも同じ */
    const minutesOf = (name: string): readonly number[] => [
      ...new Set(movements.flatMap((movement) => movement.bodies.flatMap((body, index) => (body.name === name ? [Math.round(hoursOf(movement, index) * 60e6) / 1e6] : [])))),
    ];
    const periods = [
      ['香箱', [360, 1440], ['6 時間で 1 回転', '24 時間'], ['once in 6 hours', '24 hours']],
      ['二番車', [60], ['1 時間で 1 回転'], ['once an hour']],
      ['三番車', [7.5], ['7.5 分で 1 回転'], ['once in 7.5 minutes']],
      ['四番車', [1], ['1 分で 1 回転'], ['once a minute']],
      ['筒車', [720], ['12 時間で 1 回転'], ['once in 12 hours']],
      ['分計車', [30], ['30 分で 1 回転'], ['once in 30 minutes']],
    ] as const;
    for (const [name, minutes, ja, en] of periods) {
      expect([name, minutesOf(name)]).toEqual([name, minutes]);
      for (const [language, numbers] of [['ja', ja], ['en', en]] as const) {
        const row = HELP_TEXTS[language].parts.flatMap(({ rows }) => rows).find(([names]) => namesIn(names).includes(TEXTS[language].name(name)))!;
        expect([name, language, numbers.filter((number) => !row[1].includes(number))]).toEqual([name, language, []]);
      }
    }
    expect(DEFAULT_HISTORY_LIMIT / movements[0]!.beatsPerHour).toBeCloseTo(3.5, 1);
    const notes = languages.map((language) => HELP_TEXTS[language].time[1]!.note!);
    const count = DEFAULT_HISTORY_LIMIT.toLocaleString('en-US');
    expect([notes[0]!.includes(`${count} 件`), notes[0]!.includes('約 3 時間半'), notes[1]!.includes(`${count} records`), notes[1]!.includes('three and a half hours')]).toEqual([true, true, true, true]);
  });

  it('どのモデルで選べる部品も、すべて「部品の役割」にある', () => {
    for (const language of languages) {
      const told = new Set(HELP_TEXTS[language].parts.flatMap(({ rows }) => rows.flatMap(([name]) => namesIn(name))));
      const parts = SAMPLE_IDS.map((id) => sampleMovement(id)).flatMap((movement) => partKeys(movement).map((key) => partName(movement, key, textsFor(language, movement.kind))));
      expect(new Set(parts).size).toBeGreaterThan(17);
      expect([...new Set(parts)].filter((name) => !told.has(name))).toEqual([]);
    }
  });

  it('「画面の見かた」の行は、表示と配置で決まる', () => {
    const drawings = 'views stances layers';
    const motor = 'motor views stances motorLayers clock power';
    const build = 'run undo copy draft contents json ask checks figuresOf files saved';
    expect(SCREENS.map(({ mode, model, layout }) => [mode, model, layout, screenRows(mode, model, layout).join(' ')])).toEqual([
      ['learn', 'clock', 'fit', `stage figures ${drawings} clock meters part force energy layout`],
      ['learn', 'clock', 'all', `stage ${drawings} clock meters part force energy layout`],
      ['lab', 'clock', 'fit', `faults timegrapher jumps stage figures ${drawings} clock meters energy part layout`],
      ['lab', 'clock', 'all', `faults timegrapher jumps stage ${drawings} clock meters energy part force layout`],
      ['build', 'clock', 'fit', build],
      ['enjoy', 'clock', 'fit', 'enjoyViews stances sound fullscreen demo notice'],
      ['learn', 'stopwatch', 'fit', `button stage figures ${drawings} timing meters part force energy layout`],
      ['learn', 'stopwatch', 'all', `button stage ${drawings} timing meters part force energy layout`],
      ['build', 'stopwatch', 'fit', build],
      ['enjoy', 'stopwatch', 'fit', 'button enjoyViews stances sound fullscreen demo'],
      ['learn', 'quartz', 'fit', `stage stretch motorFigures ${motor} part motorForce uses layout`],
      ['learn', 'quartz', 'all', `stage stretch ${motor} part motorForce uses layout`],
      ['lab', 'quartz', 'fit', `trial pulses stage stretch motorFigures ${motor} uses part layout`],
      ['lab', 'quartz', 'all', `trial pulses stage stretch ${motor} uses part motorForce layout`],
      ['build', 'quartz', 'fit', build],
      ['enjoy', 'quartz', 'fit', 'motorViews stances sound fullscreen demo trialNotice'],
    ]);
    // どの行も、どこかの画面で出る
    const used = new Set<ScreenRow>(SCREENS.flatMap(({ mode, model, layout }) => screenRows(mode, model, layout)));
    expect([...used].sort()).toEqual(Object.keys(HELP_TEXTS.ja.screen.rows).sort());
  });

  it('「はじめに」は、「作る」ならモデルによらずその手順。ほかは、ストップウォッチなら表示によらずその手順で、クオーツは「試す」だけ別', () => {
    const topics = ['learn', 'learn', 'lab', 'lab', 'build', 'enjoy', 'stopwatch', 'stopwatch', 'build', 'stopwatch', 'quartz', 'quartz', 'quartzLab', 'quartzLab', 'build', 'quartz'] satisfies HelpTopic[];
    expect(SCREENS.map(({ mode, model }) => topicOf(mode, model))).toEqual(topics);
    expect(SAMPLE_IDS.map((id) => helpModel(sampleMovement(id)))).toEqual(['clock', 'clock', 'clock', 'clock', 'stopwatch', 'quartz']);
  });

  it('デモの手順は、「眺める」のときだけ、どの種類の時計にも出る。機械式の時計では、「学ぶ」へ戻る終わりの手順の前、ほかは終わり（HLP-03・DEM-11）', () => {
    const told = { ja: ['[眺める] で、[デモ] を押す', '[学ぶ] を選んで、[Pause] を押す'], en: ['In [Watch], press [Demo]', 'Choose [Learn] and press [Pause]'] } as const;
    for (const language of languages) {
      const { start } = HELP_TEXTS[language];
      const [demo, back] = told[language];
      const lists = SCREENS.map(({ mode, model }) => [mode, model, startSteps(start, mode, model).map(([action]) => action)] as const);
      const ends = lists.filter(([mode]) => mode === 'enjoy').map(([, model, list]) => [model, list.length, list.indexOf(demo), list.at(-1)]);
      expect(ends).toEqual([['clock', 6, 4, back], ['stopwatch', 6, 5, demo], ['quartz', 10, 9, demo]]);
      expect(lists.filter(([mode, , list]) => mode !== 'enjoy' && list.includes(demo))).toEqual([]);
      // ほかの手順は、抜けも、入れ替わりもしない
      for (const [mode, model, list] of lists) expect(list.filter((action) => action !== demo)).toEqual(start.steps[topicOf(mode, model)].map(([action]) => action));
    }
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
    const uses = ['button.notes.zero', 'controls.timing.reset', 'enjoy.demoNote', 'lab.renewNote', 'sample', 'share.problems.unknown-sample'];
    for (const language of languages) expect(written(TEXTS[language]).filter(([, text]) => /モデル|\bmodels?\b/i.test(text)).map(([path]) => path).sort()).toEqual(uses);
    for (const language of languages) expect(written(textsFor(language, 'quartz')).filter(([, text]) => /モデル|\bmodels?\b/i.test(text)).map(([path]) => path).sort()).toEqual(uses);
  });
});
