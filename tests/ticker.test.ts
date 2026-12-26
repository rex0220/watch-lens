import { describe, expect, it } from 'vitest';
import { beatFrom, initialState, type State } from '../src/engine';
import { sampleMovement } from '../src/samples';
import { createPlayer, type MechanicalPlayer } from '../src/ui/model/player';
import { STRIKES } from '../src/ui/model/sounds';
import { createTicker } from '../src/ui/sound/ticker';
import { type Voice, wave } from '../src/ui/sound/voices';

// 音を鳴らす部分を、音の出ない部品に差し替えて確かめる（UI-11・5.8）。

interface Booked {
  readonly at: number;
  /** 予約した時刻 */
  readonly made: number;
  /** 鳴らす音。入りヅメの側（0）か出ヅメの側（1）かと、3 つの音のどれか */
  readonly voice: string;
  /** 鳴らす波形 */
  readonly data: Float32Array;
  stopped: boolean;
  /** 止めた時刻 */
  halted: number;
  ended: (() => void) | null;
}

/** 音を出す部品の代わり。予約と取り消しを書き留める。鳴り終わった音と、取り消した音は、後で onended を呼ぶ。 */
function silent(delay: number) {
  const log = {
    booked: [] as Booked[], made: 0, closed: 0, now: 0, delay, state: 'running', resumed: 0,
    tell: (): void => {},
    /** 調べてから、次に止めるまでに、音の時計が進む長さ（秒） */
    jump: 0,
  };
  const open = () => {
    log.made += 1;
    log.now = 0;
    let voices = 0;
    const context = {
      onstatechange: null as (() => void) | null,
      get state() {
        return log.state;
      },
      resume: () => {
        log.resumed += 1;
        log.state = 'running';
        return Promise.resolve();
      },
      sampleRate: 48_000,
      get outputLatency() {
        return log.delay;
      },
      get currentTime() {
        return log.now;
      },
      createBuffer: (_: number, length: number) => {
        // 種類を替えると、また入りヅメの側から作る
        const voice = `${Math.floor(voices / STRIKES.length) % 2}/${STRIKES[voices % STRIKES.length]}`;
        voices += 1;
        const data = new Float32Array(length);
        return { voice, getChannelData: () => data };
      },
      createBufferSource: () => {
        const node = { buffer: null as { voice: string; getChannelData: () => Float32Array } | null, onended: null as (() => void) | null, connect() {}, start, stop };
        let entry: Booked | null = null;
        function start(at: number) {
          if (entry !== null) throw new Error('同じ部品を 2 回は鳴らせません');
          entry = { at, made: log.now, voice: node.buffer!.voice, data: node.buffer!.getChannelData(), stopped: false, halted: Infinity, ended: () => node.onended?.() };
          log.booked.push(entry);
        }
        function stop() {
          if (entry === null) throw new Error('鳴らす前には止められません');
          log.now += log.jump;
          log.jump = 0;
          entry.stopped = true;
          entry.halted = log.now;
        }
        return node;
      },
      close: () => {
        log.closed += 1;
        return Promise.resolve();
      },
    };
    log.tell = () => context.onstatechange?.();
    return context as unknown as AudioContext;
  };
  return { log, ticker: createTicker(open) };
}
type Box = ReturnType<typeof silent>;
/** 鳴り始めるまでの時間がこれより短い音は、止めない・差し替えない（5.14） */
const EDGE = 0.02;

const small = sampleMovement('small-second-1');
const running = (): MechanicalPlayer => {
  const player = createPlayer(small);
  player.setSpeed(1);
  player.run();
  return player;
};

/** seconds 秒ぶん、毎秒 60 回の描画で動かす。 */
function play(player: MechanicalPlayer, { log, ticker }: Box, seconds: number, each = (): void => {}): void {
  for (let i = 0; i < Math.round(seconds * 60); i += 1) {
    player.advance(1 / 60, () => true);
    log.now += 1 / 60;
    each();
    ticker.follow(player, false);
    for (const entry of log.booked) {
      if (entry.ended === null || (!entry.stopped && entry.at + 0.06 > log.now)) continue;
      entry.ended();
      entry.ended = null;
    }
  }
}
/** 音を出せるようにした後、音の時計が 1 秒進んだところ */
const start = (delay: number): Box => {
  const box = silent(delay);
  box.ticker.unlock();
  box.log.now = 1;
  return box;
};
/** まだ鳴っていない、取り消していない音 */
const pending = ({ log }: Box) => log.booked.filter(({ at, stopped }) => at > log.now && !stopped);
/** そのうち、取り消せるもの */
const later = (box: Box) => pending(box).filter(({ at }) => at > box.log.now + EDGE);

/** 満巻きから続けて動かしたときに、図で 3 つの音が起きる時刻（秒）。通し番号の順 */
const strikesFrom = (first: State): readonly { readonly voice: string; readonly at: number }[] => {
  const found = [];
  let state = first;
  let from = 0;
  for (let count = 0; count < 100; count += 1) {
    const beat = beatFrom(small, state);
    if (typeof beat === 'string') throw new Error('止まりました');
    for (const kind of STRIKES) found.push({ voice: `${state.beat % 2}/${kind}`, at: from + beat.segments.find(({ phase }) => phase === kind)!.from });
    from += beat.seconds;
    state = beat.next;
  }
  return found;
};
const shown = strikesFrom(initialState(small));
/** 鳴った音が、何番目の音か。同じ音は 0.25 秒おきなので、鳴った時刻にいちばん近いものと決まる。late は、図とのずれ */
function numbered({ voice, at }: Booked, delay: number, inWatch = (heard: number): number => heard, strikes = shown) {
  const heard = inWatch(at - 1 + delay);
  let best = -1;
  for (const [i, each] of strikes.entries()) {
    if (each.voice === voice && (best < 0 || Math.abs(each.at - heard) < Math.abs(strikes[best]!.at - heard))) best = i;
  }
  return { order: best, late: heard - strikes[best]!.at };
}

describe('音の予約と取り消し（UI-11・AD-20）', () => {
  it('出力の遅れが 0.3 秒あっても、鳴る数は減らない', () => {
    const counts = [0, 0.016, 0.25, 0.3].map((delay) => {
      const box = start(delay);
      play(running(), box, 10);
      return box.log.booked.length;
    });
    expect(counts[0]).toBeGreaterThan(235);
    for (const count of counts) expect(Math.abs(count - counts[0]!)).toBeLessThanOrEqual(9);
  });

  // 2 秒後から、毎秒 60 回の描画のたびに each だけ変わり、to で止まる
  it.each([
    { from: 0.25, to: 0, each: 1 },
    { from: 0.5, to: 0.016, each: 1 },
    { from: 0.25, to: 0, each: 0.001 },
    { from: 0, to: 0.016, each: 1 },
    { from: 0, to: 0.25, each: 1 },
    { from: 0, to: 0.25, each: 0.001 },
  ])('出力の遅れが $from 秒から $to 秒に変わっても（1 回に $each 秒まで）、同じ音を 2 回鳴らさず、図にそろえ直す', ({ from, to, each }) => {
    // 変わる瞬間に、鳴っている音があるときと、無いとき
    for (const moment of [3, 3.03, 3.06, 3.09]) {
      const box = start(from);
      const { log } = box;
      const player = running();
      /** その時刻に予約した音の、遅れ */
      const delays: { at: number; delay: number }[] = [];
      /** 予約し直したときに、間に合わなくなった範囲（図の時刻） */
      const late: (readonly [from: number, to: number])[] = [];
      let assumed = from;
      const change = (): void => {
        if (log.now > moment) log.delay += Math.sign(to - log.delay) * Math.min(each, Math.abs(to - log.delay));
        delays.push({ at: log.now, delay: log.delay });
        if (Math.abs(log.delay - assumed) <= 0.03) return;
        late.push([log.now - 1 + assumed, log.now - 1 + log.delay]);
        assumed = log.delay;
      };
      play(player, box, 10, change);
      const heard = log.booked
        .filter(({ at, stopped }) => !stopped && at <= log.now)
        .map((entry) => ({ at: entry.at, ...numbered(entry, delays.filter(({ at }) => at <= entry.made).at(-1)?.delay ?? from) }));
      const orders = heard.map(({ order }) => order);
      expect(orders).toEqual([...new Set(orders)].sort((a, b) => a - b)); // 重なりも、順の乱れも無い
      const missed = Array.from({ length: orders.at(-1)! - orders[0]! }, (_, i) => orders[0]! + i).filter((order) => !orders.includes(order));
      // 抜けてよいのは、遅れが増えて、もう間に合わない音だけ。少しずつ直しているぶん（30 ミリ秒まで）は、手前にずれうる
      for (const order of missed) {
        const { at } = shown[order]!;
        expect([order, late.some(([begin, end]) => at >= begin - 0.03 && at < end)]).toEqual([order, true]);
      }
      if (to - from > 0.2) expect(missed.length).toBeGreaterThan(0);
      else expect(missed).toEqual([]);
      // 変わり終えて 3 秒たてば、図にそろう
      const settled = heard.filter(({ at }) => at > 9.5);
      expect(settled.length).toBeGreaterThan(20);
      for (const { late } of settled) expect(Math.abs(late)).toBeLessThan(0.003);
    }
  });

  it('遅れの大きい出力先で、巻く・速さを変えるときも、鳴らし始めた音をもう一度鳴らさない', () => {
    for (const operate of [(player: MechanicalPlayer) => player.wind(), (player: MechanicalPlayer) => player.setSpeed(0.1), (player: MechanicalPlayer) => player.sync(0)]) {
      const box = start(0.3);
      const player = running();
      play(player, box, 2);
      const before = box.log.booked.filter(({ at, stopped }) => !stopped && at <= box.log.now + EDGE).length;
      operate(player);
      box.ticker.follow(player, true);
      // 初めの 0.3 秒と、最初の描画までのぶんは、間に合わないので鳴っていない
      const first = numbered(box.log.booked[0]!, 0.3).order;
      expect(first).toBe(shown.findIndex(({ at }) => at >= 0.3 + 1 / 60));
      const next = later(box)[0];
      if (next !== undefined) expect(next.voice).toBe(shown[first + before]!.voice);
      play(player, box, 6);
      const speed = Number(player.speed);
      const orders = box.log.booked
        .filter(({ at, stopped }) => !stopped && at <= box.log.now)
        // 速さを変えた後（図の 2 秒から）は、時計の中の時間がゆっくり進む
        .map((entry, i) => numbered(entry, 0.3, (heard) => (i < before ? heard : 2 + (heard - 2) * speed)).order);
      expect(orders).toEqual(orders.map((_, i) => first + i)); // 抜けも重なりも無い
      expect(orders.length).toBeGreaterThan(before);
    }
  });

  it('止めてから続きを動かしても、鳴らし始めた音をもう一度鳴らさず、抜けも無い', () => {
    for (const delay of [0, 0.3]) {
      // 1 回の「チク」の前後で、描画と描画の間に止める
      for (const [frames, into] of Array.from({ length: 64 }, (_, i) => [Math.floor(i / 4), (i % 4) / 4] as const)) {
        const box = start(delay);
        const { log, ticker } = box;
        const player = running();
        play(player, box, 2 + frames / 60);
        player.advance(into / 60, () => true);
        log.now += into / 60;
        player.pause();
        ticker.follow(player, true);
        const stopped = log.now;
        expect(later(box)).toEqual([]);
        log.now += 0.5;
        const before = log.booked.filter((entry) => !entry.stopped).length;
        for (const entry of log.booked) entry.ended?.();
        for (const entry of log.booked) entry.ended = null;
        player.run();
        ticker.follow(player, true);
        play(player, box, 1);
        // 止めていた 0.5 秒は、図の時間が進んでいない
        const heard = log.booked.filter(({ at, stopped: halted }) => !halted && at <= log.now);
        const orders = heard.map((entry, i) => numbered(entry, delay, (time) => (i < before ? time : time - 0.5)).order);
        expect([delay, frames, into, orders]).toEqual([delay, frames, into, orders.map((_, i) => orders[0]! + i)]);
        expect(heard.length - before).toBeGreaterThan(delay === 0 ? 20 : 12);
        for (const { at, made } of heard.slice(0, before)) expect([made <= stopped, at <= stopped + EDGE]).toEqual([true, true]);
      }
    }
  });

  it('遅れの大きい出力先で、巻けるところで巻き、速さを落としても、鳴らし始めた音をもう一度鳴らさない', () => {
    const first = { ...initialState(small), beat: 100_000 };
    const strikes = strikesFrom(first);
    for (const paused of [true, false]) {
      for (let frames = 0; frames < 16; frames += 1) {
        const box = start(0.3);
        const { log, ticker } = box;
        const player = createPlayer(small, { opening: { state: first, place: { stage: 0, part: 0 } } });
        player.setSpeed(1);
        player.run();
        const seconds = 2 + frames / 60;
        play(player, box, seconds);
        const act = (change: () => void): void => {
          change();
          ticker.follow(player, true);
        };
        if (paused) act(() => player.pause());
        act(() => player.wind());
        expect(player.record.state.wound).toBeGreaterThan(first.wound); // 満巻きではないので、巻ける
        act(() => player.setSpeed(0.1));
        const before = log.booked.filter(({ at, stopped }) => !stopped && at <= log.now + EDGE).length;
        if (paused) act(() => player.run());
        play(player, box, 6);
        const heard = log.booked.filter(({ at, stopped }) => !stopped && at <= log.now);
        const orders = heard.map((entry, i) => numbered(entry, 0.3, (time) => (i < before ? time : seconds + (time - seconds) * 0.1), strikes).order);
        expect([paused, frames, orders]).toEqual([paused, frames, orders.map((_, i) => orders[0]! + i)]);
        expect(heard.length).toBeGreaterThan(before);
      }
    }
  });

  it('前のビートへ戻したら、同じ音をまた鳴らす', () => {
    const box = start(0);
    const player = running();
    player.setAnimated(false);
    play(player, box, 2);
    player.pause();
    box.ticker.follow(player, true);
    const known = box.log.booked.length;
    for (let i = 0; i < 5; i += 1) {
      player.stepBack();
      box.ticker.follow(player, true);
    }
    player.run();
    box.ticker.follow(player, true);
    play(player, box, 0.5);
    // 5 ビート戻したので、鳴ったことのある音から始まる
    const again = box.log.booked.slice(known).filter(({ stopped }) => !stopped);
    expect(again.length).toBeGreaterThan(5);
    expect(again[0]!.at - box.log.now + 0.5).toBeLessThan(0.21);
  });

  /** 鳴らした波形が、その種類のものか */
  const sounds = ({ voice: key, data }: Booked, voice: Voice): boolean => {
    const [side, kind] = key.split('/');
    const expected = wave(voice, STRIKES.find((each) => each === kind)!, side === '0' ? 0 : 1, 48_000);
    return data.length === expected.length && data.every((value, i) => value === expected[i]);
  };

  it('鳴っている間に種類を替えると、抜けも重なりも無く、次の音から替わる', () => {
    for (const delay of [0, 0.3]) {
      // 1 回の「チク」の前後の、描画と描画の間に替える。into は、前の描画からの割合
      for (const [frames, into] of Array.from({ length: 32 }, (_, i) => [Math.floor(i / 4), (i % 4) / 4] as const)) {
        const box = start(delay);
        const player = running();
        play(player, box, 2 + frames / 60);
        player.advance(1 / 60, () => true);
        box.log.now += into / 60;
        // すぐに鳴り始める音は、差し替えない
        const changed = box.log.now + EDGE;
        const kept = pending(box).filter(({ at }) => at <= changed);
        const old = later(box);
        expect(old.length).toBeGreaterThan(0);
        box.ticker.choose('wall');
        // 描画を待たずに、同じ時刻の新しい音に差し替える
        expect(old.every(({ stopped }) => stopped)).toBe(true);
        expect(kept.some(({ stopped }) => stopped)).toBe(false);
        const times = (entries: readonly Booked[]) => entries.map(({ at, voice }) => ({ at, voice }));
        expect(times(pending(box))).toEqual(times([...kept, ...old]));
        // 同じ種類を選んでも、何もしない
        const known = box.log.booked.length;
        box.ticker.choose('wall');
        expect([box.log.booked.length, pending(box).length]).toEqual([known, kept.length + old.length]);
        box.log.now += (1 - into) / 60;
        box.ticker.follow(player, false);
        play(player, box, 1);
        const heard = box.log.booked.filter(({ at, stopped }) => !stopped && at <= box.log.now);
        const orders = heard.map((entry) => numbered(entry, delay).order);
        expect(orders).toEqual(orders.map((_, i) => orders[0]! + i));
        expect(heard.length).toBeGreaterThan(60);
        for (const entry of heard) expect(sounds(entry, entry.at <= changed ? 'wrist' : 'wall')).toBe(true);
      }
    }
  });

  it('種類を替えている間に音の時計が進んでも、鳴り始めた音を途中で止めず、同じ音を 2 回鳴らさない', () => {
    // 調べてから止めるまでの間に、音の時計が 10 ミリ秒進む。鳴り始める 0.5 ミリ秒前から 40 ミリ秒前まで
    for (const before of [0.0005, 0.005, 0.0095, 0.0195, 0.0205, 0.04]) {
      const box = start(0);
      const player = running();
      play(player, box, 2);
      // 3 つの音の初めのもの。その前の音は、とうに鳴り終わっている
      const next = pending(box).find(({ at, voice }) => at > box.log.now + before && voice.endsWith(STRIKES[0]))!;
      box.log.now = next.at - before;
      box.log.jump = 0.01;
      box.ticker.choose('wall');
      box.log.jump = 0;
      expect([before, next.stopped]).toEqual([before, before > EDGE]);
      // 止めた音は、まだ鳴り始めていない。鳴る音は、どの時刻にも 1 つ
      for (const { at, stopped, halted } of box.log.booked) if (stopped) expect(halted).toBeLessThan(at);
      expect(box.log.booked.filter(({ at, voice, stopped }) => at === next.at && voice === next.voice && !stopped)).toHaveLength(1);
    }
  });

  it('端末の側で音が止められているときは、まだ鳴っていない音をすべて取り消す', () => {
    const box = start(0);
    play(running(), box, 2);
    box.log.now = pending(box)[0]!.at - 0.001;
    box.log.state = 'interrupted';
    box.log.tell();
    expect(pending(box)).toEqual([]);
  });

  it('種類を替えた直後に予約し直しても、差し替えた古い音を鳴ったものと数えない', () => {
    for (const delay of [0, 0.3]) {
      for (let frames = 0; frames < 8; frames += 1) {
        const box = start(delay);
        const player = running();
        play(player, box, 2 + frames / 60);
        for (const voice of ['wall', 'soft', 'alarm'] as const) box.ticker.choose(voice);
        play(player, box, 1 / 60); // 取り消した音の onended が届く
        box.ticker.follow(player, true);
        play(player, box, 1);
        const orders = box.log.booked.filter(({ at, stopped }) => !stopped && at <= box.log.now).map((entry) => numbered(entry, delay).order);
        expect(orders).toEqual(orders.map((_, i) => orders[0]! + i));
        expect(orders.length).toBeGreaterThan(60);
      }
    }
  });

  it('鳴らす前に選んだ種類で鳴り、音の部品を作り直しても保つ', () => {
    const box = silent(0);
    box.ticker.choose('soft');
    expect(box.log.made).toBe(0); // 選んだだけでは、音の部品を作らない
    box.ticker.unlock();
    box.log.now = 1;
    const player = running();
    play(player, box, 0.5);
    box.ticker.close();
    box.ticker.unlock();
    play(player, box, 0.5);
    expect(box.log.made).toBe(2);
    expect(box.log.booked.length).toBeGreaterThan(15);
    expect(box.log.booked.every((entry) => sounds(entry, 'soft'))).toBe(true);
  });

  it('止めてから動かすと、止めたところから鳴らし直す。見本を替えたら、初めから鳴らす', () => {
    const box = start(0.3);
    const player = running();
    play(player, box, 2);
    player.pause();
    box.ticker.follow(player, true);
    const known = box.log.booked.length;
    const last = box.log.booked.filter(({ stopped }) => !stopped).at(-1)!;
    player.run();
    box.ticker.follow(player, true);
    play(player, box, 1);
    const again = box.log.booked.slice(known).find(({ stopped }) => !stopped)!;
    // 図はまだ 2 秒のところ。間に合う音は 2.3 秒より後で、そのうち、止める前に鳴らし始めたものの次から続く
    expect(shown[numbered(again, 0.3).order]!.at).toBeGreaterThanOrEqual(2.3 - 1e-6);
    expect(numbered(again, 0.3).order).toBe(numbered(last, 0.3).order + 1);
    player.reset();
    box.ticker.follow(player, true);
    const reset = box.log.booked.length;
    player.run();
    box.ticker.follow(player, true);
    play(player, box, 1);
    expect(box.log.booked.length - reset).toBeGreaterThan(15); // 戻したところから、もう一度鳴らす
    const count = box.log.booked.length;
    const other = running();
    const old = later(box);
    expect(old.length).toBeGreaterThan(0);
    box.ticker.follow(other, false); // 操作と伝えなくても、時計が替わったら予約し直す
    expect(old.every(({ stopped }) => stopped)).toBe(true);
    play(other, box, 1);
    expect(box.log.booked.length - count).toBeGreaterThan(15);
  });

  it('押すまで鳴らさず、過ぎた時刻には予約しない', () => {
    const box = silent(0);
    box.log.state = 'suspended';
    play(running(), box, 1);
    expect([box.log.made, box.log.booked.length]).toEqual([0, 0]);
    box.ticker.unlock();
    box.ticker.unlock();
    expect([box.log.made, box.log.resumed]).toEqual([1, 1]);
    const player = running();
    for (let i = 0; i < 120; i += 1) {
      const known = box.log.booked.length;
      play(player, box, 1 / 60);
      for (const { at } of box.log.booked.slice(known)) expect(at).toBeGreaterThanOrEqual(box.log.now);
    }
    expect(box.log.booked.length).toBeGreaterThan(40);
  });

  it('止める・巻く・速さを変えると、予約を取り消し、同じ音を 2 回鳴らさない', () => {
    const box = start(0.016);
    const player = running();
    play(player, box, 1);
    expect(pending(box).length).toBeGreaterThan(0);
    player.pause();
    box.ticker.follow(player, true);
    expect(later(box)).toEqual([]);
    const known = box.log.booked.length;
    play(player, box, 0.5);
    expect(box.log.booked).toHaveLength(known);

    player.run();
    box.ticker.follow(player, true);
    for (const operate of [() => player.wind(), () => player.setSpeed(0.1), () => player.setSpeed(1), () => player.goToStage(0)]) {
      play(player, box, 0.7);
      while (later(box).length === 0) play(player, box, 1 / 60); // 遅いと、次の音まで間がある
      const old = later(box);
      operate();
      box.ticker.follow(player, true);
      expect(old.filter(({ stopped }) => !stopped)).toEqual([]);
      // 動いていれば、すぐに、いまの位置から予約し直す
      expect(pending(box).length).toBeGreaterThanOrEqual(player.motion === 'run' && player.speed === 1 ? 3 : 0);
      if (player.motion !== 'run') player.run();
    }
    play(player, box, 1);
    const heard = box.log.booked.filter(({ stopped }) => !stopped).map(({ at }) => at);
    for (const [i, at] of heard.slice(1).entries()) expect(at - heard[i]!).toBeGreaterThan(0.0005);
  });

  it('故障を変えると、予約し直す。アンクルかコハゼを外すと、1 つも残さない（LAB-02・LAB-05）', () => {
    for (const delay of [0, 0.016, 0.12]) {
      for (const part of ['fork', 'click'] as const) {
        const box = start(delay);
        const player = running();
        const wait = (): void => {
          play(player, box, 0.7);
          while (later(box).length === 0) play(player, box, 1 / 60);
        };
        wait();
        // つまみを動かし続ける。描画のたびに変えても、前の予約を残さない
        for (let level = 1; level <= 6; level += 1) {
          const old = later(box);
          player.setFault({ type: 'knob', knob: 'magnet', level });
          box.ticker.follow(player, true);
          expect(old.filter(({ stopped }) => !stopped)).toEqual([]);
          play(player, box, 1 / 60);
        }
        wait();
        player.setFault({ type: 'remove', part });
        box.ticker.follow(player, true);
        expect([part, later(box)]).toEqual([part, []]);
        const silentFrom = box.log.booked.length;
        play(player, box, 1);
        expect(box.log.booked).toHaveLength(silentFrom);
        // 故障の前へ戻って動かせば、また鳴る
        player.restore('all');
        box.ticker.follow(player, true);
        player.run();
        box.ticker.follow(player, true);
        play(player, box, 1);
        expect(box.log.booked.length - silentFrom).toBeGreaterThan(15);
        // どの音も、2 度は鳴らない。同じ側の同じ音は、2 ビートおきにしか来ない
        const heard = box.log.booked.slice(0, silentFrom).filter(({ stopped }) => !stopped);
        for (const [i, { at, voice }] of heard.entries()) {
          const next = heard.slice(i + 1).find((other) => other.voice === voice);
          if (next !== undefined) expect([voice, next.at - at > 0.2]).toEqual([voice, true]);
        }
      }
    }
  });

  it('画面を隠したとき・止まったとき・追い付き始めたときも、取り消す', () => {
    const hidden = start(0);
    const player = running();
    play(player, hidden, 1);
    hidden.ticker.cancel();
    expect(later(hidden)).toEqual([]);
    play(player, hidden, 0.5);
    expect(pending(hidden).length).toBeGreaterThan(0);

    const catching = start(0);
    const live = createPlayer(sampleMovement('small-second-1'));
    live.sync(0);
    play(live, catching, 1);
    expect(pending(catching).length).toBeGreaterThan(0);
    live.advance(3600, () => false);
    expect(live.behind).toBe(true);
    catching.ticker.follow(live, false);
    expect(later(catching)).toEqual([]);

    const ending = start(0);
    const movement = sampleMovement('small-second-1');
    const last = createPlayer(movement, { opening: { state: { ...initialState(movement), beat: 1_209_598 }, place: { stage: 0, part: 0 } } });
    last.setSpeed(1);
    last.run();
    play(last, ending, 1);
    expect(last.stopped).toBe('mainspring-empty');
    expect(ending.log.booked).toHaveLength(6);
  });

  it('端末の側で音が止められたら、予約を取り消す。押すと、また鳴らす', () => {
    const box = start(0);
    const player = running();
    play(player, box, 1);
    expect(pending(box).length).toBeGreaterThan(0);
    box.log.state = 'interrupted';
    box.log.tell(); // 描画が止まっていても、知らせで取り消す
    expect(pending(box)).toEqual([]);
    box.ticker.follow(player, false);
    const known = box.log.booked.length;
    play(player, box, 0.5);
    expect(box.log.booked).toHaveLength(known);
    box.ticker.unlock();
    play(player, box, 0.5);
    expect([box.log.resumed, box.log.booked.length > known]).toEqual([1, true]);
  });

  it('ストップウォッチ: 「ストップ」で、まだ鳴っていない音を取り消す。同じビートから始め直しても、残りの音が鳴る（SWT-07）', () => {
    const box = start(0);
    const player = createPlayer(sampleMovement('stopwatch-1'));
    player.setSpeed(1);
    const press = (): void => {
      player.press(player.action!);
      box.ticker.follow(player, true);
    };
    press();
    play(player, box, 0.03);
    expect(later(box).length).toBeGreaterThan(0);
    const { beat } = player.record.state;
    press();
    expect([player.stopped, later(box).length]).toEqual(['held', 0]);
    // 止めている間は、何も鳴らない
    const before = box.log.booked.length;
    play(player, box, 0.5);
    expect(box.log.booked).toHaveLength(before);
    press();
    press();
    expect(player.record.state.beat).toBe(beat);
    play(player, box, 0.4);
    // 解放の前で止めたので、そのビートの 3 つの音と、次のビートの音が鳴る
    const heard = box.log.booked.filter(({ at, stopped }) => !stopped && at <= box.log.now).map(({ voice }) => voice);
    expect(heard.slice(0, 4)).toEqual(['0/unlock', '0/impulse', '0/hold', '1/unlock']);
  });

  it('ストップウォッチ: 遅れの大きい出力先で先に鳴らし始めた音があり、止めている間に出力先を替えても、始め直した後の音が抜けない（SWT-07）', () => {
    const box = start(0.5);
    const player = createPlayer(sampleMovement('stopwatch-1'));
    player.setSpeed(1);
    const press = (): void => {
      player.press(player.action!);
      box.ticker.follow(player, true);
    };
    press();
    play(player, box, 1.03);
    press();
    press();
    // イヤホンを外して、遅れの無いスピーカーにした
    box.log.delay = 0;
    play(player, box, 0.5);
    const { beat } = player.record.state;
    const from = box.log.booked.length;
    press();
    play(player, box, 1);
    // 止めたビートの残りから、続けて鳴る
    const voices = box.log.booked.slice(from).filter(({ stopped }) => !stopped).map(({ voice }) => voice);
    const every = Array.from({ length: 5 }, (_, i) => STRIKES.map((kind) => `${(beat + i) % 2}/${kind}`)).flat();
    expect(voices.slice(0, 12)).toEqual(every.slice(0, 12));
  });

  it('ストップウォッチ: 「ストップ」の記録から Run でたどっても、直接スタートしたときと同じ音が鳴る（SWT-07。付録 B.21 の B-1）', () => {
    const box = start(0);
    const player = createPlayer(sampleMovement('stopwatch-1'));
    player.setSpeed(1);
    const act = (change: () => void): void => {
      change();
      box.ticker.follow(player, true);
    };
    const press = (): void => act(() => player.press(player.action!));
    /** operate の後に鳴った音と、その時刻 */
    const heard = (operate: () => void): readonly (readonly [string, number])[] => {
      const [from, began] = [box.log.booked.length, box.log.now];
      operate();
      play(player, box, 0.08);
      return box.log.booked.slice(from).filter(({ at, stopped }) => !stopped && at <= box.log.now).map(({ voice, at }) => [voice, at - began]);
    };
    // 解放に入ったところで止める。始め直すと、数ミリ秒で衝撃の音が鳴る
    press();
    act(() => player.goToStage(1));
    press();
    const at = player.record.position;
    press();
    const direct = heard(press);
    expect(direct.map(([voice]) => voice)).toEqual(['0/impulse', '0/hold']);
    expect(direct[0]![1]).toBeLessThan(1 / 60);
    press();
    act(() => player.seek(at));
    const replayed = heard(() => act(() => player.run()));
    expect(replayed).toEqual(direct.map(([voice, time]) => [voice, expect.closeTo(time, 6)]));
  });

  it('閉じると、音の部品も閉じる。次に押したときは作り直す', () => {
    const box = start(0);
    const player = running();
    play(player, box, 0.5);
    box.ticker.close();
    expect([box.log.closed, pending(box).length]).toEqual([1, 0]);
    box.ticker.close();
    expect(box.log.closed).toBe(1);
    const tellClosed = box.log.tell;
    const known = box.log.booked.length;
    play(player, box, 0.5);
    expect(box.log.booked).toHaveLength(known);
    box.ticker.unlock();
    play(player, box, 0.5);
    expect([box.log.made, box.log.booked.length > known]).toEqual([2, true]);
    // 前の部品が閉じた知らせが後から来ても、新しい予約は消さない
    const fresh = pending(box).length;
    expect(fresh).toBeGreaterThan(0);
    box.log.state = 'closed';
    tellClosed();
    expect(pending(box)).toHaveLength(fresh);
  });
});
