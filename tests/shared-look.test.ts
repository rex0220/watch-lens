import { describe, expect, it } from 'vitest';
import { type FaultChange, KNOBS } from '../src/engine';
import { isSampleId, MECHANICAL_IDS, type MechanicalId, type SampleId, sampleMovement } from '../src/samples';
import { decodeShare, encodeShare } from '../src/share';
import { ENJOY_VIEWS, type Figure, FIGURES, FIRST_LAYERS, LAB_VALUES, LAYERS, type Layers, layersIn, LAYOUTS, STANCES, VALUES, VIEWS } from '../src/ui/model/look';
import { dialOf, handAngle } from '../src/ui/model/dial';
import { comparison } from '../src/ui/model/lab';
import { bounded, FIRST_ORBITS, GAPS, LIMIT } from '../src/ui/model/orbit';
import { partKeys } from '../src/ui/model/parts';
import { createPlayer, type MechanicalPlayer } from '../src/ui/model/player';
import { FIRST_SAMPLE, fresh, LAYER_DIGITS, openShared, type SharedLook, shareText } from '../src/ui/model/shared-look';
import { FRONT } from '../src/ui/model/turntable';
import { TEXTS } from '../src/text';
import { CLOCK_IDS, mechanicalSample, randomNumbers } from './helpers';

// 共有 URL の見え方と、故障を入れる前の時計（SHR-01〜03・LAB-10、docs/architecture.md 5.19）

const always = () => true;
const LOSE = { tooth: { type: 'tooth', mesh: 2 }, fork: { type: 'remove', part: 'fork' }, click: { type: 'remove', part: 'click' } } as const satisfies Readonly<Record<string, FaultChange>>;
const magnet = (level: number): FaultChange => ({ type: 'knob', knob: 'magnet', level });
const make = (sample: MechanicalId = 'small-second-1'): MechanicalPlayer => {
  const player = createPlayer(sampleMovement(sample));
  player.setAnimated(false);
  player.setSpeed(1);
  return player;
};
const ran = (player: MechanicalPlayer, seconds: number): MechanicalPlayer => {
  player.run();
  for (let i = Math.round(seconds * 50); i > 0; i -= 1) player.advance(0.02, always);
  player.pause();
  return player;
};
const first = (faulty = false, figure: Figure = 'both'): SharedLook => ({ ...fresh(figure).look, mode: faulty ? 'lab' : 'learn' });
const write = (player: MechanicalPlayer, look: SharedLook, sample: SampleId = FIRST_SAMPLE): string => shareText(sample, player, look, 'both', 'fit')!;
const problem = (text: string): string => openShared(text, 'both').problem ?? 'ok';
const swap = (text: string, key: string, value: string): string => text.replace(new RegExp(`(^|&)${key}=[^&]*`), `$1${key}=${value}`);

/** 故障を入れて動かした時計。つまみ、歯、アンクルの順 */
const broken = (): MechanicalPlayer => {
  const player = ran(make(), 2.05);
  player.setFault(magnet(3));
  ran(player, 1.03);
  player.setFault(LOSE.tooth);
  ran(player, 1.03);
  player.setFault(LOSE.fork);
  return ran(player, 0.5);
};
const PLAIN = write(ran(make(), 2.05), first());
const STOPWATCH = write(make('stopwatch-1'), first(), 'stopwatch-1');
const BROKEN = write(broken(), first(true));
/** 版 4〜6 にする */
const upgraded = (text: string): string => text.replace(/^v=(\d)/, (_, v: string) => `v=${Number(v) > 3 ? v : Number(v) + 3}`);

describe('版（SHR-01）', () => {
  it('見え方が初めのままで、故障が無ければ、前からの版で、見え方を渡さないときと同じ文字になる', () => {
    for (const sample of MECHANICAL_IDS) {
      const player = make(sample);
      if (sample === 'stopwatch-1') player.press('start');
      else ran(player, 1.03);
      const text = write(player, first(), sample);
      expect(text).toBe(encodeShare({ sample, state: player.record.state, place: player.place }));
      expect(text).toMatch(sample === 'stopwatch-1' ? /^v=2&/ : /^v=1&/);
      expect(openShared(text, 'watch')).toEqual({ sample, opening: { state: player.record.state, place: player.place }, look: first(false, 'watch'), problem: null });
    }
  });

  it('故障の無い時計に、故障の前の時計を渡しても書かない', () => {
    const player = ran(make(), 2.05);
    const shared = { sample: FIRST_SAMPLE, state: player.record.state, place: player.place };
    expect(encodeShare({ ...shared, clean: { state: player.record.state, place: player.place } })).toBe(encodeShare(shared));
  });

  it('前からの版の、故障のある URL は「試す」で開く。故障の前の時計は無い', () => {
    const player = broken();
    const old = encodeShare({ sample: FIRST_SAMPLE, state: player.record.state, place: player.place })!;
    expect(old).toMatch(/^v=3&/);
    const opened = openShared(old, 'both');
    expect([opened.look, opened.opening!.clean]).toEqual([first(true), undefined]);
    // そのままコピーすれば、前からの版のまま。見え方を足すと、`before` の無い v=6 になる
    const again = createPlayer(mechanicalSample(FIRST_SAMPLE), { opening: opened.opening });
    expect(write(again, opened.look)).toBe(old);
    const looked = write(again, { ...opened.look, view: 'train' });
    expect([looked.startsWith('v=6&'), looked.includes('before='), problem(looked)]).toEqual([true, false, 'ok']);
  });

  // 公開した後は、この文字と結果を変えない（5.9・5.19）
  it.each([
    ['v=4&m=small-second-1&beat=16&wound=336&hands=0&swing=4.9563383447775236&elapsed=2.000104877502748&stage=0&part=0.6770971965737278&figure=watch&view=train&layers=11110000&pick=body-2&value=meters', 1, null],
    ['v=5&m=stopwatch-1&beat=0&wound=336&swing=2.6179938779914944&elapsed=0&pushes=0&from=0,2.6179938779914944,0&zero=0,0,0,0&stage=0&part=0&stance=solid&orbit=-12.5,40,8&back=1&layers=11010111&pick=hammer', 1, null],
    ['v=6&m=small-second-1&beat=28&wound=336&hands=0&swing=4.8328319904918295&elapsed=3.4956780092458244&faults=0,0,0,3,0,1,0&train=12413,0.6518892793469604,4427.905553742636&before=16,336,0,4.9563383447775236,2.000104877502748,0,0.6770971965737278&stage=4&part=0.6756048209769874&stance=spread&orbit=45,25,28&pick=fork', 0, { stance: 'spread', back: false, orbit: { yaw: 45, pitch: 25, gap: 28 } }],
  ] as const)('書式: %s', (text, count, facing) => {
    const { sample, opening, look, problem: why } = openShared(text, 'both');
    expect([why, Object.values(look.layers.usual).filter((on) => !on).length > 0]).toEqual([null, true]);
    if (facing !== null) expect([look.facing, look.selected, opening!.clean!.state.beat]).toEqual([facing, 'fork', 16]);
    expect(count === 1).toBe(opening!.clean === undefined);
    const player = createPlayer(mechanicalSample(sample), { opening });
    expect(write(player, look, sample)).toBe(text);
  });

  // v1.5.1 のプログラムで作った URL と、そこで求めた時針・分針・秒針の向き（°）と時刻（秒）。針を合わせるしくみを替えても、変えない（5.20）
  it.each([
    ['v=4&m=small-second-1&beat=14&wound=336&hands=42004200&swing=4.956383861887412&elapsed=1.7500917665618065&stage=4&part=0.7388398827873585&pick=body-2', [294.050625, 288.6075, 36.45], 78486.05990246977],
    ['v=4&m=sweep-second-1&beat=15&wound=336&hands=85918060&swing=-4.956360966814513&elapsed=1.8750983219902455&stage=4&part=0.9981859024524766&pick=body-2', [300.0005, 360.006, 360.36], 36000.059895128],
    ['v=4&m=low-beat-1&beat=10&wound=336&hands=62264598&swing=5.061916979054531&elapsed=2.000101801378946&stage=4&part=0.35205882565034313&pick=body-2', [102.889983, 154.6798, 280.788], 12346.737891079087],
    ['v=4&m=eight-day-1&beat=18&wound=384&hands=49978781&swing=4.956295337038843&elapsed=2.2501179890527703&stage=0&part=0.5071556497456406&pick=body-2', [0.508592, 6.1031, 366.186], 61.06088044383796],
  ] as const)('針を合わせた後の、前からの URL は、同じ時刻と針の向きで開く: %s', (text, angles, time) => {
    const { sample, opening, look, problem: why } = openShared(text, 'both');
    const movement = mechanicalSample(sample);
    const player = createPlayer(movement, { opening });
    expect([why, look.selected, player.setting, player.handsShown]).toEqual([null, 'body-2', false, opening!.state.hands]);
    expect(player.clock).toBeCloseTo(time, 6);
    dialOf(movement).hands.forEach(({ kind, body }, i) => expect(handAngle(movement, kind, player.handsShown, player.pose.bodies[body] ?? 0)).toBeCloseTo(angles[i]!, 5));
    const part = /part=([^&]*)/;
    const again = write(player, look, sample);
    expect(again.replace(part, '')).toBe(text.replace(part, ''));
    expect(Number(part.exec(again)![1])).toBeCloseTo(Number(part.exec(text)![1]), 9);
  });
});

describe('見え方（SHR-03）', () => {
  it('`layers` の桁の順は、公開した後は変えない。層は、機械式とクオーツを合わせると、すべて入る', () => {
    expect(LAYER_DIGITS).toEqual({
      mechanical: ['main', 'escapement', 'motion', 'control', 'winding', 'force', 'names', 'sizes'],
      quartz: ['main', 'motor', 'power', 'motion', 'force', 'names', 'sizes'],
    });
    expect([...new Set(Object.values(LAYER_DIGITS).flat())].sort()).toEqual([...LAYERS].sort());
    expect(ENJOY_VIEWS).toContain('dial'); // 「眺める」の見え方は、入れない（P35）
  });

  it('画面で作れる見え方は、すべて読み戻せる。効いていないものは初めに戻り、向きの違いは 0.1° まで', () => {
    const random = randomNumbers(77);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    const players = new Map<string, MechanicalPlayer>();
    for (const sample of MECHANICAL_IDS) {
      players.set(`${sample} `, make(sample));
      if (sampleMovement(sample).control === null) {
        const player = make(sample);
        player.setFault(LOSE.fork);
        players.set(`${sample} 故障`, player);
      }
    }
    const versions = new Set<string>();
    for (let i = 0; i < 6000; i += 1) {
      const [name, player] = pick([...players]);
      const [sample, fault] = name.split(' ') as [MechanicalId, string];
      const { movement } = player;
      const start = first(fault !== '');
      const layers = (): Layers => Object.fromEntries(LAYERS.map((layer) => [layer, random() < 0.7])) as Record<(typeof LAYERS)[number], boolean>;
      const stance = pick(STANCES);
      const orbit = bounded({ yaw: (random() - 0.5) * 160, pitch: (random() - 0.5) * 160, gap: stance === 'spread' ? 5 + random() * 30 : GAPS.least });
      const chosen: SharedLook = {
        mode: movement.control === null ? pick(['learn', 'lab'] as const) : 'learn',
        figure: pick(FIGURES),
        view: pick(VIEWS),
        facing: stance === 'front' ? { ...FRONT, back: random() < 0.5 } : { stance, back: random() < 0.5, orbit: random() < 0.2 ? FIRST_ORBITS[stance] : orbit },
        layers: random() < 0.3 ? FIRST_LAYERS : { usual: layers(), spread: layers() },
        selected: random() < 0.3 ? null : pick(partKeys(movement)),
        values: pick(VALUES),
        labValues: pick(LAB_VALUES),
      };
      const look = random() < 0.05 ? start : chosen;
      const [here, there] = [pick(['both', 'watch'] as const), pick(['both', 'watch'] as const)];
      const layout = pick(LAYOUTS);
      const text = shareText(sample, player, look, here, layout)!;
      const opened = openShared(text, there);
      expect([text, opened.problem, opened.sample]).toEqual([text, null, sample]);
      versions.add(text.slice(0, 3));
      const fit = layout === 'fit';
      const flat = look.view === 'dial';
      const { yaw, pitch, gap } = look.facing.orbit;
      const side = look.facing.stance === 'spread' ? 'spread' : 'usual';
      const inside = layersIn(movement);
      const expected: SharedLook = {
        mode: look.mode,
        // 初めの図のままなら、開いた人の窓の幅で決まる（P37）
        figure: !fit || look.figure === here ? there : look.figure,
        view: look.view,
        facing: flat || look.facing.stance === 'front' ? FRONT : { stance: look.facing.stance, back: look.facing.back, orbit: { yaw: expect.closeTo(yaw, 0), pitch: expect.closeTo(pitch, 0), gap: expect.closeTo(gap, 0) } },
        layers: flat ? FIRST_LAYERS : { ...FIRST_LAYERS, [side]: Object.fromEntries(LAYERS.map((layer) => [layer, inside.includes(layer) ? look.layers[side][layer] : FIRST_LAYERS[side][layer]])) },
        selected: look.selected,
        values: fit && look.mode === 'learn' ? look.values : start.values,
        labValues: fit && look.mode === 'lab' ? look.labValues : start.labValues,
      };
      expect([text, opened.look]).toEqual([text, expected]);
      if (look.facing.stance !== 'front' && !flat) for (const [a, b] of [[opened.look.facing.orbit.yaw, yaw], [opened.look.facing.orbit.pitch, pitch], [opened.look.facing.orbit.gap, gap]] as const) expect([Math.abs(a - b) < 0.1 + 1e-9, Math.abs(a) <= Math.abs(b) + 1e-9]).toEqual([true, true]);
      // もう一度コピーすると、同じ文字になる
      expect(shareText(sample, player, opened.look, there, 'fit')).toBe(shareText(sample, player, { ...opened.look }, there, layout));
      expect(openShared(shareText(sample, player, opened.look, there, 'fit')!, there).look).toEqual(opened.look);
    }
    expect([...versions].sort()).toEqual(['v=1', 'v=2', 'v=4', 'v=5', 'v=6']);
  });

  it('0.1 刻みの向きは、丸めても変わらない。-0 は書かない', () => {
    const player = make();
    for (let tenth = -LIMIT * 10; tenth <= LIMIT * 10; tenth += 1) {
      const yaw = tenth / 10;
      const text = write(player, { ...first(), facing: { stance: 'solid', back: false, orbit: { yaw, pitch: 0, gap: GAPS.least } } });
      expect(text).toContain(`&orbit=${yaw},0,8`);
      expect(problem(text)).toBe('ok');
    }
    expect(write(player, { ...first(), facing: { stance: 'solid', back: false, orbit: { yaw: -0.05, pitch: -0, gap: GAPS.least } } })).toContain('&orbit=0,0,8');
  });

  it('初めの値がそのまま書いてあっても、足した鍵が 1 つも無くても開ける', () => {
    for (const [text, look] of [[PLAIN, first()], [STOPWATCH, first()], [BROKEN, first(true)]] as const) {
      const bare = upgraded(text);
      expect([bare, openShared(bare, 'both')]).toEqual([bare, { ...openShared(text, 'both'), look }]);
      const value = look.mode === 'lab' ? 'sound' : 'part';
      const layers = text === STOPWATCH ? '11011111' : '11011111';
      expect(openShared(`${bare}&mode=${look.mode}&figure=both&view=skeleton&layers=${layers}&value=${value}`, 'both').look).toEqual(look);
    }
    // 向きを省けば、その見方の初めの向き
    expect(openShared(`${upgraded(PLAIN)}&stance=spread`, 'both').look.facing).toEqual({ stance: 'spread', back: false, orbit: FIRST_ORBITS.spread });
    // 故障があっても、`mode=learn` なら「学ぶ」
    expect(openShared(`${BROKEN}&mode=learn&value=meters`, 'both').look).toEqual({ ...first(true), mode: 'learn', values: 'meters' });
  });
});

describe('他人の作った見え方の検査（SHR-02）', () => {
  const text = upgraded(PLAIN);
  const stopwatch = upgraded(STOPWATCH);
  const cases: Readonly<Record<string, readonly (readonly [tail: string, expected: string, base?: string])[]>> = {
    mode: [['&mode=lab', 'ok'], ['&mode=enjoy', 'unreadable'], ['&mode=', 'unreadable'], ['&mode=Lab', 'unreadable'], ['&mode=toString', 'unreadable'], ['&mode=lab', 'impossible', stopwatch], ['&mode=learn', 'ok', stopwatch]],
    figure: [['&figure=escapement', 'ok'], ['&figure=dial', 'unreadable'], ['&figure=', 'unreadable']],
    view: [['&view=dial', 'ok'], ['&view=escapement', 'unreadable'], ['&view=both', 'unreadable'], ['&view=0', 'unreadable']],
    stance: [['&stance=solid&orbit=30,40,8', 'ok'], ['&stance=front', 'unreadable'], ['&stance=', 'unreadable'], ['&view=dial&stance=solid&orbit=30,40,8', 'impossible']],
    orbit: [
      ['&stance=spread&orbit=-70,28.6,32', 'ok'], ['&stance=spread&orbit=0,69.9,8', 'ok'],
      ['&orbit=30,40,8', 'impossible'], ['&stance=spread&orbit=30.05,40,8', 'impossible'], ['&stance=spread&orbit=70.1,0,8', 'impossible'], ['&stance=spread&orbit=70,28.8,8', 'impossible'], ['&stance=spread&orbit=0,-70.1,8', 'impossible'],
      ['&stance=spread&orbit=0,0,32.1', 'impossible'], ['&stance=spread&orbit=0,0,7.9', 'impossible'], ['&stance=solid&orbit=30,40,9', 'impossible'],
      ['&stance=solid&orbit=30,40', 'unreadable'], ['&stance=solid&orbit=30,40,8,0', 'unreadable'], ['&stance=solid&orbit=', 'unreadable'], ['&stance=solid&orbit=-0,40,8', 'unreadable'], ['&stance=solid&orbit=30.0,40,8', 'unreadable'], ['&stance=solid&orbit=NaN,40,8', 'unreadable'], ['&stance=solid&orbit=1e1,40,8', 'unreadable'],
    ],
    back: [['&stance=solid&orbit=30,40,8&back=1', 'ok'], ['&back=1', 'impossible'], ['&stance=solid&orbit=30,40,8&back=0', 'unreadable'], ['&stance=solid&orbit=30,40,8&back=', 'unreadable']],
    layers: [
      ['&layers=00010000', 'ok'], ['&layers=00000000', 'impossible'], ['&layers=0001000', 'unreadable'], ['&layers=000100000', 'unreadable'], ['&layers=00020000', 'unreadable'], ['&layers=', 'unreadable'], ['&view=dial&layers=11111111', 'impossible'],
      ['&layers=11001111', 'ok', stopwatch], ['&layers=11101111', 'impossible', stopwatch],
      // 分解では、日の裏も初めから出ている
      ['&stance=spread&orbit=60,20,24&layers=11101111', 'impossible'], ['&stance=spread&orbit=60,20,24&layers=11110111', 'ok'], ['&stance=spread&orbit=60,20,24&layers=11011111', 'impossible', stopwatch],
    ],
    pick: [['&pick=body-2', 'ok'], ['&pick=fork', 'ok'], ['&pick=body-99', 'impossible'], ['&pick=hammer', 'impossible'], ['&pick=', 'impossible'], ['&pick=body-02', 'impossible'], ['&pick=hammer', 'ok', stopwatch]],
    value: [['&value=meters', 'ok'], ['&value=sound', 'impossible'], ['&mode=lab&value=sound', 'ok'], ['&mode=lab&value=meters', 'impossible'], ['&value=size', 'unreadable'], ['&value=', 'unreadable']],
  };
  it.each(Object.entries(cases))('%s', (key, list) => {
    for (const [tail, expected, base = text] of list) expect([tail, problem(base + tail)]).toEqual([tail, expected]);
    const [good] = list.find(([, expected]) => expected === 'ok')!;
    // 前からの版には書けない。2 つあると、どちらの値か決まらない
    expect(problem(PLAIN + good)).toBe('unreadable');
    expect(problem(`${text}${good}${/&[^&]*$/.exec(good)![0]}`)).toBe('unreadable');
    expect(good).toContain(key);
  });

  it('開けなければ、わけを返し、初めのモデルを、初めの見え方で見せる。ほかの値が正しくても、途中まで開くことはない', () => {
    for (const figure of ['both', 'watch'] as const) {
      for (const bad of ['v=1', `${text}&view=train&pick=x`, `${swap(BROKEN, 'before', '0,0,0,0,0,0,0')}&view=train`, `${text}&view=train&mode=x`]) {
        const { problem: why, ...rest } = openShared(bad, figure);
        const { problem: none, ...start } = fresh(figure);
        expect([why === null, none, rest]).toEqual([false, null, start]);
      }
    }
  });

  it('知らない版は「新しい版」で、長さは 16,000 文字まで。モデルの版は 1,000 文字まで', () => {
    expect([problem('v=12&anything=1'), problem(swap(text, 'v', '12'))]).toEqual(['newer', 'newer']);
    const padded = (length: number): string => 'v=12&x='.padEnd(length, 'a');
    expect([problem(padded(16_000)), problem(padded(16_001))]).toEqual(['newer', 'unreadable']);
    expect(problem(`${text}${'&x=1'.repeat(250)}`)).toBe('unreadable');
  });
});

describe('故障を入れる前の時計（LAB-10・SHR-02）', () => {
  it('開いた時計でも、前と後の比べが同じで、「戻す」と「故障の前へ戻る」が使える', () => {
    for (const language of ['ja', 'en'] as const) {
      const player = broken();
      const opened = createPlayer(mechanicalSample(FIRST_SAMPLE), { opening: openShared(write(player, first(true)), 'both').opening });
      expect(comparison(opened, TEXTS[language])).toBe(comparison(player, TEXTS[language]));
      expect(opened.record.losses.map(({ part }) => part)).toEqual(['tooth', 'fork']);
      for (const each of [player, opened]) each.restore('all');
      expect([opened.record.state, opened.place]).toEqual([player.record.state, player.place]);
    }
  });

  it('`before` の値と、いまの時計との前後を、1 つずつ調べる', () => {
    const [, before = ''] = /&before=([^&]*)/.exec(BROKEN)!;
    // 計算した値の最後の桁は、動かす機械によって違ってよい（AD-07）。ビート数・巻いた量・針・段階は、どこでも同じ
    const values = before.split(',').map(Number);
    expect([values.length, ...[0, 1, 2, 5].map((index) => values[index])]).toEqual([7, 16, 336, 0, 0]);
    for (const [index, value] of [[3, 4.956338344777], [4, 2.000104877502], [6, 0.677097196573]] as const) expect(values[index]).toBeCloseTo(value, 10);
    const alter = (index: number, value: string): string => problem(swap(BROKEN, 'before', before.split(',').map((each, i) => (i === index ? value : each)).join()));
    const cases: readonly (readonly [index: number, value: string, expected: string])[] = [
      // beat: 奇数では振り角の向きが合わない。いまより後
      [0, '15', 'impossible'], [0, '-2', 'impossible'], [0, '1.5', 'impossible'], [0, '', 'unreadable'], [0, '016', 'unreadable'], [0, '40', 'impossible'],
      [1, '337', 'impossible'], [1, '335', 'impossible'], [1, 'x', 'unreadable'],
      [2, '86400000', 'impossible'], [2, '-1', 'impossible'], [2, '3600000', 'ok'],
      [3, '-4.95', 'impossible'], [3, '7', 'impossible'], [3, '0', 'impossible'], [3, '4.9', 'ok'],
      [4, '0.9', 'impossible'], [4, '4.1', 'impossible'], [4, '3.6', 'impossible'], [4, '2.1', 'ok'],
      [5, '5', 'impossible'], [5, '-1', 'impossible'], [5, '0.5', 'impossible'], [5, '2', 'ok'],
      [6, '1', 'impossible'], [6, '-0.1', 'impossible'], [6, '1.1', 'impossible'], [6, '0.1', 'ok'],
    ];
    for (const [index, value, expected] of cases) expect([index, value, alter(index, value)]).toEqual([index, value, expected]);
    for (const value of ['', before.split(',').slice(1).join(), `${before},0`]) expect([value, problem(swap(BROKEN, 'before', value))]).toEqual([value, 'unreadable']);
    // 輪列の位置と、欠けた歯は、故障の前より後のもの
    expect(BROKEN).toMatch(/&tooth=2,\d+&train=\d+/);
    expect([problem(swap(BROKEN, 'train', '15,0,0')), problem(swap(BROKEN, 'train', '16,0,0'))]).toEqual(['impossible', 'ok']);
    expect([problem(swap(BROKEN, 'tooth', '2,1')), problem(swap(BROKEN, 'tooth', '2,2'))]).toEqual(['impossible', 'ok']);
    // 故障の無い時計と、前からの版には書けない
    for (const text of [PLAIN, upgraded(PLAIN), upgraded(STOPWATCH), swap(BROKEN.replace(/&before=[^&]*/, ''), 'v', '3')]) expect(problem(`${text}&before=${before}`)).toBe('unreadable');
  });

  it.each([
    ['アンクルだけ', ['fork']],
    ['コハゼだけ', ['click']],
    ['アンクルの後にコハゼ', ['fork', 'click']],
    ['コハゼの後にアンクル', ['click', 'fork']],
  ] as const)('%s を外した時計の輪列は、故障の前より後。同じビートなら、まだ動いていない', (_name, parts) => {
    for (const seconds of [2, 2.05]) { // 折り返しの近くと、ビートの途中
      const player = ran(make(), seconds);
      const { beat } = player.record.state;
      expect(beat).toBeGreaterThan(10);
      for (const part of parts) player.setFault(LOSE[part]);
      const train = (text: string, ...values: readonly number[]): string => problem(swap(text, 'train', values.join()));
      const text = write(player, first(true));
      expect(text).toContain(`&train=${beat},0,0&`);
      expect([problem(text), train(text, beat - 1, 0, 0)]).toEqual(['ok', 'impossible']);
      expect([train(text, beat + 1, 0, 0), train(text, beat, 0.5, 0), train(text, beat, 0, 0.01)]).toEqual(['impossible', 'impossible', 'impossible']);
      // 動かした後は、進んだ量までは調べない
      ran(player, 1);
      const later = write(player, first(true));
      expect(player.record.state.beat).toBeGreaterThan(beat);
      expect([problem(later), train(later, beat - 1, 0, 0), train(later, beat, 0, 0)]).toEqual(['ok', 'impossible', 'ok']);
    }
  });

  it('同じビートの中で入れた故障なら、経過時間と振り角も同じ。巻いた量は、いま以下', () => {
    const player = ran(make(), 2.05);
    const { swing, elapsed } = player.record.state;
    player.setFault(LOSE.tooth);
    const text = write(player, first(true));
    const [, before = ''] = /&before=([^&]*)/.exec(text)!;
    const alter = (from: string, to: string): string => problem(swap(text, 'before', before.replace(from, to)));
    expect([problem(text), alter(String(swing), '4.9'), alter(String(elapsed), '2.01')]).toEqual(['ok', 'impossible', 'impossible']);
    // 三番車の歯が飛び始めるのは、欠いたときに通っていた歯の、次の次
    const late = ran(make(), 600);
    late.setFault(LOSE.tooth);
    const { at } = late.record.state.faults!.tooth!;
    const long = write(late, first(true));
    expect(at).toBeGreaterThan(50);
    expect([problem(long), problem(swap(long, 'tooth', `2,${at - 1}`))]).toEqual(['ok', 'impossible']);
    late.wind();
    late.wind();
    const wound = write(late, first(true));
    const [, earlier = ''] = /&before=([^&]*)/.exec(wound)!;
    expect(late.record.state.wound).toBeGreaterThan(336);
    expect([problem(wound), problem(swap(swap(wound, 'before', earlier.replace(',336,', `,${late.record.state.wound},`)), 'wound', '336'))]).toEqual(['ok', 'impossible']);
  });
});

it('版ごとに、いちばん長い形でも読み戻せる。上限の半分に収まる（5.19）', () => {
  const random = randomNumbers(8);
  const longest: Record<string, number> = {};
  for (const sample of MECHANICAL_IDS) {
    const base = make(sample);
    const { movement } = base;
    const clock = movement.control === null;
    if (clock) {
      // 針もビートの数も、桁の多いところまで進めておく
      base.sync(80_000_000 + Math.floor(random() * 6_000_000));
      base.pause();
      base.skip(10_000);
      while (base.motion === 'skip') base.advance(0, always);
    }
    const { opening } = openShared(write(base, first(), sample), 'both');
    for (let i = 0; i < 6; i += 1) {
      const player = createPlayer(movement, { opening });
      player.setAnimated(false);
      player.setSpeed(1);
      if (clock) {
        ran(player, 0.5 + random());
        if (i % 2 === 0) {
          player.setFault(LOSE.tooth);
          for (const knob of KNOBS) player.setFault({ type: 'knob', knob, level: 10 });
          ran(player, 1 + random());
          player.setFault(LOSE.fork);
          ran(player, 0.5 + random());
        }
      } else {
        for (const action of ['start', 'stop', 'zero', 'start', 'stop'] as const) {
          player.press(action);
          for (let count = 60 + Math.floor(random() * 60); count > 0 && player.motion !== 'idle'; count -= 1) player.advance(0.02, always);
        }
      }
      const { pitch } = bounded({ yaw: -69.9, pitch: -LIMIT, gap: 31.9 });
      const look: SharedLook = {
        ...first(),
        figure: 'escapement',
        view: 'train',
        facing: { stance: 'spread', back: true, orbit: { yaw: -69.9, pitch, gap: 31.9 } },
        layers: { ...FIRST_LAYERS, spread: { ...FIRST_LAYERS.spread, main: false } },
        selected: 'ratchet',
        values: 'meters',
      };
      const text = write(player, look, sample);
      expect(problem(text)).toBe('ok');
      expect(write(createPlayer(movement, { opening: openShared(text, 'both').opening }), openShared(text, 'both').look, sample)).toBe(text);
      longest[text.slice(0, 3)] = Math.max(longest[text.slice(0, 3)] ?? 0, text.length);
    }
  }
  expect(Object.keys(longest).sort()).toEqual(['v=4', 'v=5', 'v=6']);
  for (const [version, length] of Object.entries(longest)) expect([version, length < 500]).toEqual([version, true]);
});

it('でたらめに書き換えた 30,000 通りで、例外を出さない。開けたものは、戻すことも、もう一度コピーすることもできる（SHR-02）', () => {
  const random = randomNumbers(61);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const tails = ['', '&mode=learn', '&figure=watch', '&view=dial', '&view=train&layers=01010101', '&stance=solid&orbit=30,40,8', '&stance=spread&orbit=-45.5,20,24.3&back=1', '&pick=fork', '&value=energy', '&mode=lab&value=part'];
  const good: string[] = [];
  for (const sample of CLOCK_IDS) {
    for (const parts of [[], ['fork'], ['tooth', 'click'], ['fork', 'tooth', 'click']] as const) {
      const player = ran(make(sample), 1 + random());
      player.setFault(magnet(2));
      for (const part of parts) ran(player, random()).setFault(LOSE[part]);
      good.push(write(player, first(true), sample));
    }
  }
  good.push(upgraded(PLAIN), upgraded(STOPWATCH));
  for (const text of good) expect([text, problem(text)]).toEqual([text, 'ok']);
  const numbers = ['0', '1', '-1', '0.5', '336', '1e21', '5e-324', '9007199254740991', '', 'NaN', '-0', '70', '16'];
  const seen: Record<string, number> = {};
  for (let i = 0; i < 30_000; i += 1) {
    let text = pick(good) + pick(tails) + pick(tails);
    for (let edits = Math.floor(random() * 3); edits > 0; edits -= 1) {
      const items = text.split('&');
      const which = Math.floor(random() * items.length);
      const [key, value = ''] = items[which]!.split('=');
      const group = value.split(',');
      const at = Math.floor(random() * group.length);
      group[at] = random() < 0.5 ? pick(numbers) : String(Number(group[at]) + pick([1, -1, 0.1, 1e-9]));
      items[which] = `${random() < 0.05 ? pick(['before', 'pick', 'x', 'v']) : key}=${random() < 0.1 ? pick(['lab', 'dial', '11011111', '__proto__', 'solid']) : group.join()}`;
      text = items.join('&');
    }
    const { sample, opening, look, problem: why } = openShared(text, 'watch');
    seen[why ?? 'ok'] = (seen[why ?? 'ok'] ?? 0) + 1;
    if (why !== null) continue;
    const movement = mechanicalSample(sample);
    const player = createPlayer(movement, { opening });
    const again = shareText(sample, player, look, 'watch', 'fit')!;
    // 位置は、時刻に直してから戻すので、最後の桁だけ変わることがある
    const { opening: twice, ...rest } = openShared(again, 'watch');
    expect([text, rest, twice!.state, twice!.clean]).toEqual([text, { sample, look, problem: null }, opening!.state, opening!.clean]);
    expect(twice!.place!.stage + twice!.place!.part).toBeCloseTo(opening!.place!.stage + opening!.place!.part, 9);
    for (const what of ['fork', 'tooth', 'click', 'all'] as const) {
      const { losses } = player.record;
      const known = what === 'all' ? player.healthy !== null : losses.some(({ part }) => part === what);
      const { position } = player.record;
      player.restore(what);
      expect([text, what, player.record.position]).toEqual([text, what, position + (known ? 1 : 0)]);
      expect([player.seconds, player.pose.balance, player.clock].every(Number.isFinite)).toBe(true);
    }
  }
  for (const name of ['ok', 'unreadable', 'impossible']) expect([name, (seen[name] ?? 0) > 500]).toEqual([name, true]);
});

it('エンジンと書き方だけの検査を通っても、見え方が正しいとは限らない。画面は `openShared` だけを使う', () => {
  const text = `${upgraded(PLAIN)}&view=x`;
  expect([decodeShare(text, isSampleId, sampleMovement).ok, problem(text)]).toEqual([true, 'unreadable']);
});
