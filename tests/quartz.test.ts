import { describe, expect, it } from 'vitest';
import {
  type Beat,
  beatFrom,
  beatsLeft,
  breakable,
  changeFault,
  changeTrial,
  clockAfter,
  clockJumped,
  clockRun,
  clockTime,
  compileMovement,
  consumptionOf,
  createSession,
  DIAL_RANGE,
  driftAt,
  type FaultChange,
  initialState,
  inspect,
  isUnwound,
  jumpsAt,
  type Movement,
  NO_TRIAL,
  parseMovement,
  placeOf,
  poseAt,
  pressButton,
  type Pulse,
  pulseOf,
  type Push,
  QUARTZ_PHASES,
  type QuartzBeat,
  type QuartzMovement,
  quartzOf,
  quartzRun,
  ratchetTeeth,
  REACH,
  remainingTurns,
  restartCount,
  restingPose,
  restoreState,
  roomTeeth,
  runPulse,
  secondAt,
  setHands,
  springTorque,
  type State,
  toNumber,
  trialEffect,
  turnAt,
  windMainspring,
} from '../src/engine';
import { sampleMovement } from '../src/samples';
import { createPlayer, type QuartzPlayer } from '../src/ui/model/player';
import { randomNumbers, sample } from './helpers';

// クオーツの機構・1 パルス・1 ビート・状態・値（QTZ-01〜05・08、docs/architecture.md 5.21）。画面のモデルは tests/quartz-view.test.ts。

const movement = sampleMovement('quartz-1');
const { motor } = movement;
const DAY = 86_400;
type Turn = ReturnType<typeof turnAt>;
const USUAL: Push = { voltage: 1.55, load: 3e-8, aligned: true, width: 256, resend: null };
const MISSED: Push = { ...USUAL, aligned: false };

const quartzState = (given: Partial<State> = {}, quartz: Partial<NonNullable<State['quartz']>> = {}): State => {
  const start = initialState(movement);
  return { ...start, ...given, quartz: { ...start.quartz!, ...quartz } };
};
const beatOf = (state: State): QuartzBeat => {
  const beat: Beat | string = beatFrom(movement, state);
  if (typeof beat === 'string') throw new Error(beat);
  return beat as QuartzBeat;
};
const pose = (state: State, seconds: number) => poseAt(movement, beatOf(state), seconds);
/** 針の角度（度）。hands ミリ秒は、秒針には効かない */
const hand = (state: State, kind: 'hour' | 'minute' | 'second'): number => inspect(movement, state).hands.find((each) => each.kind === kind)!.angle;
const apart = (a: number, b: number, whole = 360): number => Math.abs(((((a - b) % whole) + whole * 1.5) % whole) - whole / 2);

/** 診断を「コード 場所」にして返す。形の検査と、機構の検査の両方 */
// oxlint-disable-next-line typescript/no-explicit-any -- JSON をわざと壊すため
const problems = (change: (json: any) => void, name: Parameters<typeof sample>[0] = 'quartz'): string[] => {
  const json = sample(name);
  change(json);
  const parsed = parseMovement(json);
  if (!parsed.ok) return parsed.diagnostics.map(({ code, where }) => `${code} ${where}`);
  const result = compileMovement(parsed.definition);
  return result.ok ? [] : result.diagnostics.map(({ code, where }) => `${code} ${where}`);
};

describe('クオーツの機構（QTZ-01）', () => {
  it('歯数の比・回る向き・軸の位置・針の角度は、JSON から別に計算した値と同じ', () => {
    const json = sample('quartz');
    // oxlint-disable-next-line typescript/no-explicit-any -- 上の JSON をそのまま読むため
    const part = (id: string): any => json.parts.find((each: { id: string }) => each.id === id);
    // oxlint-disable-next-line typescript/no-explicit-any -- 同上
    const links: any[] = json.connections;
    const axleOf = (id: string): string => links.find(({ type, parts }) => type === 'fixed' && parts.includes(id)).name;
    const speed = new Map([['ローター', 1 / 2]]); // 1 ビートの回転数
    const place = new Map<string, readonly [number, number]>([['ローター', [0, 0]]]);
    for (const { type, parts, angle } of links) {
      if (type !== 'mesh') continue;
      const [from, to] = [axleOf(parts[0]), axleOf(parts[1])];
      const [a, b] = [part(parts[0]), part(parts[1])];
      speed.set(to, (-speed.get(from)! * a.teeth) / b.teeth);
      const far = ((a.teeth + b.teeth) * a.module) / 2;
      const [x, y] = place.get(from)!;
      // 角度は、上が 0° で時計回り。y は下が正
      place.set(to, [x + far * Math.sin((angle * Math.PI) / 180), y - far * Math.cos((angle * Math.PI) / 180)]);
    }
    const [cx, cy] = place.get('二番車')!;
    // 秒針が時計回りになるように、全体の向きが決まる
    const sense = Math.sign(speed.get('四番車')!);
    expect(movement.bodies.map(({ name }) => name).sort()).toEqual([...speed.keys()].sort());
    for (const { name, rate, position } of movement.bodies) {
      const [x, y] = place.get(name)!;
      expect([name, toNumber(rate)]).toEqual([name, expect.closeTo(speed.get(name)! * sense, 14)]);
      expect([name, position!.x, position!.y]).toEqual([name, expect.closeTo(x - cx, 9), expect.closeTo(y - cy, 9)]);
    }
    // 秒針と分針の軸は重なる。秒針は 1 ビートに 6°、分針は 60 分の 1、時針は、その 12 分の 1
    expect(Math.hypot(place.get('四番車')![0] - cx, place.get('四番車')![1] - cy)).toBeLessThan(1e-9);
    const rate = (name: string): readonly [bigint, bigint] => (({ num, den }) => [num, den] as const)(movement.bodies.find((body) => body.name === name)!.rate);
    expect([rate('四番車'), rate('二番車'), rate('筒車')]).toEqual([[1n, 60n], [1n, 3600n], [1n, 43_200n]]);
  });

  it('力の道は、ローターから分針の車まで。先の軸ほど遅く、トルクは大きい', () => {
    const names = movement.path.map((index) => movement.bodies[index]!.name);
    expect(names).toEqual(['ローター', '五番車', '四番車', '三番車', '二番車']);
    const { bodies } = inspect(movement, initialState(movement));
    const torque = movement.path.map((index) => bodies[index]!.torque!);
    // ローターの軸で決めた重さを、歯数の比と、噛み合いの効率 0.95 で直す
    const ratios = [1, 6, 5, 7.5, 8];
    let expected = 3e-8;
    ratios.forEach((ratio, i) => {
      expected *= i === 0 ? 1 : ratio * 0.95;
      expect(torque[i]! / expected).toBeCloseTo(1, 12);
    });
    const outside = bodies.filter((_, index) => !movement.path.includes(index));
    expect(outside.map((body) => body.torque)).toEqual([null, null]);
  });

  it('機械式の部品が混ざったものと、部品の足りないものは断る', () => {
    expect(problems(() => {})).toEqual([]);
    const spring = { id: 'spring', type: 'mainspring', turns: 10, torqueFull: 2, torqueEmpty: 1 };
    expect(problems((json) => json.parts.push(spring))).not.toEqual([]);
    expect(problems((json) => json.parts.push({ ...sample('quartz').parts[0], id: 'cell' }), 'small-second')).not.toEqual([]);
    expect(problems((json) => json.connections.push({ ...sample('quartz').connections[0] }), 'small-second')).not.toEqual([]);
    for (const id of ['battery', 'crystal', 'circuit', 'coil', 'stator', 'rotor']) {
      expect([id, problems((json) => (json.parts = json.parts.filter((each: { id: string }) => each.id !== id))).length > 0]).toEqual([id, true]);
    }
    expect(problems((json) => json.connections.shift())).not.toEqual([]);
    // 部品の順が違う
    expect(problems((json) => json.connections[0].parts.reverse())).not.toEqual([]);
  });

  it('使えない値は断る', () => {
    const at = (id: string): number => sample('quartz').parts.findIndex((each: { id: string }) => each.id === id);
    const cases: readonly (readonly [id: string, field: string, values: readonly unknown[]])[] = [
      ['battery', 'voltage', [0, 0.74, 0.79, -1, '1.55', null]],
      ['battery', 'capacity', [0, -28]],
      ['crystal', 'frequency', [0, 32_767, 32_768.5, '32768']],
      ['circuit', 'pulse', [0, 1.5, -1]],
      ['circuit', 'current', [-1e-7, '0']],
      ['coil', 'resistance', [0, -3000]],
      ['coil', 'inductance', [0, -5]],
      ['coil', 'coupling', [0, -0.002]],
      ['stator', 'detent', [0, -3e-7]],
      ['rotor', 'inertia', [0, -1.2e-12]],
      ['rotor', 'load', [-3e-8, '0']],
    ];
    for (const [id, field, values] of cases) {
      for (const value of values) expect([id, field, value, problems((json) => (json.parts[at(id)][field] = value)).some((each) => each.includes(`parts[${at(id)}].${field}`))]).toEqual([id, field, value, true]);
      expect([id, field, problems((json) => delete json.parts[at(id)][field]).length > 0]).toEqual([id, field, true]);
    }
  });
});

describe('モーターの検査（QTZ-02・QTZ-04）', () => {
  // oxlint-disable-next-line typescript/no-explicit-any -- JSON をわざと壊すため
  const altered = (changes: Readonly<Record<string, object>>) => (json: any): void => {
    for (const [id, change] of Object.entries(changes)) Object.assign(json.parts.find((each: { id: string }) => each.id === id), change);
  };
  const WHERE = 'battery, crystal, circuit, coil, stator, rotor';
  /** 検査を通るはずの、値を変えた機構 */
  const compiled = (change: ReturnType<typeof altered>): QuartzMovement => {
    const json = sample('quartz');
    change(json);
    const parsed = parseMovement(json);
    const made = parsed.ok ? compileMovement(parsed.definition) : null;
    if (made?.ok !== true || made.movement.kind !== 'quartz') throw new Error('機構の検査を通りません');
    return made.movement;
  };

  it('範囲の中の値でも、決まった刻みで計算できない組み合わせは断る', () => {
    const cases: readonly Readonly<Record<string, object>>[] = [
      { rotor: { drag: 1 } },
      { rotor: { load: 1 } },
      { coil: { resistance: 1_000_000, inductance: 0.01 } },
      { coil: { inductance: 0.01 } }, // 発散はしないが、収支が 0.3% ずれる
      { coil: { inductance: 100 } }, // まだ揺れている
    ];
    for (const change of cases) expect([change, problems(altered(change))]).toEqual([change, [`unsolved-motor ${WHERE}`]]);
  });

  it('ふつうのパルスでは合っても、実験の条件で収支が合わなくなる機構は、合わない結果を返さずに例外にする', () => {
    // 磁石の止まりを弱くした時計。機構の検査は通るが、重い輪列を押し直すと、1/8 秒では収まらない
    const weak = compiled(altered({ stator: { detent: 1e-7 } }));
    const push: Push = { voltage: 1.55, load: 3e-8 + 480e-9 + 600e-9, aligned: true, width: 128, resend: 256 };
    expect(pulseOf(weak, USUAL).step).toBe(1);
    expect(() => pulseOf(weak, push)).toThrow('決まった刻みでは計算できません');
    expect(() => pulseOf(weak, push)).toThrow('決まった刻みでは計算できません'); // 使い回しにも残さない
    const heavy = [{ type: 'load', value: 10 }, { type: 'drive', value: 'checked' }, { type: 'snag', value: 'strong' }] as const;
    expect(() => beatFrom(weak, heavy.reduce((state: State, change) => changeTrial(state, 0, change), initialState(weak)))).toThrow('決まった刻みでは計算できません');
  });

  it('計算できない設定にしたら、例外になり、履歴も再生の位置も、変える前のまま', () => {
    const weak = compiled(altered({ stator: { detent: 1e-7 } }));
    const make = (): QuartzPlayer => {
      const player = createPlayer(weak);
      player.setAnimated(false);
      return player;
    };
    const FAILS = '決まった刻みでは計算できません';
    /** 履歴と、いまのビートの組が合っているか */
    const shot = (player: QuartzPlayer) => ({ position: player.record.position, latest: player.latest, oldest: player.oldest, state: player.record.state, seconds: player.seconds, started: player.beat.start === player.record.state, motion: player.motion });
    // 過去の位置で変える。先の記録も残る
    const past = make();
    for (let i = 0; i < 2; i += 1) past.step();
    past.seek(0);
    const before = shot(past);
    expect(() => past.setTrial({ type: 'load', value: 10 })).toThrow(FAILS);
    expect(shot(past)).toEqual(before);
    expect([before.latest, before.started]).toEqual([2, true]);
    // 続けて動かした途中で当たっても、前の目盛りの記録が残る
    past.setTrial({ type: 'load', value: 1 });
    const one = shot(past);
    expect(() => past.setTrial({ type: 'load', value: 10 })).toThrow(FAILS);
    expect(shot(past)).toEqual(one);
    // 次のビートを待つ設定なら、いまのビートの終わりで止まる。まとめて進めても、着いた記録に合わせて止まる
    for (const go of [(player: QuartzPlayer) => player.step(), (player: QuartzPlayer) => (player.skip(60), player.advance(1, () => true))]) {
      const player = make();
      player.step();
      player.goToStage(4);
      player.setTrial({ type: 'load', value: 10 });
      const waiting = shot(player);
      expect(() => go(player)).toThrow(FAILS);
      expect(shot(player)).toMatchObject({ position: waiting.position, latest: waiting.latest, state: waiting.state, started: true, motion: 'idle' });
      // 元に戻せば、また進む
      player.setTrial({ type: 'load', value: 0 });
      player.step();
      expect(player.record.state.beat).toBe(2);
    }
  });

  it('まとめて進める途中で、計算できないビートに当たったら、着いた記録に合わせて止まる', () => {
    const player = createPlayer(compiled(altered({ stator: { detent: 1e-7 } })));
    player.setAnimated(false);
    for (let i = 0; i < 3; i += 1) player.step();
    player.goToStage(4);
    player.setTrial({ type: 'load', value: 10 });
    const { position, state } = player.record;
    player.seek(0);
    player.skip(60);
    expect(() => player.advance(1, () => true)).toThrow('決まった刻みでは計算できません');
    expect([player.record.position, player.latest, player.motion]).toEqual([position, position, 'idle']);
    expect([player.record.state, player.beat.start]).toEqual([state, state]);
    expect(player.advance(1, () => true)).toBeUndefined(); // もう動かない
  });

  it('電池は 0.8 V から。実験でいちばん減らしても、電圧は 0 より大きい', () => {
    expect(trialEffect({ ...NO_TRIAL, battery: DIAL_RANGE.battery.most }).drop).toBeCloseTo(0.74, 12);
    expect(problems(altered({ battery: { voltage: 0.79 } })).length).toBe(1);
    // 0.8 V でも回るようにした時計。いちばん減らすと 0.06 V で、回らないが、電流は正の値
    const k = 0.8 / 1.55;
    const low = compiled(altered({ battery: { voltage: 0.8 }, coil: { resistance: 3000 * k * k, inductance: 5 * k * k, coupling: 0.002 * k } }));
    const { consumption, voltage } = inspect(low, changeTrial(initialState(low), 0, { type: 'battery', value: 10 }));
    expect([voltage, consumption.current > 0, consumption.circuit > 0]).toEqual([expect.closeTo(0.06, 12), true, true]);
  });

  it('ふつうのパルスで回らないもの、回りすぎるもの、逆のパルスで回るものは断る', () => {
    const cases: readonly (readonly [code: string, changes: Readonly<Record<string, object>>])[] = [
      ['no-step', { battery: { voltage: 0.8 } }],
      ['no-step', { circuit: { pulse: 1 } }],
      ['over-turn', { battery: { voltage: 4.6 }, circuit: { pulse: 150 }, coil: { resistance: 4900 }, stator: { detent: 2.5e-7, rest: 5 }, rotor: { load: 9.6e-9 } }],
      ['wrong-step', { battery: { voltage: 1.9 }, circuit: { pulse: 110 }, coil: { resistance: 1100 }, stator: { detent: 6e-7, rest: 82 }, rotor: { load: 2e-8 } }],
    ];
    for (const [code, changes] of cases) expect([code, problems(altered(changes))]).toEqual([code, [`${code} ${WHERE}`]]);
  });

  it('受け付けた機構は、進めた状態を復元できる（でたらめな 60 通り）', () => {
    const random = randomNumbers(32);
    const wide = (value: number): number => value * 2 ** (random() * 3 - 1.5);
    let accepted = 0;
    for (let i = 0; i < 60; i += 1) {
      const json = sample('quartz');
      altered({ battery: { voltage: 1 + random() * 2 }, coil: { resistance: wide(3000), inductance: wide(5) }, rotor: { load: wide(3e-8), drag: wide(2e-10) } })(json);
      const parsed = parseMovement(json);
      const made = parsed.ok ? compileMovement(parsed.definition) : null;
      if (made?.ok !== true || made.movement.kind !== 'quartz') continue;
      accepted += 1;
      const { next, pulse } = beatFrom(made.movement, initialState(made.movement));
      expect([pulse.step, Math.abs(pulse.energy.left / pulse.energy.battery) <= 1e-6, restoreState(made.movement, next)]).toEqual([1, true, next]);
    }
    expect([accepted > 10, accepted < 60]).toEqual([true, true]);
  });
});

describe('1 パルス（QTZ-02・QTZ-04）', () => {
  const total = ({ copper, drag, load, left }: Pulse['energy']): number => copper + drag + load + left;

  it.each([['向きの合うパルス', USUAL, 1], ['向きの合わないパルス', MISSED, 0]] as const)('%s: 刻みを半分にしても、歩数が同じで、エネルギーが 100 万分の 1 まで合う', (_name, push, step) => {
    const [whole, half] = [runPulse(movement, push).pulse, runPulse(movement, push, 2).pulse];
    expect([whole.step, half.step]).toEqual([step, step]);
    for (const key of ['battery', 'copper', 'drag', 'load'] as const) expect(Math.abs(whole.energy[key] / half.energy[key] - 1)).toBeLessThan(1e-6);
    expect(Math.abs(whole.farthest - half.farthest)).toBeLessThan(1e-3);
    // 回り切ったら、残りの揺れを捨ててそろえる。そろえる量は、ローターで 0.14° 以下
    expect(Math.abs(whole.trimmed)).toBeLessThan(0.14);
    expect(total(whole.energy) / whole.energy.battery).toBeCloseTo(1, 12);
    expect(Math.abs(whole.energy.left) / whole.energy.battery).toBeLessThan(1e-6);
  });

  it('通電した電気の量は、別に足し合わせた電流と合う', () => {
    const { trace, pulse } = runPulse(movement, USUAL);
    const ticks = motor.circuit.pulse * 4;
    // パルスの間の電流を、シンプソンの公式で足し合わせる
    let sum = 0;
    for (let at = 0; at < ticks; at += 2) sum += trace.current[at]! + 4 * trace.current[at + 1]! + trace.current[at + 2]!;
    expect((sum * 2 ** -17 * 1.55) / 3 / pulse.energy.battery).toBeCloseTo(1, 6);
  });

  it('設計書の値: 山を越える時刻、行き過ぎ、収まるまでの時間（付録 C.27）', () => {
    const { overAt, farthest, nearest, settledAt, strikeAt } = pulseOf(movement, USUAL);
    expect([overAt! * 1000, farthest, nearest]).toEqual([expect.closeTo(4.5, 1), expect.closeTo(192, 0), 0]);
    expect(strikeAt!).toBeGreaterThan(overAt!);
    expect([settledAt * 1000, pulseOf(movement, MISSED).settledAt * 1000]).toEqual([expect.closeTo(23.6, 1), expect.closeTo(19.2, 1)]);
    const missed = pulseOf(movement, MISSED);
    expect([missed.overAt, missed.strikeAt, missed.nearest]).toEqual([null, null, expect.closeTo(-40, 0)]);
  });

  it('半回転ずれた位置で、逆の向きに流したものを直接計算しても、角度と電流は同じ', () => {
    for (const push of [USUAL, MISSED]) {
      const [here, there] = [runPulse(movement, push), runPulse(movement, push, 1, true)];
      expect(there.pulse.step).toBe(here.pulse.step);
      let [angle, current] = [0, 0];
      for (let at = 0; at < here.trace.moved.length; at += 1) {
        angle = Math.max(angle, Math.abs(here.trace.moved[at]! - there.trace.moved[at]!));
        current = Math.max(current, Math.abs(here.trace.current[at]! - there.trace.current[at]!));
      }
      expect([angle < 1e-6, current < 1e-12]).toEqual([true, true]);
    }
  });

  it('電圧を 0.3%、重さを 1% ずらしても、回るか空振りするかは変わらない', () => {
    for (const push of [USUAL, MISSED]) {
      for (const [voltage, load] of [[1.003, 1], [0.997, 1], [1, 1.01], [1, 0.99], [0.997, 1.01], [1.003, 0.99]] as const) {
        expect(runPulse(movement, { ...push, voltage: push.voltage * voltage, load: push.load * load }).pulse.step).toBe(push.aligned ? 1 : 0);
      }
    }
  });

  it('刻みを細かくする数は、1〜64 の整数だけ。ほかは、計算を始めずに断る', () => {
    for (const wrong of [0, -1, 1.1, 65, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => runPulse(movement, USUAL, wrong)).toThrow('1〜64 の整数');
    expect(runPulse(movement, USUAL, 1).pulse.step).toBe(1);
  });

  it('同じ条件なら計算を使い回す。たくさんの条件の後でも、姿は同じ', () => {
    const before = [0.001, 0.0045, 0.01, 0.03].map((at) => turnAt(movement, USUAL, at));
    const pulse = pulseOf(movement, USUAL);
    expect(pulseOf(movement, { ...USUAL })).toBe(pulse);
    expect(Object.isFrozen(pulse) && Object.isFrozen(pulse.energy)).toBe(true);
    for (let i = 0; i < 40; i += 1) turnAt(movement, { ...USUAL, load: 3e-8 + i * 1e-10 }, 0.01);
    expect([0.001, 0.0045, 0.01, 0.03].map((at) => turnAt(movement, USUAL, at))).toEqual(before);
    expect(pulseOf(movement, USUAL)).toBe(pulse);
  });

  it('刻みの間は、前後の刻みをまっすぐ結ぶ', () => {
    const [before, middle, after] = [512, 512.5, 513].map((tick) => turnAt(movement, USUAL, tick * 2 ** -17)) as [Turn, Turn, Turn];
    expect(after.moved - before.moved).toBeGreaterThan(0.1);
    expect([middle.moved, middle.current]).toEqual([expect.closeTo((before.moved + after.moved) / 2, 9), expect.closeTo((before.current + after.current) / 2, 12)]);
  });

  it('パルスの前と、計算した範囲の後は、止まっている', () => {
    expect([-1, 0].map((at) => turnAt(movement, USUAL, at))).toEqual([{ moved: 0, current: 0 }, { moved: 0, current: 0 }]);
    expect([REACH, 1].map((at) => turnAt(movement, USUAL, at))).toEqual([{ moved: 180, current: 0 }, { moved: 180, current: 0 }]);
    expect(turnAt(movement, MISSED, REACH)).toEqual({ moved: 0, current: 0 });
    // 終わりでそろえても、図の秒針は 0.005° までしか動かない
    expect(Math.abs(turnAt(movement, USUAL, REACH - 1e-9).moved - 180) / 30).toBeLessThan(0.005);
  });
});

describe('1 ビートと姿（QTZ-03）', () => {
  const start = initialState(movement);

  it('段階は、数える・押す・収まる・押し直す・待つ。押し直す段階は長さ 0', () => {
    const { segments, seconds } = beatOf(start);
    expect(segments.map(({ phase }) => phase)).toEqual([...QUARTZ_PHASES]);
    expect(QUARTZ_PHASES).toEqual(['count', 'drive', 'settle', 'redrive', 'rest']);
    const ends = [0.875, 0.875 + 1 / 128, 0.875 + 1 / 32, 0.875 + 1 / 32, 1];
    expect(segments.map(({ from }) => from)).toEqual([0, ...ends.slice(0, -1)]);
    expect(segments.map(({ from, seconds: long }) => from + long)).toEqual(ends);
    expect([segments[3]!.seconds, seconds]).toEqual([0, 1]);
  });

  it('境目の直前・ちょうど・直後の段階と、かけている電圧', () => {
    const state = start;
    const beat = beatOf(state);
    const [, drive, settle, , rest] = beat.segments;
    const at = (seconds: number) => {
      const { phase, driving } = poseAt(movement, beat, seconds);
      return `${phase} ${driving}`;
    };
    const tiny = 1e-9;
    expect([0, drive!.from - tiny, drive!.from, settle!.from - tiny, settle!.from, rest!.from - tiny, rest!.from, 1].map(at)).toEqual([
      'count 0', 'count 0', 'drive 1', 'drive 1', 'settle 0', 'settle 0', 'rest 0', 'rest 0',
    ]);
    // 範囲の外は、端に合わせる
    expect([poseAt(movement, beat, -5), poseAt(movement, beat, 5)]).toEqual([poseAt(movement, beat, 0), poseAt(movement, beat, 1)]);
  });

  it('振動の数は、パルスの始まりで 0 に戻り、1 秒で 32,768 進む', () => {
    const count = (seconds: number): number => pose(start, seconds).count;
    expect([0, 0.5, 0.875 - 2 ** -15, 0.875, 0.875 + 2 ** -15, 1]).toHaveLength(6);
    expect([count(0), count(0.5), count(0.875 - 2 ** -15), count(0.875), count(0.875 + 2 ** -15)]).toEqual([4096, 20_480, 32_767, 0, 1]);
    // 数え終わった振動だけを数える。パルスの前でも後でも同じ
    expect([count(2 ** -16), count(0.5 + 2 ** -16), count(0.875 - 2 ** -16), count(0.875 + 2 ** -16)]).toEqual([4096, 20_480, 32_767, 0]);
    // 次のビートの初めの数につながる
    expect(count(1)).toBe(count(0));
    for (let i = 0; i < 1000; i += 1) expect(count(i / 1000)).toBeLessThan(32_768);
  });

  it('途中から数え始めたビートでも、境目の直前・ちょうど・直後の段階と振動の数が合う（端数 1,000 通り）', () => {
    const tiny = 1e-9;
    for (let inside = 0; inside < 1000; inside += 1) {
      const state = restartCount(movement, start, 0, inside);
      const beat = beatOf(state);
      const at = (seconds: number): string => (({ phase, count }) => `${phase} ${count}`)(poseAt(movement, beat, seconds));
      const [, drive, settle, redrive, rest] = beat.segments;
      // 振動 count 回めの時刻は、整数の分子と分母を作ってから 1 度だけ割る。どちらも 2^53 より小さいので、いちばん近い値になる
      const time = (count: number): number => ((1000 - inside) * 32_768 + 1000 * count) / 32_768_000;
      expect([inside, drive!.from, settle!.from, rest!.from, beat.seconds]).toEqual([inside, ...[0, 256, 1024, 4096].map(time)]);
      // 終わりは、ミリ秒から求めた値とも同じ。そこまでは合わせ直せて、少しでも過ぎれば断る
      expect([inside, beat.seconds]).toEqual([inside, (1125 - inside) / 1000]);
      expect(quartzOf(restartCount(movement, state, beat.seconds, 0)).steps).toBe(1);
      expect(() => restartCount(movement, state, beat.seconds + tiny, 0)).toThrow(RangeError);
      // どの振動も、その時刻にちょうど数え終わる
      for (const count of [1, 100 + inside, 3000 + inside]) expect([inside, at(time(count))]).toEqual([inside, `${count < 256 ? 'drive' : count < 1024 ? 'settle' : 'rest'} ${count}`]);
      const seen = [drive!.from, settle!.from, rest!.from, beat.seconds].flatMap((edge) => [at(edge - tiny), at(edge), at(edge + tiny)]);
      const expected = ['count 32767', 'drive 0', 'drive 0', 'drive 255', 'settle 256', 'settle 256', 'settle 1023', 'rest 1024', 'rest 1024', 'rest 4095', 'rest 4096', 'rest 4096'];
      expect([inside, seen, redrive!.seconds]).toEqual([inside, expected, 0]);
      // 終わりの姿は、次のビートの初めの姿と同じ
      const [end, begin] = [poseAt(movement, beat, beat.seconds), poseAt(movement, beatOf(beat.next), 0)];
      expect([inside, end.count, end.bodies, end.turned, end.rotor, end.current]).toEqual([inside, begin.count, begin.bodies, begin.turned, begin.rotor, 0]);
    }
  });

  it('ビートの終わりの姿は、次のビートの初めの姿と同じ。ローターは半回転、秒針は 6° 進む', () => {
    let state = start;
    for (let beats = 0; beats < 130; beats += 1) {
      const beat = beatOf(state);
      const [end, begin] = [poseAt(movement, beat, beat.seconds), poseAt(movement, beatOf(beat.next), 0)];
      expect([beats, end.bodies, end.turned, end.rotor]).toEqual([beats, begin.bodies, begin.turned, begin.rotor]);
      expect(poseAt(movement, beat, 0).rotor).toBe(beats % 2 === 0 ? 45 : 225);
      expect(apart(hand(beat.next, 'second'), hand(state, 'second') + 6)).toBeLessThan(1e-9);
      expect([beat.push.aligned, beat.pulse.step, quartzOf(beat.next)]).toEqual([true, 1, { steps: beats + 1, polarity: beats % 2 === 0 ? -1 : 1, from: 0, lost: 0 }]);
      state = beat.next;
    }
    expect([state.beat, state.wound, state.swing, state.elapsed]).toEqual([130, 0, 0, 130]);
  });

  it('電流の向きは、1 ビートごとに入れ替わる。かけた電圧と同じ向きに流れ始める', () => {
    const [first, second] = [start, beatOf(start).next].map((state) => pose(state, 0.877));
    expect([first!.driving, second!.driving]).toEqual([1, -1]);
    expect(first!.current).toBeGreaterThan(1e-4);
    expect(second!.current).toBe(-first!.current);
    expect(Object.is(pose(start, 0.5).current, 0)).toBe(true);
  });

  it('向きの合わないパルスでは空振りし、すべての軸と針は、そのまま。次のビートで回る', () => {
    const state = quartzState({ beat: 7, elapsed: 7 }, { steps: 6, polarity: -1 });
    const beat = beatOf(state);
    expect([beat.push.aligned, beat.pulse.step, quartzOf(beat.next)]).toEqual([false, 0, { steps: 6, polarity: 1, from: 0, lost: 1 }]);
    const [before, after] = [pose(state, 0), pose(state, 1)];
    expect([after.bodies, after.turned, after.rotor]).toEqual([before.bodies, before.turned, before.rotor]);
    // 途中では、逆へ押されて戻る
    const swung = Math.min(...Array.from({ length: 100 }, (_, i) => pose(state, 0.875 + i / 3200).moved));
    expect(swung).toBeCloseTo(-40, 0);
    expect(quartzOf(beatOf(beat.next).next)).toEqual({ steps: 7, polarity: -1, from: 0, lost: 1 });
    // 針は、回った数のぶんだけ。ビート数ではない
    expect(hand(state, 'second')).toBeCloseTo(36, 9);
    expect(clockTime(movement, state)).toBeCloseTo(36_480 + 6 + 0.125, 9);
  });

  it('回っている間の歯車は、ローターの角度のとおりに動く', () => {
    for (const at of [0.876, 0.8795, 0.885, 0.9]) {
      const { moved, bodies, progress } = pose(start, at);
      expect(progress).toBe(moved / 180);
      const rest = pose(start, 0).bodies;
      movement.bodies.forEach(({ rate }, index) => expect(apart(bodies[index]!, rest[index]! + toNumber(rate) * 360 * progress)).toBeLessThan(1e-6));
    }
  });
});

describe('状態と履歴（QTZ-03・STP-02・AD-41）', () => {
  it('状態は、中まで凍結してある。クオーツだけの値は、写してある', () => {
    const given = { steps: 0, polarity: 1 as 1 | -1, from: 0, lost: 0 };
    const session = createSession(movement, { start: { ...initialState(movement), quartz: given } });
    given.steps = 9;
    given.polarity = -1;
    session.step();
    session.restart(0.3, 45_296_789);
    session.step();
    for (let at = session.oldest; at <= session.latest; at += 1) {
      const { state } = session.record(at);
      expect([Object.isFrozen(state), Object.isFrozen(state.quartz)]).toEqual([true, true]);
    }
    expect(quartzOf(session.record(0).state)).toEqual({ steps: 0, polarity: 1, from: 0, lost: 0 });
  });

  it('進んで戻ると、同じ記録に戻る。先の記録は、もう一度進むまで変わらない', () => {
    const session = createSession(movement);
    const states: State[] = [session.current.state];
    for (let i = 0; i < 20; i += 1) {
      expect(session.step()).toBeNull();
      states.push(session.current.state);
    }
    for (let i = 19; i >= 0; i -= 1) {
      expect(session.stepBack()).toBe(true);
      expect(session.current.state).toBe(states[i]);
    }
    expect(session.stepBack()).toBe(false);
    for (let i = 1; i <= 20; i += 1) {
      session.step();
      expect(session.current.state).toBe(states[i]);
    }
  });

  it('巻く・ボタン・故障・針だけを合わせる操作は、クオーツには無い', () => {
    const state = initialState(movement);
    expect(windMainspring(movement, state, 48)).toEqual({ state, teeth: 0 });
    expect(() => setHands(state, 0)).toThrow('回路の数え直し');
    expect(() => pressButton(movement as never, state, 0)).toThrow();
    const session = createSession(movement);
    expect(session.wind(48)).toBe(0);
    expect(session.latest).toBe(0);
    expect(() => createSession(sampleMovement('small-second-1')).restart(0, 0)).toThrow('数え直す回路がありません');
    expect(() => quartzOf(initialState(sampleMovement('small-second-1')))).toThrow('クオーツの状態ではありません');
  });

  it('機構と状態の種類が違えば、両方を受け取るどの関数も断る（AD-37）', () => {
    const mechanical = sampleMovement('small-second-1');
    const [quartz, wound] = [initialState(movement), initialState(mechanical)];
    const knob = { type: 'knob', knob: 'trainOil', level: 1 } as const;
    const place = { stage: 0, part: 0 };
    // どちらの種類でも使う関数
    const both: Readonly<Record<string, (each: Movement, state: State) => unknown>> = {
      clockRun, clockTime, beatFrom, restingPose, inspect,
      clockAfter: (each, state) => clockAfter(each, state, 0),
      windMainspring: (each, state) => windMainspring(each, state, 1),
      changeFault: (each, state) => changeFault(each, state, knob),
      start: (each, state) => createSession(each, { start: state }),
      clean: (each, state) => createSession(each, { clean: { state, place } }),
    };
    for (const [name, call] of Object.entries(both)) {
      for (const make of [() => call(movement, wound), () => call(mechanical, quartz)]) expect(make, name).toThrow('機構と状態の、種類（機械式・クオーツ）が違います');
    }
    // 機械式だけで使う関数。状態の型は 1 つなので、クオーツの状態も渡せてしまう
    const wounds: Readonly<Record<string, () => unknown>> = {
      remainingTurns: () => remainingTurns(mechanical, quartz),
      isUnwound: () => isUnwound(mechanical, quartz),
      springTorque: () => springTorque(mechanical, quartz),
      roomTeeth: () => roomTeeth(mechanical, quartz),
      ratchetTeeth: () => ratchetTeeth(mechanical, quartz),
      clockJumped: () => clockJumped(mechanical, quartz),
      jumpsAt: () => jumpsAt(mechanical, quartz, 0n),
      beatsLeft: () => beatsLeft(mechanical, quartz),
    };
    for (const [name, make] of Object.entries(wounds)) expect(make, name).toThrow('機構と状態の、種類（機械式・クオーツ）が違います');
  });

  it('故障の前の時計も、種類が違えば、履歴を作る前に断る。合っていれば戻せる（AD-34・AD-37）', () => {
    const mechanical = sampleMovement('small-second-1');
    const place = { stage: 0, part: 0 };
    const mesh = breakable(mechanical).at(-1)!.mesh;
    const changes: readonly FaultChange[] = [{ type: 'knob', knob: 'trainOil', level: 1 }, { type: 'remove', part: 'fork' }, { type: 'remove', part: 'click' }, { type: 'tooth', mesh }];
    for (const change of changes) {
      const state = changeFault(mechanical, initialState(mechanical), change);
      expect(() => createSession(mechanical, { start: state, clean: { state: initialState(movement), place } })).toThrow('種類（機械式・クオーツ）が違います');
      const session = createSession(mechanical, { start: state, clean: { state: initialState(mechanical), place } });
      expect([change, session.restore('all'), session.current.state]).toEqual([change, true, initialState(mechanical)]);
    }
  });

  it('外から来た値の検査: 合わない項目の名前を返す', () => {
    const good = quartzState({ beat: 5, elapsed: 5.25, hands: 7000 }, { steps: 5, polarity: -1, from: 300, lost: 0 });
    expect(restoreState(movement, good)).toEqual(good);
    const cases: readonly (readonly [expected: string, state: State])[] = [
      ['beat', { ...good, beat: 5.5 }],
      ['beat', { ...good, beat: -1 }],
      ['wound', { ...good, wound: 1 }],
      ['swing', { ...good, swing: 0.1 }],
      ['hands', { ...good, hands: 7001 }],
      ['hands', { ...good, hands: 86_400_000 }],
      ['hands', { ...good, hands: -1000 }],
      ['elapsed', { ...good, elapsed: -1 }],
      ['elapsed', { ...good, elapsed: 2_000_000_001 }],
      ['elapsed', { ...good, elapsed: Number.NaN }],
      ['quartz', { ...good, quartz: { steps: 5, polarity: -1, from: 875, lost: 0 } }],
      ['quartz', { ...good, quartz: { steps: 5, polarity: -1, from: -126, lost: 0 } }],
      ['quartz', { ...good, quartz: { steps: 5, polarity: -1, from: 0.5, lost: 0 } }],
      ['stopwatch', { ...good, stopwatch: { pushes: 0, from: null, zero: { beat: 0, progress: 0, share: 0, elapsed: 0 } } }],
    ];
    for (const [expected, state] of cases) expect([expected, restoreState(movement, state)]).toEqual([expected, expected]);
    const { quartz: _quartz, ...without } = good;
    expect(restoreState(movement, without)).toBe('quartz');
    // 機械式は、クオーツの値を受け付けない
    const mechanical = sampleMovement('small-second-1');
    expect(typeof restoreState(mechanical, { ...initialState(mechanical), quartz: { steps: 0, polarity: 1, from: 0, lost: 0 } })).toBe('string');
  });
});

describe('電気の使い道と日差（QTZ-04・QTZ-05）', () => {
  it('電池から出たぶんは、行き先の合計と同じ。残差は 100 万分の 1 以下', () => {
    const { battery, copper, drag, load, circuit, left, current, years } = consumptionOf(movement, beatOf(initialState(movement)));
    expect((copper + drag + load + circuit + left) / battery).toBeCloseTo(1, 12);
    expect(Math.abs(left) / battery).toBeLessThan(1e-6);
    expect([battery, copper, drag, load, circuit].map((value) => value * 1e6)).toEqual([3.85, 2.84, 0.53, 0.16, 0.31].map((value) => expect.closeTo(value, 1)));
    // 回路のぶんは、いつも流れる 0.2 µA。平均の電流は、合計を電圧で割る。持ちは、容量を電流で割る
    expect(circuit).toBeCloseTo(1.55 * 2e-7, 15);
    expect(current / (battery / 1.55)).toBeCloseTo(1, 12);
    expect(current * 1e6).toBeCloseTo(2.48, 2);
    expect(years! / ((28e-3 * 3600) / current / (365.25 * DAY))).toBeCloseTo(1, 12);
    expect(years!).toBeCloseTo(1.3, 1);
  });

  it('輪列に使ったぶんは、重さ × 回った角度より少し多い（行き過ぎて戻るぶん）', () => {
    const { load } = pulseOf(movement, USUAL).energy;
    expect(load / (3e-8 * Math.PI)).toBeGreaterThan(1);
    expect(load / (3e-8 * Math.PI)).toBeLessThan(2);
  });

  it('日差は、25°C で 0、0°C と 50°C で −1.84 秒。1 秒の長さは、その逆数', () => {
    expect([25, 0, 50, -10].map((celsius) => driftAt(movement, celsius) + 0)).toEqual([0, -21.25, -21.25, -41.65].map((value) => expect.closeTo(value, 10)));
    expect(driftAt(movement, 0) * 1e-6 * DAY).toBeCloseTo(-1.836, 9);
    expect([secondAt(movement, 25), secondAt(movement, -10)]).toEqual([1, expect.closeTo(1.0000417, 7)]);
    const { dailyRate, temperature, voltage, stopped } = inspect(movement, initialState(movement));
    expect([Object.is(dailyRate, 0), temperature, voltage, stopped]).toEqual([true, 25, 1.55, null]);
  });

  it('100 万ビート進めても、針の角度と経過した秒に、誤差がたまらない', () => {
    const steps = 1_000_000;
    const state = quartzState({ beat: steps, elapsed: steps }, { steps, polarity: 1 });
    const seconds = (36_480 + steps) % (12 * 3600);
    expect(hand(state, 'second')).toBeCloseTo((seconds % 60) * 6, 9);
    expect(hand(state, 'minute')).toBeCloseTo(((seconds % 3600) / 3600) * 360, 9);
    expect(hand(state, 'hour')).toBeCloseTo((seconds / 43_200) * 360, 9);
    let day = initialState(movement);
    for (let i = 0; i < DAY; i += 1) day = beatOf(day).next;
    expect([day.beat, quartzOf(day).steps, day.elapsed]).toEqual([DAY, DAY, DAY]);
    expect([hand(day, 'second'), hand(day, 'minute'), hand(day, 'hour')]).toEqual([hand(initialState(movement), 'second'), hand(initialState(movement), 'minute'), hand(initialState(movement), 'hour')]);
  });
});

describe('実時間に合わせる（QTZ-08・AD-43）', () => {
  const clock = (state: State, seconds: number): number => {
    const time = (36_480 + state.hands / 1000 + quartzRun(movement, state, seconds)) % DAY;
    return time < 0 ? time + DAY : time;
  };

  it('時刻の式: パルスの始まりで 1 秒進んだことにし、回れば、つながる', () => {
    const state = initialState(movement);
    expect([0, 0.5, 0.875 - 1e-12, 0.875, 1].map((at) => clock(state, at))).toEqual([36_480.125, 36_480.625, 36_481, 36_481, 36_481.125].map((value) => expect.closeTo(value, 9)));
    // 空振りでは、1 秒ぶん戻る
    const missed = quartzState({ beat: 1, elapsed: 1 }, { steps: 0, polarity: -1 });
    expect([clock(missed, 0.875 - 1e-12), clock(missed, 0.875)]).toEqual([expect.closeTo(36_481, 9), expect.closeTo(36_480, 9)]);
  });

  it('数え直しの例: 12:34:56.789 なら、次のパルスは 0.211 秒後で、秒針は 56 秒を指している', () => {
    const now = (12 * 3600 + 34 * 60 + 56) * 1000 + 789;
    const state = restartCount(movement, initialState(movement), 0.4, now);
    expect([quartzOf(state), state.elapsed, state.beat]).toEqual([{ steps: 0, polarity: 1, from: 664, lost: 0 }, 0.4, 0]);
    const beat = beatOf(state);
    expect([beat.segments[1]!.from, beat.seconds]).toEqual([expect.closeTo(0.211, 12), expect.closeTo(0.336, 12)]);
    expect([clock(state, 0) * 1000, hand(state, 'second')]).toEqual([expect.closeTo(now, 6), expect.closeTo(56 * 6, 9)]);
    // 次のビートからは、いつもの長さ
    expect([quartzOf(beat.next).from, beatOf(beat.next).seconds, beat.next.elapsed]).toEqual([0, 1, expect.closeTo(0.736, 12)]);
  });

  it('端数が 0・1・999 ミリ秒のとき', () => {
    for (const inside of [0, 1, 124, 125, 126, 999]) {
      const state = restartCount(movement, initialState(movement), 0, 45_296_000 + inside);
      expect([inside, quartzOf(state).from, beatOf(state).segments[1]!.from]).toEqual([inside, inside - 125, expect.closeTo(1 - inside / 1000, 12)]);
      expect(pose(state, 0).count).toBeLessThan(32_768);
    }
    for (const wrong of [-1, 86_400_000, 0.5, Number.NaN]) expect(() => restartCount(movement, initialState(movement), 0, wrong)).toThrow('整数');
  });

  it('ビートの外の位置では合わせず、履歴も変えない', () => {
    const session = createSession(movement);
    session.restart(0.4, 45_296_789); // 長さ 0.336 秒のビートにする
    session.step();
    session.seek(1);
    const before = [session.current, session.latest];
    for (const wrong of [-1, -1e-9, 0.337, 1, 2, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => session.restart(wrong, 0)).toThrow('ビートの中');
    expect([session.current, session.latest]).toEqual(before);
    session.restart(beatOf(session.current.state).seconds, 0); // ちょうど終わりなら、合わせられる
    expect([session.latest, session.current.state.beat]).toEqual([2, 1]);
  });

  it('パルスの後で押したら、回った結果を先に加える。ローターは戻らない', () => {
    const state = initialState(movement);
    for (const at of [0.875, 0.88, 0.95, 0.999]) {
      const next = restartCount(movement, state, at, 45_296_789);
      expect([at, next.beat, quartzOf(next).steps, quartzOf(next).polarity, next.elapsed]).toEqual([at, 1, 1, -1, at]);
    }
  });

  it('でたらめな操作の後に合わせても、時刻が一致し、記録は 1 件だけ増え、次のパルスは、いまの秒の変わり目に始まる', () => {
    const random = randomNumbers(21);
    for (let round = 0; round < 40; round += 1) {
      const session = createSession(movement, { limit: 200 });
      let inside = 0;
      for (let i = 0; i < 60; i += 1) {
        const operation = random();
        const { seconds } = beatOf(session.current.state);
        if (operation < 0.45) {
          session.step();
          inside = 0;
        } else if (operation < 0.6) inside = random() * seconds * 0.9999;
        else if (operation < 0.7) {
          session.seek(session.oldest + Math.floor(random() * (session.latest - session.oldest + 1)));
          inside = 0;
        } else {
          const now = Math.floor(random() * 86_400_000);
          const { state: before, position } = session.current;
          const shown = poseAt(movement, beatOf(before), inside);
          const ran = before.elapsed + inside;
          const place = placeOf(beatOf(before), inside);
          session.restart(inside, now);
          inside = 0;
          const { state, position: at, cause } = session.current;
          const quartz = quartzOf(state);
          const text = JSON.stringify([before, now]);
          expect([text, at, session.latest, cause]).toEqual([text, position + 1, position + 1, { type: 'hands', clock: now / 1000, place }]);
          expect([Object.isFrozen(cause), cause.type === 'hands' && Object.isFrozen(cause.place)]).toEqual([true, true]);
          expect([text, apart(clock(state, 0) * 1000, now, 86_400_000) < 1e-5]).toEqual([text, true]);
          expect(state.elapsed).toBeCloseTo(ran, 9);
          expect([state.hands % 1000, Number.isInteger(quartz.from) && quartz.from >= -125 && quartz.from < 875]).toEqual([0, true]);
          expect((now + Math.round(beatOf(state).segments[1]!.from * 1000)) % 1000).toBe(0);
          // 秒針は、いまの秒の目盛りの上に止まっている
          expect(apart(hand(state, 'second'), Math.floor(now / 1000) * 6)).toBeLessThan(1e-9);
          // ローターは、パルスの後なら、もう回った後の姿
          expect(quartz.steps - quartzOf(before).steps).toBe(shown.phase === 'count' ? 0 : 1);
          expect(typeof restoreState(movement, state)).toBe('object');
        }
        expect(session.current.state.elapsed).toBeGreaterThanOrEqual(0);
      }
    }
  });
});
