import { describe, expect, it } from 'vitest';
import {
  beatFrom,
  clockTime,
  initialState,
  inspect,
  isUnwound,
  MAX_SHARED_BEATS,
  type MechanicalMovement,
  ratchetAngle,
  ratio,
  remainingTurns,
  restoreState,
  roomTeeth,
  setHands,
  type State,
  toNumber,
  windMainspring,
} from '../src/engine';
import { bodyWith, compiled, fixed, gear, machine, mesh, sample } from './helpers';

const { movement } = compiled(sample('small-second'));
const TEETH = 48; // 角穴車の歯の数
/** beat ビート目の状態。振り角は動き始めの値のまま、向きだけをビートに合わせる。 */
const at = (beat: number, turns = 7): State => {
  const start = initialState(movement);
  return { beat, wound: turns * TEETH, hands: 0, swing: beat % 2 === 0 ? start.swing : -start.swing, elapsed: beat / 8 };
};
const next = (target: MechanicalMovement, state: State): State | null => {
  const beat = beatFrom(target, state);
  return typeof beat === 'string' ? null : beat.next;
};
const LAST = 1_209_600; // 7 巻き × 21,600 秒 × 8 ビート

describe('ゼンマイ（MOV-08）', () => {
  it('7 巻きで 1,209,600 ビート動き、残量 0 で止まる', () => {
    expect(isUnwound(movement, at(LAST - 1))).toBe(false);
    expect(next(movement, at(LAST - 1))).toMatchObject({ beat: LAST, wound: 7 * TEETH });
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
    const one = windMainspring(movement, at(LAST), TEETH);
    expect(one).toEqual({ teeth: TEETH, state: at(LAST, 8) }); // 巻いた量のほかは変わらない
    expect(next(movement, one.state)?.beat).toBe(LAST + 1);
    const full = windMainspring(movement, one.state, 100 * TEETH);
    expect(full.teeth).toBe(6 * TEETH);
    expect(remainingTurns(movement, full.state)).toEqual(ratio(7));
    expect(windMainspring(movement, full.state, 1)).toEqual({ state: full.state, teeth: 0 });
    for (const teeth of [0, -1, 0.5, Number.NaN, 2 ** 53]) expect(() => windMainspring(movement, at(LAST), teeth)).toThrow(RangeError);
  });

  it('巻けるのは、コハゼのかかる 1 歯ごと（MOV-12）', () => {
    // 1 巻き = 172,800 ビート = 48 歯なので、1 歯は 3,600 ビート
    expect([0, 1, 3599, 3600, 3601, 7199, 7200, LAST].map((beat) => roomTeeth(movement, at(beat)))).toEqual([0, 0, 0, 1, 1, 1, 2, 336]);
    expect(windMainspring(movement, at(3599), TEETH).teeth).toBe(0);
    const one = windMainspring(movement, at(3600), TEETH);
    expect([one.teeth, remainingTurns(movement, one.state)]).toEqual([1, ratio(7)]); // ちょうど満巻き
    // 半端に空いているぶんは残る
    expect(remainingTurns(movement, windMainspring(movement, at(3601), TEETH).state)).toEqual(ratio(7 * 172_800 - 1, 172_800));
    // 巻き上げを何度重ねても、値が壊れない
    let state = initialState(movement);
    for (let i = 1; i <= 1000; i += 1) {
      state = windMainspring(movement, { ...state, beat: i * 3600 }, 1).state;
      expect([state.wound, roomTeeth(movement, state)]).toEqual([336 + i, 0]);
    }
  });

  it('角穴車は、1 巻きで元の角度に戻る。向きは、香箱のほどける向きと同じ（5.2）', () => {
    expect(Math.sign(toNumber(bodyWith(movement, 'barrel').rate))).toBe(-1);
    expect([1, 24, 47.5, 60].map((teeth) => ratchetAngle(movement, 336 + teeth))).toEqual([-7.5, -180, -356.25, -90]);
    expect([0, 48].map((teeth) => Math.abs(ratchetAngle(movement, 336 + teeth)))).toEqual([0, 0]);
    // 歯車を 1 組はさんで、逆に回る機構
    const reversed = compiled(machine([gear('a', 60), gear('b', 10)], [fixed('spring', 'a'), mesh('a', 'b'), fixed('b', 'escape')])).movement;
    const { sense } = reversed.winding;
    expect(sense).toBe(Math.sign(toNumber(bodyWith(reversed, 'spring').rate)));
    expect(ratchetAngle(reversed, 91)).toBeCloseTo(sense * 40, 12);
  });

  it('ビート数が、正しく数えられる範囲を超えるなら例外にする', () => {
    // 小さな輪列なら、歯の数をビート数より小さく保てる。1 ビートに 1/30 回転、角穴車は 9 歯
    const direct = compiled(machine([], [fixed('spring', 'escape')])).movement;
    const max = Number.MAX_SAFE_INTEGER;
    const start = initialState(direct);
    const wound = Math.ceil((max * 9) / 30) + 9;
    const state = (beat: number): State => ({ ...start, beat, wound, swing: beat % 2 === 0 ? start.swing : -start.swing });
    expect(() => beatFrom(direct, state(max))).toThrow(RangeError);
    expect(next(direct, state(max - 1))?.beat).toBe(max);
    // ゼンマイが切れていれば、進むビートが無いので、例外でなく停止
    expect(beatFrom(direct, { ...state(max), wound: Math.floor((max * 9) / 30) })).toBe('mainspring-empty');
    // 1 ビートに 2 歯ぶんほどける機構なら、歯の数のほうが先に上限に着く
    const quick = compiled(machine([gear('a', 60), gear('b', 9)], [fixed('spring', 'b'), mesh('b', 'a'), fixed('a', 'escape')])).movement;
    const last = { ...initialState(quick), beat: (max - 1) / 2, wound: max };
    expect(roomTeeth(quick, last)).toBe(89);
    expect(() => windMainspring(quick, last, 1)).toThrow(RangeError);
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

  it('針を合わせると、針だけが同じ時間ぶん進む（UI-10・5.3）', () => {
    const state = at(5);
    const [before, after] = [state, setHands(state, 3_723_500)].map((each) => inspect(movement, each)); // 1 時間 2 分 3.5 秒
    const gain = Object.fromEntries(after!.hands.map(({ kind, angle }, i) => [kind, (angle - before!.hands[i]!.angle + 360) % 360]));
    expect(gain).toEqual({ hour: expect.closeTo(3723.5 / 120, 10), minute: expect.closeTo(3723.5 / 10 - 360, 10), second: expect.closeTo(21, 10) });
    expect({ ...after, hands: null }).toEqual({ ...before, hands: null });
    expect(setHands(setHands(state, 1), 0)).toEqual(state);
    for (const bad of [-1, 0.5, 86_400_000, Number.NaN]) expect(() => setHands(state, bad)).toThrow(RangeError);
  });

  it('時計の時刻は、0 時からの秒数で、1 日で一回りする（5.3）', () => {
    const start = 10 * 3600 + 8 * 60;
    expect(clockTime(movement, at(0))).toBe(start);
    expect(clockTime(movement, at(12), 0.5)).toBe(start + 12.5 / 8);
    const evening = setHands(at(0), (86_400 - start) * 1000 - 125);
    expect([clockTime(movement, evening, 0.5), clockTime(movement, evening, 1), clockTime(movement, { ...evening, beat: 2 })]).toEqual([86_399.9375, 0, 0.125]);
  });

  it('ビート数が大きくても、角度の誤差が増えない', () => {
    const beats = 28800 * 24 * 365 * 100; // 100 年
    const second = bodyWith(movement, 'second-hand').index;
    expect(inspect(movement, at(beats + 1, 1e6)).bodies[second]!.angle).toBe(0.75);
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

describe('外から来た状態の検査（SHR-02・5.9）', () => {
  const real = (beats: number): State => {
    let state = initialState(movement);
    for (let i = 0; i < beats; i += 1) state = next(movement, state)!;
    return state;
  };

  it('エンジンの作った状態は、そのまま使える。値はビットまで同じ', () => {
    for (const beats of [0, 1, 2, 999]) {
      const state = real(beats);
      expect(restoreState(movement, { ...state })).toEqual(state);
    }
    const wound = windMainspring(movement, real(7200), 48).state;
    const set = setHands(wound, 86_399_999);
    const restored = restoreState(movement, { ...set });
    expect(restored).toEqual(set);
    expect(Object.isFrozen(restored)).toBe(true);
  });

  it('表の条件を 1 つでも破れば、合わない項目を返す', () => {
    const good = real(3600);
    const odd = real(3601);
    const { maxSwing } = movement.escapement;
    const cases: [keyof State, Partial<State>, State?][] = [
      ...[-1, 0.5, Number.NaN, Infinity, MAX_SHARED_BEATS + 1].map((beat): [keyof State, Partial<State>] => ['beat', { beat }]),
      ...[335, 336.5, 338, Number.NaN, 2 ** 53].map((wound): [keyof State, Partial<State>] => ['wound', { wound }]),
      ['wound', { beat: LAST + 1, elapsed: LAST / 8 }], // 残量が負
      ...[-1, 0.5, 86_400_000, Number.NaN].map((hands): [keyof State, Partial<State>] => ['hands', { hands }]),
      ...[0, -good.swing, maxSwing * 1.0001, Number.NaN, Infinity].map((swing): [keyof State, Partial<State>] => ['swing', { swing }]),
      ['swing', { swing: -odd.swing }, odd],
      ['swing', { swing: initialState(movement).swing * 0.999 }, real(0)],
      ...[-1, 0, 224, 901, Number.NaN, Infinity].map((elapsed): [keyof State, Partial<State>] => ['elapsed', { elapsed }]),
      ['elapsed', { elapsed: 1e-9 }, real(0)],
    ];
    for (const [key, change, from = good] of cases) expect([change, restoreState(movement, { ...from, ...change })]).toEqual([change, key]);
    // 数でない値は、比べると通ってしまうことがあるので、先に断る
    for (const key of ['beat', 'wound', 'hands', 'swing', 'elapsed'] as const) {
      expect(restoreState(movement, { ...good, [key]: String(good[key]) as unknown as number })).toBe(key);
    }
    // 境目ちょうどは通る
    for (const change of [{ wound: 337 }, { hands: 0 }, { hands: 86_399_999 }, { swing: maxSwing }, { elapsed: 225 }, { elapsed: 900 }]) {
      expect(restoreState(movement, { ...good, ...change })).toEqual({ ...good, ...change });
    }
    expect(restoreState(movement, at(LAST))).toEqual(at(LAST)); // 切れたところ
    expect(restoreState(movement, { ...at(MAX_SHARED_BEATS), wound: 277_778 })).toMatchObject({ beat: MAX_SHARED_BEATS });
    expect(Object.is((restoreState(movement, { ...at(0), hands: -0, elapsed: -0 }) as State).hands, 0)).toBe(true);
  });
});
