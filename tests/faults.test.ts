import { describe, expect, it } from 'vitest';
import {
  type MechanicalBeat, beatFrom, breakable, changeFault, clockJumped, clockTime, createSession, energyOf, type FaultChange, type Faults, initialState, inspect, isUnwound, jumpsAt, type Knob, KNOBS,
  type MechanicalMovement, NO_FAULTS, placeOf, poseAt, remainingTurns, restingPose, restoreState, roomTeeth, setHands, type State, type StopReason, toNumber, windMainspring,
} from '../src/engine';
import { worksOf } from '../src/engine/works';
import { isSampleId, type MechanicalId, sampleMovement } from '../src/samples';
import { decodeShare, encodeShare } from '../src/share';
import { CLOCK_IDS, randomNumbers } from './helpers';

const small = sampleMovement('small-second-1');
const degrees = (value: number): number => (value * 180) / Math.PI;
const knob = (name: Knob, level: number): FaultChange => ({ type: 'knob', knob: name, level });
const broken = (movement: MechanicalMovement, state: State, ...changes: readonly FaultChange[]): State => changes.reduce((now, change) => changeFault(movement, now, change), state);
const mustBeat = (movement: MechanicalMovement, state: State): MechanicalBeat => {
  const beat = beatFrom(movement, state);
  if (typeof beat === 'string') throw new Error(beat);
  return beat;
};
/** 止まるか、count ビート動くまで進める。 */
function run(movement: MechanicalMovement, start: State, count: number): { readonly state: State; readonly stopped: StopReason | null } {
  let state = start;
  for (let i = 0; i < count; i += 1) {
    const beat = beatFrom(movement, state);
    if (typeof beat === 'string') return { state, stopped: beat };
    state = beat.next;
  }
  return { state, stopped: null };
}
/** 動き始めから beat ビート動いたことにした状態（輪列とゼンマイだけを調べるときに使う）。 */
const placed = (movement: MechanicalMovement, beat: number): State => {
  const state = initialState(movement);
  return { ...state, beat, swing: beat % 2 === 0 ? state.swing : -state.swing, elapsed: (beat * 3600) / movement.beatsPerHour };
};
const minuteBody = (movement: MechanicalMovement): number => movement.bodies.findIndex(({ parts }) => parts.some((part) => part.type === 'hand' && part.kind === 'minute'));

describe('強さを変えられる故障（LAB-02・LAB-04）', () => {
  // docs/architecture.md 付録 C.15 の表。振り角（度）、日差（秒/日）、片振り（ミリ秒）。止まるものは、そのビート数
  const settled: Readonly<Record<string, Readonly<Record<string, readonly [number, number, number] | number>>>> = {
    'small-second-1': {
      '': [283.77, -4.54, 0], trainOil5: [181.62, -7.03, 0], trainOil10: [102.17, -12.59, 0], palletOil5: [202.02, -13.72, 0], palletOil10: 142, balanceOil5: [151.72, -30.47, 0], balanceOil10: [115.92, -69.42, 0],
      magnet5: [283.06, 426.38, 0], magnet10: [282.37, 855.17, 0], beatError5: [283.77, -4.54, 1.408], beatError10: [283.77, -4.55, 2.816],
    },
    'low-beat-1': {
      '': [290.12, -4.39, 0], trainOil5: [185.68, -6.79, 0], trainOil10: [104.45, -12.15, 0], palletOil5: [207.13, -13.1, 0], palletOil10: 146, balanceOil5: [155.11, -29.49, 0], balanceOil10: [118.52, -67.19, 0],
      magnet5: [289.4, 426.53, 0], magnet10: [288.68, 855.31, 0], beatError5: [290.12, -4.39, 2.203], beatError10: [290.12, -4.4, 4.406],
    },
    'eight-day-1': {
      '': [283.85, -4.54, 0], trainOil5: [162.49, -7.85, 0], trainOil10: [79.16, -16.5, 0], palletOil5: [202.08, -13.72, 0], palletOil10: 142, balanceOil5: [151.77, -30.46, 0], balanceOil10: [115.96, -69.4, 0],
      magnet5: [283.15, 426.38, 0], magnet10: [282.45, 855.17, 0], beatError5: [283.85, -4.54, 1.407], beatError10: [283.85, -4.55, 2.815],
    },
  };
  it.each(CLOCK_IDS)('%s: 4 分後の振り角・日差・片振りが、付録 C.15 と合う', (id) => {
    const movement = sampleMovement(id);
    const nominal = 3600 / movement.beatsPerHour;
    for (const [name, expected] of Object.entries(settled[id === 'sweep-second-1' ? 'small-second-1' : id]!)) {
      const [, which, level] = /^([a-zA-Z]*)(\d*)$/.exec(name)!;
      let state = which === '' ? initialState(movement) : changeFault(movement, initialState(movement), knob(which as Knob, Number(level)));
      if (typeof expected === 'number') {
        expect([name, run(movement, state, 10_000)]).toMatchObject([name, { stopped: 'unlock-blocked', state: { beat: expected } }]);
        continue;
      }
      const ticks: number[] = [];
      while (state.elapsed < 240) {
        const beat = mustBeat(movement, state);
        ticks.push(state.elapsed + beat.segments[1]!.from);
        state = beat.next;
      }
      const [a, b, c] = ticks.slice(-3) as [number, number, number];
      const found = [degrees(Math.abs(state.swing)), ((2 * nominal) / (c - a) - 1) * 86_400, Math.abs(b - a - (c - b)) * 500];
      expect([name, ...found]).toEqual([name, ...expected.map((value, index) => expect.closeTo(value, index === 2 ? 3 : 2))]);
    }
  });

  it('目盛りを 0・5・10 のどう組み合わせても、値が壊れず、どのビートも収支が合い、区間の境目で飛ばない（ESC-02）', () => {
    const stops = new Set<string>();
    for (const id of CLOCK_IDS) {
      const movement = sampleMovement(id);
      const warm = run(movement, initialState(movement), 3).state; // 動いている途中で変える。向きは、逆から始める
      for (let code = 0; code < 3 ** KNOBS.length; code += 1) {
        const changes = KNOBS.map((name, index) => knob(name, (Math.floor(code / 3 ** index) % 3) * 5));
        let state = broken(movement, warm, ...changes);
        for (let i = 0; i < 70; i += 1) {
          const beat = beatFrom(movement, state);
          if (typeof beat === 'string') {
            stops.add(beat);
            break;
          }
          const energy = energyOf(movement, beat);
          const label = [id, code, i];
          if (!(Math.abs(energy.residual) <= 1e-6 * energy.impulse)) expect([...label, energy.residual / energy.impulse]).toEqual([...label, 0]);
          if (i % 23 === 0) {
            for (const { from } of beat.segments.slice(1)) {
              const [before, after] = [poseAt(movement, beat, from * (1 - 1e-12)), poseAt(movement, beat, from)];
              const gap = Math.max(Math.abs(before.progress - after.progress), Math.abs(before.fork - after.fork));
              if (!(gap < 1e-8)) expect([...label, gap]).toEqual([...label, 0]);
            }
          }
          state = beat.next;
        }
      }
    }
    expect([...stops].sort()).toEqual(['impulse-incomplete', 'out-of-model', 'unlock-blocked']);
  });

  it('故障の強さを上げて、1 つずつ 0 に戻すと、その後の計算は、故障の無い時計とビットまで同じ', () => {
    let state = run(small, initialState(small), 5).state;
    for (const name of KNOBS) state = run(small, changeFault(small, state, knob(name, 3)), 2).state;
    for (const name of KNOBS) state = run(small, changeFault(small, state, knob(name, 0)), 2).state;
    expect('faults' in state).toBe(false);
    const { beat, wound, hands, swing, elapsed } = state;
    const plain: State = { beat, wound, hands, swing, elapsed };
    expect(state).toStrictEqual(plain);
    const [after, expected] = [mustBeat(small, state), mustBeat(small, plain)];
    expect(Object.is(after.next.swing, expected.next.swing) && Object.is(after.seconds, expected.seconds)).toBe(true);
  });

  it('磁気だけなら摩擦は変わらず、ツメだけならテンプは変わらない', () => {
    const start = initialState(small);
    const plain = energyOf(small, mustBeat(small, start));
    const magnet = energyOf(small, mustBeat(small, changeFault(small, start, knob('magnet', 10))));
    // 摩擦の仕事は、c·θ0²·ω に比例する。ω は √1.02 倍。c まで変わっていれば、さらに 1% 増える
    expect(magnet.friction / plain.friction).toBeCloseTo(Math.sqrt(1.02), 3);
    const pallet = energyOf(small, mustBeat(small, changeFault(small, start, knob('palletOil', 5))));
    expect(pallet.unlock / plain.unlock).toBeCloseTo(1 / 0.65, 10);
    expect(pallet.impulse / plain.impulse).toBeCloseTo(0.65, 10);
  });

  it('触らない値は、計算し直さずに写す（5.17）', () => {
    const base = small.escapement;
    const valuesWith = (name: Knob) => worksOf(small, changeFault(small, initialState(small), knob(name, 7)).faults).escapement;
    const { stiffness: _k, omega0: _w, omegaD: _d, ...magnet } = valuesWith('magnet');
    expect(base).toMatchObject(magnet);
    const { damping: _c, gamma: _g, omegaD: _e, ...oiled } = valuesWith('balanceOil');
    expect(base).toMatchObject(oiled);
    expect([valuesWith('trainOil'), valuesWith('beatError')]).toEqual([base, base]);
    expect(worksOf(small, undefined).escapement).toBe(base);
  });

  it('振り当たりは、ずれたアンクルの中心から測る（ESC-04）', () => {
    const swing = (331 * Math.PI) / 180;
    const [toMinus, toPlus]: State[] = [{ ...placed(small, 2), swing }, { ...placed(small, 3), swing: -swing }];
    expect([toMinus, toPlus].map((state) => typeof beatFrom(small, state!))).toEqual(['object', 'object']);
    expect(beatFrom(small, changeFault(small, toMinus!, knob('beatError', 10)))).toBe('out-of-model');
    expect(typeof beatFrom(small, changeFault(small, toPlus!, knob('beatError', 10)))).toBe('object');
  });

  it('輪列の油切れは、噛み合いを 1 つ通るごとに効く', () => {
    const start = initialState(small);
    const [plain, oiled] = [inspect(small, start), inspect(small, changeFault(small, start, knob('trainOil', 5)))];
    expect(small.path.map((index) => oiled.bodies[index]!.torque! / plain.bodies[index]!.torque!)).toEqual(small.path.map((_, step) => expect.closeTo(0.8 ** step, 12)));
    expect(oiled.springTorque).toBe(plain.springTorque);
  });

  it('振り角が小さいときに片振りを変えると、溝の中にいる側だけ、理由を示して止まる。アンクルは振り石に合う', () => {
    const near: State = { ...placed(small, 2), swing: (30 * Math.PI) / 180 };
    const inside = changeFault(small, near, knob('beatError', 10));
    expect(beatFrom(small, inside)).toBe('unlock-not-reached');
    expect(restingPose(small, inside).fork).toBeCloseTo((-20 * small.escapement.fork.travel) / small.escapement.fork.liftAngle, 9);
    const outside = changeFault(small, { ...near, beat: 3, swing: -near.swing }, knob('beatError', 10));
    expect(restingPose(small, outside).fork).toBeCloseTo(small.escapement.fork.travel / 2, 9);
    expect(poseAt(small, mustBeat(small, outside), 0).fork).toBeCloseTo(small.escapement.fork.travel / 2, 9);
  });

  it('片振りが無ければ、日差は、いままでどおり、次の 1 ビートだけから求める（ESC-03）', () => {
    for (const changes of [[], [knob('balanceOil', 4)]]) {
      const state = broken(small, initialState(small), ...changes);
      const next = mustBeat(small, state);
      expect(mustBeat(small, next.next).seconds).not.toBe(next.seconds);
      expect(inspect(small, state).dailyRate).toBe((3600 / small.beatsPerHour / next.seconds - 1) * 86_400);
    }
  });

  it('片振りがあっても、日差は、どのビートでも、音から求めたものと同じ。2 ビート続かなければ、出さない', () => {
    for (const [changes, rate] of [[[knob('beatError', 5)], -4.54], [[knob('beatError', 10)], -4.55], [[knob('beatError', 10), knob('balanceOil', 5)], -30.74]] as const) {
      let { state } = run(small, broken(small, initialState(small), ...changes), 1920);
      for (let i = 0; i < 4; i += 1) {
        expect([changes, i, inspect(small, state).dailyRate]).toEqual([changes, i, expect.closeTo(rate, 2)]);
        state = mustBeat(small, state).next;
      }
    }
    // 次の次で止まるところを、片振りとツメの油切れで作る
    const { state } = run(small, broken(small, initialState(small), knob('beatError', 1), knob('palletOil', 10)), 10_000);
    const last = run(small, broken(small, initialState(small), knob('beatError', 1), knob('palletOil', 10)), state.beat - 1).state;
    expect([typeof beatFrom(small, last), inspect(small, last).dailyRate, inspect(small, last).stopped]).toEqual(['object', null, null]);
  });

  it('範囲の外の強さと、ストップウォッチは断る（LAB-12）', () => {
    for (const level of [-1, 11, 0.5, Number.NaN]) expect(() => changeFault(small, initialState(small), knob('magnet', level))).toThrow(RangeError);
    expect(() => changeFault(small, initialState(small), { type: 'tooth', mesh: 9 })).toThrow(RangeError);
    const stopwatch = sampleMovement('stopwatch-1');
    expect(() => changeFault(stopwatch, initialState(stopwatch), knob('magnet', 1))).toThrow();
  });
});

describe('歯の欠けた歯車（LAB-06・LAB-08）', () => {
  /** 力の道の mesh 番目が欠けたときに、一緒に飛ぶ軸。道から外れた日の裏は、分針の軸に付く。 */
  const jumping = (movement: MechanicalMovement, mesh: number): readonly boolean[] =>
    movement.bodies.map(({ index }) => (movement.path.includes(index) ? movement.path.indexOf(index) : movement.path.indexOf(minuteBody(movement))) <= mesh);
  const size = (value: bigint): bigint => (value < 0n ? -value : value);

  it('歯を欠ける歯車は、香箱からガンギ車の手前まで', () => {
    const names = (id: MechanicalId) => breakable(sampleMovement(id)).map(({ body, teeth }) => `${sampleMovement(id).bodies[body]!.name} ${teeth}`);
    expect(names('small-second-1')).toEqual(['香箱 72', '二番車 80', '三番車 75', '四番車 84']);
    expect(names('eight-day-1').map((name) => name.split(' ')[0])).toEqual(['香箱', '中間車', '二番車', '三番車', '四番車']);
  });

  it.each(CLOCK_IDS)('%s: 1 枚ずつ数えたものと、角度・残量・時刻・止まるビートが同じ', (id) => {
    const movement = sampleMovement(id);
    const { teethPerBeat, fullTeeth, ratchet } = movement.winding;
    const full = (BigInt(fullTeeth) * teethPerBeat.den) / teethPerBeat.num;
    for (const { mesh, body, teeth } of breakable(movement)) {
      const { rate } = movement.bodies[body]!;
      // その噛み合いを通る歯の数は、x ビートで x·up ÷ down
      const [up, down] = [size(rate.num) * BigInt(teeth), rate.den];
      const moves = jumping(movement, mesh);
      for (const from of [0, 12_346, 2 * Math.floor(Number(full) * 0.45)]) {
        const state = changeFault(movement, placed(movement, from), { type: 'tooth', mesh });
        expect(state.faults!.tooth).toEqual({ mesh, at: Number((BigInt(from) * up) / down) + 2 });
        /** x ビートのところまでに飛んだ回数を、1 回ずつ数える */
        const count = (x: bigint): bigint => {
          let jumps = 0n;
          for (let next = BigInt(state.faults!.tooth!.at); next * down <= x * up; next += BigInt(teeth - 1)) jumps += 1n;
          return jumps;
        };
        const enough = (x: bigint): boolean => x * up + count(x) * down <= full * up;
        let last = BigInt(from);
        for (let step = full; step > 0n; step /= 2n) while (enough(last + step)) last += step;
        for (const x of [BigInt(from), BigInt(from) + 1n, BigInt(from) + (3n * down) / up + 5n, (BigInt(from) + last) / 2n, last]) {
          const at: State = { ...state, beat: Number(x) };
          const jumps = count(x);
          const reading = inspect(movement, at);
          for (const each of movement.bodies) {
            // 飛ぶ軸は、jumps·down/up ビートぶん、余分に回る
            const turns = (Number((each.rate.num * (x * up + (moves[each.index] ? jumps * down : 0n))) % (each.rate.den * up)) / Number(each.rate.den * up)) * 360;
            const gap = (((reading.bodies[each.index]!.angle - turns) % 360) + 540) % 360;
            if (Math.abs(gap - 180) > 1e-6) expect([mesh, x, each.name, gap]).toEqual([mesh, x, each.name, 180]);
          }
          expect(toNumber(remainingTurns(movement, at)) * ratchet.teeth).toBeCloseTo(Number(full * up - x * up - jumps * down) / Number(up) / (Number(full) / fullTeeth), 6);
          const jumped = moves[minuteBody(movement)] ? (Number(jumps * down) / Number(up)) * (3600 / movement.beatsPerHour) : 0;
          const plain = clockTime(movement, placed(movement, Number(x)));
          expect((clockTime(movement, at) - plain + 86_400) % 86_400).toBeCloseTo(jumped % 86_400, 5);
          expect(isUnwound(movement, at)).toBe(x === last);
        }
      }
    }
  });

  it('香箱の 7 回目の飛びの前で、残量を超えずに止まる（MOV-08）', () => {
    const state = changeFault(small, placed(small, 168_000), { type: 'tooth', mesh: 0 });
    expect(state.faults!.tooth!.at).toBe(72);
    const { state: end, stopped } = run(small, { ...state, beat: 1_195_100 }, 200);
    expect([stopped, end.beat]).toEqual(['mainspring-empty', 1_195_199]);
    expect(toNumber(remainingTurns(small, end))).toBeGreaterThan(0);
    // 1 巻きすると、また動く
    expect(mustBeat(small, windMainspring(small, end, 56).state).next.beat).toBe(1_195_200);
  });

  it('四番車が欠けると、11 ビートと 3/7 の、衝撃の途中で、秒針が 1 歯ぶんだけ飛ぶ。ほかでは飛ばない', () => {
    const seconds = small.bodies.findIndex(({ parts }) => parts.some((part) => part.type === 'hand' && part.kind === 'second'));
    let state = changeFault(small, initialState(small), { type: 'tooth', mesh: 3 });
    let plain = initialState(small);
    const found: { beat: number; progress: number; phase: string; angle: number }[] = [];
    let jumped = 0;
    for (let i = 0; i < 520; i += 1) {
      const [beat, sound] = [mustBeat(small, state), mustBeat(small, plain)];
      for (let part = 0; part <= 600; part += i === 11 ? 1 : 150) {
        const at = (beat.seconds * part) / 600;
        const pose = poseAt(small, beat, at);
        const extra = (((pose.bodies[seconds]! - poseAt(small, { ...beat, start: sound.start }, at).bodies[seconds]!) % 360) + 360) % 360;
        if (Math.abs(extra - jumped) > 1e-6) {
          found.push({ beat: i, progress: pose.progress, phase: pose.phase, angle: extra - jumped });
          jumped = extra;
        }
        expect(pose.bodies[small.escapeBody]).toBe(poseAt(small, { ...beat, start: sound.start }, at).bodies[small.escapeBody]);
      }
      state = beat.next;
      plain = sound.next;
    }
    // 1 回目は 2 歯、次は 85 歯を送ったところ
    expect(found.map(({ beat, angle }) => [beat, Math.round(angle * 1e6) / 1e6])).toEqual([[11, 4.285714], [485, 4.285714]]);
    expect(found[0]!.phase).toBe('impulse');
    expect(found[0]!.progress).toBeGreaterThanOrEqual(3 / 7);
    expect(found[0]!.progress).toBeLessThan(0.45);
  });

  it('どの歯車でも、飛ぶのは歯の数がちょうど届いたところで、1 度に 1 歯ぶん。区間やビートの境目で、もう一度飛ばない', () => {
    const phases = new Set<string>();
    for (const id of CLOCK_IDS) {
      const movement = sampleMovement(id);
      for (const { mesh, body, teeth } of breakable(movement)) {
        const { rate } = movement.bodies[body]!;
        const [up, down] = [size(rate.num) * BigInt(teeth), rate.den];
        const first = changeFault(movement, initialState(movement), { type: 'tooth', mesh });
        const moves = jumping(movement, mesh);
        for (let turn = 0n; turn < 12n; turn += 1n) {
          const passed = BigInt(first.faults!.tooth!.at) + turn * BigInt(teeth - 1);
          const [beatNow, rest] = [(passed * down) / up, (passed * down) % up]; // 飛ぶところの x
          const start: State = { ...first, beat: Number(beatNow), swing: beatNow % 2n === 0n ? first.swing : -first.swing, elapsed: 0 };
          if (isUnwound(movement, start)) break;
          const beat = mustBeat(movement, start);
          const jumpsIn = (at: number): bigint => jumpsAt(movement, start, poseAt(movement, beat, at).turned);
          const before = restingPose(movement, start);
          // 飛ぶところがビートの境目なら、初めからもう飛んでいる
          expect(jumpsAt(movement, start, before.turned)).toBe(rest === 0n ? turn + 1n : turn);
          const share = Number(rest) / Number(up);
          const places = [...beat.segments.flatMap(({ from, seconds }) => [from, from + seconds * 1e-9, from + seconds * 0.5, from + seconds * (1 - 1e-9)]), beat.seconds].sort((a, b) => a - b);
          for (let i = 0; i <= 400; i += 1) places.push((beat.seconds * i) / 400);
          let last = before;
          for (const at of places.sort((a, b) => a - b)) {
            const pose = poseAt(movement, beat, at);
            if (Math.abs(pose.progress - share) > 1e-12) expect([id, mesh, turn, at, jumpsIn(at)]).toEqual([id, mesh, turn, at, pose.progress > share || rest === 0n ? turn + 1n : turn]);
            if (jumpsAt(movement, start, last.turned) !== jumpsIn(at)) phases.add(pose.phase);
            for (const each of movement.bodies) {
              const jumped = moves[each.index] ? Number(jumpsIn(at) - jumpsAt(movement, start, last.turned)) * (Number(down) / Number(up)) : 0;
              const turned = (((pose.bodies[each.index]! - last.bodies[each.index]! - toNumber(each.rate) * (jumped + pose.progress - last.progress) * 360) % 360) + 540) % 360;
              if (Math.abs(turned - 180) > 1e-6) expect([id, mesh, turn, at, each.name, turned]).toEqual([id, mesh, turn, at, each.name, 180]);
            }
            last = pose;
          }
          expect(restingPose(movement, beat.next).bodies).toEqual(last.bodies.map((angle) => expect.closeTo(angle, 8)));
        }
      }
    }
    expect(phases).toContain('impulse');
    expect(phases).toContain('drop');
  });

  it('飛ぶことは音を変えず、余分にほどけたぶんだけ、力が弱まる', () => {
    const [state, plain] = [changeFault(small, initialState(small), { type: 'tooth', mesh: 1 }), initialState(small)];
    const [a, b] = [run(small, state, 719).state, run(small, plain, 719).state];
    expect(a).toEqual({ ...b, faults: a.faults }); // 1 回目は 2 歯ぶん（720 ビート）の後。それまでは同じ
    const [later, usual] = [run(small, a, 100).state, run(small, b, 100).state];
    expect(Math.abs(later.swing)).toBeLessThan(Math.abs(usual.swing));
    expect(later.elapsed).toBeCloseTo(usual.elapsed, 6);
  });

  it('欠けるのは 1 度に 1 枚だけ', () => {
    const state = changeFault(small, initialState(small), { type: 'tooth', mesh: 1 });
    expect(changeFault(small, state, { type: 'tooth', mesh: 2 })).toBe(state);
  });
});

describe('アンクルとコハゼを外す（LAB-05）', () => {
  const fork: FaultChange = { type: 'remove', part: 'fork' };
  const click: FaultChange = { type: 'remove', part: 'click' };

  it.each([['small-second-1', 474], ['sweep-second-1', 474], ['low-beat-1', 412], ['eight-day-1', 2168]] as const)('%s: アンクルを外すと、%i 件でほどけ切って止まる。残量を超えない', (id, count) => {
    const movement = sampleMovement(id);
    for (const changes of [[fork], ...breakable(movement).map(({ mesh }): FaultChange[] => [fork, { type: 'tooth', mesh }])]) {
      const { state, stopped } = run(movement, broken(movement, initialState(movement), ...changes), 100_000);
      expect(stopped).toBe('run-down');
      if (changes.length === 1) expect(state.beat).toBe(count);
      expect(state.train).toMatchObject({ progress: 0, speed: 0 });
      const left = toNumber(remainingTurns(movement, state));
      expect(left).toBeGreaterThanOrEqual(0);
      expect(isUnwound(movement, state)).toBe(true);
      // 残りは、次の 1 ビートに要る量に足りない。次に歯が飛ぶなら、そのぶんも要る
      const beyond: State = { ...state, train: { ...state.train!, beat: state.train!.beat + 1 } };
      const needed = left - toNumber(remainingTurns(movement, beyond));
      expect(left).toBeLessThan(needed);
      const jumps = (at: State): bigint => jumpsAt(movement, at, BigInt(at.train!.beat) * 2n ** 53n);
      if (jumps(beyond) === jumps(state)) expect(needed).toBeCloseTo(toNumber(movement.unwindPerBeat), 12);
      expect(Math.abs(degrees(state.swing))).toBeLessThan(movement.escapement.fork.liftAngle / 2);
      expect(restingPose(movement, state).bodies).toEqual(inspect(movement, state).bodies.map(({ angle }) => expect.closeTo(angle, 9)));
    }
  });

  it('輪列の速さと位置、テンプの振れが、細かい刻みの数値積分と合う', () => {
    const { escapement, winding, spring, bodies, escapeBody } = small;
    const { inertia, teeth } = escapement.wheel;
    let state = broken(small, initialState(small), fork, knob('balanceOil', 4));
    const total = Number((BigInt(winding.fullTeeth) * winding.teethPerBeat.den) / winding.teethPerBeat.num);
    for (let i = 0; i < 12; i += 1) {
      const beat = mustBeat(small, state);
      const steps = 4000;
      const h = beat.seconds / steps;
      const place = state.train!.beat + state.train!.progress;
      const torque = (spring.torqueEmpty + (spring.torqueFull - spring.torqueEmpty) * (1 - place / total)) * bodies[escapeBody]!.torqueRatio!;
      let [speed, turned] = [state.train!.speed, 0];
      const pull = (w: number): number => (torque - (inertia / 0.06) * w) / inertia;
      let [angle, velocity] = [state.swing, 0];
      const swung = (a: number, v: number): number => (-escapement.stiffness * a - 3 * escapement.damping * v) / escapement.balance.inertia;
      for (let step = 0; step < steps; step += 1) {
        const middle = speed + (h / 2) * pull(speed);
        turned += h * middle;
        speed += h * pull(middle);
        const [a, v] = [angle + (h / 2) * velocity, velocity + (h / 2) * swung(angle, velocity)];
        angle += h * v;
        velocity += h * swung(a, v);
        if (step === steps / 2 - 1) {
          const pose = poseAt(small, beat, beat.seconds / 2);
          expect(Number(pose.turned) / 2 ** 53 - place).toBeCloseTo((turned * teeth) / Math.PI, 3);
          expect(pose.balance).toBeCloseTo(degrees(angle), 2);
        }
      }
      expect(beat.next.train!.speed).toBeCloseTo(speed, 3);
      expect(beat.next.train!.beat + beat.next.train!.progress - place).toBeCloseTo((turned * teeth) / Math.PI, 3);
      expect(beat.next.swing).toBeCloseTo(angle, 5);
      state = beat.next;
    }
  });

  it('衝撃の無い 1 件では、摩擦だけがテンプのエネルギーを減らす。区間は、最後の静止だけに長さがある', () => {
    for (const id of CLOCK_IDS) {
      const movement = sampleMovement(id);
      let state = broken(movement, initialState(movement), fork, knob('magnet', 10));
      for (let i = 0; i < 300; i += 1) {
        const beat = mustBeat(movement, state);
        const { impulse, unlock, kick, friction, change, residual } = energyOf(movement, beat);
        expect([impulse, unlock, kick]).toEqual([0, expect.closeTo(0, 30), 0]);
        expect(friction).toBeGreaterThan(0);
        expect(Math.abs(residual)).toBeLessThanOrEqual(1e-12 * (friction - change + 0.5 * movement.escapement.stiffness * 1.02 * state.swing ** 2));
        expect(beat.segments.map(({ seconds }) => seconds > 0)).toEqual([false, false, false, false, true]);
        expect(beat.spin).not.toBeNull();
        state = beat.next;
      }
    }
  });

  it('振り角を下げ止めた後も、止まるまでのすべての 1 件で、収支と、折り返しの角度が合う', () => {
    for (const id of CLOCK_IDS) {
      const movement = sampleMovement(id);
      let state = broken(movement, initialState(movement), fork, knob('balanceOil', 10), knob('trainOil', 3), knob('beatError', 10));
      let least = Infinity;
      for (let beat = beatFrom(movement, state); typeof beat !== 'string'; beat = beatFrom(movement, state)) {
        const energy = 0.5 * worksOf(movement, state.faults).escapement.stiffness * state.swing ** 2;
        const { residual, friction, change } = energyOf(movement, beat);
        if (Math.abs(residual) > 1e-12 * energy) expect([id, state.beat, residual / energy]).toEqual([id, state.beat, 0]);
        // 下げ止めた後は、摩擦も数えない
        if (Math.abs(beat.next.swing) === Math.abs(state.swing)) expect([friction, change]).toEqual([0, 0]);
        else expect(friction).toBeGreaterThan(0);
        const end = poseAt(movement, beat, beat.seconds);
        if (Math.abs(end.balance - degrees(beat.next.swing)) > 1e-12 * Math.abs(end.balance)) expect([id, state.beat, end.balance]).toEqual([id, state.beat, degrees(beat.next.swing)]);
        state = beat.next;
        least = Math.min(least, Math.abs(state.swing));
      }
      expect(least).toBeGreaterThanOrEqual(1e-9);
      if (id === 'eight-day-1') expect(least).toBeLessThan(1.1e-9);
    }
  });

  it('回り始めのごく短い間も、進みは 0 以上 1 未満', () => {
    const beat = mustBeat(small, changeFault(small, initialState(small), fork));
    // 丸めで負になるのは、10⁻¹⁷ 秒より短い間の、ところどころ
    for (let seconds = 1e-20; seconds < beat.seconds; seconds *= seconds < 1e-16 ? 1.001 : 1.05) {
      const { progress, turned } = poseAt(small, beat, seconds);
      expect(progress).toBeGreaterThanOrEqual(0);
      expect(progress).toBeLessThan(1);
      expect(turned).toBeGreaterThanOrEqual(0n);
    }
  });

  it('コハゼを外すと、力も残りの巻き数も 0 になり、輪列は止まる。テンプは 26° を下回るまで振れる', () => {
    const running = run(small, initialState(small), 1).state;
    const state = changeFault(small, running, click);
    expect(state.wound).toBe(running.wound);
    const reading = inspect(small, state);
    expect([reading.springTorque, toNumber(reading.remaining), roomTeeth(small, state)]).toEqual([0, 0, 0]);
    expect(reading.bodies.map(({ turnsPerSecond }) => Math.abs(turnsPerSecond))).toEqual(small.bodies.map(() => 0));
    const later = changeFault(small, placed(small, 40_000), click); // 11 歯ぶん使った後
    expect([roomTeeth(small, placed(small, 40_000)), roomTeeth(small, later)]).toEqual([11, 0]);
    expect(windMainspring(small, later, 5)).toEqual({ state: later, teeth: 0 });
    expect([reading.dailyRate, inspect(small, running).dailyRate]).toEqual([null, expect.any(Number)]); // 衝撃が無ければ、時計は進まない
    const { state: end, stopped } = run(small, state, 10_000);
    expect(stopped).toBe('run-down');
    expect(end.beat).toBe(382);
    expect(end.train).toEqual({ beat: 1, progress: 0, speed: 0 });
    expect(clockTime(small, end)).toBe(clockTime(small, running));
  });

  it('外す順番によらず、コハゼが無ければ力は戻らない。回っている輪列は、その場で止まる', () => {
    const start = initialState(small);
    const spinning = run(small, changeFault(small, start, fork), 20).state;
    expect(spinning.train!.speed).toBeGreaterThan(4000);
    const both = changeFault(small, spinning, click);
    expect(both.train).toEqual({ ...spinning.train, speed: 0 });
    const other = broken(small, start, click, fork);
    for (const state of [both, other]) {
      const { state: end, stopped } = run(small, state, 10_000);
      expect([stopped, end.train]).toEqual(['run-down', state.train]);
      expect(inspect(small, end).springTorque).toBe(0);
    }
  });

  it('止まった後に外しても、止まった折り返しから動く。アンクルが無いまま巻けば、また回る', () => {
    const empty: State = placed(small, 1_209_600);
    expect(beatFrom(small, empty)).toBe('mainspring-empty');
    const swinging = changeFault(small, empty, fork);
    expect(mustBeat(small, swinging).next.train).toEqual({ beat: 1_209_600, progress: 0, speed: 0 });
    const { state: still, stopped } = run(small, swinging, 10_000);
    expect(stopped).toBe('run-down');
    const wound = windMainspring(small, still, 56);
    expect(wound.teeth).toBe(56);
    expect(mustBeat(small, wound.state).next.train!.beat).toBeGreaterThan(1_209_600);
    const again = run(small, wound.state, 10_000);
    expect([again.stopped, again.state.train!.beat]).toEqual(['run-down', 1_209_600 + 56 * 3600]);

    const blocked = run(small, changeFault(small, initialState(small), knob('palletOil', 10)), 10_000);
    expect(blocked.stopped).toBe('unlock-blocked');
    expect(run(small, changeFault(small, blocked.state, fork), 100).state.train!.beat).toBeGreaterThan(blocked.state.beat + 100);
  });

  it('長く回し続けても、振り角は 0 にならず、向きが決まる', () => {
    let state = broken(small, initialState(small), fork, knob('balanceOil', 10));
    for (let i = 0; i < 5; i += 1) state = windMainspring(small, run(small, state, 400).state, 10_000).state;
    expect(Math.abs(state.swing)).toBeGreaterThanOrEqual(1e-9);
    expect(Math.abs(state.swing)).toBeLessThan(1.1e-9);
    expect(Math.sign(mustBeat(small, state).next.swing)).toBe(-Math.sign(state.swing));
  });
});

describe('故障の操作と履歴（LAB-03・LAB-09）', () => {
  const steps = (session: ReturnType<typeof createSession>, count: number) => {
    for (let i = 0; i < count; i += 1) session.step();
  };

  it('同じつまみを続けて動かすと 1 件にまとまり、元の値に戻すと記録ごと消える', () => {
    const session = createSession(small);
    steps(session, 3);
    const before = session.current;
    expect(session.setFault(knob('magnet', 3), true)).toBe('added');
    const first = session.current;
    const copy = structuredClone(first);
    expect(session.setFault(knob('magnet', 3), true)).toBe('unchanged');
    expect(session.setFault(knob('magnet', 7), true)).toBe('replaced');
    expect(session.current).toMatchObject({ position: 4, cause: { type: 'fault', change: { knob: 'magnet', level: 7 } }, state: { faults: { magnet: 7 }, beat: 3 }, clean: { state: before.state, place: { stage: 0, part: 0 } } });
    expect([session.latest, first]).toEqual([4, copy]); // 前に受け取った記録は変わらない
    expect(session.setFault(knob('magnet', 0), true)).toBe('removed');
    expect(session.current).toBe(before);
    expect(session.latest).toBe(3);
  });

  it('別のつまみ、時計を動かした後、過去の位置、まとめないと決めたときは、記録を足す', () => {
    const session = createSession(small);
    expect(session.setFault(knob('magnet', 3), true)).toBe('added');
    expect(session.setFault(knob('trainOil', 3), true)).toBe('added');
    expect(session.setFault(knob('trainOil', 4), false)).toBe('added');
    steps(session, 2);
    expect(session.setFault(knob('trainOil', 5), true)).toBe('added');
    expect(session.latest).toBe(6);
    session.seek(1);
    expect(session.setFault(knob('magnet', 0), true)).toBe('added'); // 過去の位置では、後の記録を捨ててから足す
    expect([session.current.position, session.latest, session.current.state.faults]).toEqual([2, 2, undefined]);
    expect(session.setFault({ type: 'remove', part: 'fork' }, true)).toBe('added');
    expect(session.setFault({ type: 'remove', part: 'fork' }, true)).toBe('unchanged');
  });

  it('変える前の記録が捨ててあれば、まとめずに足す', () => {
    const session = createSession(small, { limit: 1 });
    expect([session.setFault(knob('magnet', 3), true), session.setFault(knob('magnet', 0), true)]).toEqual(['added', 'added']);
    expect(session.current.state.faults).toBeUndefined();
    const two = createSession(small, { limit: 2 });
    steps(two, 4);
    expect([two.setFault(knob('magnet', 3), true), two.setFault(knob('magnet', 5), true), two.setFault(knob('magnet', 0), true)]).toEqual(['added', 'replaced', 'removed']);
    expect([two.oldest, two.latest, two.current.state.beat]).toEqual([4, 4, 4]);
  });

  it('いま続いている故障の入る直前の時計を、引き継ぐ。写しは増やさない', () => {
    const session = createSession(small);
    steps(session, 2);
    const sound = session.current;
    expect([sound.clean, sound.losses]).toEqual([null, []]);
    session.setFault(knob('magnet', 3), true, { stage: 2, part: 0.25 });
    const { clean } = session.current;
    expect(clean).toEqual({ state: sound.state, place: { stage: 2, part: 0.25 } });
    steps(session, 2);
    session.setFault({ type: 'tooth', mesh: 1 }, true, { stage: 4, part: 0.5 });
    steps(session, 1);
    expect(session.current.clean).toBe(clean);
    session.seek(1);
    expect(session.current.clean).toBeNull(); // 過去へ戻れば、まだ故障は無い
    session.seek(3);
    session.setFault(knob('magnet', 0), true);
    steps(session, 1);
    const mended = session.current.state;
    session.setFault(knob('trainOil', 1), true);
    expect(session.current.clean!.state).toEqual(mended); // 一度直した後の故障は、直した後まで戻る

    const start = session.current.state;
    const opened = createSession(small, { start });
    steps(opened, 2);
    expect(opened.current.clean).toBeNull();
  });

  it('入れ子の中まで凍結し、渡した値を後から書き換えても、記録は変わらない', () => {
    const tooth = { mesh: 1, at: 2 };
    const faults = { trainOil: 1, palletOil: 0, balanceOil: 0, magnet: 0, beatError: 0, tooth, fork: true, click: false };
    const train = { beat: 0, progress: 0, speed: 0 };
    const session = createSession(small, { start: { ...initialState(small), faults, train } });
    const { state } = session.current;
    steps(session, 5);
    tooth.at = 99;
    faults.trainOil = 9;
    train.beat = 7;
    session.seek(0);
    expect(session.current.state).toEqual({ ...initialState(small), faults: { ...faults, trainOil: 1, tooth: { mesh: 1, at: 2 } }, train: { beat: 0, progress: 0, speed: 0 } });
    session.setFault(knob('magnet', 1), true);
    const { current } = session;
    const cause = current.cause as { readonly change: object };
    for (const value of [state.faults, state.faults!.tooth, state.train, current, cause, cause.change, current.state.faults, current.state.faults!.tooth, current.state.train]) expect(Object.isFrozen(value)).toBe(true);
    session.stepBack();
    session.step();
    expect(session.current).toBe(current);
  });

  it('型に合う値なら、どう作ったものでも、項目を 1 つずつ写してから使う', () => {
    let level = 1;
    // 凍結してあっても、中の値が変わる
    const faults: Faults = Object.freeze({ ...NO_FAULTS, get magnet() { return level; } });
    const start = restoreState(small, { ...initialState(small), faults });
    if (typeof start === 'string') throw new Error(start);
    const session = createSession(small, { start });
    steps(session, 1);
    level = 0;
    session.stepBack();
    expect(session.current.state.faults).toStrictEqual({ ...NO_FAULTS, magnet: 1 });
    expect(restoreState(small, session.current.state)).toStrictEqual(session.current.state);

    // 項目が、そのオブジェクトのものでなく、元のクラスにある
    class Magnet {
      get type() { return 'knob' as const; }
      get knob() { return 'magnet' as const; }
      get level() { return 5; }
    }
    expect(session.setFault(new Magnet(), true)).toBe('added');
    expect(session.current.cause).toStrictEqual({ type: 'fault', change: knob('magnet', 5) });
    expect(session.setFault(knob('magnet', 6), true)).toBe('replaced');
    const inherited: Faults = Object.assign(Object.create({ ...NO_FAULTS }), { magnet: 2 });
    expect(restoreState(small, { ...initialState(small), faults: inherited })).toStrictEqual({ ...initialState(small), faults: { ...NO_FAULTS, magnet: 2 } });

    const mine = { ...NO_FAULTS, magnet: 1 };
    const moved = setHands({ ...initialState(small), faults: mine }, 1);
    mine.magnet = 7;
    expect(moved.faults!.magnet).toBe(1);
  });

  it('外側だけを凍結した故障では、前の計算を使い回さない', () => {
    const tooth = { mesh: 3, at: 2 };
    const state: State = { ...placed(small, 12), faults: Object.freeze({ ...NO_FAULTS, tooth }) };
    const before = clockJumped(small, state, 12n * 2n ** 53n);
    tooth.at = 4;
    expect([before > 0, clockJumped(small, state, 12n * 2n ** 53n)]).toEqual([true, 0]);
    // 自分で作った状態の故障は、使い回す
    const { faults } = changeFault(small, initialState(small), knob('magnet', 1));
    expect(worksOf(small, faults)).toBe(worksOf(small, faults));
  });

  it('-0 は 0 にそろえる', () => {
    const state = changeFault(small, initialState(small), { type: 'tooth', mesh: -0 });
    expect(state.faults!.tooth).toStrictEqual({ mesh: 0, at: 2 });
    const faults = { ...NO_FAULTS, magnet: -0, tooth: { mesh: -0, at: 2 }, fork: true };
    const train = { beat: -0, progress: -0, speed: -0 };
    expect(restoreState(small, { ...initialState(small), faults, train })).toStrictEqual({ ...initialState(small), faults: { ...NO_FAULTS, tooth: { mesh: 0, at: 2 }, fork: true }, train: { beat: 0, progress: 0, speed: 0 } });
  });

  it('でたらめな操作でも、故障の入る直前の時計が、単純に探したものと同じ。どの記録も、検査を通って URL から戻せる（LAB-10）', () => {
    const random = randomNumbers(23);
    const seen: Record<string, number> = {};
    for (const [round, limit] of [1, 2, 3, 15, 1000].entries()) {
      const id = CLOCK_IDS[round % CLOCK_IDS.length]!;
      const movement = sampleMovement(id);
      const session = createSession(movement, { limit });
      /** 記録ごとの、故障の無い状態。故障があれば null。捨てた記録のぶんも残す */
      const plain = (): State | null => (session.current.state.faults === undefined ? session.current.state : null);
      const sound = [plain()];
      const add = (): void => {
        sound.length = session.current.position;
        sound.push(plain());
      };
      for (let i = 0; i < 1500; i += 1) {
        const kind = random();
        const at = session.current.position;
        if (kind < 0.35) {
          for (let count = Math.floor(random() * 6); count >= 0; count -= 1) if (session.current.position < session.latest || session.step() === null) if (session.current.position === sound.length) add();
        } else if (kind < 0.4) session.seek(session.oldest + Math.floor(random() * (session.latest - session.oldest + 1)));
        else if (kind < 0.45) session.stepBack();
        else if (kind < 0.5) {
          if (session.wind(1 + Math.floor(random() * 50)) > 0) add();
        } else if (kind < 0.55) {
          session.setHands(Math.floor(random() * 86_400_000));
          add();
        } else if (kind < 0.56) {
          session.reset();
          sound.length = 1;
        } else if (kind < 0.62) {
          const what = (['fork', 'click', 'tooth', 'all'] as const)[Math.floor(random() * 4)]!;
          const { faults } = session.current.state;
          const lost = what === 'all' ? faults !== undefined : what === 'tooth' ? faults?.tooth != null : faults?.[what] === true;
          expect(session.restore(what)).toBe(lost);
          seen[`restore ${lost}`] = (seen[`restore ${lost}`] ?? 0) + 1;
          if (lost) add();
        } else {
          const change: FaultChange =
            random() < 0.94 ? knob(KNOBS[Math.floor(random() * 2)]!, Math.floor(random() * 3)) : random() < 0.7 ? { type: 'tooth', mesh: 1 } : { type: 'remove', part: random() < 0.5 ? 'fork' : 'click' };
          const result = session.setFault(change, random() < 0.8);
          seen[result] = (seen[result] ?? 0) + 1;
          if (result === 'added') add();
          if (result === 'replaced') sound[at] = plain();
          if (result === 'removed') sound.length = at;
        }
        const { state, position, clean, losses } = session.current;
        expect(sound.length).toBe(session.latest + 1);
        const expected = state.faults === undefined ? null : sound.slice(0, position).filter((each) => each !== null).at(-1);
        expect([round, i, clean?.state ?? null]).toEqual([round, i, expected]);
        expect(losses.map(({ part }) => part).sort()).toEqual((['click', 'fork', 'tooth'] as const).filter((part) => (part === 'tooth' ? state.faults?.tooth != null : state.faults?.[part] === true)));
        const beat = beatFrom(movement, state);
        const place = typeof beat === 'string' ? { stage: 0, part: 0 } : placeOf(beat, beat.seconds * random());
        const text = encodeShare({ sample: id, state, place })!;
        const opened = decodeShare(text, isSampleId, sampleMovement);
        if (!opened.ok) throw new Error(text);
        expect(opened.shared.state).toStrictEqual(state);
      }
    }
    expect(Object.keys(seen).sort()).toEqual(['added', 'removed', 'replaced', 'restore false', 'restore true', 'unchanged']);
    for (const [result, count] of Object.entries(seen)) expect([result, count > 30]).toEqual([result, true]);
  });

  it('故障を入れて進めて戻すと、すべての値が同じ（STP-02）', () => {
    const session = createSession(small);
    const seen = [structuredClone(session.current)];
    const changes: FaultChange[] = [knob('palletOil', 2), { type: 'tooth', mesh: 3 }, { type: 'remove', part: 'fork' }, knob('beatError', 4), { type: 'remove', part: 'click' }];
    for (const change of changes) {
      session.setFault(change, true);
      seen.push(structuredClone(session.current));
      for (let i = 0; i < 9; i += 1) {
        session.step();
        seen.push(structuredClone(session.current));
      }
    }
    for (const expected of seen.reverse()) {
      expect(session.current).toStrictEqual(expected);
      session.stepBack();
    }
  });
});
