import { describe, expect, it } from 'vitest';
import { beatFrom, breakable, type FaultChange, initialState, inspect, jumpsAt, type Knob, type Movement, placeOf, ratchetTeeth, type State, toNumber, turnedAt } from '../src/engine';
import { sampleMovement } from '../src/samples';
import { createPlayer, type Player } from '../src/ui/model/player';
import { CLOCK_IDS } from './helpers';

// 故障の操作と、再生の位置（docs/architecture.md 5.17）

const small = sampleMovement('small-second-1');
const always = () => true;
const knob = (name: Knob, level: number): FaultChange => ({ type: 'knob', knob: name, level });
const FORK: FaultChange = { type: 'remove', part: 'fork' };
const CLICK: FaultChange = { type: 'remove', part: 'click' };

const make = (movement: Movement = small, options: Parameters<typeof createPlayer>[1] = {}): Player => {
  const player = createPlayer(movement, options);
  player.setAnimated(false);
  player.setSpeed(1);
  return player;
};
/** 実際の速さで、seconds 秒だけ動かして止める */
const ran = (player: Player, seconds: number): Player => {
  player.run();
  player.advance(seconds, always);
  player.pause();
  return player;
};
/** まとめて進め終わるまで待つ */
const skipped = (player: Player, seconds: number): Player => {
  player.skip(seconds);
  while (player.motion !== 'idle') player.advance(0, always);
  return player;
};
const at = (player: Player) => [player.record.position, player.seconds];
const place = (player: Player) => ({ stage: player.place.stage, part: expect.closeTo(player.place.part, 9) });

describe('つまみを動かしたときの、履歴と位置（LAB-09・STP-02）', () => {
  it('同じ段階の、同じ割合に移る。続けて動かしている間は 1 件で、Step Back で動かす前の時刻に戻る', () => {
    const player = ran(make(), 1.07);
    const before = [at(player), player.record.state] as const;
    const kept = place(player);
    expect(player.place.part).toBeGreaterThan(0);
    for (const level of [1, 4, 10, 7]) {
      player.setFault(knob('trainOil', level));
      expect(player.record.position).toBe(before[0][0]! + 1);
      expect(player.place).toEqual(kept);
      expect(player.latest).toBe(player.record.position);
    }
    expect(player.record.cause).toEqual({ type: 'fault', change: knob('trainOil', 7) });
    player.stepBack();
    expect([at(player), player.record.state]).toEqual(before);
  });

  it('元の値に戻すと、記録も時刻も、動かす前とちょうど同じ', () => {
    const player = ran(make(), 1.07);
    const before = [at(player), player.latest];
    for (const level of [3, 9, 0]) player.setFault(knob('palletOil', level));
    expect([at(player), player.latest, player.record.state.faults]).toEqual([...before, undefined]);
    // もう一度動かしても、同じところへ戻れる
    player.setFault(knob('palletOil', 2));
    player.stepBack();
    expect(at(player)).toEqual(before[0]);
  });

  it('途中の目盛りで動けなくなっても、動ける目盛りに戻せば、元の位置に戻る', () => {
    // 振りが小さいので、強い油切れでは、すぐに解放できなくなる
    const state: State = { ...initialState(small), swing: 0.48 };
    const player = make(small, { opening: { state, place: { stage: 0, part: 0.5 } } });
    const kept = place(player);
    const levels = Array.from({ length: 10 }, (_, i) => i + 1);
    const stops = levels.filter((level) => typeof beatFrom(small, { ...state, faults: { trainOil: 0, palletOil: level, balanceOil: 0, magnet: 0, beatError: 0, tooth: null, fork: false, click: false } }) === 'string');
    expect(stops.length).toBeGreaterThan(0);
    expect(stops.length).toBeLessThan(10);
    for (const level of levels) {
      player.setFault(knob('palletOil', level));
      expect([level, player.stopped === null]).toEqual([level, !stops.includes(level)]);
    }
    player.setFault(knob('palletOil', 1));
    expect(player.place).toEqual(kept);
    player.setFault(knob('palletOil', 0));
    expect([player.record.position, player.place]).toEqual([0, { stage: 0, part: expect.closeTo(0.5, 12) }]);
  });

  it('別のつまみは、別の 1 件。Step Back は、1 件ずつ、動かす前の時刻へ戻る', () => {
    const player = ran(make(), 1.07);
    const [start, seconds] = at(player) as [number, number];
    player.setFault(knob('magnet', 5));
    const between = player.seconds;
    expect(between).not.toBe(seconds);
    player.setFault(knob('beatError', 5));
    player.setFault(knob('beatError', 6));
    expect([player.record.position, player.latest]).toEqual([start + 2, start + 2]);
    player.stepBack();
    expect(at(player)).toEqual([start + 1, between]);
    player.stepBack();
    expect(at(player)).toEqual([start, seconds]);
  });

  it('動いている時計は、動き続ける。時計が進んだ後の操作は、別の記録になる', () => {
    const player = make();
    player.run();
    player.advance(1.03, always);
    const start = player.record.position;
    player.setFault(knob('balanceOil', 2));
    player.setFault(knob('balanceOil', 3)); // まだ進んでいない
    expect([player.motion, player.record.position]).toEqual(['run', start + 1]);
    player.advance(1 / 60, always);
    player.setFault(knob('balanceOil', 4));
    expect([player.motion, player.latest]).toEqual(['run', start + 2]);
    player.advance(1, always);
    expect(player.record.position).toBeGreaterThan(start + 5);
    expect(player.record.state.faults?.balanceOil).toBe(4);
  });

  it('Step の動きの途中と、まとめて進めている間は、そこで止める。同じ値なら何もしない', () => {
    const player = make();
    player.setAnimated(true);
    player.step();
    player.advance(0.3, always);
    player.setFault(knob('magnet', 0));
    expect([player.motion, player.latest]).toEqual(['step', 0]);
    player.setFault(knob('magnet', 1));
    expect([player.motion, player.latest]).toEqual(['idle', 1]);
    player.skip(3600);
    player.advance(0, () => false);
    player.setFault(knob('magnet', 2));
    expect([player.motion, player.progress, player.skippedFrom, player.record.cause.type]).toEqual(['idle', null, null, 'fault']);
  });

  it('過去の記録で変えると、その後の記録を捨てる', () => {
    const player = ran(make(), 2);
    player.seek(3);
    player.setFault(knob('magnet', 5));
    expect([player.record.position, player.latest]).toEqual([4, 4]);
  });

  it('実時間に追い付いている間は、変えられない（5.4）', () => {
    const player = make();
    player.sync(0);
    player.advance(100, () => false);
    expect(player.behind).toBe(true);
    const { position } = player.record;
    for (const change of [knob('magnet', 5), FORK, { type: 'tooth', mesh: 1 } as const]) player.setFault(change);
    player.leaveFaults();
    expect([player.record.position, player.record.state.faults]).toEqual([position, undefined]);
  });
});

describe('部品を外したときの位置と、角穴車（LAB-05）', () => {
  it('衝撃の無い 1 件へは、過ぎた時間の割合で移る。Step Back で、外す前の時刻に戻る', () => {
    for (const change of [FORK, CLICK]) {
      const player = ran(make(), 1.09);
      const before = at(player);
      const share = player.seconds / player.beat!.seconds;
      player.setFault(change);
      expect(player.beat!.spin).not.toBeNull();
      expect(player.seconds / player.beat!.seconds).toBeCloseTo(share, 12);
      player.stepBack();
      expect(at(player)).toEqual(before);
    }
  });

  it('外した後につまみを動かしても、過ぎた時間の割合を保つ', () => {
    const player = ran(make(), 1.09);
    player.setFault(FORK);
    const share = player.seconds / player.beat!.seconds;
    for (const level of [5, 10]) {
      player.setFault(knob('magnet', level));
      expect(player.seconds / player.beat!.seconds).toBeCloseTo(share, 12);
    }
  });

  it('コハゼを外すと、角穴車が、使った歯の数のところまで戻る。戻る間だけ、歯を描かない', () => {
    const player = skipped(make(), 3600);
    const [wound, used] = [player.woundShown, ratchetTeeth(small, { ...player.record.state, faults: { trainOil: 0, palletOil: 0, balanceOil: 0, magnet: 0, beatError: 0, tooth: null, fork: false, click: true } })];
    expect([wound, used < wound]).toEqual([player.record.state.wound, true]);
    player.setAnimated(true);
    player.setFault(CLICK);
    expect([player.woundShown, player.unwinding, player.moving]).toEqual([wound, true, true]);
    let last = wound;
    while (player.unwinding) {
      player.advance(1 / 60, always);
      expect(player.woundShown).toBeLessThanOrEqual(last + 1e-9);
      last = player.woundShown;
    }
    expect([last, player.moving]).toEqual([used, false]);
    // 動きを見せない設定なら、すぐに戻る
    player.stepBack();
    expect(player.woundShown).toBe(wound);
    player.setAnimated(false);
    player.setFault(CLICK);
    expect([player.woundShown, player.unwinding]).toEqual([used, false]);
  });

  it('コハゼが無ければ巻けない。アンクルだけが無ければ、巻ける', () => {
    const player = skipped(make(), 3600);
    player.setFault(CLICK);
    const { position } = player.record;
    player.wind();
    expect([player.windRefused, player.record.position]).toEqual([true, position]);
    player.setFault(knob('magnet', 1));
    expect(player.windRefused).toBe(false);
    player.stepBack();
    player.stepBack();
    player.setFault(FORK);
    player.wind();
    expect([player.windRefused, player.record.cause.type]).toEqual([false, 'wind']);
  });
});

describe('「故障の前へ戻る」と、さかのぼって読む記録（LAB-03・LAB-07）', () => {
  it('最後に故障の無かった記録へ移る。故障が無いか、記録が残っていなければ、何もしない', () => {
    const player = ran(make(), 2);
    expect(player.healthy).toBeNull();
    const before = player.record;
    player.setFault(knob('magnet', 5));
    ran(player, 1);
    player.setFault(FORK);
    ran(player, 1);
    expect(player.healthy).toBe(before);
    player.leaveFaults();
    expect([player.record, player.seconds, player.healthy]).toEqual([before, 0, null]);
    player.leaveFaults();
    expect(player.record).toBe(before);

    const opened = make(small, { opening: { state: player.latest > 0 ? { ...initialState(small), faults: { trainOil: 1, palletOil: 0, balanceOil: 0, magnet: 0, beatError: 0, tooth: null, fork: false, click: false } } : initialState(small), place: { stage: 0, part: 0 } } });
    ran(opened, 1);
    const kept = at(opened);
    opened.leaveFaults();
    expect([opened.healthy, at(opened)]).toEqual([null, kept]);

    const short = make(small, { limit: 5 });
    short.setFault(knob('magnet', 5));
    ran(short, 2);
    expect(short.healthy).toBeNull();
  });

  it('さかのぼった記録は、頼んだ秒数を覆い、古い順で、いまの記録で終わる。位置は動かない', () => {
    const player = ran(make(), 40.05);
    player.setFault(knob('magnet', 5));
    ran(player, 3);
    const { record, seconds } = player;
    const records = player.recent(30);
    const now = record.state.elapsed + seconds;
    expect(records.at(-1)).toBe(record);
    expect(records.map(({ position }) => position)).toEqual(records.map((_, i) => record.position - records.length + 1 + i));
    expect(records[0]!.state.elapsed).toBeLessThanOrEqual(now - 30);
    expect(records[1]!.state.elapsed).toBeGreaterThan(now - 30);
    expect([player.record, player.seconds]).toEqual([record, seconds]);
    expect(player.recent(1e9)[0]!.position).toBe(player.oldest);
    player.seek(2);
    expect(player.recent(30).map(({ position }) => position)).toEqual([0, 1, 2]);
  });
});

describe('時計の時刻と、見せる速さ（5.3・LAB-08）', () => {
  /** 分針から読んだ、0 分からの秒数 */
  const minutes = (movement: Movement, player: Player): number => {
    const { pose } = player;
    const body = movement.bodies.findIndex(({ parts }) => parts.some((part) => part.type === 'hand' && part.kind === 'minute'));
    const start = ((movement.startSeconds + player.record.state.hands / 1000) % 3600) / 3600;
    return ((((start + pose.bodies[body]! / 360) % 1) + 1) % 1) * 3600;
  };

  it('時計の時刻は、歯が飛んでも、輪列が自由に回っても、分針の指すところと合う', () => {
    for (const id of CLOCK_IDS) {
      const movement = sampleMovement(id);
      const beat = 3600 / movement.beatsPerHour;
      const near = (player: Player, label: unknown): void => {
        const gap = (((player.clock - minutes(movement, player)) % 3600) + 3600 + 1800) % 3600 - 1800;
        expect([label, Math.abs(gap) <= beat]).toEqual([label, true]);
      };
      for (const { mesh } of breakable(movement)) {
        const player = make(movement);
        player.setFault({ type: 'tooth', mesh });
        for (const amount of [60, 3600, 3600]) {
          skipped(player, amount);
          ran(player, 1.23);
          near(player, [id, mesh, amount]);
        }
      }
      const player = make(movement);
      player.setFault(FORK);
      for (let i = 0; i < 5; i += 1) near(ran(player, 1.01), [id, 'fork', i]);
    }
  });

  it('実時間との差に、針の飛んだぶんが入る（UI-10）', () => {
    const player = make();
    const { mesh } = breakable(small).find(({ body }) => small.bodies[body]!.name === '三番車')!;
    player.setFault({ type: 'tooth', mesh });
    player.sync(0);
    expect(player.ahead).toBeCloseTo(0, 9);
    const count = (): number => Number(jumpsAt(small, player.record.state, turnedAt(player.record.state)));
    while (player.record.state.elapsed < 500) player.advance(1, always);
    expect(count()).toBe(2);
    expect(player.ahead).toBeCloseTo(12 - (4.54 * 500) / 86_400, 2); // 1 回に 6 秒
  });

  it('見せている 1 秒で、ビートの中を何秒進めているか', () => {
    const player = createPlayer(small);
    expect(player.tempo).toBe(0);
    player.run();
    for (const speed of [1, 0.1, 0.02] as const) {
      player.setSpeed(speed);
      expect(player.tempo).toBe(speed);
    }
    player.pause();
    player.step();
    expect(player.tempo).toBeCloseTo(player.beat!.seconds / 2.4, 9);
    player.pause();
    player.skip(3600);
    expect(player.tempo).toBe(0);
  });

  it('描画の間隔は、遅れたらすぐに延び、少しずつ戻る。毎秒 60 回より短くはしない', () => {
    const player = make();
    expect(player.interval).toBe(1 / 60);
    player.run();
    player.advance(1 / 120, always);
    expect(player.interval).toBe(1 / 60);
    player.advance(1 / 20, always);
    expect(player.interval).toBe(1 / 20);
    player.advance(1 / 60, always);
    expect(player.interval).toBeGreaterThan(1 / 25);
    for (let i = 0; i < 60; i += 1) player.advance(1 / 60, always);
    expect(player.interval).toBeCloseTo(1 / 60, 3);
    player.advance(60, always); // ほかのタブから戻ったとき。その描画だけは、進んだぶんで決める
    expect(player.interval).toBeCloseTo(60, 6);
    player.advance(1 / 60, always);
    expect(player.interval).toBeLessThan(0.1);
  });

  it('実時間で、遅れたぶんを追い付いた描画では、間隔を、実際に進んだ時間で決める', () => {
    const player = make();
    player.setSpeed(1);
    player.sync(0);
    player.advance(3000, () => false); // 1 回では進めきれず、残りがある
    const before = player.record.state.elapsed;
    player.advance(1 / 60, always);
    const gone = player.record.state.elapsed - before;
    expect(gone).toBeGreaterThan(100);
    expect(Math.abs(player.interval - gone)).toBeLessThan(1);
    player.advance(1 / 60, always); // 追い付いたので、元に戻る
    expect(player.interval).toBeLessThan(0.11);
  });

  it('故障を入れても、ビートの中の場所は、エンジンで求めたものと同じ', () => {
    const player = ran(make(), 5.02);
    player.setFault(knob('balanceOil', 6));
    ran(player, 3.01);
    const beat = beatFrom(small, player.record.state);
    if (typeof beat === 'string') throw new Error(beat);
    expect(player.place).toEqual(placeOf(beat, player.seconds));
    expect(toNumber(inspect(small, player.record.state).remaining)).toBeLessThan(7);
  });
});
