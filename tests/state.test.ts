import { describe, expect, it } from 'vitest';
import { beatFrom, initialState, inspect, isUnwound, type Movement, ratio, remainingTurns, type State, toNumber, windMainspring } from '../src/engine';
import { bodyWith, compiled, fixed, gear, machine, mesh, sample } from './helpers';

const { movement } = compiled(sample('small-second'));
/** beat ビート目の状態。振り角は動き始めの値のまま、向きだけをビートに合わせる。 */
const at = (beat: number, wound = 7): State => {
  const start = initialState(movement);
  return { beat, wound: ratio(wound), swing: beat % 2 === 0 ? start.swing : -start.swing, elapsed: beat / 8 };
};
const next = (target: Movement, state: State): State | null => {
  const beat = beatFrom(target, state);
  return typeof beat === 'string' ? null : beat.next;
};
const LAST = 1_209_600; // 7 巻き × 21,600 秒 × 8 ビート

describe('ゼンマイ（MOV-08）', () => {
  it('7 巻きで 1,209,600 ビート動き、残量 0 で止まる', () => {
    expect(isUnwound(movement, at(LAST - 1))).toBe(false);
    expect(next(movement, at(LAST - 1))).toMatchObject({ beat: LAST, wound: ratio(7) });
    expect(remainingTurns(movement, at(LAST))).toEqual(ratio(0));
    expect(isUnwound(movement, at(LAST))).toBe(true);
    expect(beatFrom(movement, at(LAST))).toBe('mainspring-empty');
  });

  it('1 ビートに満たない端数が残っても止まる', () => {
    // ガンギ車は 1 ビートに 1/30 回転、ゼンマイはその 7/3 倍。10 巻きは 128 ビートと、端数
    const uneven = compiled(machine([gear('a', 7), gear('b', 3)], [fixed('spring', 'b'), mesh('b', 'a'), fixed('a', 'escape')])).movement;
    expect(uneven.unwindPerBeat).toEqual(ratio(7, 90));
    let state = initialState(uneven);
    for (let after = next(uneven, state); after !== null; after = next(uneven, state)) state = after;
    expect(state.beat).toBe(128);
    expect(beatFrom(uneven, state)).toBe('mainspring-empty');
    expect(remainingTurns(uneven, state)).toEqual(ratio(4, 90));
    expect(inspect(uneven, state).springTorque).toBe(0);
  });

  it('トルクは、残量に応じて直線で下がり、切れると 0 になる', () => {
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
    expect(one.state).toEqual({ ...at(LAST), wound: ratio(8) }); // 巻いた量のほかは変わらない
    expect(next(movement, one.state)?.beat).toBe(LAST + 1);
    const full = windMainspring(movement, one.state, ratio(100));
    expect(full.wound).toEqual(ratio(6));
    expect(remainingTurns(movement, full.state)).toEqual(ratio(7));
    expect(windMainspring(movement, full.state, ratio(1))).toEqual({ state: full.state, wound: ratio(0) });
    for (const turns of [0, -1]) expect(() => windMainspring(movement, at(0), ratio(turns))).toThrow(RangeError);
  });

  it('半端な巻き上げを何度重ねても、値が壊れない', () => {
    let state = initialState(movement);
    for (let i = 0; i < 120; i += 1) {
      state = windMainspring(movement, next(movement, state)!, ratio(1, 200_000 + i)).state;
      expect(inspect(movement, state).springTorque).toBeCloseTo(0.008, 6);
    }
    // 巻いた量は端数のまま足す
    const parts = windMainspring(movement, at(LAST), ratio(5, 3));
    expect([parts.wound, remainingTurns(movement, parts.state)]).toEqual([ratio(5, 3), ratio(5, 3)]);
  });

  it('ビート数が、正しく数えられる範囲を超えるなら例外にする', () => {
    const state = { ...at(0), beat: Number.MAX_SAFE_INTEGER, wound: ratio(BigInt(Number.MAX_SAFE_INTEGER) + 172_800n, 172_800) };
    expect(() => beatFrom(movement, state)).toThrow(RangeError);
    expect(next(movement, { ...state, beat: state.beat - 1 })?.beat).toBe(Number.MAX_SAFE_INTEGER);
    // ゼンマイが切れていれば、進むビートが無いので、例外でなく停止
    const empty = (beat: number): State => ({ ...at(0), beat, wound: ratio(BigInt(beat), 172_800) });
    expect(beatFrom(movement, empty(Number.MAX_SAFE_INTEGER))).toBe('mainspring-empty');
    expect(isUnwound(movement, empty(2 ** 53))).toBe(true);
  });
});

describe('角度と時刻（ENG-04・ENG-05・MOV-10）', () => {
  const handAngles = (state: State) => Object.fromEntries(inspect(movement, state).hands.map(({ kind, angle }) => [kind, angle]));

  it('1 ビートずつ 345,600 回（12 時間）進めても、角度は式で求めた値と同じで、針は元の位置に戻る', () => {
    let state = initialState(movement);
    const start = handAngles(state);
    for (let i = 0; i < 345_600; i += 1) state = next(movement, state)!;
    const reading = inspect(movement, state);
    const direct = inspect(movement, at(345_600));
    for (const key of ['bodies', 'hands', 'remaining', 'shown', 'springTorque'] as const) expect(reading[key]).toEqual(direct[key]);
    expect(handAngles(state)).toEqual(start);
    expect(reading.shown).toEqual(ratio(43_200));
    expect(reading.bodies[bodyWith(movement, 'hour-hand').index]!.turns).toEqual(ratio(1));
    // 実際の時間は、日差のぶんだけ長い（見本は、1 日に 4〜6 秒ほど遅れる）
    expect(state.elapsed - 43_200).toBeGreaterThan(2);
    expect(state.elapsed - 43_200).toBeLessThan(3);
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

  it('読み出しの値（回転の速さ、時間、残量、トルク）', () => {
    const reading = inspect(movement, at(4));
    const body = (part: string) => reading.bodies[bodyWith(movement, part).index]!;
    expect(reading).toMatchObject({ beat: 4, shown: ratio(1, 2), elapsed: 0.5, stopped: null });
    expect(reading.amplitude).toBeCloseTo(284, 12);
    expect(toNumber(reading.remaining)).toBeCloseTo(7 - 0.5 / 21600, 14);
    expect(body('second-hand').turnsPerSecond).toBeCloseTo(1 / 60, 15);
    expect(body('escape-wheel').turnsPerSecond).toBeCloseTo(-1 / 5, 15);
    expect(body('escape-wheel').angle).toBe(324);
    expect(body('barrel').torque).toBe(reading.springTorque);
    expect(body('escape-wheel').torque! / (reading.springTorque / 4320)).toBeCloseTo(1, 14); // 香箱の 4,320 倍の速さで回る
    expect(body('hour-hand').torque).toBeNull();
  });

  it('時間と速さは、機構の振動数で決まる。効率はトルクに効く', () => {
    const slow = compiled(machine([gear('a', 60), gear('b', 10)], [fixed('spring', 'a'), mesh('a', 'b', 0, 0.5), fixed('b', 'escape')])).movement;
    const reading = inspect(slow, { ...initialState(slow), beat: 10 }); // 18,000 振動/時
    expect(reading.shown).toEqual(ratio(2));
    expect(reading.bodies[bodyWith(slow, 'escape').index]!.turnsPerSecond).toBeCloseTo(5 / 30, 15);
    expect(reading.bodies[bodyWith(slow, 'escape').index]!.torque! / reading.springTorque).toBeCloseTo(0.5 / 6, 15);
  });
});
