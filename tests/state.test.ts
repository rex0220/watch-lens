import { describe, expect, it } from 'vitest';
import { initialState, inspect, nextBeat, ratio, remainingTurns, type State, stopReason, toNumber, windMainspring } from '../src/engine';
import { bodyWith, compiled, fixed, gear, machine, mesh, sample } from './helpers';

const { movement } = compiled(sample('small-second'));
const at = (beat: number, wound = 7): State => ({ beat, wound: ratio(wound) });
const LAST = 1_209_600; // 7 巻き × 21,600 秒 × 8 ビート

describe('ゼンマイ（MOV-08）', () => {
  it('7 巻きで 1,209,600 ビート動き、残量 0 で止まる', () => {
    expect(stopReason(movement, at(LAST - 1))).toBeNull();
    expect(nextBeat(movement, at(LAST - 1))).toEqual(at(LAST));
    expect(remainingTurns(movement, at(LAST))).toEqual(ratio(0));
    expect(stopReason(movement, at(LAST))).toBe('mainspring-empty');
    expect(nextBeat(movement, at(LAST))).toBeNull();
  });

  it('1 ビートに満たない端数が残っても止まる', () => {
    // ガンギ車は 1 ビートに 1/30 回転、ゼンマイはその 7/3 倍。10 巻きは 128 ビートと、端数
    const uneven = compiled(machine([gear('a', 7), gear('b', 3)], [fixed('spring', 'b'), mesh('b', 'a'), fixed('a', 'escape')])).movement;
    expect(uneven.unwindPerBeat).toEqual(ratio(7, 90));
    let state = initialState(uneven);
    for (let next = nextBeat(uneven, state); next !== null; next = nextBeat(uneven, state)) state = next;
    expect(state.beat).toBe(128);
    expect(remainingTurns(uneven, state)).toEqual(ratio(4, 90));
    expect(inspect(uneven, state).springTorque).toBe(0);
  });

  it('トルクは、残量に応じて直線で下がり、止まると 0 になる', () => {
    const torque = (beat: number) => inspect(movement, at(beat)).springTorque;
    expect(torque(0)).toBe(0.008);
    const json = sample('small-second');
    Object.assign(json.parts[0], { torqueFull: 1e-12, torqueEmpty: 1000 });
    const extreme = compiled(json).movement;
    expect(inspect(extreme, initialState(extreme)).springTorque).toBe(1e-12); // けたが違っても、満巻きでは書いた値
    expect(torque(LAST / 2)).toBeCloseTo(0.006, 15);
    expect(torque(LAST - 1)).toBeCloseTo(0.004, 8);
    expect(torque(LAST)).toBe(0);
    const stopped = inspect(movement, at(LAST));
    expect([inspect(movement, at(LAST - 1)).stopped, stopped.stopped]).toEqual([null, 'mainspring-empty']);
    expect(stopped.bodies.filter(({ torque: t }) => t !== null).every(({ torque: t }) => t === 0)).toBe(true);
    expect(stopped.bodies.every(({ turnsPerSecond }) => turnsPerSecond === 0)).toBe(true);
  });

  it('巻けばまた動く。満巻きを超えるぶんは巻かない', () => {
    const one = windMainspring(movement, at(LAST), ratio(1));
    expect(one.wound).toEqual(ratio(1));
    expect(one.state.beat).toBe(LAST);
    expect(nextBeat(movement, one.state)?.beat).toBe(LAST + 1);
    const full = windMainspring(movement, one.state, ratio(100));
    expect(full.wound).toEqual(ratio(6));
    expect(remainingTurns(movement, full.state)).toEqual(ratio(7));
    expect(windMainspring(movement, full.state, ratio(1))).toEqual({ state: full.state, wound: ratio(0) });
    for (const turns of [0, -1]) expect(() => windMainspring(movement, at(0), ratio(turns))).toThrow(RangeError);
  });

  it('半端な巻き上げを何度重ねても、値が壊れない', () => {
    let state = initialState(movement);
    for (let i = 0; i < 120; i += 1) {
      state = windMainspring(movement, nextBeat(movement, state)!, ratio(1, 200_000 + i)).state;
      expect(inspect(movement, state).springTorque).toBeCloseTo(0.008, 6);
    }
    // 巻いた量は端数のまま足す
    const parts = windMainspring(movement, at(LAST), ratio(5, 3));
    expect([parts.wound, remainingTurns(movement, parts.state)]).toEqual([ratio(5, 3), ratio(5, 3)]);
  });

  it('ビート数が、正しく数えられる範囲を超えるなら例外にする', () => {
    const state = { beat: Number.MAX_SAFE_INTEGER, wound: ratio(2n ** 60n) };
    expect(() => nextBeat(movement, state)).toThrow(RangeError);
    expect(nextBeat(movement, { ...state, beat: state.beat - 1 })?.beat).toBe(Number.MAX_SAFE_INTEGER);
    // ゼンマイが切れていれば、進むビートが無いので、例外でなく停止
    const empty = (beat: number): State => ({ beat, wound: ratio(BigInt(beat), 172_800) });
    expect(nextBeat(movement, empty(Number.MAX_SAFE_INTEGER))).toBeNull();
    expect(stopReason(movement, empty(2 ** 53))).toBe('mainspring-empty');
  });
});

describe('角度と時刻（ENG-04・ENG-05・MOV-10）', () => {
  const handAngles = (state: State) => Object.fromEntries(inspect(movement, state).hands.map(({ kind, angle }) => [kind, angle]));

  it('1 ビートずつ 345,600 回（12 時間）進めても、式で求めた値と同じで、針は元の位置に戻る', () => {
    let state = initialState(movement);
    const start = handAngles(state);
    for (let i = 0; i < 345_600; i += 1) state = nextBeat(movement, state)!;
    expect(inspect(movement, state)).toEqual(inspect(movement, at(345_600)));
    expect(handAngles(state)).toEqual(start);
    expect(inspect(movement, state).elapsed).toEqual(ratio(43_200));
    expect(inspect(movement, state).bodies[bodyWith(movement, 'hour-hand').index]!.turns).toEqual(ratio(1));
  });

  it('針は、初めの時刻から進む', () => {
    // 10:08:00 の 1 時間 52 分 30 秒後は 12:00:30
    const { hour, minute, second } = handAngles(at((3600 + 52 * 60 + 30) * 8));
    expect(hour).toBeCloseTo(0.25, 12);
    expect(minute).toBeCloseTo(3, 12);
    expect(second).toBe(180);
    expect(handAngles(at(0))).toEqual({ hour: 304, minute: 48, second: 0 });
  });

  it('ビート数が大きくても、角度の誤差が増えない', () => {
    const beats = 28800 * 24 * 365 * 100; // 100 年
    const second = bodyWith(movement, 'second-hand').index;
    expect(inspect(movement, at(beats + 1, 1e9)).bodies[second]!.angle).toBe(0.75);
  });

  it('読み出しの値（回転の速さ、経過時間、残量、トルク）', () => {
    const reading = inspect(movement, at(4));
    const body = (part: string) => reading.bodies[bodyWith(movement, part).index]!;
    expect(reading).toMatchObject({ beat: 4, elapsed: ratio(1, 2), stopped: null });
    expect(toNumber(reading.remaining)).toBeCloseTo(7 - 0.5 / 21600, 14);
    expect(body('second-hand').turnsPerSecond).toBeCloseTo(1 / 60, 15);
    expect(body('escape-wheel').turnsPerSecond).toBeCloseTo(-1 / 5, 15);
    expect(body('escape-wheel').angle).toBe(324);
    expect(body('barrel').torque).toBe(reading.springTorque);
    expect(body('escape-wheel').torque! / (reading.springTorque / 4320)).toBeCloseTo(1, 14); // 香箱の 4,320 倍の速さで回る
    expect(body('hour-hand').torque).toBeNull();
  });

  it('経過時間と速さは、機構の振動数で決まる。効率はトルクに効く', () => {
    const slow = compiled(machine([gear('a', 60), gear('b', 10)], [fixed('spring', 'a'), mesh('a', 'b', 0, 0.5), fixed('b', 'escape')])).movement;
    const reading = inspect(slow, { beat: 10, wound: ratio(10) }); // 18,000 振動/時
    expect(reading.elapsed).toEqual(ratio(2));
    expect(reading.bodies[bodyWith(slow, 'escape').index]!.turnsPerSecond).toBeCloseTo(5 / 30, 15);
    expect(reading.bodies[bodyWith(slow, 'escape').index]!.torque! / reading.springTorque).toBeCloseTo(0.5 / 6, 15);
  });
});
