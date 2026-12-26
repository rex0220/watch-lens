import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  beatFrom, changeTrial, clockTime, comingTrial, consumptionOf, createSession, DIALS, DRIVES, driftAt, initialState, inspect, NO_TRIAL, poseAt, pulseOf, type Quartz, type QuartzBeat, type QuartzMovement,
  quartzOf, RESEND, restartCount, restoreState, runPulse, secondAt, type Session, shownTrial, SNAGS, type State, toNumber, type Trial, type TrialChange, trialOf, usualPush,
} from '../src/engine';
import { isSampleId, sampleMovement } from '../src/samples';
import { decodeShare, encodeShare } from '../src/share';
import { createPlayer, type QuartzPlayer, screenSeconds, shareAt, stretchOf } from '../src/ui/model/player';
import { lostAt } from '../src/ui/model/pulses';
import { fresh, openShared, type SharedLook, shareText } from '../src/ui/model/shared-look';
import { soundsIn } from '../src/ui/model/sounds';
import { createSchedule } from '../src/ui/sound/schedule';
import { randomNumbers } from './helpers';

// クオーツの実験（QTZ-11〜13・15、docs/architecture.md 5.21、AD-42・AD-44）。目盛りのすべての組み合わせは quartz-grid.ts。

const movement = sampleMovement('quartz-1') as QuartzMovement;
const start = initialState(movement);
const always = (): boolean => true;
const beatOf = (state: State): QuartzBeat => beatFrom(movement, state);
const after = (state: State, beats: number): State => (beats === 0 ? state : after(beatOf(state).next, beats - 1));
/** 設定を、動き始める前に変えた状態 */
const having = (trial: Partial<Trial>, from = start): State =>
  Object.entries(trial).reduce((state, [type, value]) => changeTrial(state, 0, { type, value } as TrialChange), from);
const lostOf = (state: State): number => quartzOf(state).lost;
/** パルスの始まりと、その後の時刻 */
const PULSE = 0.875;
const LATE = 0.95;

describe('実験の設定（QTZ-11・AD-44）', () => {
  it('初めの値は、電池も重さも 0、25°C、太いパルス、向きを入れ替える、引っかけない。機構のふつうの条件と同じ', () => {
    expect(trialOf(quartzOf(start))).toEqual({ battery: 0, load: 0, temperature: 25, drive: 'wide', alternate: true, snag: 'none' });
    expect(quartzOf(start)).toEqual({ steps: 0, polarity: 1, from: 0, lost: 0 });
    expect(beatOf(start).push).toEqual({ voltage: 1.55, load: 3e-8, aligned: true, width: 256, resend: null });
  });

  it('目盛りは、電圧・重さ・パルスの幅に直して使う', () => {
    const push = (trial: Partial<Trial>) => beatOf(having(trial)).push;
    expect(push({ battery: 10 }).voltage).toBeCloseTo(0.81, 12);
    expect(push({ battery: 4 }).voltage).toBeCloseTo(1.254, 12);
    expect(push({ load: 10 }).load).toBeCloseTo(510e-9, 18);
    expect([push({ snag: 'light' }).load, push({ snag: 'strong' }).load, push({ load: 3, snag: 'light' }).load]).toEqual([280e-9, 630e-9, 424e-9].map((load) => expect.closeTo(load, 18)));
    expect(DRIVES.map((drive) => push({ drive })).map(({ width, resend }) => [width, resend])).toEqual([[256, null], [128, null], [128, 256]]);
  });

  it('選べない値は断る。値が変わらなければ、同じ状態', () => {
    const wrong: readonly TrialChange[] = [
      ...[-1, 11, 0.5, Number.NaN].flatMap((value) => [{ type: 'battery', value } as const, { type: 'load', value } as const]),
      ...[-15, 65, 26, Number.NaN].map((value) => ({ type: 'temperature', value }) as const),
      { type: 'drive', value: 'thick' as never }, { type: 'snag', value: 'hard' as never }, { type: 'alternate', value: 1 as never },
    ];
    for (const change of wrong) expect(() => changeTrial(start, 0, change), JSON.stringify(change)).toThrow('選べない値');
    for (const change of [...Object.entries(NO_TRIAL).map(([type, value]) => ({ type, value }) as TrialChange), { type: 'reset' } as const]) {
      for (const at of [0, LATE]) expect(changeTrial(start, at, change)).toBe(start);
    }
    for (const at of [-0.1, 1.01, Number.NaN]) expect(() => changeTrial(start, at, { type: 'load', value: 1 })).toThrow('いまのビートの中');
  });

  it('パルスの前に変えたら、いまのビートから。後に変えたら、いまのビートは同じまま、次のビートから効く', () => {
    const change: TrialChange = { type: 'battery', value: 10 };
    const before = beatOf(start);
    const early = changeTrial(start, PULSE - 1e-6, change);
    expect(quartzOf(early)).toEqual({ steps: 0, polarity: 1, from: 0, lost: 0, trial: { ...NO_TRIAL, battery: 10 } });
    expect(beatOf(early).pulse.step).toBe(0);
    for (const at of [PULSE, PULSE + 0.001, LATE, 1]) {
      const late = changeTrial(start, at, change);
      expect(quartzOf(late)).toEqual({ steps: 0, polarity: 1, from: 0, lost: 0, next: { ...NO_TRIAL, battery: 10 } });
      const beat = beatOf(late);
      expect(beat.pulse).toBe(before.pulse);
      for (const seconds of [0, 0.5, 0.88, 0.9, 1]) expect(poseAt(movement, beat, seconds)).toEqual(poseAt(movement, before, seconds));
      expect(quartzOf(beat.next)).toEqual({ steps: 1, polarity: -1, from: 0, lost: 0, trial: { ...NO_TRIAL, battery: 10 } });
      expect(beatOf(beat.next).pulse.step).toBe(0);
      // つまみに出すのは、変えた後の値
      expect(shownTrial(quartzOf(late)).battery).toBe(10);
    }
  });

  it('引っかけるのは、次に始まるパルスのビートだけ。使ったものは、次へ移さない', () => {
    const light: TrialChange = { type: 'snag', value: 'light' };
    const state = changeTrial(start, 0, light);
    expect(trialOf(quartzOf(state)).snag).toBe('light');
    expect(quartzOf(beatOf(state).next)).toEqual({ steps: 1, polarity: -1, from: 0, lost: 0 }); // 太いパルスは、軽い引っかかりを越える
    // パルスの後に電池を変えても、引っかかりは移らない
    const changed = changeTrial(state, LATE, { type: 'battery', value: 2 });
    expect(quartzOf(changed).next).toEqual({ ...NO_TRIAL, battery: 2 });
    expect(trialOf(quartzOf(changed)).snag).toBe('light');
    expect(trialOf(quartzOf(beatOf(changed).next))).toEqual({ ...NO_TRIAL, battery: 2 });
    // パルスの後に引っかけたら、次のビートだけ
    const later = after(changeTrial(start, LATE, light), 1);
    expect([trialOf(quartzOf(later)).snag, quartzOf(after(later, 1)).trial]).toEqual(['light', undefined]);
  });

  it('同じ状態の書き方は 1 通り: 初めの値に戻した設定と、何も変えない「次から」は持たない', () => {
    expect(changeTrial(having({ battery: 3 }), 0, { type: 'battery', value: 0 })).toEqual(start);
    const late = changeTrial(start, LATE, { type: 'battery', value: 3 });
    expect(changeTrial(late, LATE, { type: 'battery', value: 0 })).toEqual(start);
    // 電池を減らしてある時計を、パルスの後に、ふつうに戻す。「次から」が、すべて初めの値になる
    const back = changeTrial(having({ battery: 3, snag: 'light' }), LATE, { type: 'reset' });
    expect(quartzOf(back)).toEqual({ steps: 0, polarity: 1, from: 0, lost: 0, trial: { ...NO_TRIAL, battery: 3, snag: 'light' }, next: NO_TRIAL });
    expect(quartzOf(beatOf(back).next)).toEqual({ steps: 1, polarity: -1, from: 0, lost: 0 });
  });

  it('設定が次のビートを待っている間は、パルスの前へ戻って変えても、次のビートから効く。待っているほかの設定は、早まらない', () => {
    const waiting = changeTrial(start, LATE, { type: 'snag', value: 'strong' });
    const warmed = changeTrial(waiting, 0.1, { type: 'temperature', value: 30 });
    expect(quartzOf(warmed)).toEqual({ steps: 0, polarity: 1, from: 0, lost: 0, next: { ...NO_TRIAL, snag: 'strong', temperature: 30 } });
    // 温度を変えただけなら、どのビートで回れないかは変わらない
    const lags = (state: State): readonly number[] => [1, 2, 3, 4].map((beats) => lostOf(after(state, beats)));
    expect([lags(waiting), lags(warmed)]).toEqual([[0, 1, 2, 2], [0, 1, 2, 2]]);
    // 取りやめたら、待っているものは無くなり、パルスの前なら、いまのビートからに戻る
    const cancelled = changeTrial(waiting, 0.1, { type: 'snag', value: 'none' });
    expect(cancelled).toEqual(start);
    expect(quartzOf(changeTrial(cancelled, 0.1, { type: 'battery', value: 2 })).trial).toEqual({ ...NO_TRIAL, battery: 2 });
  });

  it('操作の記録に、次のビートから効くかを残す。変えて元に戻し、状態に残らないときも', () => {
    const session = createSession(movement);
    const lates = (...changes: readonly (readonly [at: number, change: TrialChange])[]) =>
      changes.map(([at, change]) => {
        session.setTrial(change, false, at);
        const { cause } = session.current;
        return cause.type === 'trial' ? cause.late : null;
      });
    expect(lates([0.1, { type: 'snag', value: 'strong' }], [LATE, { type: 'snag', value: 'light' }], [0.1, { type: 'load', value: 1 }], [LATE, { type: 'load', value: 0 }], [LATE, { type: 'snag', value: 'none' }])).toEqual([false, true, true, true, true]);
    expect(quartzOf(session.current.state).next).toBeUndefined();
    expect(lates([0.1, { type: 'load', value: 1 }])).toEqual([false]);
  });

  it('設定は、中まで写して凍結する', () => {
    const given = { ...NO_TRIAL, battery: 3 };
    const session = createSession(movement, { start: { ...start, quartz: { ...quartzOf(start), trial: given, next: given } } });
    given.battery = 9;
    const { quartz } = session.current.state;
    expect([quartz!.trial!.battery, quartz!.next!.battery, Object.isFrozen(quartz!.trial), Object.isFrozen(quartz!.next)]).toEqual([3, 3, true, true]);
  });
});

describe('回るか、空振りするか（QTZ-12）', () => {
  /** 引っかけてから、beats ビート動かしたときの、1 ビートごとの遅れ */
  const lags = (trial: Partial<Trial>, beats = 6): readonly number[] => {
    const state = after(start, 3); // 途中の時計でも同じ
    return Array.from({ length: beats }, (_, i) => lostOf(after(having(trial, state), i + 1)));
  };

  it('1 ビートだけ回れないと、次は向きが合わず、その次で回って、2 秒遅れる', () => {
    for (const trial of [{ snag: 'strong' }, { drive: 'narrow', snag: 'light' }, { drive: 'narrow', snag: 'strong' }, { drive: 'checked', snag: 'strong' }] as const) expect([trial, lags(trial)]).toEqual([trial, [1, 2, 2, 2, 2, 2]]);
    // 太いパルスと補正は、軽い引っかかりを越える
    for (const trial of [{ snag: 'light' }, { drive: 'checked', snag: 'light' }] as const) expect([trial, lags(trial)]).toEqual([trial, [0, 0, 0, 0, 0, 0]]);
    // 針も、2 秒ぶん遅れる
    const [usual, snagged] = [after(start, 10), after(having({ snag: 'strong' }), 10)];
    expect(clockTime(movement, usual) - clockTime(movement, snagged)).toBeCloseTo(2, 9);
    const second = (state: State): number => inspect(movement, state).hands.find(({ kind }) => kind === 'second')!.angle;
    expect(second(usual) - second(snagged)).toBeCloseTo(12, 9);
    expect(inspect(movement, usual).dailyRate).toBe(inspect(movement, snagged).dailyRate); // 日差には入らない
  });

  it('弱った電池と重い輪列では、向きが合っても回らず、遅れは続く。戻しても、遅れた針は戻らない', () => {
    expect(lags({ battery: 10 })).toEqual([1, 2, 3, 4, 5, 6]);
    expect(lags({ load: 10 })).toEqual([1, 2, 3, 4, 5, 6]);
    const weak = after(having({ battery: 10 }), 5);
    const back = after(changeTrial(weak, 0, { type: 'reset' }), 10);
    // 5 回空振りしたので、次のパルスは向きが合わず、もう 1 回空振りする
    expect([lostOf(back), quartzOf(back).steps, quartzOf(back).trial]).toEqual([6, 9, undefined]);
    expect(lostOf(after(changeTrial(after(having({ battery: 10 }), 4), 0, { type: 'reset' }), 10))).toBe(4);
  });

  it('向きを入れ替えないと、1 歩だけ進み、後は震えるだけ。入れ替えるように戻すと、また回る', () => {
    const stuck = having({ alternate: false });
    expect(Array.from({ length: 5 }, (_, i) => quartzOf(after(stuck, i + 1)).steps)).toEqual([1, 1, 1, 1, 1]);
    expect(quartzOf(after(stuck, 5)).polarity).toBe(1);
    const swing = beatOf(after(stuck, 3)).pulse;
    expect([swing.step, swing.nearest]).toEqual([0, expect.closeTo(-40, 0)]);
    const freed = changeTrial(after(stuck, 5), 0, { type: 'alternate', value: true });
    expect(quartzOf(after(freed, 5)).steps).toBe(5);
  });

  it('温度は、日差だけを変える。回り方と電気は変わらない。1 ビートの実際の長さは、日差のぶんだけ延びる', () => {
    const [warm, cold] = [having({ temperature: 60 }), having({ temperature: -10 })];
    expect([warm, cold].map((state) => beatOf(state).pulse)).toEqual([beatOf(start).pulse, beatOf(start).pulse]);
    expect(inspect(movement, warm)).toMatchObject({ temperature: 60, dailyRate: expect.closeTo(-0.034 * 35 ** 2 * 0.0864, 9) });
    expect(inspect(movement, cold).dailyRate).toBeCloseTo(-3.6, 1);
    const day = after(cold, 2000);
    expect(day.elapsed).toBeCloseTo(2000 * secondAt(movement, -10), 9);
    expect(quartzOf(day).steps / day.elapsed - 1).toBeCloseTo(driftAt(movement, -10) * 1e-6, 12);
    // 途中で変えたら、変えたビートから
    const mixed = after(changeTrial(after(start, 3), 0, { type: 'temperature', value: 0 }), 2);
    expect(mixed.elapsed).toBeCloseTo(3 + 2 * secondAt(movement, 0), 12);
  });

  it('電気の使い方: 太いは 2.48 µA で 1.3 年、細いは 1.10 µA で 2.9 年。弱い電池では、補正が毎回押し直して 2.56 µA', () => {
    const use = (trial: Partial<Trial>) => {
      const { current, years, battery, copper, drag, load, circuit, left } = consumptionOf(movement, beatOf(having(trial)));
      expect((copper + drag + load + circuit + left) / battery).toBeCloseTo(1, 12);
      return [Number((current * 1e6).toFixed(2)), years === null ? null : Number(years.toFixed(1))];
    };
    expect(DRIVES.map((drive) => use({ drive }))).toEqual([[2.48, 1.3], [1.1, 2.9], [1.1, 2.9]]);
    expect(DRIVES.map((drive) => use({ drive, battery: 4 }))).toEqual([[1.82, 1.8], [0.94, 3.4], [2.56, 1.2]]);
    // 1.2 V より低くなる目盛り 5 からは、持ちを出さない
    expect([4, 5, 10].map((battery) => use({ battery })[1] === null)).toEqual([false, true, true]);
    // 押し直した 1 ビートは、5.19 µJ に、回路のぶんが足される
    expect(beatOf(having({ drive: 'checked', snag: 'light' })).pulse.energy.battery * 1e6).toBeCloseTo(5.19, 2);
  });
});

describe('補正（QTZ-13・AD-42）', () => {
  const again = having({ drive: 'checked', snag: 'light' });
  const beat = beatOf(again);

  it('初めの細いパルスで回らなければ、31.25 ミリ秒から、同じ向きの太いパルスを送り直す。段階は 5 つとも長さを持つ', () => {
    expect([beat.pulse.resent, beat.pulse.step, beat.pulse.seen! < 30e-6]).toEqual([true, 1, true]);
    expect(beat.segments.map(({ phase, seconds }) => [phase, seconds])).toEqual([['count', 0.875], ['drive', 1 / 256], ['settle', 1 / 32 - 1 / 256], ['redrive', 1 / 32], ['rest', 1 / 16]]);
    const tiny = 1e-9;
    const at = (since: number): string => {
      const { phase, driving } = poseAt(movement, beat, PULSE + since);
      return `${phase} ${driving}`;
    };
    expect([-tiny, 0, 1 / 256 - tiny, 1 / 256, 1 / 32 - tiny, 1 / 32, 5 / 128 - tiny, 5 / 128, 1 / 16 - tiny, 1 / 16].map(at)).toEqual([
      'count 0', 'drive 1', 'drive 1', 'settle 0', 'settle 0', 'redrive 1', 'redrive 1', 'redrive 0', 'redrive 0', 'rest 0',
    ]);
    // 37.6 ミリ秒で山を越え、53.8 ミリ秒で収まる
    expect([beat.pulse.overAt! * 1000, beat.pulse.settledAt * 1000]).toEqual([expect.closeTo(37.6, 1), expect.closeTo(53.8, 1)]);
    expect([beat.pulse.first.farthest, beat.pulse.farthest]).toEqual([expect.closeTo(60, 0), expect.closeTo(180, 0)]);
  });

  it('送り直すまでの動きは、補正の無い細いパルスと同じ。向きが負でも、電流の符号が替わるだけで、同じ動き', () => {
    const plain = beatOf(having({ drive: 'narrow', snag: 'light' }));
    for (let i = 0; i <= 100; i += 1) {
      const at = PULSE + (i / 100) * (1 / 32);
      const [a, b] = [poseAt(movement, beat, at), poseAt(movement, plain, at)];
      expect([a.moved, a.current]).toEqual([b.moved, b.current]);
    }
    const other = beatOf(having({ drive: 'checked', snag: 'light' }, after(start, 1)));
    for (const since of [0.002, 0.02, 0.034, 0.05]) {
      const [a, b] = [poseAt(movement, beat, PULSE + since), poseAt(movement, other, PULSE + since)];
      expect([b.moved, b.current, b.driving + 0]).toEqual([a.moved, -a.current, -a.driving + 0]);
    }
  });

  it('途中から数え始めたビートでも、押し直す段階は、振動の数の境目にある', () => {
    for (let inside = 0; inside < 1000; inside += 7) {
      const { segments, seconds } = beatOf(restartCount(movement, again, 0, inside));
      const from = segments[1]!.from;
      const [redrive, rest] = [segments[3]!, segments[4]!];
      expect([redrive.from - from, rest.from - from, seconds - from]).toEqual([1 / 32, 1 / 16, 1 / 8].map((value) => expect.closeTo(value, 12)));
      const count = (at: number): number => poseAt(movement, beatOf(restartCount(movement, again, 0, inside)), at).count;
      expect([count(redrive.from), count(rest.from)]).toEqual([RESEND, RESEND * 2]);
    }
  });

  it('見分けるのは、電流だけ。電流が弱い時計では、回っていても送り直す（QTZ-13）', () => {
    // 回ったかの答えを使っていれば、結び付きの強さを変えても、見分けは答えと合い続ける
    const seenAt = (coupling: number) => {
      const changed: QuartzMovement = { ...movement, motor: { ...movement.motor, coil: { ...movement.motor.coil, coupling } } };
      const push = beatOf(having({ drive: 'checked' })).push;
      const { pulse } = runPulse(changed, push);
      return { turned: runPulse(changed, { ...push, resend: null }).pulse.step === 1, resent: pulse.resent, seen: pulse.seen! };
    };
    for (const coupling of [0.8e-3, 1e-3, 1.2e-3, 1.22e-3, 1.5e-3, 2e-3, 2.5e-3]) {
      const { resent, seen } = seenAt(coupling);
      expect([coupling, resent]).toEqual([coupling, seen <= 30e-6]);
    }
    expect([seenAt(1.2e-3), seenAt(2e-3)]).toMatchObject([{ turned: false, resent: true }, { turned: true, resent: false }]);
    // 回ったのに、見る時間の電流が 19 µA しかない。回路は、回らなかったと見る
    expect(seenAt(1.22e-3)).toMatchObject({ turned: true, resent: true, seen: expect.closeTo(19.2e-6, 7) });
  });

  it('比べる「ふつうのとき」は、同じ出し方で、電圧も重さも変えず、向きが合うパルス', () => {
    for (const drive of DRIVES) {
      const usual = usualPush(movement, beatOf(having({ drive, battery: 7, load: 3, snag: 'strong' }, after(start, 1))).push);
      expect(usual).toEqual(beatOf(having({ drive })).push);
      expect([pulseOf(movement, usual).step, pulseOf(movement, usual).resent]).toEqual([1, false]);
    }
  });
});

describe('履歴（QTZ-15・LAB-09）', () => {
  const battery = (value: number): TrialChange => ({ type: 'battery', value });
  const positions = ({ oldest, current, latest }: Session): readonly number[] => [oldest, current.position, latest];

  it('同じつまみを続けて動かしたら 1 件。間に時計を動かすか、ほかの操作をしたら、別の 1 件。元の値に戻したら、記録も無くなる', () => {
    const session = createSession(movement);
    expect([session.setTrial(battery(3), true, 0), session.setTrial(battery(5), true, 0), session.latest]).toEqual(['added', 'replaced', 1]);
    expect(session.current.cause).toEqual({ type: 'trial', change: battery(5), late: false });
    expect(session.setTrial(battery(5), true, 0)).toBe('unchanged');
    expect([session.setTrial({ type: 'load', value: 2 }, true, 0), session.latest]).toEqual(['added', 2]);
    expect([session.setTrial({ type: 'load', value: 0 }, true, 0), positions(session)]).toEqual(['removed', [0, 1, 1]]);
    // merge が偽なら、足す
    expect([session.setTrial(battery(6), false, 0.5), positions(session)]).toEqual(['added', [0, 2, 2]]);
    expect(quartzOf(session.record(1).state).trial!.battery).toBe(5); // 前の記録は変わらない
    expect(Object.isFrozen(session.current.cause)).toBe(true);
  });

  it('つまみでない操作は、押すたびに 1 件。「ふつうに戻す」も 1 件で、遅れは残る', () => {
    const session = createSession(movement);
    for (const drive of ['narrow', 'checked', 'narrow'] as const) expect(session.setTrial({ type: 'drive', value: drive }, true, 0)).toBe('added');
    session.setTrial({ type: 'snag', value: 'strong' }, true, 0);
    session.step();
    session.step();
    expect([session.setTrial({ type: 'reset' }, true, 0), positions(session)]).toEqual(['added', [0, 7, 7]]);
    expect(quartzOf(session.current.state)).toEqual({ steps: 0, polarity: 1, from: 0, lost: 2 });
    expect(session.setTrial({ type: 'reset' }, true, 0)).toBe('unchanged');
  });

  it('つまみを動かしてから戻すと、初めの記録から求め直す。引っかけてあっても、「次から」があっても、元の記録に戻る', () => {
    for (const [given, at] of [[having({ snag: 'light' }), 0], [having({ snag: 'light' }), LATE], [changeTrial(having({ snag: 'light' }), LATE, { type: 'load', value: 2 }), 0.2], [changeTrial(start, LATE, { type: 'load', value: 2 }), LATE]] as const) {
      const session = createSession(movement, { start: given });
      for (const dial of DIALS) {
        const [other, usual] = dial === 'temperature' ? [60, 25] : [4, shownTrial(quartzOf(given))[dial]];
        const steps = [other, dial === 'temperature' ? 0 : 7, usual].map((value) => session.setTrial({ type: dial, value }, true, at));
        expect([dial, steps, session.current.state]).toEqual([dial, ['added', 'replaced', 'removed'], given]);
      }
    }
  });

  it('過去の位置で変えたら、先の記録は捨てる。クオーツでない機構では、例外', () => {
    const session = createSession(movement);
    for (let i = 0; i < 5; i += 1) session.step();
    session.seek(2);
    session.setTrial(battery(1), true, 0);
    expect(positions(session)).toEqual([0, 3, 3]);
    expect(() => createSession(sampleMovement('small-second-1')).setTrial(battery(1), false, 0)).toThrow('クオーツの実験はできません');
  });
});

describe('再生（QTZ-03・07・11・15）', () => {
  const make = (state?: State): QuartzPlayer => {
    const player = createPlayer(movement, state === undefined ? {} : { opening: { state, place: { stage: 0, part: 0 } } });
    player.setAnimated(false);
    return player;
  };
  const shot = (player: QuartzPlayer) => ({ position: player.record.position, seconds: player.seconds, state: player.record.state, bodies: player.pose.bodies, clock: player.clock, latest: player.latest });

  it('パルスの途中で変えても、いまの姿と、そのビートの終わりまでの動きは変わらない', () => {
    for (const change of [{ type: 'battery', value: 10 }, { type: 'load', value: 10 }, { type: 'drive', value: 'narrow' }, { type: 'alternate', value: false }, { type: 'snag', value: 'strong' }, { type: 'temperature', value: 60 }] as const) {
      const [player, plain] = [make(), make()];
      for (const each of [player, plain]) {
        each.setSpeed(1);
        each.moveTo(shareAt(each.beat, PULSE + 0.003));
      }
      player.setTrial(change);
      expect(player.seconds).toBe(plain.seconds);
      for (const each of [player, plain]) each.run();
      for (let i = 0; i < 20; i += 1) {
        for (const each of [player, plain]) each.advance(0.006, always);
        expect([change.type, player.pose]).toEqual([change.type, plain.pose]);
      }
      expect(player.record.state.quartz!.next).toBeDefined();
    }
  });

  it('Step Back で、変える前の状態と位置に戻る。続けて動かしたつまみも、1 回で戻る。Step で、もう一度効く', () => {
    const player = make();
    player.step();
    player.moveTo(0.3);
    const before = shot(player);
    for (const value of [2, 5, 8]) player.setTrial({ type: 'battery', value });
    player.setTrial({ type: 'drive', value: 'checked' });
    const changed = shot(player);
    expect([changed.seconds, changed.latest]).toEqual([before.seconds, 3]);
    player.stepBack();
    player.stepBack();
    expect(shot(player)).toEqual({ ...before, latest: 3 });
    player.step();
    player.step();
    expect(shot(player)).toEqual(changed);
    // つまみを元に戻すと、記録も無くなる
    const other = make();
    other.setTrial({ type: 'load', value: 3 });
    other.setTrial({ type: 'load', value: 0 });
    expect([other.latest, other.record.state]).toEqual([0, start]);
    other.setTrial({ type: 'load', value: 3 });
    expect(other.latest).toBe(1);
  });

  it('動いている時計は、変えても動き続ける。何を変えたかを、次の操作まで出しておける', () => {
    const player = make();
    player.setSpeed(1);
    player.run();
    player.advance(0.5, always);
    player.setTrial({ type: 'snag', value: 'strong' });
    expect([player.motion, player.meddled?.record.cause]).toEqual(['run', { type: 'trial', change: { type: 'snag', value: 'strong' }, late: false }]);
    for (let i = 0; i < 50; i += 1) player.advance(0.1, always);
    expect(lostOf(player.record.state)).toBe(2);
    expect(player.meddled).not.toBeNull();
    player.pause();
    expect(player.meddled).toBeNull();
    // まとめて進めても、引っかけるのは初めの 1 回だけ
    const day = make(having({ snag: 'strong' }));
    day.skip(3600);
    while (day.motion === 'skip') day.advance(0.016, () => false);
    expect([day.record.state.beat, lostOf(day.record.state)]).toEqual([3600, 2]);
  });

  it('引き伸ばすと、ふつうの 1 ビートは 3.6 秒、押し直すビートは 4.8 秒。音は、押し直したローターが 170° に届くときに 1 回', () => {
    const [usual, again, missed] = [beatOf(start), beatOf(having({ drive: 'checked', snag: 'light' })), beatOf(having({ snag: 'strong' }))];
    expect([usual, again, missed].map((beat) => screenSeconds(beat, beat.seconds, 'stretch'))).toEqual([3.6, 4.8, 3.6].map((value) => expect.closeTo(value, 9)));
    expect(stretchOf(again, 3)).toBeCloseTo(1.2 * 32, 9);
    expect([usual, again, missed].map((beat) => soundsIn(beat).length)).toEqual([1, 1, 0]);
    const { at } = soundsIn(again)[0]!;
    expect(poseAt(movement, again, at).moved).toBeCloseTo(170, 1);
    expect(at).toBeGreaterThan(PULSE + 1 / 32);
    // 予約も、図と同じ画面の時刻
    const player = make(having({ drive: 'checked', snag: 'light' }));
    player.run();
    const strikes: number[] = [];
    const schedule = createSchedule();
    for (let now = 0; now < 5; now += 0.016) {
      strikes.push(...schedule.next({ coming: player.coming(), seconds: player.seconds, speed: 'stretch', now, delay: 0 }).map((strike) => strike.at));
      player.advance(0.016, always);
    }
    // 2 つめは、次のビートの、押し直さない細いパルスの音
    const { next } = again;
    expect(strikes).toEqual([screenSeconds(again, at, 'stretch'), 4.8 + screenSeconds(beatOf(next), soundsIn(beatOf(next))[0]!.at, 'stretch')].map((time) => expect.closeTo(time, 6)));
  });

  it('実際の速さでは、温度による 1 秒の長さの違いも、音の予約に入れる。進み方と同じになる（QTZ-09）', () => {
    for (const trial of [{ temperature: 60 }, { temperature: 60, drive: 'checked', battery: 4 }] as const) {
      const player = make(having(trial));
      const beat = beatOf(player.record.state);
      const { at } = soundsIn(beat)[0]!;
      const strikes = createSchedule().next({ coming: player.coming(), seconds: 0, speed: 1, now: 0, delay: 0 }).map((strike) => strike.at);
      expect(strikes[0]).toBeCloseTo(at / (1 - 0.034e-6 * 35 ** 2), 12);
      expect(strikes[0]! - at).toBeGreaterThan(35e-6);
      // 図も、その時刻に、そこへ来る
      player.setSpeed(1);
      player.run();
      player.advance(strikes[0]!, always);
      expect(player.seconds).toBeCloseTo(at, 12);
    }
  });

  it('「実時間」で合わせると、遅れは 0 に戻り、実験の設定は残る。「次から」の設定も、数え直しで効く', () => {
    const player = make(after(having({ battery: 10 }), 5));
    expect(lostOf(player.record.state)).toBe(5);
    player.sync(45_296_789, false);
    expect(quartzOf(player.record.state)).toMatchObject({ lost: 0, steps: 0, trial: { battery: 10 } });
    // 合わせた後も空振りするので、また遅れていく。「実時間との差」にも出る
    for (let i = 0; i < 40; i += 1) player.advance(0.1, always);
    expect(lostOf(player.record.state)).toBe(4);
    expect(player.ahead).toBeCloseTo(-4, 6);
    player.pause();
    player.moveTo(shareAt(player.beat, LATE));
    player.setTrial({ type: 'reset' });
    player.sync(45_296_789, false);
    expect(quartzOf(player.record.state)).toEqual({ steps: 0, polarity: expect.any(Number), from: 664, lost: 0 });
  });

  it('空振りした後に合わせると、次のパルスの向きが合わず、すぐに 1 秒遅れることがある。もう一度合わせると、遅れない（5.21）', () => {
    const player = make(after(having({ snag: 'strong' }), 1));
    const wait4 = (): number => {
      for (let i = 0; i < 40; i += 1) player.advance(0.1, always);
      return lostOf(player.record.state);
    };
    player.sync(45_296_789, false);
    expect([lostOf(player.record.state), wait4()]).toEqual([0, 1]);
    player.sync(45_300_789, false);
    expect([lostOf(player.record.state), wait4()]).toEqual([0, 0]);
  });

  it('実時間で動かし続けると、温度による進み遅れが「実時間との差」に出る（UI-10・QTZ-05）', () => {
    const player = make(having({ temperature: -10 }));
    player.sync(45_296_000, false);
    for (let i = 0; i < 3600; i += 1) player.advance(1, always);
    expect(player.ahead! * 24).toBeCloseTo(inspect(movement, player.record.state).dailyRate, 2);
    const usual = make();
    usual.sync(45_296_000, false);
    for (let i = 0; i < 3600; i += 1) usual.advance(1, always);
    expect(usual.ahead).toBeCloseTo(0, 9);
  });

  it('残っていた記録を Step で通ってから同じつまみを動かしても、待っていた設定は早まらず、決まった空振りも消えない（AD-44）', () => {
    // 「待つ」で変えた記録を、ビートの初めで通る
    const early = make();
    early.goToStage(4);
    early.setTrial({ type: 'battery', value: 1 });
    early.seek(0);
    early.step();
    expect([early.seconds, early.record.cause]).toEqual([0, { type: 'trial', change: { type: 'battery', value: 1 }, late: true }]);
    early.setTrial({ type: 'battery', value: 10 });
    expect([early.record.position, early.record.cause]).toEqual([2, { type: 'trial', change: { type: 'battery', value: 10 }, late: true }]);
    expect(quartzOf(early.record.state)).toEqual({ steps: 0, polarity: 1, from: 0, lost: 0, next: { ...NO_TRIAL, battery: 10 } });
    // 続けて動かすのは、同じ 1 件のまま
    early.setTrial({ type: 'battery', value: 9 });
    expect([early.record.position, quartzOf(early.record.state).next!.battery, early.beat.pulse.step]).toEqual([2, 9, 1]);
    // 数える段階で変えた記録を、「待つ」で通る
    const decided = make();
    decided.setTrial({ type: 'battery', value: 10 });
    decided.seek(0);
    decided.goToStage(4);
    decided.step();
    expect([decided.beat.pulse.step, lostAt(decided)]).toEqual([0, 1]);
    decided.setTrial({ type: 'battery', value: 9 });
    expect([decided.beat.pulse.step, lostAt(decided), decided.record.position]).toEqual([0, 1, 2]);
    expect(quartzOf(decided.record.state)).toMatchObject({ trial: { battery: 10 }, next: { battery: 9 } });
    decided.stepBack();
    expect([decided.seconds, decided.record.position, lostAt(decided)]).toEqual([decided.beat.segments[4]!.from, 1, 1]);
  });

  it('どこへ移ってから、どのつまみを続けて動かしても、これから効く設定はその 1 つだけが変わり、パルスの後なら、いまのビートの結果は変わらない（QTZ-11）', () => {
    const random = randomNumbers(33);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    let merged = 0;
    for (let round = 0; round < 40; round += 1) {
      const player = make();
      for (let i = 0; i < 60; i += 1) {
        const move = random();
        if (move < 0.12) player.goToStage(pick([0, 1, 2, 4]));
        else if (move < 0.27) player.step();
        else if (move < 0.35) player.stepBack();
        else if (move < 0.42) player.seek(player.oldest + Math.floor(random() * (player.latest - player.oldest + 1)));
        else {
          const change = pick<Exclude<TrialChange, { type: 'reset' }>>([{ type: 'battery', value: pick([0, 1, 9, 10]) }, { type: 'battery', value: pick([0, 1, 9, 10]) }, { type: 'load', value: pick([0, 10]) }, { type: 'snag', value: pick(SNAGS) }]);
          const { state, position } = player.record;
          const [shown, pulse, lost, late] = [comingTrial(quartzOf(state), player.seconds), player.beat.pulse, lostAt(player), player.seconds >= PULSE || quartzOf(state).next !== undefined];
          player.setTrial(change);
          const now = quartzOf(player.record.state);
          // 待っている設定が元に戻って無くなれば、次のビートは、いまの設定から、使った引っかかりを除いたもの
          const coming = now.next ?? (late ? { ...trialOf(now), snag: 'none' } : trialOf(now));
          expect(coming).toEqual({ ...shown, [change.type]: change.value });
          if (late) expect([trialOf(now), player.beat.pulse, lostAt(player)]).toEqual([trialOf(quartzOf(state)), pulse, lost]);
          if (player.record.state !== state && player.record.position === position) merged += 1;
        }
      }
    }
    expect(merged).toBeGreaterThan(50); // まとめた操作も、十分に入っている
  });

  it('でたらめに操作しても、別に数えた歩数・向き・遅れ・経過時間と合い、戻ると、前の状態に戻る（QTZ-12）', () => {
    const random = randomNumbers(18);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    for (let round = 0; round < 12; round += 1) {
      const player = make();
      player.setSpeed(1);
      // 独立した数え方: 1 ビートごとに、条件が合うかを、目盛りの表だけで決める
      const turns = (trial: Trial, aligned: boolean): boolean => aligned && pulseOf(movement, { voltage: 1.55 - 0.074 * trial.battery, load: 3e-8 + 48e-9 * trial.load + { none: 0, light: 250e-9, strong: 600e-9 }[trial.snag], aligned: true, width: trial.drive === 'wide' ? 256 : 128, resend: trial.drive === 'checked' ? 256 : null }).step === 1;
      const count = { beat: 0, steps: 0, side: 1, lost: 0, elapsed: 0 };
      let [now, next]: [Trial, Trial | null] = [NO_TRIAL, null];
      const finish = (): void => {
        const turned = turns(now, count.side === (count.steps % 2 === 0 ? 1 : -1));
        count.beat += 1;
        if (turned) count.steps += 1;
        else count.lost += 1;
        if (now.alternate) count.side = -count.side;
        count.elapsed += 1 / (1 - 0.034e-6 * (now.temperature - 25) ** 2);
        now = next ?? { ...now, snag: 'none' };
        next = null;
      };
      for (let i = 0; i < 60; i += 1) {
        const change = pick<TrialChange>([
          { type: 'battery', value: Math.floor(random() * 11) }, { type: 'load', value: Math.floor(random() * 11) }, { type: 'temperature', value: Math.floor(random() * 15) * 5 - 10 },
          { type: 'drive', value: pick(DRIVES) }, { type: 'alternate', value: random() < 0.8 }, { type: 'snag', value: pick(SNAGS) }, { type: 'reset' },
        ]);
        const late = random() < 0.4;
        player.goToStage(late ? 4 : 0);
        const before = shot(player);
        const back = player.record.position;
        player.setTrial(change);
        if (player.record.position > back) {
          player.stepBack();
          expect(shot(player)).toMatchObject({ position: before.position, seconds: before.seconds, state: before.state });
          player.step();
        }
        const shown: Trial = late ? (next ?? { ...now, snag: 'none' }) : now;
        const wanted: Trial = change.type === 'reset' ? NO_TRIAL : { ...shown, [change.type]: change.value };
        if (late) next = wanted;
        else now = wanted;
        for (let beats = Math.floor(random() * 4); beats >= 0; beats -= 1) {
          player.step();
          finish();
        }
        const { beat, elapsed, quartz } = player.record.state;
        expect([beat, quartz!.steps, quartz!.polarity, quartz!.lost, trialOf(quartz!)]).toEqual([count.beat, count.steps, count.side, count.lost, now]);
        expect(elapsed).toBeCloseTo(count.elapsed, 9);
        const { rate } = movement.bodies[0]!;
        expect(inspect(movement, player.record.state).bodies[0]!.turns).toMatchObject({ num: expect.any(BigInt) });
        expect(toNumber(inspect(movement, player.record.state).bodies[0]!.turns)).toBeCloseTo(toNumber(rate) * count.steps, 9);
      }
    }
  });
});

describe('共有 URL の版 8（QTZ-15・SHR-01〜03）', () => {
  const place = { stage: 0, part: 0 };
  const encode = (state: State, at = place): string => encodeShare({ sample: 'quartz-1', state, place: at })!;
  const problem = (text: string) => openShared(text, 'both').problem;
  const look: SharedLook = fresh('both').look;

  it('空振り・設定・向きのどれかがあれば版 8、何も無ければ版 7', () => {
    const versions = (state: State): string => encode(state).slice(0, 3);
    const stuck = after(having({ alternate: false }), 1);
    const crossed = changeTrial(stuck, 0, { type: 'reset' }); // 遅れは無いが、向きだけが合わない
    expect([lostOf(crossed), quartzOf(crossed).steps, quartzOf(crossed).polarity, quartzOf(crossed).trial]).toEqual([0, 1, 1, undefined]);
    expect([start, after(start, 5), having({ battery: 1 }), changeTrial(start, LATE, { type: 'load', value: 1 }), crossed, changeTrial(after(having({ snag: 'strong' }), 3), 0, { type: 'reset' })].map(versions)).toEqual(['v=7', 'v=7', 'v=8', 'v=8', 'v=8', 'v=8']);
    expect(encode(having({ battery: 3, temperature: -10, drive: 'checked', snag: 'strong' }, after(start, 2)))).toBe('v=8&m=quartz-1&beat=2&steps=2&polarity=1&lost=0&hands=0&elapsed=2&from=0&trial=3,0,-10,2,1,2&stage=0&part=0');
  });

  it('「試す」を開いていれば、設定がふつうのままでも版 8 で、「試す」で開く。設定があって「学ぶ」なら、「学ぶ」で開く', () => {
    const lab = shareText('quartz-1', createPlayer(movement), { ...look, mode: 'lab' }, 'both', 'fit')!;
    expect(lab).toMatch(/^v=8&.*&mode=lab$/);
    expect([openShared(lab, 'both').look.mode, problem(lab)]).toEqual(['lab', null]);
    expect(problem(lab.replace('v=8', 'v=7').replace(/&(steps|polarity|lost)=[^&]*/g, ''))).toBe('impossible');
    const state = having({ battery: 1 });
    const player = createPlayer(movement, { opening: { state, place } });
    const [learn, tried] = [look, { ...look, mode: 'lab' as const, labValues: 'energy' as const }].map((each) => shareText('quartz-1', player, each, 'both', 'fit')!);
    expect([learn, tried].map((text) => [/mode=(\w+)/.exec(text!)?.[1], openShared(text!, 'both').look.mode, openShared(text!, 'both').look.labValues])).toEqual([['learn', 'learn', 'sound'], [undefined, 'lab', 'energy']]);
  });

  it('でたらめな時計を書いて読むと、設定も遅れも位置も同じ', () => {
    const random = randomNumbers(88);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    const player = createPlayer(movement);
    player.setAnimated(false);
    const versions: string[] = [];
    for (let i = 0; i < 400; i += 1) {
      if (random() < 0.1) player.sync(Math.floor(random() * 86_400_000), false);
      player.setTrial(pick<TrialChange>([{ type: 'battery', value: Math.floor(random() * 11) }, { type: 'temperature', value: 5 * Math.floor(random() * 15) - 10 }, { type: 'drive', value: pick(DRIVES) }, { type: 'snag', value: pick(SNAGS) }, { type: 'alternate', value: random() < 0.7 }, { type: 'reset' }, { type: 'reset' }]));
      player.setSpeed(1);
      player.run();
      player.advance(random() * 3, always);
      player.pause();
      const { record: { state }, place: at } = player;
      const text = encodeShare({ sample: 'quartz-1', state, place: at })!;
      versions.push(text.slice(0, 3));
      expect(decodeShare(text, isSampleId, sampleMovement)).toEqual({ ok: true, shared: { sample: 'quartz-1', state, place: at } });
    }
    const first = versions.indexOf('v=8');
    expect([first < 20, versions.slice(first + 20).every((version) => version === 'v=8')]).toEqual([true, true]); // 空振りしてからは、ずっと版 8
  });

  it('壊れた URL を断る。条件を 1 つずつ破る', () => {
    const good = 'v=8&m=quartz-1&beat=9&steps=5&polarity=-1&lost=3&hands=0&elapsed=9.5&from=100&trial=3,0,25,2,1,0&next=0,0,25,0,1,0&stage=1&part=0.5';
    expect(problem(good)).toBeNull();
    const change = (key: string, value: string | null): string => (value === null ? good.replace(new RegExp(`&${key}=[^&]*`), '') : good.replace(new RegExp(`(&${key}=)[^&]*`), `$1${value}`));
    const cases: Readonly<Record<string, readonly string[]>> = {
      unreadable: [
        ...['steps', 'polarity', 'lost', 'beat', 'hands', 'elapsed', 'from', 'stage', 'part'].map((key) => change(key, null)),
        ...['steps', 'polarity', 'lost'].flatMap((key) => ['', 'a', '01', '1e0', 'NaN'].map((value) => change(key, value))),
        ...['trial', 'next'].flatMap((key) => ['', '3', '3,0,25,2,1', '3,0,25,2,1,0,0', '3,0,25,x,1,0', '3,0,25,2,1,'].map((value) => change(key, value))),
        `${good}&trial=1,0,25,0,1,0`, `${good}&wound=0`, `${good}&swing=0`, `${good}&faults=0,0,0,0,0,0,0`, `${good}&before=0`,
      ],
      impossible: [
        ...['-1', '10', '5.5'].map((value) => change('steps', value)),
        ...['0', '2', '-2', '0.5'].map((value) => change('polarity', value)),
        ...['-1', '5', '2.5'].map((value) => change('lost', value)),
        // 選べない値と、何も変えない設定
        ...['0,0,25,0,1,0', '11,0,25,0,1,0', '-1,0,25,0,1,0', '1.5,0,25,0,1,0', '0,11,25,0,1,0', '0,0,65,0,1,0', '0,0,-15,0,1,0', '0,0,26,0,1,0', '1,0,25,3,1,0', '1,0,25,-1,1,0', '1,0,25,0.5,1,0', '1,0,25,0,2,0', '1,0,25,0,1,3'].map((value) => change('trial', value)),
        ...['3,0,25,2,1,0', '11,0,25,0,1,0', '0,0,25,0,1,3'].map((value) => change('next', value)),
        change('trial', '3,0,25,2,1,1').replace(/next=[^&]*/, 'next=3,0,25,2,1,0'), // 引っかかりの消えるのは、いつものこと
        change('stage', '5'),
        change('part', '1'),
      ],
    };
    for (const [expected, list] of Object.entries(cases)) for (const text of list) expect([text, problem(text)]).toEqual([text, expected]);
    // 初めの向きは、決まっている
    const first = 'v=8&m=quartz-1&beat=0&steps=0&polarity=1&lost=0&hands=0&elapsed=0&from=0&stage=0&part=0';
    expect([problem(first), problem(first.replace('polarity=1', 'polarity=-1'))]).toEqual([null, 'impossible']);
    // 押し直すビートだけが、押し直す段階を選べる
    const [again, plain] = [having({ drive: 'checked', snag: 'light' }), having({ snag: 'light' })].map((state) => encode(state));
    expect([again!.replace('stage=0', 'stage=3'), plain!.replace('stage=0', 'stage=3')].map(problem)).toEqual([null, 'impossible']);
  });

  // v1.8.0 を公開したときの URL。後の版でも、同じように開けて、同じように断る（tests/data/v7.json と同じ考え）
  interface Kept {
    readonly what: string;
    readonly text: string;
    readonly state: { readonly beat: number; readonly hands: number; readonly elapsed: number; readonly quartz: Quartz };
    readonly place: readonly [stage: number, part: number];
    readonly look: Partial<SharedLook>;
    /** 開いてからの 6 ビートの結果。o: 回った、r: 押し直して回った、x: 空振り */
    readonly results: string;
    /** その後の、針の遅れ */
    readonly lost: number;
  }
  const kept = JSON.parse(readFileSync(new URL('data/v8.json', import.meta.url), 'utf8')) as { readonly opened: readonly Kept[]; readonly refused: Readonly<Record<string, readonly string[]>> };

  it.each(kept.opened)('決めた URL を開くと、いつも同じ時計と見え方になり、その後も同じに動く: $what', ({ text, state, place: [stage, part], look: shown, results, lost }) => {
    const { problem: found, sample, opening, look: opened } = openShared(text, 'both');
    expect([found, sample]).toEqual([null, 'quartz-1']);
    expect(opening).toEqual({ state: { ...state, wound: 0, swing: 0 }, place: { stage, part }, clean: undefined });
    expect(opened).toEqual({ ...look, ...shown });
    expect(shareText('quartz-1', createPlayer(movement, { opening }), opened, 'both', 'fit')).toBe(text);
    let [each, seen] = [opening!.state, ''];
    for (let i = 0; i < results.length; i += 1) {
      const { pulse, next } = beatOf(each);
      seen += pulse.step === 0 ? 'x' : pulse.resent ? 'r' : 'o';
      each = next;
    }
    expect([seen, lostOf(each)]).toEqual([results, lost]);
  });

  it.each(Object.entries(kept.refused))('断る URL: %s', (expected, list) => {
    // v1.9.0 で、9 は、機構をまるごと持つ版になった（BLD-14）
    for (const text of list) expect([text, problem(text)]).toEqual([text, text.startsWith('v=9') ? 'unreadable' : expected]);
  });

  it('restoreState は、同じ理由で、形の違う設定を断る', () => {
    const state = after(having({ battery: 10 }), 4);
    const { quartz } = state;
    expect(restoreState(movement, state)).toEqual(state);
    const wrong = [{ steps: 5 }, { steps: -1 }, { lost: 5 }, { lost: -1 }, { polarity: 0 as never }, { trial: NO_TRIAL }, { trial: { ...NO_TRIAL, battery: 0.5 } }, { next: { ...NO_TRIAL, battery: 10 } }, { next: { ...NO_TRIAL, drive: 'x' as never } }];
    for (const each of wrong) expect([each, restoreState(movement, { ...state, quartz: { ...quartz!, ...each } })]).toEqual([each, 'quartz']);
  });

  it('1 文字ずつ壊しても、例外を出さず、開けたものは、動かせる時計だけ', () => {
    const random = randomNumbers(808);
    const base = [having({ battery: 3, drive: 'checked', snag: 'strong' }, after(start, 12)), changeTrial(after(having({ alternate: false }), 4), LATE, { type: 'reset' }), after(having({ snag: 'strong' }), 7)].map((state) => encode(state));
    const letters = '0123456789.-&=,abmv';
    const seen = new Map<string, number>();
    for (let i = 0; i < 12_000; i += 1) {
      const text = base[Math.floor(random() * base.length)]!;
      const at = Math.floor(random() * text.length);
      const letter = letters[Math.floor(random() * letters.length)]!;
      const broken = text.slice(0, at) + (random() < 0.3 ? '' : letter) + text.slice(at + (random() < 0.7 ? 1 : 0));
      const { problem: found, sample, opening } = openShared(broken, 'both');
      seen.set(found ?? 'ok', (seen.get(found ?? 'ok') ?? 0) + 1);
      if (found !== null || sample !== 'quartz-1') continue;
      const player = createPlayer(movement, { opening });
      expect([player.clock, player.seconds, player.pose.rotor, ...player.pose.bodies].every(Number.isFinite)).toBe(true);
      expect(encodeShare({ sample, state: player.record.state, place: player.place })).not.toBeNull();
    }
    for (const name of ['ok', 'unreadable', 'impossible']) expect([name, (seen.get(name) ?? 0) > 300]).toEqual([name, true]);
  });
});
