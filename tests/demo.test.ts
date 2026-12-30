import { describe, expect, it } from 'vitest';
import { initialState } from '../src/engine';
import { MECHANICAL_IDS, SAMPLE_IDS, sampleMovement } from '../src/samples';
import { askedDemo, createCounter, DEMO_IDS, type Drawn, FADE, firstFacing, firstSpot, INTERVALS, intervalOf, nextSpot, SCENES, type Spot, withoutDemo } from '../src/ui/model/demo';
import { createPace } from '../src/ui/model/pace';
import { createPlayer } from '../src/ui/model/player';
import { createTurntable } from '../src/ui/model/turntable';
import { randomNumbers } from './helpers';

// 「眺める」のデモの、場面と数え方（DEM-01〜05・DEM-09・DEM-10、docs/architecture.md 5.23）。画面につないだ動きは tests/ui/demo.test.tsx。

const HOUR = 3_600_000;
/** 満巻きから 42 時間動く時計 */
const small = sampleMovement('small-second-1');
const BEATS_PER_HOUR = 28_800;

describe('場面と順（DEM-01・DEM-02）', () => {
  it('1 つのモデルを 5 つの場面で見せて、次のモデルへ移る。25 の場面で、ひと回りする', () => {
    expect(SCENES.map(({ view, stance }) => `${view}/${stance}`)).toEqual(['dial/front', 'skeleton/front', 'escapement/front', 'skeleton/solid', 'skeleton/spread']);
    expect(DEMO_IDS).toEqual(['small-second-1', 'sweep-second-1', 'low-beat-1', 'eight-day-1', 'quartz-1']);
    for (const id of DEMO_IDS) {
      const seen: Spot[] = [firstSpot(id)];
      for (let count = 0; count < 25; count += 1) seen.push(nextSpot(seen.at(-1)!, false));
      const from = DEMO_IDS.indexOf(id);
      expect(seen).toEqual(Array.from({ length: 26 }, (_, i) => ({ model: DEMO_IDS[(from + Math.floor(i / 5)) % 5], scene: i % 5 })));
    }
  });

  it('回らない機構を見ていたら、一覧の初めのモデルから始める', () => {
    expect(SAMPLE_IDS.filter((id) => !DEMO_IDS.includes(id))).toEqual(['stopwatch-1']);
    for (const model of ['stopwatch-1', null] as const) expect(firstSpot(model)).toEqual({ model: 'small-second-1', scene: 0 });
    expect(MECHANICAL_IDS[0]).toBe('small-second-1');
  });

  it('止まった時計からは、残りの場面を飛ばして、次のモデルへ移る', () => {
    for (let scene = 0; scene < SCENES.length; scene += 1) expect(nextSpot({ model: 'low-beat-1', scene }, true)).toEqual({ model: 'eight-day-1', scene: 0 });
    expect(nextSpot({ model: 'quartz-1', scene: 2 }, true)).toEqual({ model: 'small-second-1', scene: 0 });
  });

  it('立体と分解は、いつも、文字盤の側の、初めの向きと離し方で見せる', () => {
    for (const { stance } of SCENES) {
      const table = createTurntable();
      table.face(firstFacing(stance));
      const first = table.shown;
      table.enter('solid', false);
      table.turn({ yaw: -50, gap: 30 });
      table.flip();
      table.face(firstFacing(stance));
      expect([table.shown, table.moving]).toEqual([first, false]);
    }
  });

  it('間隔は 15・30・60 秒だけを受け取る', () => {
    expect(INTERVALS.map((each) => intervalOf(String(each)))).toEqual([15, 30, 60]);
    for (const text of [null, '', '0', '45', '015', '15 ', '1e1', '30.0', 'NaN']) expect([text, intervalOf(text)]).toEqual([text, null]);
  });
});

describe('アドレスの `?demo`（DEM-10）', () => {
  const saved = { interval: null, wrong: false };
  const wrong = { interval: 30, wrong: true };
  it.each([
    ['?demo', saved],
    ['?demo=', saved],
    ['?demo&', saved],
    ['?&demo', saved],
    ['?x=1&demo', saved],
    ['?%64emo', saved],
    ['?demo=15', { interval: 15, wrong: false }],
    ['?demo=30', { interval: 30, wrong: false }],
    ['?demo=60&utm_source=x', { interval: 60, wrong: false }],
    ['?%64%65mo=%31%35', { interval: 15, wrong: false }],
    // 値が違うか、2 つ以上なら、30 秒で始めて知らせる
    ['?demo=45', wrong],
    ['?demo=015', wrong],
    ['?demo=15+', wrong],
    ['?demo=15=', wrong],
    ['?demo=%', wrong],
    ['?demo=on', wrong],
    ['?demo&demo', wrong],
    ['?demo=15&demo=15', wrong],
    ['?demo=&x&%64emo=60', wrong],
    // 名前が違えば、デモではない
    ['', null],
    ['?', null],
    ['?x=demo', null],
    ['?Demo', null],
    ['?DEMO=15', null],
    ['?demos', null],
    ['?+demo', null],
    ['?demo+=15', null],
    ['?%2564emo', null],
    ['??demo=15', null],
    // 2 つ目からの `?` は、名前の一部
    ['?x=1&?demo=60&demo=15', { interval: 15, wrong: false }],
    ['?demo&?demo=15', saved],
  ])('%s', (search, asked) => {
    expect(askedDemo(search)).toEqual(asked);
  });

  it('コピーする URL からは `demo` だけを除き、ほかの指定は、文字も順も変えない', () => {
    for (const [search, rest] of [
      ['?demo', ''],
      ['?demo=15&demo=60', ''],
      ['?%64emo=x', ''],
      ['?a=1&demo&b=2', '?a=1&b=2'],
      ['?demo=15&a=%E3%81%82&b=c+d&A', '?a=%E3%81%82&b=c+d&A'],
      ['?a=1&&demo&', '?a=1&&'],
      ['?demo&?demo=15', '??demo=15'],
      ['?a=%&demo=%', '?a=%'],
      ['?Demo&demos=1&x=demo', '?Demo&demos=1&x=demo'],
      ['?a=1&&b', '?a=1&&b'],
      ['?', '?'],
      ['', ''],
    ])
      expect([search, withoutDemo(search!)]).toEqual([search, rest]);
  });

  it('どの書き方でも、読み方は `URLSearchParams` と同じで、除いた後には `demo` だけが無い', () => {
    const next = randomNumbers(20261230);
    const words = ['demo', '%64emo', 'Demo', 'x', '', '?', '=', '=', '&', '&', '&', '15', '30', '%31%35', '45', '+', '%', '%2', 'あ', '%E3%81'];
    let found = 0;
    for (let i = 0; i < 20_000; i += 1) {
      const search = `?${Array.from({ length: 1 + Math.floor(next() * 9) }, () => words[Math.floor(next() * words.length)]).join('')}`;
      const all = [...new URLSearchParams(search)];
      const values = all.filter(([name]) => name === 'demo').map(([, value]) => value);
      const asked = askedDemo(search);
      if (values.length > 0) found += 1;
      const known = values.length === 1 ? intervalOf(values[0]!) : null;
      expect([search, asked]).toEqual([search, values.length === 0 ? null : values.length === 1 && values[0] === '' ? saved : known === null ? wrong : { interval: known, wrong: false }]);
      const rest = withoutDemo(search);
      expect([search, askedDemo(rest), [...new URLSearchParams(rest)]]).toEqual([search, null, all.filter(([name]) => name !== 'demo')]);
      if (values.length === 0) expect(rest).toBe(search);
    }
    expect(found).toBeGreaterThan(1000);
  });
});

/** 描画の時刻と、外の時計と、その前に画面を隠したか */
interface Tick {
  readonly frame: number;
  readonly date: number;
  readonly hidden?: boolean;
}
interface Turned {
  /** 替わった描画の時刻（ミリ秒） */
  readonly at: number;
  readonly next: 'scene' | 'model';
  /** そのとき、時計が追い付いている途中だったか */
  readonly behind: boolean;
}
/** 本物の時計と、本物の進め方で、画面の輪と同じ順に動かす。時計が止まると、輪も終わる。budget は、1 回の描画で、計算を続けてよいかに「はい」と答える回数（1 回で、何十ビートか進む）で、hours は、初めの時計が、あと何時間動くか */
function demo(ticks: Iterable<Tick>, interval: number, budget = 400, hours = 42): readonly Turned[] {
  const open = (date: number, left = 42) => {
    const state = { ...initialState(small), beat: (42 - left) * BEATS_PER_HOUR };
    const player = createPlayer(small, { opening: { state, place: { stage: 0, part: 0 } } });
    player.setTimed(true);
    player.sync(36_480_000, false);
    return { player, pace: createPace(player, date) };
  };
  const counter = createCounter();
  counter.begin();
  const found: Turned[] = [];
  let { player, pace } = open(0, hours);
  pace.start(0);
  for (const { frame, date, hidden = false } of ticks) {
    if (hidden) counter.pause();
    if (!player.moving) throw new Error(`輪が終わったまま、替わりません（${frame} ミリ秒）`);
    let left = budget;
    const { behind } = player;
    pace.draw(date, frame, () => (left -= 1) > 0);
    const { next } = counter.draw({ at: frame, behind: behind || player.behind, stopped: player.stopped !== null }, interval);
    if (next === null) continue;
    found.push({ at: frame, next, behind: player.behind });
    counter.turn(false);
    if (next === 'scene') continue;
    ({ player, pace } = open(date));
    pace.start(frame);
  }
  return found;
}
interface Pause {
  readonly at?: number;
  readonly wait?: number;
  readonly clock?: number;
  readonly hidden?: boolean;
}
/** gap ミリ秒おきの描画。wait があれば、at ミリ秒のところで、描画がその長さだけ止まる。clock は、その間に外の時計が進む長さ */
function* ticks(gap: number, until: number, jitter = 0, { at = Infinity, wait = 0, clock = wait, hidden = false }: Pause = {}): Generator<Tick> {
  let stopped = false;
  for (let count = 0; ; count += 1) {
    const frame = count * gap;
    if (frame > until) return;
    const after = frame >= at;
    yield { frame: frame + (after ? wait : 0), date: Math.round(frame + (after ? clock : 0) + (count % 2) * jitter), hidden: hidden && after && !stopped };
    stopped = after;
  }
}

describe('間隔の数え方（DEM-03）', () => {
  it('描画の間が 7〜1,500 ミリ秒で、外の時刻が 20 ミリ秒ゆれても、替わる間隔のずれは 1 コマまで', () => {
    for (const interval of INTERVALS) {
      for (const gap of [7, 16.7, 100, 200, 500, 999, 1000, 1001, 1500]) {
        for (const jitter of [0, 1, 20]) {
          const found = demo(ticks(gap, interval * 4200, jitter), interval);
          const times = [0, ...found.map(({ at }) => at)];
          expect([interval, gap, jitter, found.length >= 3]).toEqual([interval, gap, jitter, true]);
          const waits = found.map(({ at }, i) => at - times[i]!);
          expect([interval, gap, jitter, waits.filter((each) => each < interval * 1000 - 1e-6 || each > interval * 1000 + gap + 1e-6)]).toEqual([interval, gap, jitter, []]);
          expect(found.every(({ next, behind }) => next === 'scene' && !behind)).toBe(true);
        }
      }
    }
  });

  const drawn = (at: number, change: Partial<Drawn> = {}): Drawn => ({ at, behind: false, stopped: false, ...change });

  it('間隔を替えたら、替えた時刻から数え直す。描画の間が空いていても、替える前の時間は入らない。重なりは、やり直さない', () => {
    const counter = createCounter();
    counter.begin();
    counter.turn(true);
    counter.draw(drawn(0), 15);
    const { share } = counter.draw(drawn(500), 15);
    counter.restart(500);
    expect(counter.draw(drawn(500), 15)).toEqual({ share, next: null });
    expect(counter.draw(drawn(15_499), 15).next).toBeNull();
    expect(counter.draw(drawn(15_500), 15).next).toBe('scene');
    for (const gap of [16, 1000, 14_999, 15_000, 40_000]) {
      for (const part of [0, 0.5, 1]) {
        counter.begin();
        counter.turn(true);
        counter.draw(drawn(0), 15);
        counter.draw(drawn(200), 15);
        const chosen = 200 + gap * part;
        counter.restart(chosen);
        // 重なりは、替える前の時間も進む
        const after = counter.draw(drawn(200 + gap), 15);
        const grown = Math.min(1, (200 + gap) / 1500);
        expect([gap, part, after.share]).toEqual([gap, part, expect.closeTo(3 * grown ** 2 - 2 * grown ** 3, 9)]);
        if (chosen + 15_000 <= 200 + gap) {
          expect([gap, part, after.next]).toEqual([gap, part, 'scene']);
          continue;
        }
        expect([gap, part, after.next, counter.draw(drawn(chosen + 14_999.5), 15).next, counter.draw(drawn(chosen + 15_000), 15).next]).toEqual([gap, part, null, null, 'scene']);
      }
    }
  });
});

describe('重ねる割合（DEM-04）', () => {
  it('1.5 秒で 0 から 1 まで、戻らずに増える。初めと終わりはゆっくりで、真ん中で半分。終わったら、もう知らせない', () => {
    expect(FADE).toBe(1.5);
    const counter = createCounter();
    counter.begin();
    counter.turn(true);
    const shares = Array.from({ length: 17 }, (_, i) => counter.draw({ at: 5000 + i * 100, behind: false, stopped: false }, 60).share);
    expect(shares.slice(1, 16).every((share, i) => share! > shares[i]!)).toBe(true);
    expect([shares[0], shares[15], shares[16]]).toEqual([0, 1, null]);
    expect(shares[1]).toBeLessThan(0.02);
    expect(1 - shares[14]!).toBeLessThan(0.02);
    counter.turn(true);
    expect(counter.draw({ at: 6600 + 750, behind: false, stopped: false }, 60).share).toBeCloseTo(0.5, 9);
  });

  it('追い付いている間も、重なりは進んで終わる。画面を隠した間は進まない。打ち切ったら知らせない', () => {
    const counter = createCounter();
    counter.begin();
    counter.turn(true);
    const at = (time: number): number | null => counter.draw({ at: time, behind: true, stopped: false }, 15).share;
    expect(at(0)).toBe(0);
    const half = at(750);
    counter.pause();
    expect([at(9_000_000), half]).toEqual([half, expect.closeTo(0.5, 9)]);
    expect([at(9_000_750), at(9_000_800)]).toEqual([1, null]);
    counter.turn(true);
    expect(at(9_000_900)).not.toBeNull();
    counter.settle();
    expect(at(9_001_000)).toBeNull();
    counter.turn(false);
    expect(at(9_001_100)).toBeNull();
  });
});

describe('隠した後と、止まった時計（DEM-05・DEM-09）', () => {
  const later = (wait: number, options: Pause = {}): readonly Turned[] => demo(ticks(16, 61_000, 0, { at: 14_944, wait, ...options }), 15);

  it('隠している間は数えず、戻ったら、追い付いてから残りを数える', () => {
    for (const wait of [5000, 600_000, 8 * HOUR]) {
      const found = later(wait, { hidden: true });
      expect(found.every(({ next, behind }) => next === 'scene' && !behind)).toBe(true);
      // 14.93 秒まで数えてあるので、追い付いた後の、0.1 秒足らずで替わる
      const { at } = found[0]!;
      expect([wait, at > wait + 14_944, at < wait + 14_944 + 2500]).toEqual([wait, true, true]);
      expect(found[1]!.at - at).toBeGreaterThanOrEqual(15_000);
    }
  });

  it('隠したと知らされずに眠っても、パソコンの時計が直されても、追い付いている途中には替わらない', () => {
    for (const [wait, clock] of [[8 * HOUR, 8 * HOUR], [600_000, 600_000], [0, HOUR], [0, -HOUR], [1000, 1000]] as const) {
      const found = later(wait, { clock });
      expect([wait, clock, found.length >= 3, found.some(({ behind }) => behind)]).toEqual([wait, clock, true, false]);
      for (const [i, { at }] of found.slice(1).entries()) expect(at - found[i]!.at).toBeGreaterThanOrEqual(15_000 - 1e-6);
    }
  });

  it('時計が止まるより長く隠すと、追い付きながら止まった描画で、次のモデルへ 1 度だけ替わり、固まらない', () => {
    // 計算を減らすため、42 時間のうちの、あと 1 時間だけ動く時計を、2 時間隠す。間隔も、同じ描画で過ぎる
    // 1 回の描画で追い付けるときと、何回もかかるとき
    for (const budget of [1_000_000, 40]) {
      const found = demo(ticks(16, 61_000, 0, { at: 14_944, wait: 2 * HOUR, hidden: true }), 15, budget, 1);
      expect(found.map(({ next }) => next)).toEqual(['model', 'scene', 'scene', 'scene']);
      expect(found[1]!.at - found[0]!.at).toBeGreaterThanOrEqual(15_000);
    }
  });
});
