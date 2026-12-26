import { describe, expect, it } from 'vitest';
import {
  type MechanicalBeat,
  beatFrom,
  createSession,
  dialSeconds,
  energyOf,
  type HistoryRecord,
  initialState,
  inspect,
  kickOf,
  measure,
  type MechanicalMovement,
  nextAction,
  parseMovement,
  placeOf,
  poseAt,
  pressButton,
  restingPose,
  restoreState,
  type Session,
  type State,
  toNumber,
  windMainspring,
} from '../src/engine';
import { isSampleId, sampleMovement } from '../src/samples';
import { decodeShare, encodeShare } from '../src/share';
import { bodyWith, compiled, randomNumbers, rejected, sample } from './helpers';

const D = 180 / Math.PI;
const movement = sampleMovement('stopwatch-1');
const N = 3600 / movement.beatsPerHour;
const PHASES = ['rest', 'unlock', 'impulse', 'drop', 'hold'];

/** 機構の一部を替えたもの */
// oxlint-disable-next-line typescript/no-explicit-any -- テストで、JSON を書き換えるため
const changed = (change: (json: any, part: (id: string) => any) => void): any => {
  const json = sample('stopwatch');
  // oxlint-disable-next-line typescript/no-explicit-any -- 同上
  change(json, (id) => json.parts.find((part: any) => part.id === id));
  return json;
};
const running = (state: State, on: MechanicalMovement = movement): MechanicalBeat => {
  const beat = beatFrom(on, state);
  if (typeof beat === 'string') throw new Error(beat);
  return beat;
};
const press = (state: State, seconds = 0, on: MechanicalMovement = movement): State => pressButton(on, state, seconds).state;
/** スタートして、beats 回折り返した状態 */
const played = (beats: number, state: State = press(initialState(movement)), on: MechanicalMovement = movement): State => {
  let at = state;
  for (let i = 0; i < beats; i += 1) at = running(at, on).next;
  return at;
};
/** 止めて、0 に戻して、またスタートする */
const again = (state: State, seconds: number, on: MechanicalMovement = movement): State => press(press(press(state, seconds, on), 0, on), 0, on);
const amplitude = (state: State): number => Math.abs(state.swing) * D;

describe('ストップウォッチの機構（SWT-01・5.16）', () => {
  it('60 秒計は 300 ビート、30 分計は 9,000 ビートで 1 回転し、どちらも時計回り。30 分計は 12 時の側にある', () => {
    expect(movement.beatsPerHour).toBe(18_000);
    const turns = ['second-hand', 'minute-hand', 'fourth-wheel', 'counter-wheel'].map((id) => 1 / toNumber(bodyWith(movement, id).rate));
    expect(turns).toEqual([300, 9000, 300, 9000]);
    expect([dialSeconds(movement, 'second'), dialSeconds(movement, 'minute')]).toEqual([60, 1800]);
    expect([dialSeconds(sampleMovement('low-beat-1'), 'second'), dialSeconds(sampleMovement('low-beat-1'), 'minute')]).toEqual([60, 3600]);
    const { x, y } = bodyWith(movement, 'minute-hand').position!;
    expect(Math.hypot(x, y + 4.2)).toBeLessThan(0.01);
    expect(bodyWith(movement, 'second-hand').position).toEqual({ x: 0, y: 0 });
  });

  it('針とハートカムは、元の軸と別の軸になり、比と位置は同じ。力の道には入らない', () => {
    for (const [heart, axis] of [['second-heart', 'fourth-wheel'], ['minute-heart', 'counter-wheel']] as const) {
      const [body, carrier] = [bodyWith(movement, heart), bodyWith(movement, axis)];
      expect([body.slipsOn, carrier.slipsOn, body.rate, body.position, body.torqueRatio]).toEqual([carrier.index, null, carrier.rate, carrier.position, null]);
      expect(movement.path).not.toContain(body.index);
    }
    expect(movement.control?.hearts.map(({ kind, heart }) => [kind, heart.id])).toEqual([['second', 'second-heart'], ['minute', 'minute-heart']]);
    expect(sampleMovement('low-beat-1').control).toBeNull();
    expect(compiled(sample('stopwatch')).warnings).toEqual([]);
  });

  it('針が 1 回転する時間は、逆に回る針でも正になる（付録 B.20 の A-7）', () => {
    const { movement: reversed } = compiled(changed((json) => (json.connections[13].parts[0] = 'between-wheel')));
    expect(toNumber(bodyWith(reversed, 'second-hand').rate)).toBeLessThan(0);
    expect(dialSeconds(reversed, 'second')).toBe(360);
  });

  it('押すたびに、スタート・ストップ・0 に戻すを繰り返す', () => {
    const session = createSession(movement);
    const seen: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      seen.push(nextAction(session.current.state.stopwatch!));
      expect(typeof beatFrom(movement, session.current.state) === 'string' ? 'held' : 'running').toBe(i % 3 === 1 ? 'running' : 'held');
      session.press(0.03);
      expect(session.current.cause.type).toBe(seen.at(-1));
      expect(session.current.state.stopwatch!.pushes).toBe(i + 1);
    }
    expect(seen).toEqual(['start', 'stop', 'zero', 'start', 'stop', 'zero', 'start']);
  });

  it('止めている間は、ゼンマイが切れていても、理由は held', () => {
    const spent: State = { ...initialState(movement), beat: 1e9 };
    expect(beatFrom(movement, spent)).toBe('held');
    expect(beatFrom(movement, press(spent))).toBe('mainspring-empty');
  });

  it('部品の過不足と、つなぎ方の誤りを、まとめて返す', () => {
    const problems = (json: unknown): string[] => {
      const result = parseMovement(json);
      return result.ok ? [] : result.diagnostics.map(({ code, where }) => `${code} ${where}`);
    };
    expect(problems(sample('stopwatch'))).toEqual([]);
    const without = (id: string) => changed((json) => (json.parts = json.parts.filter((part: { id: string }) => part.id !== id)));
    for (const id of ['column-wheel', 'hammer', 'stop-lever', 'second-heart', 'minute-heart']) expect(problems(without(id))).toContain('wrong-count parts');
    for (const id of ['second-hand', 'minute-hand']) expect(problems(without(id))).toContain('wrong-count parts');
    expect(problems(changed((json) => json.parts.push({ id: 'h', type: 'hand', kind: 'hour' })))).toEqual(['not-a-stopwatch parts']);
    expect(problems(changed((json) => (json.start = '10:08:00')))).toEqual(['not-a-stopwatch start']);
    expect(problems(changed((json) => json.parts.push({ id: 'cam', type: 'heart_cam', low: 1, high: 2 })))).toEqual(['wrong-count parts', 'wrong-part parts[25]']);
    expect(problems(changed((_, part) => (part('second-heart').low = 1.2)))).toEqual(['out-of-range parts[14].low']);
    expect(problems(changed((_, part) => (part('stop-lever').kick = 181)))).toEqual(['out-of-range parts[24].kick']);
    expect(problems(changed((_, part) => (part('hammer').position = [1])))).toEqual(['out-of-range parts[23].position']);
    // 接続
    const slip = 13;
    expect(problems(changed((json) => json.connections.push({ ...json.connections.at(-1) })))).toEqual(['wrong-count connections']);
    expect(problems(changed((json) => json.connections[slip].parts.reverse()))).toEqual(['wrong-part connections[13].parts[1]', 'wrong-part parts[14]']);
    expect(problems(changed((json) => (json.connections[slip].parts[0] = 'balance')))).toEqual(['wrong-part connections[13].parts[0]']);
    expect(problems(changed((json) => json.connections.push({ type: 'slip', parts: ['third-wheel', 'second-heart'] })))).toEqual(['duplicate connections[20].parts[1]']);
    expect(problems(changed((json) => (json.connections.at(-1).angle = 3)))).toEqual(['unknown-field connections[19].angle']);
    expect(problems(changed((json) => (json.connections.at(-1).parts = ['hammer', 'column-wheel', 'stop-lever'])))).toEqual(['wrong-part connections[19].parts[0]', 'wrong-part connections[19].parts[1]']);
    // 時計では使えない
    const clock = sample('low-beat');
    clock.parts.push({ id: 'cam', type: 'heart_cam', low: 1, high: 2 });
    expect(problems(clock)).toEqual(['not-a-stopwatch parts[21]']);
  });

  it('ハートカムが、軸に留まっているか、針と組になっていなければ、エラーにする', () => {
    const codes = (json: unknown) => rejected(json).map(({ code }) => code);
    expect(codes(changed((json) => json.connections.push({ type: 'fixed', parts: ['fourth-wheel', 'second-heart'] })))).toContain('wrong-slip');
    expect(codes(changed((json) => json.connections[14].parts.push('minute-heart')))).toContain('wrong-slip');
    expect(codes(changed((json) => (json.connections[15].parts[0] = 'second-hand')))).toContain('wrong-slip');
  });
});

describe('止める・はじく（SWT-02・5.16）', () => {
  it('初めの状態からスタートすると、最初の振り角は 182°、約 29.4 秒で落ち着いた振り角の 95% まで育つ（付録 C.11）', () => {
    let state = press(initialState(movement));
    const swings: number[] = [];
    let grown = 0;
    for (let i = 0; i < 300; i += 1) {
      state = running(state).next;
      swings.push(amplitude(state));
      if (grown === 0 && amplitude(state) >= 0.95 * 290.2246) grown = state.elapsed;
    }
    expect([swings[0], swings[9], swings[49], swings[299]]).toEqual([182.105, 196.529, 237.996, 288.142].map((value) => expect.closeTo(value, 2)));
    expect(grown).toBeCloseTo(29.365, 2);
    expect(running(press(initialState(movement))).segments.map(({ phase }) => phase)).toEqual(PHASES);
  });

  it('ビートのどこで止めても、また動き出す。止めた後の区間は、止めずに進めたときの角度から始まる', () => {
    for (const beats of [0, 1, 40, 401]) {
      const state = played(beats);
      const beat = running(state);
      for (let i = 0; i <= 200; i += 1) {
        const seconds = (beat.seconds * i) / 200;
        const { state: stopped, cause } = pressButton(movement, state, seconds);
        const pose = poseAt(movement, beat, seconds);
        const { from } = stopped.stopwatch!;
        expect(from!.angle * D).toBeCloseTo(pose.balance, 11);
        expect(stopped.elapsed).toBeCloseTo(state.elapsed + seconds, 12);
        expect(cause).toEqual({ type: 'stop', place: i === 200 ? { stage: 4, part: 1 } : placeOf(beat, seconds) });
        expect([stopped.beat, from!.stage]).toEqual(i === 200 ? [state.beat + 1, 0] : [state.beat, pose.phase === 'drop' ? 4 : PHASES.indexOf(pose.phase)]);
        // 押さえている間の姿は、止めたときと同じ。落下の途中なら、ガンギ車だけが落ち切っている
        const held = restingPose(movement, stopped);
        expect([held.balance, held.fork]).toEqual([expect.closeTo(pose.balance, 11), expect.closeTo(pose.fork, 11)]);
        expect(i === 200 ? 1 : held.progress).toBeCloseTo(pose.phase === 'drop' ? 1 : pose.progress, 11);
        const after = running(press(press(stopped)));
        expect(after.segments.filter(({ seconds: length }) => length > 0)[0]!.phase).toBe(i === 200 ? 'rest' : PHASES[from!.stage]);
        expect(after.segments[0]!.angle).toBe(from!.angle);
      }
    }
  });

  it('落下の途中で止めると、角度と経過時間は押した瞬間の値で、ガンギ車だけが落ち切る', () => {
    const state = played(300);
    const beat = running(state);
    const drop = beat.segments[3]!;
    const seconds = drop.from + drop.seconds / 2;
    const { state: stopped, cause } = pressButton(movement, state, seconds);
    expect(cause).toEqual({ type: 'stop', place: { stage: 3, part: expect.closeTo(0.5, 9) } });
    expect(stopped.stopwatch!.from!.stage).toBe(4);
    expect(Math.abs(stopped.stopwatch!.from!.angle)).toBeLessThan(Math.abs(beat.segments[4]!.angle)); // ふだんの最後の静止より手前
    expect([poseAt(movement, beat, seconds).progress < 1, restingPose(movement, stopped).progress]).toEqual([true, 1]);
  });

  it('続けて止めても振り当たりにならない。上限が無いと、3 回目で振り当たりになる（付録 B.19 の V13-D1）', () => {
    let state = played(301);
    const swings: number[] = [];
    let limited = 0;
    for (let i = 0; i < 40; i += 1) {
      state = again(state, 1e-3);
      const beat = running(state);
      const { strength, weakened } = kickOf(movement, beat)!;
      limited += Number(weakened);
      expect(strength).toBeLessThanOrEqual(100 / D);
      expect(strength ** 2 + state.stopwatch!.from!.angle ** 2).toBeLessThanOrEqual((333.0001 / D) ** 2);
      state = beat.next;
      swings.push(amplitude(state));
    }
    expect(swings.slice(0, 2)).toEqual([304.8, 320.4].map((value) => expect.closeTo(value, 0)));
    expect(Math.max(...swings)).toBeLessThan(333);
    expect(limited).toBe(38);
    // 落ち着いた時計を 1 回止めるだけなら、弱めない
    for (let i = 0; i < 100; i += 1) expect(kickOf(movement, running(again(played(300), (i / 100) * 0.2)))!.weakened).toBe(false);
  });

  /** でたらめに、進めて、押す。visit には、できた状態を順に渡す */
  const wander = (seed: number, steps: number, visit: (state: State, before: State) => void): void => {
    const random = randomNumbers(seed);
    const { teethPerBeat, fullTeeth } = movement.winding;
    const last = Math.floor(fullTeeth / toNumber(teethPerBeat));
    let state = initialState(movement);
    let [habit, often, wear] = [0, 0, 0];
    for (let i = 0; i < steps; i += 1) {
      if (i % 200 === 0) {
        [habit, often, wear] = [random(), random() ** 2, Math.floor(random() * last * 0.99)];
        // ゼンマイの残りを変えるために、巻いた量を減らす。満巻きから始まる数え方では、負のビート数だけ動いたのと同じ
        state = { ...initialState(movement), wound: fullTeeth - Math.floor(wear * toNumber(teethPerBeat)) };
      }
      const before = state;
      if (nextAction(state.stopwatch!) !== 'stop') state = press(state);
      else {
        const beat = running(state);
        const r = random();
        const { seconds } = beat;
        const at = habit < 0.2 ? r * 0.02 : habit < 0.4 ? 1 - r * 0.02 : habit < 0.5 ? 1 - 1e-9 * r : habit < 0.6 ? 1e-9 * r : habit < 0.65 ? 0 : habit < 0.7 ? 1 : r;
        state = random() < often ? press(state, seconds * at) : beat.next;
      }
      visit(state, before);
    }
  };

  it('でたらめな位置で止めてははじくことを続けても、必ず動き出し、振り当たりにならない', () => {
    let [stops, turned] = [0, 0];
    wander(1, 60_000, (state, before) => {
      expect(amplitude(state) <= 333.0001 && amplitude(state) > 100).toBe(true);
      if (nextAction(before.stopwatch!) !== 'stop' || nextAction(state.stopwatch!) !== 'zero') return;
      stops += 1;
      if (state.beat > before.beat) turned += 1;
    });
    expect([stops > 5000, turned > 100]).toEqual([true, true]);
  });

  it('はじく強さが 0 なら、衝撃の途中に、動き出せない位置がある（付録 C.11 の割合）', () => {
    const { movement: weak } = compiled(changed((_, part) => (part('stop-lever').kick = 0)));
    // はじかないと、初めの 150° から自分で育つ
    const state = played(3000, press(initialState(weak)), weak);
    const beat = running(state, weak);
    const stuck: number[] = [];
    for (let i = 0; i < 2000; i += 1) {
      const result = beatFrom(weak, again(state, ((i + 0.5) / 2000) * beat.seconds, weak));
      if (typeof result === 'string') {
        expect(result).toBe('impulse-incomplete');
        stuck.push(i);
      }
    }
    expect(stuck.length / 20).toBeCloseTo(2.8, 1);
  });

  it('はじく強さが 0 で、最後の静止で止めたら、止めた角度から折り返す', () => {
    const { movement: weak } = compiled(changed((_, part) => (part('stop-lever').kick = 0)));
    const state = played(3000, press(initialState(weak)), weak);
    const beat = running(state, weak);
    const seconds = beat.segments[4]!.from + 0.02;
    const stopped = press(state, seconds, weak);
    expect([stopped.beat, stopped.stopwatch!.from!.stage, stopped.stopwatch!.from!.share]).toEqual([state.beat + 1, 0, 0]);
    expect(stopped.swing * D).toBeCloseTo(poseAt(weak, beat, seconds).balance, 9);
    expect(Math.sign(stopped.swing)).toBe(-Math.sign(state.swing));
  });

  it('はじいたビートの収支は、もらったエネルギーの 100 万分の 1 まで合う', () => {
    let [most, dry] = [0, 0];
    wander(2, 6000, (state) => {
      const beat = beatFrom(movement, state);
      if (typeof beat === 'string' || state.stopwatch!.from === null) return;
      const { kick, impulse, residual } = energyOf(movement, beat);
      expect(kick).toBeGreaterThanOrEqual(0); // 上限まで振れたところで止めると 0
      if (impulse === 0) dry += 1; // 衝撃の後から始まった
      // 上限の近くでは、はじく勢いも衝撃もほとんど無いので、割合では比べられない
      if (kick > 1e-10) most = Math.max(most, Math.abs(residual) / (kick + impulse));
    });
    expect(most).toBeLessThan(1e-6);
    expect(dry).toBeGreaterThan(100);
    const first = energyOf(movement, running(press(initialState(movement))));
    expect(first.kick * 1e6).toBeCloseTo(1.503227, 5);
    // 時計のビートでは、はじかない
    const clock = sampleMovement('low-beat-1');
    expect(energyOf(clock, running(initialState(clock), clock)).kick).toBe(0);
  });

  it('折り返しまで 1 マイクロ秒を切るところで止めたら、折り返しで止めたことになる。境目の上下で確かめる（付録 B.20 の A-6）', () => {
    // 残りの 99% のところで止めてははじくことを繰り返し、残りを短くする
    let state = press(initialState(movement));
    for (let i = 0; i < 10; i += 1) state = again(state, running(state).seconds * 0.99);
    const beat = running(state);
    const left = beat.seconds;
    expect(left).toBeCloseTo(5.334e-6, 9);
    const [inside, turned] = [0.8, 0.82].map((part) => pressButton(movement, state, left * part)) as [ReturnType<typeof pressButton>, ReturnType<typeof pressButton>];
    expect(running(press(press(inside.state))).seconds * 1e6).toBeCloseTo(1.067, 3);
    expect([inside.state.beat, inside.state.stopwatch!.from!.stage, inside.state.elapsed]).toEqual([0, 4, state.elapsed + left * 0.8]);
    expect([turned.state.beat, turned.state.stopwatch!.from, turned.cause]).toEqual([1, { stage: 0, angle: turned.state.swing, share: 0 }, { type: 'stop', place: { stage: 4, part: 1 } }]);
    expect(turned.state.elapsed).toBeCloseTo(state.elapsed + left, 10);
    for (const { state: stopped } of [inside, turned]) expect(restoreState(movement, stopped)).toEqual(stopped);
    // 外から来た値の検査も、同じ境目を使う
    const beyond = running({ ...inside.state, stopwatch: { ...inside.state.stopwatch!, pushes: 1 } });
    const near = { ...inside.state.stopwatch!.from!, angle: poseAt(movement, beyond, beyond.seconds * 0.2).balance / D };
    expect(restoreState(movement, { ...inside.state, stopwatch: { ...inside.state.stopwatch!, from: near } })).toBe('stopwatch');
  });

  it('返した状態は、入れ子の中まで凍結してあり、渡した値を後から書き換えても変わらない（付録 B.20 の A-2）', () => {
    const [held, moving] = [again(played(400), 0.05), played(20_000)];
    for (const [state, calculate] of [
      [held, (from: State) => running(from).next],
      [moving, (from: State) => running(from).next],
      [moving, (from: State) => windMainspring(movement, from, 1).state],
      [held, (from: State) => press(from, 0.01)],
    ] as const) {
      const input = structuredClone(state) as { stopwatch: { pushes: number; from: { angle: number } | null; zero: { progress: number } } } & State;
      const result = calculate(input);
      const { stopwatch } = result;
      expect([result, stopwatch, stopwatch!.zero, stopwatch!.from].every((value) => value === null || Object.isFrozen(value))).toBe(true);
      const kept = structuredClone(result);
      input.stopwatch.zero.progress = 0.123;
      input.stopwatch.pushes = 99;
      if (input.stopwatch.from !== null) input.stopwatch.from.angle = 9;
      expect(result).toEqual(kept);
    }
  });

  it('ゼンマイが切れて止まっているときに押すと、いまの折り返しで止めたことになる。巻いて、また動く', () => {
    const { teethPerBeat, fullTeeth } = movement.winding;
    const last = Math.floor(fullTeeth / toNumber(teethPerBeat));
    const state: State = { ...played(2), beat: last, elapsed: last * N, swing: (last % 2 === 0 ? 1 : -1) * 3.6 };
    expect(beatFrom(movement, state)).toBe('mainspring-empty');
    const { state: stopped, cause } = pressButton(movement, state, 0);
    expect(cause).toEqual({ type: 'stop', place: { stage: 0, part: 0 } });
    expect([stopped.beat, stopped.elapsed, stopped.stopwatch!.from]).toEqual([state.beat, state.elapsed, { stage: 0, angle: state.swing, share: 0 }]);
    const started = press(press(stopped));
    expect(beatFrom(movement, started)).toBe('mainspring-empty');
    expect(press(started).stopwatch!.from).toEqual(started.stopwatch!.from); // 動いていないので、位置は変わらない
    expect(running(windMainspring(movement, started, 48).state).segments[0]!.velocity).not.toBe(0);
  });

  describe('共有 URL の検査（SWT-08）', () => {
    const decode = (text: string) => decodeShare(text, isSampleId, sampleMovement);
    const url = (state: State, place = { stage: 0, part: 0 }): string => encodeShare({ sample: 'stopwatch-1', state, place })!;

    it('操作して作った状態は、すべて検査を通り、書いて読むとビットまで同じ', () => {
      const random = randomNumbers(9);
      const { winding } = movement;
      let count = 0;
      wander(3, 40_000, (state) => {
        // wander は残りを変えるために巻いた量を減らすので、ありうる量に戻す
        const real = { ...state, wound: winding.fullTeeth + Math.floor(state.beat * toNumber(winding.teethPerBeat)) };
        const restored = restoreState(movement, real);
        expect(restored).toEqual(real);
        count += 1;
        if (count % 20 !== 0) return;
        const beat = beatFrom(movement, real);
        const place = typeof beat === 'string' ? { stage: 0, part: 0 } : placeOf(beat, random() * beat.seconds);
        const text = url(real, place);
        expect(text.length).toBeLessThan(330);
        const result = decode(text);
        expect(result).toEqual({ ok: true, shared: { sample: 'stopwatch-1', state: real, place } });
      });
    });

    it('初めの状態、最初のビートの途中、折り返し、落下の途中、再始動の直後、0 に戻した後を開ける', () => {
      const drop = running(played(1)).segments[3]!;
      const states: Record<string, State> = {
        初め: initialState(movement),
        スタート: press(initialState(movement)),
        最初のビートの途中: press(played(0), 0.05),
        折り返し: press(played(3), 0),
        落下の途中: press(played(1), drop.from + drop.seconds / 3),
        '0 に戻した': press(press(played(5), 0.07)),
        再始動の直後: again(played(5), 0.07),
        動いている: played(900),
      };
      for (const [name, state] of Object.entries(states)) {
        const result = decode(url(state));
        expect([name, result.ok && result.shared.state]).toEqual([name, state]);
      }
    });

    it('条件を 1 つずつ破ると、断る', () => {
      const stopped = press(again(played(7), 0.06), 0.03);
      const [held, moving, waiting, fresh] = [stopped, played(2, again(played(7), 0.06)), press(stopped), initialState(movement)];
      const { from, zero } = held.stopwatch!;
      const watch = (state: State, change: object): State => ({ ...state, stopwatch: { ...state.stopwatch!, ...change } });
      const good = { held, moving, waiting, fresh, started: press(fresh) };
      for (const [name, state] of Object.entries(good)) expect([name, typeof restoreState(movement, state)]).toEqual([name, 'object']);
      const bad: Record<string, State> = {
        押した回数が負: watch(fresh, { pushes: -3 }),
        押した回数が小数: watch(fresh, { pushes: 0.5 }),
        押した回数が多すぎる: watch(waiting, { pushes: 3e9 }),
        '押す前なのに動いた': watch(waiting, { pushes: 0 }),
        長く動きすぎ: { ...held, elapsed: held.elapsed + 3 * N * 12 },
        短すぎる: { ...moving, elapsed: moving.elapsed / 3 },
        押さえた位置が無い: watch(held, { from: null }),
        '折り返す前なのに位置が無い': watch(press(waiting), { from: null }),
        '折り返した後なのに位置がある': watch(moving, { from: { stage: 0, angle: moving.swing, share: 0 } }),
        落下で押さえた: watch(held, { from: { ...from, stage: 3 } }),
        段階が無い: watch(held, { from: { ...from, stage: 5 } }),
        段階と角度が合わない: watch(held, { from: { ...from, stage: 2 } }),
        振り角より外: watch(held, { from: { ...from, stage: 0, angle: held.swing * 1.01 } }),
        逆の側: watch(held, { from: { ...from, angle: -from!.angle } }),
        割合が範囲の外: watch(held, { from: { ...from, share: 1.1 } }),
        '割合が 0 なのに途中': watch(held, { from: { ...from, share: 0 } }),
        角度が数でない: watch(held, { from: { ...from, angle: Number.NaN } }),
        角度が文字: watch(held, { from: { ...from, angle: String(from!.angle) } }),
        割合が文字: watch(waiting, { from: { ...waiting.stopwatch!.from, share: '0.5' }, zero: { ...waiting.stopwatch!.zero, share: '0.5' } }),
        '0 の位置が先': watch(held, { zero: { ...zero, beat: held.beat + 1 } }),
        '0 の時刻が先': watch(held, { zero: { ...zero, elapsed: held.elapsed + 1 } }),
        '0 の進み具合が範囲の外': watch(held, { zero: { ...zero, progress: 1.5 } }),
        '1 回目なのに 0 の位置がある': watch(press(played(3), 0.03), { zero: { ...zero, beat: 1 } }),
        '0 で待つのに位置が違う': watch(waiting, { zero: { ...waiting.stopwatch!.zero, elapsed: 0 } }),
        '0 で待つのに針が違う': watch(waiting, { zero: { ...waiting.stopwatch!.zero, progress: 0.5 } }),
        '0 からの時間が長すぎる': watch(held, { zero: { ...zero, elapsed: zero.elapsed - 1 } }),
        針を合わせた: { ...held, hands: 5 },
        ストップウォッチの値が無い: { ...held, stopwatch: undefined } as unknown as State,
      };
      for (const [name, state] of Object.entries(bad)) expect([name, typeof restoreState(movement, state)]).toEqual([name, 'string']);
      // 同じビートで、0 に戻したところより手前で止めた。計った時間が負になってしまう（付録 B.20 の A-1）
      const early = press(again(played(7), 0.05), 0.01);
      const { from: at, zero: base } = early.stopwatch!;
      expect([early.beat, typeof restoreState(movement, early)]).toEqual([base.beat, 'object']);
      for (const change of [{ zero: { ...base, progress: 1 } }, { from: { ...at, share: base.share * 0.9 } }]) expect(restoreState(movement, watch(early, change))).toBe('stopwatch');
      expect(decode('v=2&m=stopwatch-1&beat=0&wound=336&swing=2.6179938779914944&elapsed=0&pushes=5&from=0,2.6179938779914944,0&zero=0,1,0,0&stage=0&part=0')).toEqual({ ok: false, problem: 'impossible' });
      const clock = sampleMovement('low-beat-1');
      expect(restoreState(clock, { ...initialState(clock), stopwatch: fresh.stopwatch! })).toBe('stopwatch');
    });

    it('解放に届かない小さな振り角でも、開けたものは、押した後も共有できる（付録 B.20 の A-5）', () => {
      const result = decode('v=2&m=stopwatch-1&beat=1&wound=336&swing=-0.1&elapsed=0.1625676044412115&pushes=1&zero=0,0,0,0&stage=0&part=0');
      if (!result.ok) throw new Error(result.problem);
      let { state } = result.shared;
      expect(beatFrom(movement, state)).toBe('unlock-not-reached');
      for (let i = 0; i < 7; i += 1) {
        state = press(state);
        expect(decode(url(state))).toEqual({ ok: true, shared: { sample: 'stopwatch-1', state, place: { stage: 0, part: 0 } } });
      }
      // 初めの振り角がどれだけでも、機構の検査を通るなら、初めの状態は検査を通る
      for (const angle of [5, 20, 26, 27, 330]) {
        const { movement: other } = compiled(changed((_, part) => (part('balance').amplitude = angle)));
        expect(restoreState(other, initialState(other))).toEqual(initialState(other));
      }
    });

    it('形の違うものと、版と見本の食い違いは、開かない', () => {
      const text = url(press(again(played(7), 0.06), 0.03));
      const change = (key: string, value: string) => text.replace(new RegExp(`(^|&)${key}=[^&]*`), `$1${key}=${value}`);
      const problem = (each: string): string => {
        const result = decode(each);
        return result.ok ? 'ok' : result.problem;
      };
      expect(problem(text)).toBe('ok');
      const [stage, angle, share] = /from=([^&]*)/.exec(text)![1]!.split(',');
      for (const each of [
        change('v', '1'), `${text}&hands=0`, text.replace(/&zero=[^&]*/, ''), text.replace(/&pushes=[^&]*/, ''), `${text}&from=0,1,0`, change('pushes', '1e0'), change('from', ''),
        change('from', `${stage},${angle}`), change('from', `${stage},${angle},${share},0`), change('from', `${stage}, ${angle},${share}`), change('zero', '0,0,0'), change('zero', '0,0,0,NaN'),
      ]) expect([each, problem(each)]).toEqual([each, 'unreadable']);
      for (const each of [change('m', 'low-beat-1'), text.replace(/&from=[^&]*/, ''), change('stage', '1'), change('part', '0.5'), change('pushes', '4')]) {
        expect([each, problem(each)]).toEqual([each, 'impossible']);
      }
    });

    it('でたらめに壊した文字 30,000 通りで、例外を出さない。開けたものは、次のビートと計測まで求められる', () => {
      const random = randomNumbers(77);
      const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
      const drop = running(played(1)).segments[3]!;
      const good = [initialState(movement), press(initialState(movement)), press(played(0), 0.05), press(played(1), drop.from + drop.seconds / 3), again(played(5), 0.07), played(900)].map((state) => url(state));
      const numbers = ['0', '1', '-1', '2', '3', '4', '0.5', '1e21', '5e-324', '1.7976931348623157e+308', '1000000000', '', 'NaN', '0,0,0', '0,0,0,0', ','];
      const seen = new Map<string, number>();
      for (let i = 0; i < 30_000; i += 1) {
        const items = pick(good).split('&');
        const which = Math.floor(random() * items.length);
        const [key, value = ''] = items[which]!.split('=');
        const parts = value.split(',');
        const at = Math.floor(random() * parts.length);
        parts[at] = random() < 0.4 ? pick(numbers) : String(Number(parts[at]) * pick([1, -1, 1 + 1e-9, 1 - 1e-12, 0.7, 2]) + pick([0, 0, 1, -1, 3]));
        items[which] = random() < 0.05 ? pick(['', 'x', key!, `${key}=${value}&${key}=${value}`]) : `${key}=${parts.join()}`;
        const result = decode(items.join('&'));
        const name = result.ok ? 'ok' : result.problem;
        seen.set(name, (seen.get(name) ?? 0) + 1);
        if (!result.ok) continue;
        const { state } = result.shared;
        const beat = beatFrom(movement, state);
        const pose = typeof beat === 'string' ? restingPose(movement, state) : poseAt(movement, beat, beat.seconds / 3);
        const measured = measure(movement, state, typeof beat === 'string' ? null : beat, 0);
        const angles = inspect(movement, state).hands.map((hand) => hand.angle);
        expect([pose.balance, pose.progress, ...pose.bodies, ...angles, ...Object.values(measured)].every(Number.isFinite)).toBe(true);
        for (let state2 = state, n = 0; n < 7; n += 1) state2 = press(state2, 0.01);
      }
      for (const name of ['ok', 'unreadable', 'impossible']) expect([name, (seen.get(name) ?? 0) > 100]).toEqual([name, true]);
    });
  });
});

describe('0 に戻すと計った時間（SWT-03・SWT-04・5.16）', () => {
  it('針だけが 0 に戻り、輪列・テンプ・残量・経過時間は変わらない', () => {
    const stopped = press(played(1234), 0.1);
    const zeroed = press(stopped);
    const [before, after] = [restingPose(movement, stopped), restingPose(movement, zeroed)];
    expect(inspect(movement, zeroed).hands.map(({ angle }) => angle)).toEqual([0, 0]);
    expect(inspect(movement, stopped).hands.every(({ angle }) => angle > 1)).toBe(true);
    const slips = movement.bodies.map(({ slipsOn }) => slipsOn !== null);
    for (const [index, angle] of after.bodies.entries()) expect(angle).toBe(slips[index] ? 0 : before.bodies[index]);
    expect({ ...after, bodies: [] }).toEqual({ ...before, bodies: [] });
    expect({ ...zeroed, stopwatch: null }).toEqual({ ...stopped, stopwatch: null });
  });

  it('計った時間は、別に書いた計算と同じ。内訳を足すと差になる', () => {
    const random = randomNumbers(21);
    let state = press(initialState(movement));
    for (let round = 0; round < 60; round += 1) {
      // スタートからのビートの列を、別に数える
      const zero = state.stopwatch!.zero;
      let ran = 0;
      const beats = Math.floor(random() * 40);
      for (let i = 0; i < beats; i += 1) {
        const beat = running(state);
        ran += beat.seconds;
        state = beat.next;
      }
      const beat = running(state);
      const seconds = random() * beat.seconds;
      ran += seconds;
      const { shown, ran: measured, difference, ticking, rate } = measure(movement, state, beat, seconds);
      const { progress } = poseAt(movement, beat, seconds);
      const before = beats === 0 ? zero.share : 0;
      const share = before + (1 - before) * (seconds / beat.seconds);
      expect(measured).toBeCloseTo(ran, 6);
      expect(shown).toBeCloseTo((state.beat + progress - zero.beat - zero.progress) * 0.2, 9);
      expect(difference).toBeCloseTo(shown - ran, 6);
      expect(rate).toBeCloseTo((state.beat + share - zero.beat - zero.share) * 0.2 - ran, 6);
      expect(ticking + rate).toBeCloseTo(difference, 12);
      // 針の角度と、針の読みが合う
      const pose = poseAt(movement, beat, seconds);
      expect(pose.bodies[bodyWith(movement, 'second-hand').index]).toBeCloseTo((shown * 6) % 360, 6);
      expect(pose.bodies[bodyWith(movement, 'minute-hand').index]).toBeCloseTo((shown / 5) % 360, 6);
      const stopped = press(state, seconds);
      const held = measure(movement, stopped, null, 0);
      // 落下の途中で止めると、ガンギ車だけが落ち切るので、針もそこまで進む
      if (placeOf(beat, seconds).stage !== 3) expect(Object.values(held)).toEqual([shown, ran, difference, ticking, rate].map((value) => expect.closeTo(value, 6)));
      const zeroed = press(stopped);
      expect(Object.values(measure(movement, zeroed, null, 0)).map(Math.abs)).toEqual([0, 0, 0, 0, 0]);
      state = press(zeroed);
    }
  });

  it('初めの状態から 10 ミリ秒で止めると、差は −10 ミリ秒。きざみのぶんとテンプの進みに分かれる（5.16 の例）', () => {
    const measured = measure(movement, press(played(0), 0.01), null, 0);
    expect(measured.shown).toBe(0);
    expect([measured.ran, measured.difference, measured.ticking, measured.rate].map((value) => value * 1000)).toEqual([10, -10, -12.303, 2.303].map((value) => expect.closeTo(value, 2)));
  });

  it('30 分を過ぎても、通しで数える', () => {
    const state: State = { ...played(2), beat: 9_002, elapsed: 9_002 * N };
    expect(measure(movement, state, running(state), 0).shown).toBeCloseTo(1800.4, 9);
  });
});

describe('ストップウォッチの履歴（SWT-05・5.16）', () => {
  /** 上限までしか残さない、素直な配列。エンジンの記録と比べる */
  it.each([1, 3, 50])('ボタン・巻く・進む・戻る・移るを混ぜても、記録はビットまで元のまま。過去で押すと、後の記録を捨てる。上限 %i 件', (limit) => {
    const random = randomNumbers(limit);
    const session: Session = createSession(movement, { limit });
    let records: HistoryRecord[] = [structuredClone(session.current)];
    let at = 0;
    const seen = { 分岐: 0, 上限: 0, 途中: 0 };
    const add = (): void => {
      if (at < records.length - 1) seen.分岐 += 1;
      records = [...records.slice(0, at + 1), structuredClone(session.current)].slice(-limit);
      at = records.length - 1;
    };
    for (let i = 0; i < 4000; i += 1) {
      const kind = random();
      if (kind < 0.45) {
        const past = at < records.length - 1;
        const stopped = session.step();
        if (past) at += 1;
        else if (stopped === null) add();
      } else if (kind < 0.7) {
        const beat = beatFrom(movement, session.current.state);
        const seconds = typeof beat === 'string' ? 0 : random() * beat.seconds;
        const before = session.current;
        session.press(seconds);
        expect(session.current.state).toEqual(pressButton(movement, before.state, seconds).state);
        if (session.current.cause.type === 'stop') seen.途中 += 1;
        add();
      } else if (kind < 0.75) {
        if (session.wind(1 + Math.floor(random() * 48)) > 0) add();
      } else if (kind < 0.95) {
        expect(session.stepBack()).toBe(at > 0);
        at = Math.max(0, at - 1);
      } else {
        at = Math.floor(random() * records.length);
        session.seek(records[at]!.position);
      }
      if (session.oldest > 0) seen.上限 += 1;
      expect(session.current).toEqual(records[at]);
      expect([session.oldest, session.latest]).toEqual([records[0]!.position, records.at(-1)!.position]);
      if (i % 50 === 0) expect(records.map(({ position }) => session.record(position))).toEqual(records);
    }
    for (const [name, count] of Object.entries(seen)) if (name !== '分岐' || limit > 1) expect([name, count > 0]).toEqual([name, true]);
  });

  it('渡した状態を後から書き換えても、記録の入れ子の中まで変わらない。記録も書き換えられない', () => {
    // oxlint-disable-next-line typescript/no-explicit-any -- 書き換えを試すため
    const given: any = structuredClone(press(again(played(3), 0.05), 0.02));
    const copy = structuredClone(given);
    const session = createSession(movement, { start: given });
    given.stopwatch.from.angle = 9;
    given.stopwatch.zero.beat = 99;
    given.stopwatch.pushes = 1;
    expect(session.current.state).toEqual(copy);
    session.press(0);
    session.press(0);
    session.press(0.02);
    session.reset();
    expect(session.current.state).toEqual(copy);
    session.press(0);
    session.press(0);
    session.step();
    session.press(0.03);
    for (let at = session.oldest; at <= session.latest; at += 1) {
      const { cause, state } = session.record(at);
      const inner = [cause, state, state.stopwatch!, state.stopwatch!.zero, ...(state.stopwatch!.from === null ? [] : [state.stopwatch!.from]), ...(cause.type === 'stop' ? [cause.place] : [])];
      for (const each of inner) expect(Object.isFrozen(each)).toBe(true);
    }
  });

  it('時計では、ボタンも計測も使えない。ストップウォッチでは、針を合わせられない', () => {
    const clock = createSession(sampleMovement('low-beat-1'));
    expect(() => clock.press(0)).toThrow('ストップウォッチではありません');
    expect(() => measure(sampleMovement('low-beat-1'), clock.current.state, null, 0)).toThrow('ストップウォッチではありません');
    expect(() => createSession(movement).setHands(0)).toThrow('時刻に合わせられません');
    expect('stopwatch' in initialState(clock.movement)).toBe(false);
    clock.step();
    expect('stopwatch' in clock.current.state).toBe(false);
  });
});
