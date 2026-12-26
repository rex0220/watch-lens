import { describe, expect, it } from 'vitest';
import { beatFrom, type FaultChange, inspect, type Knob, type MechanicalMovement } from '../src/engine';
import { sampleMovement } from '../src/samples';
import { createPlayer, type MechanicalPlayer } from '../src/ui/model/player';
import { STRIKES } from '../src/ui/model/sounds';
import { dotsOf, listen, measureSounds, measureTicks, REACH, SPAN, type Standard, standardOf, type Tick, wholeTick } from '../src/ui/model/timegrapher';
import { CLOCK_IDS } from './helpers';

// タイムグラファー（LAB-07、docs/architecture.md 5.17、AD-30）

const small = sampleMovement('small-second-1');
const always = () => true;
const knob = (name: Knob, level: number): FaultChange => ({ type: 'knob', knob: name, level });
const make = (movement: MechanicalMovement = small): MechanicalPlayer => {
  const player = createPlayer(movement);
  player.setAnimated(false);
  player.setSpeed(1);
  return player;
};
const ran = (player: MechanicalPlayer, seconds: number): MechanicalPlayer => {
  player.run();
  player.advance(seconds, always);
  player.pause();
  return player;
};
const measured = (player: MechanicalPlayer) => measureSounds(player, listen(player), standardOf(player.movement));

describe('音の時刻から求める値', () => {
  const standard: Standard = { nominal: 0.125, lift: 58.9, first: 0.05 };
  /** 日差・片振り・振り角の分かっている音の列 */
  const ticksOf = (rate: number, error: number, amplitude: number, count = 3): Tick[] => {
    const beat = standard.nominal / (1 + rate / 86_400);
    const length = ((2 * standard.nominal) / Math.PI) * Math.asin(standard.lift / 2 / amplitude);
    return Array.from({ length: count }, (_, i) => {
      const at = 1000 + i * beat + (i % 2 === 0 ? 0 : error);
      return { beat: 8000 + i, at: [at, at + length / 5, at + length], changed: false };
    });
  };

  const heard = (ticks: readonly Tick[], changed = false) => ({ ticks, changed });

  it('作った音の列から、もとの日差・片振り・振り角が出る', () => {
    for (const [rate, error, amplitude] of [[0, 0, 280], [-12.5, 0.0014, 200], [426.4, -0.003, 95], [855, 0, 310]] as const) {
      expect(measureTicks(heard(ticksOf(rate, error, amplitude)), standard)).toEqual({
        rate: expect.closeTo(rate, 4),
        beatError: expect.closeTo(Math.abs(error), 9),
        amplitude: expect.closeTo(amplitude, 6),
        silence: null,
      });
    }
  });

  it('日差と片振りは、続く 3 ビートの間に変更があれば出さない。その前の変更なら出す', () => {
    const ticks = ticksOf(-5, 0.001, 280, 5);
    const changedAt = (index: number) => ticks.map((tick, i) => ({ ...tick, changed: i === index }));
    for (const [index, silence] of [[0, null], [1, null], [2, null], [3, 'changed'], [4, 'changed']] as const) {
      const found = measureTicks(heard(changedAt(index)), standard);
      expect([index, found.silence, found.rate === null, found.beatError === null, found.amplitude]).toEqual([index, silence, silence !== null, silence !== null, expect.closeTo(280, 6)]);
    }
  });

  it('3 ビートに足りないか、ビートが抜けていれば出さない。振り角は、3 つの音のそろった、いちばん新しいビートから出す', () => {
    const [a, b, c] = ticksOf(-5, 0, 280) as [Tick, Tick, Tick];
    expect(measureTicks(heard([]), standard)).toEqual({ rate: null, beatError: null, amplitude: null, silence: 'start' });
    expect(measureTicks(heard([a, b]), standard)).toMatchObject({ rate: null, silence: 'start', amplitude: expect.closeTo(280, 6) });
    expect(measureTicks(heard([a, c]), standard)).toMatchObject({ rate: null, silence: 'start' });
    expect(measureTicks(heard([a, { ...c, beat: b.beat + 2 }, { ...c, beat: b.beat + 3 }]), standard).rate).toBeNull();
    // 鳴っている途中のビートは、1 つ目の音だけを使う
    const partial = { ...c, at: c.at.slice(0, 1) };
    expect(measureTicks(heard([a, b, partial]), standard)).toEqual({ rate: expect.closeTo(-5, 4), beatError: expect.closeTo(0, 9), amplitude: expect.closeTo(280, 6), silence: null });
  });
});

describe('時計の音を拾う', () => {
  it('新しいほうから 30 秒ぶんの、鳴った音だけを、鳴る時刻のまま拾う。位置は動かない', () => {
    for (const id of CLOCK_IDS) {
      const movement = sampleMovement(id);
      const player = ran(make(movement), 41.3);
      // 初めからの音の時刻を、記録を使わずに求める
      const all: number[][] = [];
      let state = make(movement).record.state;
      while (state.elapsed < 42) {
        const beat = beatFrom(movement, state);
        if (typeof beat === 'string') throw new Error(beat);
        const { elapsed } = state;
        all.push(beat.segments.filter(({ phase }) => STRIKES.some((each) => each === phase)).map(({ from }) => elapsed + from));
        state = beat.next;
      }
      const { record, seconds } = player;
      const now = record.state.elapsed + seconds;
      const { ticks, changes } = listen(player);
      const expected = all.map((at, beat) => ({ beat, at: at.filter((each) => each <= now) })).filter(({ at }) => at.length > 0 && at[0]! > now - SPAN);
      expect(ticks.map(({ beat, at }) => ({ beat, at }))).toEqual(expected);
      expect([changes, player.record, player.seconds]).toEqual([[], record, seconds]);
      expect(Math.abs(ticks.length - 30 / (3600 / movement.beatsPerHour))).toBeLessThanOrEqual(1);
    }
  });

  it('故障を変えた時刻は、図に入る 30 秒ぶんだけを出す', () => {
    const player = make();
    player.setFault(knob('magnet', 2));
    expect(listen(ran(player, 29.95)).changes).toEqual([0]);
    expect(listen(ran(player, 0.1)).changes).toEqual([]);
  });

  it('ビートの途中では、まだ過ぎていない音を入れない', () => {
    const player = make();
    const counts = [0, 1, 2, 3, 4].map((stage) => {
      player.goToStage(stage);
      return listen(player).ticks.map(({ at }) => at.length);
    });
    expect(counts).toEqual([[], [1], [2], [2], [3]]);
  });

  it('過去の記録に移れば、そこまでの音だけを拾う', () => {
    const player = ran(make(), 20);
    player.seek(10);
    expect(listen(player).ticks.map(({ beat }) => beat)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  // 付録 C.15 の、4 分後の値。振り角は推定なので、故障の無いときと、輪列の油切れだけで比べる
  it.each([
    [[], -4.54, 0, 283.77],
    [[knob('trainOil', 5)], -7.03, 0, 181.62],
    [[knob('beatError', 5)], -4.54, 1.408, 283.77],
    [[knob('magnet', 5)], 426.38, 0, null],
    [[knob('balanceOil', 5)], -30.47, 0, null],
  ] as const)('4 分後の値が、付録 C.15 と合う %#', (changes, rate, error, amplitude) => {
    const player = make();
    for (const change of changes) player.setFault(change);
    ran(player, 240.05);
    const found = measured(player);
    expect(found).toEqual({ rate: expect.closeTo(rate, 1), beatError: expect.closeTo(error / 1000, 5), amplitude: expect.any(Number), silence: null });
    if (amplitude !== null) expect(Math.abs(found.amplitude! - amplitude)).toBeLessThan(1);
  });

  it('故障を変えた直後と、巻いた直後は、日差と片振りを出さず、3 ビートで戻る。針を合わせても、出したまま（C.15 の誤り）', () => {
    for (const operate of [(player: MechanicalPlayer) => player.setFault(knob('beatError', 10)), (player: MechanicalPlayer) => player.wind()]) {
      // 巻ける余りを作ってから、30 秒ぶんの音を拾う
      const player = make();
      player.skip(3600);
      while (player.motion !== 'idle') player.advance(0, always);
      ran(player, 60);
      player.goToStage(4);
      expect(measured(player).silence).toBeNull();
      const before = listen(player).ticks.length;
      operate(player);
      const seen = [measured(player).silence];
      for (let i = 0; i < 5; i += 1) {
        player.setAnimated(false);
        player.step();
        player.goToStage(4);
        seen.push(measured(player).silence);
      }
      expect(seen).toEqual(['changed', 'changed', null, null, null, null]);
      expect(measured(player).rate).toBeGreaterThan(-20);
      expect(measured(player).rate).toBeLessThan(20);
      expect(before).toBeGreaterThan(200);
    }
    const player = ran(make(), 60);
    player.sync(1000);
    player.pause();
    expect(measured(player).silence).toBeNull();
  });

  it('故障を変えるか巻いたら、前の時計の音から求めた値は、すぐに出さなくなる。新しい音がそろったものから戻る', () => {
    // 動かす前に、解放の始まるところ（1 つ目の音の前）で変える
    for (const operate of [(player: MechanicalPlayer) => player.setFault(knob('magnet', 10)), (player: MechanicalPlayer) => player.wind()]) {
      const player = make();
      player.skip(3600);
      while (player.motion !== 'idle') player.advance(0, always);
      ran(player, 10);
      player.goToStage(0);
      const old = measured(player);
      expect([old.silence, old.rate === null, old.amplitude === null]).toEqual([null, false, false]);
      operate(player);
      /** 値が出ているか、わけ、3 つの音の図に出すビートの新しさ */
      const seen = () => {
        const listening = listen(player);
        const { rate, amplitude, silence } = measureSounds(player, listening, standardOf(small));
        return [rate !== null, amplitude !== null, silence, wholeTick(listening)?.beat ?? null];
      };
      const { beat } = player.record.state;
      expect(seen()).toEqual([false, false, 'changed', null]);
      const after = [1, 2, 4].map((stage) => {
        player.goToStage(stage); // 音が 1 つ、2 つ、3 つ鳴ったところ
        return seen();
      });
      expect(after).toEqual([[false, false, 'changed', null], [false, false, 'changed', null], [false, true, 'changed', beat]]);
      player.step();
      player.goToStage(4);
      expect(seen()).toEqual([false, true, 'changed', beat + 1]);
      player.step();
      player.goToStage(4);
      expect(seen()).toEqual([true, true, null, beat + 2]);
      // 変えた後のものだけから求めている
      expect(measured(player).rate).toBeCloseTo(inspect(small, player.record.state).dailyRate!, 0);
      expect(listen(player).ticks.length).toBeGreaterThan(75); // 前の点は、図に残る
    }
  });

  it('アンクルかコハゼが無いか、止まっていれば、わけだけを返す。外す前の音の点は残る', () => {
    const removed = (part: 'fork' | 'click') => {
      const player = ran(make(), 10);
      player.setFault({ type: 'remove', part });
      ran(player, 2);
      return player;
    };
    const none = { rate: null, beatError: null, amplitude: null };
    const [fork, click] = [removed('fork'), removed('click')];
    expect([measured(fork), measured(click)]).toEqual([{ ...none, silence: 'no-fork' }, { ...none, silence: 'no-click' }]);
    for (const player of [fork, click]) {
      const { ticks, now, changes } = listen(player);
      expect(ticks.length).toBeGreaterThan(70);
      expect(ticks.at(-1)!.at[0]).toBeLessThan(changes[0]! + 0.13);
      expect(now).toBeCloseTo(12, 4);
    }
    const stopped = make();
    stopped.setFault(knob('palletOil', 10));
    ran(stopped, 60);
    expect([stopped.stopped, measured(stopped)]).toEqual(['unlock-blocked', { ...none, silence: 'stopped' }]);
  });
});

describe('点の図', () => {
  const standard: Standard = { nominal: 0.125, lift: 58.9, first: 0.05 };
  it('早い音ほど上。5 ミリ秒を超えたら折り返す。横は、いまが 1、30 秒前が 0', () => {
    const tick = (beat: number, early: number): Tick => ({ beat, at: [beat * 0.125 + 0.05 - early / 1000], changed: false });
    const now = 200 * 0.125 + 0.05;
    const dots = dotsOf({ ticks: [tick(100, 0), tick(101, 3), tick(102, 7), tick(103, -7), tick(104, 24), tick(105, -4.9)], changed: false, changes: [], now }, standard);
    expect(dots.map(({ y }) => y)).toEqual([0, 3, -3, 3, 4, -4.9].map((y) => expect.closeTo(y, 6)));
    expect(dots.map(({ entry }) => entry)).toEqual([true, false, true, false, true, false]);
    expect(dots[0]!.x).toBeCloseTo(1 - 12.5 / 30, 6);
  });

  it('時間がたっても、故障を変えても、点は横へ動くだけ。片振りがあれば、入りヅメと出ヅメの列に分かれる', () => {
    const player = ran(make(), 20);
    const chart = (): ReadonlyMap<number, number> => {
      const listening = listen(player);
      const dots = dotsOf(listening, standardOf(small)!);
      for (const { x, y } of dots) expect(x >= 0 && x <= 1 && y >= -REACH && y < REACH).toBe(true);
      return new Map(listening.ticks.map(({ beat }, i) => [beat, dots[i]!.y]));
    };
    const before = chart();
    player.setFault(knob('beatError', 5));
    ran(player, 5);
    const after = chart();
    for (const [beat, y] of before) if (after.has(beat) && beat < 159) expect(after.get(beat)).toBeCloseTo(y, 9);
    const [last] = [Math.max(...after.keys())];
    expect(Math.abs(after.get(last)! - after.get(last - 1)!)).toBeCloseTo(1.408, 1);
    expect(before.get(0)).toBeCloseTo(0, 9);
  });
});
