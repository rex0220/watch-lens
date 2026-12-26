import { describe, expect, it } from 'vitest';
import { type MechanicalBeat, beatFrom, createSession, energyOf, initialState, inspect, type MechanicalMovement, placeOf, poseAt, restingPose, secondsOf, type State, type StopReason, toNumber } from '../src/engine';
import { bodyWith, compiled, fixed, gear, mesh, randomNumbers, sample } from './helpers';

const DEG = Math.PI / 180;
// oxlint-disable-next-line typescript/no-explicit-any -- テストで、JSON の値を差し替えるため
type Json = any;
/** 見本の値を差し替えた機構。トルクはゼンマイの残量によらず一定にできる。 */
const variant = (change: { beatsPerHour?: number; spring?: Json; wheel?: Json; fork?: Json; balance?: Json }): MechanicalMovement => {
  const json = sample('small-second');
  if (change.beatsPerHour !== undefined) json.beatsPerHour = change.beatsPerHour;
  const assign = (id: string, values: Json) => Object.assign(json.parts.find((part: Json) => part.id === id), values);
  assign('spring', change.spring);
  assign('escape-wheel', change.wheel);
  assign('pallet-fork', change.fork);
  assign('balance', change.balance);
  return compiled(json).movement;
};
const GEAR_RATIO = (12 / 72) * (10 / 80) * (10 / 75) * (7 / 84); // 香箱からガンギ車へ
const INERTIA = 1e-9;
const QUALITY = 250;
/** その振り角でほぼ落ち着くゼンマイのトルク: 衝撃 − 解放 ＝ 摩擦 (π/2)·c·ω0·A²。 */
const steadyTorque = (beatsPerHour: number, amplitude: number): number => {
  const omega = (Math.PI * beatsPerHour) / 3600;
  const friction = (Math.PI / 2) * ((INERTIA * omega ** 2) / QUALITY) * (amplitude * DEG) ** 2;
  return friction / ((7 * 0.5 - 0.081 * 6) * DEG) / GEAR_RATIO;
};
const steady = (beatsPerHour: number, amplitude: number): MechanicalMovement => {
  const torque = steadyTorque(beatsPerHour, amplitude);
  return variant({ beatsPerHour, spring: { torqueFull: torque, torqueEmpty: torque }, balance: { amplitude } });
};
const RATES = [18_000, 21_600, 28_800, 36_000];

const beatOf = (movement: MechanicalMovement, state: State = initialState(movement)): MechanicalBeat => {
  const beat = beatFrom(movement, state);
  if (typeof beat === 'string') throw new Error(beat);
  return beat;
};
const run = (movement: MechanicalMovement, beats: number, state: State = initialState(movement)): State => {
  let now = state;
  for (let i = 0; i < beats; i += 1) now = beatOf(movement, now).next;
  return now;
};

const small = compiled(sample('small-second')).movement;

describe('1 ビートの 4 つの段階（ESC-01）', () => {
  it('静止 → 解放 → 衝撃 → 落下 → 静止 の順に、すき間なく並ぶ', () => {
    const beat = beatOf(small);
    expect(beat.segments.map(({ phase }) => phase)).toEqual(['rest', 'unlock', 'impulse', 'drop', 'hold']);
    let time = 0;
    for (const { from, seconds } of beat.segments) {
      expect(from).toBeCloseTo(time, 15);
      expect(seconds).toBeGreaterThan(0);
      time += seconds;
    }
    expect(beat.seconds).toBeCloseTo(time, 15);
    expect(beat.next).toMatchObject({ beat: 1, wound: 336, hands: 0, elapsed: beat.seconds });
  });

  it('区間の境目の角度は、振り石がアンクルに触れる角度と、解放の終わりの角度', () => {
    for (const state of [initialState(small), run(small, 1)]) {
      const beat = beatOf(small, state);
      expect(beat.direction).toBe(state.beat % 2 === 0 ? -1 : 1); // ビートごとに向きが替わる
      const angles = beat.segments.map(({ angle }) => (-beat.direction * angle) / DEG);
      expect(angles.slice(1, 4)).toEqual([26, 20, -26].map((value) => expect.closeTo(value, 12)));
      // 解放では振れる向きと逆に、衝撃では振れる向きに押される
      expect(beat.segments.map(({ torque }) => Math.sign(torque * beat.direction))).toEqual([0, -1, 1, 0, 0].map((sign) => expect.closeTo(sign)));
    }
  });

  it('境目で、テンプの角度・角速度・ガンギ車の角度がつながる', () => {
    const wheel = bodyWith(small, 'escape-wheel').index;
    for (const state of [initialState(small), run(small, 1)]) {
      const beat = beatOf(small, state);
      const speeds = beat.segments.map(({ velocity }) => velocity);
      expect(speeds.every((speed) => speed === 0 || Math.sign(speed) === beat.direction)).toBe(true);
      for (const { from } of beat.segments.slice(1)) {
        const [before, after] = [poseAt(small, beat, from - 1e-9), poseAt(small, beat, from)];
        expect(before.phase).not.toBe(after.phase);
        // 1 ナノ秒ぶんの動き（毎秒 1 万度ほど）より大きく飛ばない
        for (const key of ['balance', 'fork', 'progress'] as const) expect(Math.abs(after[key] - before[key])).toBeLessThan(3e-5);
        expect(Math.abs(after.balanceVelocity - before.balanceVelocity)).toBeLessThan(1e-2);
        expect(Math.abs(after.bodies[wheel]! - before.bodies[wheel]!)).toBeLessThan(1e-4);
      }
    }
  });

  it('ガンギ車は 1 ビートに半歯ぶん回り、40 ビートで 1 回転する。衝撃と落下のほかでは止まっている', () => {
    const wheel = bodyWith(small, 'escape-wheel').index;
    let state = initialState(small);
    for (let i = 0; i < 40; i += 1) {
      const beat = beatOf(small, state);
      const angle = (seconds: number) => poseAt(small, beat, seconds).bodies[wheel]!;
      const start = inspect(small, state).bodies[wheel]!.angle;
      const [, unlock, impulse, drop, hold] = beat.segments;
      expect([angle(0), angle(unlock!.from), angle(impulse!.from)]).toEqual([start, start, start].map((value) => expect.closeTo(value, 9)));
      // 反時計回りに、衝撃で 7°、落下で 2°
      const turned = (seconds: number) => (((start - angle(seconds)) % 360) + 360) % 360;
      expect(turned(drop!.from)).toBeCloseTo(7, 9);
      expect(turned(hold!.from)).toBeCloseTo(9, 9);
      expect(turned(beat.seconds)).toBeCloseTo(9, 9);
      state = beat.next;
    }
    expect(inspect(small, state).bodies[wheel]!.angle).toBe(0);
  });

  it('どの境目でも、進み具合は 0〜1、軸の角度は 0° 以上 360° 未満', () => {
    const check = (movement: MechanicalMovement, beat: MechanicalBeat) => {
      for (const seconds of [...beat.segments.map(({ from }) => from), beat.seconds]) {
        const { progress, bodies } = poseAt(movement, beat, seconds);
        expect(progress >= 0 && progress <= 1 && bodies.every((angle) => angle >= 0 && angle < 360)).toBe(true);
      }
    };
    let state = initialState(small);
    for (let i = 0; i < 960; i += 1) {
      const beat = beatOf(small, state);
      check(small, beat);
      state = beat.next;
    }
    // 度とラジアンの換算の丸めで、衝撃の初めの進み具合が 0 よりわずかに大きくなる値も含める
    for (let unlockAngle = 4; unlockAngle < 8; unlockAngle += 0.01) {
      const movement = variant({ fork: { unlockAngle } });
      check(movement, beatOf(movement));
    }
  });

  it('落下の時間は、ガンギ車のトルクと慣性で決まる: θ = (T / J)·t² / 2', () => {
    const { seconds } = beatOf(small).segments[3]!;
    expect(((0.008 * GEAR_RATIO) / 2.5e-11) * seconds ** 2 * 0.5).toBeCloseTo(2 * DEG, 12);
    // テンプの動きには影響しない
    const heavy = beatOf(variant({ wheel: { inertia: 1e-9 } }));
    expect(heavy.segments[3]!.seconds / seconds).toBeCloseTo(Math.sqrt(40), 12);
    expect(heavy.next.swing).toBe(beatOf(small).next.swing);
    expect(heavy.seconds).toBeCloseTo(beatOf(small).seconds, 15);
  });

  it('落下では一定の加速で回る: 時間の 1/4・1/2・3/4 で、角度は 1/16・1/4・9/16', () => {
    for (const state of [initialState(small), run(small, 1)]) {
      const beat = beatOf(small, state);
      const { from, seconds } = beat.segments[3]!;
      const fallen = [0, 1 / 4, 1 / 2, 3 / 4].map((part) => (poseAt(small, beat, from + seconds * part).progress - 7 / 9) / (2 / 9));
      expect(fallen).toEqual([0, 1 / 16, 1 / 4, 9 / 16].map((value) => expect.closeTo(value, 9)));
    }
  });

  it('落下の途中の進み具合は、1 − 落下のぶん × (1 − 割合²) の式の値と、最後の桁まで同じ。v1.2.0 までの図と変わらない（付録 B.20 の A-3）', () => {
    for (const name of ['small-second', 'sweep-second', 'low-beat', 'eight-day'] as const) {
      const { movement } = compiled(sample(name));
      const { fork, wheel } = movement.escapement;
      const share = fork.drop / (180 / wheel.teeth);
      let state = initialState(movement);
      for (let i = 0; i < 200; i += 1) {
        const beat = beatOf(movement, state);
        const drop = beat.segments[3]!;
        const seconds = secondsOf(beat, { stage: 3, part: ((i * 37) % 200) / 200 });
        expect(poseAt(movement, beat, seconds).progress).toBe(1 - share + share * ((seconds - drop.from) / drop.seconds) ** 2);
        state = beat.next;
      }
    }
  });

  it('回転の比がけた違いに大きい軸でも、ビートの終わりと次のビートの初めで、角度がつながる', () => {
    const json = sample('small-second');
    let axle = 'escape-wheel';
    for (let i = 0; i < 9; i += 1) {
      json.parts.push(gear(`big-${i}`, 999), gear(`little-${i}`, 10));
      json.connections.push(fixed(axle, `big-${i}`), mesh(`big-${i}`, `little-${i}`));
      axle = `little-${i}`;
    }
    const { movement } = compiled(json);
    const fastest = bodyWith(movement, axle);
    expect(Math.abs(toNumber(fastest.rate))).toBeGreaterThan(1e16);
    let state = initialState(movement);
    for (let i = 0; i < 8; i += 1) {
      const beat = beatOf(movement, state);
      const end = poseAt(movement, beat, beat.seconds).bodies;
      state = beat.next;
      expect(end).toEqual(poseAt(movement, beatOf(movement, state), 0).bodies);
      expect(end).toEqual(inspect(movement, state).bodies.map(({ angle }) => angle));
    }
  });

  it('止まっているときの姿は、動き出す直前の姿と同じ。振り石が触れない角度でも、アンクルは倒れている', () => {
    for (const state of [initialState(small), run(small, 1), run(small, 777)]) expect(restingPose(small, state)).toEqual(poseAt(small, beatOf(small, state), 0));
    const stuck = variant({ balance: { amplitude: 10 } });
    expect(restingPose(stuck, initialState(stuck))).toMatchObject({ phase: 'rest', balance: expect.closeTo(10, 12), balanceVelocity: 0, fork: -5, progress: 0 });
  });

  it('姿: アンクルは振り石と一緒に動き、離れると止まっている。範囲の外の時刻は、端に合わせる', () => {
    const beat = beatOf(small);
    expect(poseAt(small, beat, 0)).toMatchObject({ phase: 'rest', progress: 0, fork: expect.closeTo(-5, 12), balance: expect.closeTo(284, 12) });
    expect(poseAt(small, beat, beat.segments[1]!.from).fork).toBeCloseTo(-5, 9);
    expect(poseAt(small, beat, beat.segments[3]!.from).fork).toBeCloseTo(5, 9);
    expect(poseAt(small, beat, beat.seconds)).toMatchObject({ phase: 'hold', progress: 1, fork: expect.closeTo(5, 12) });
    expect(poseAt(small, beat, beat.seconds).balance).toBeCloseTo(beat.next.swing / DEG, 9);
    expect(poseAt(small, beat, beat.seconds).balanceVelocity).toBeCloseTo(0, 6);
    expect(poseAt(small, beat, -1)).toEqual(poseAt(small, beat, 0));
    expect(poseAt(small, beat, 1)).toEqual(poseAt(small, beat, beat.seconds));
    // 角速度は、角度の変わる速さ
    for (const seconds of [0.01, 0.06, 0.0624, 0.1]) {
      const [before, after] = [seconds - 1e-6, seconds + 1e-6].map((time) => poseAt(small, beat, time).balance) as [number, number];
      expect(poseAt(small, beat, seconds).balanceVelocity / ((after - before) / 2e-6)).toBeCloseTo(1, 4);
    }
    const wide = variant({ fork: { travel: 24 } });
    expect(poseAt(wide, beatOf(wide), 0).fork).toBeCloseTo(-12, 12);
    // ビートの終わりと、次のビートの初めの姿は同じ
    const [end, start] = [poseAt(small, beat, beat.seconds), poseAt(small, beatOf(small, beat.next), 0)];
    expect(end.bodies).toEqual(start.bodies.map((angle) => expect.closeTo(angle, 9)));
    expect(end.fork).toBeCloseTo(start.fork, 9);
  });
});

/**
 * 運動方程式 I·θ'' + c·θ' + k·θ = T を、4 次のルンゲ・クッタ法で解く。エンジンの計算を使わない。
 * 1 ビートの区切りを、刻みを縮めて合わせ、beats ビートにかかる秒数と、最後の振り角を返す。
 */
function reference(beatsPerHour: number, springTorque: number, amplitude: number, beats: number, dt: number) {
  const omega = (Math.PI * beatsPerHour) / 3600;
  const [k, c] = [INERTIA * omega ** 2, (INERTIA * omega) / QUALITY];
  const wheel = springTorque * GEAR_RATIO;
  const [resist, push] = [0.081 * wheel, (wheel * 7 * 0.5) / 46];
  let theta = amplitude * DEG;
  let v = 0;
  let whole = 0;
  let rest = 0;
  const step = (torque: number, h: number): [number, number] => {
    const acc = (x: number, w: number) => (torque - k * x - c * w) / INERTIA;
    const [x1, v1] = [v, acc(theta, v)];
    const [x2, v2] = [v + (h / 2) * v1, acc(theta + (h / 2) * x1, v + (h / 2) * v1)];
    const [x3, v3] = [v + (h / 2) * v2, acc(theta + (h / 2) * x2, v + (h / 2) * v2)];
    const [x4, v4] = [v + h * v3, acc(theta + h * x3, v + h * v3)];
    return [theta + (h / 6) * (x1 + 2 * x2 + 2 * x3 + x4), v + (h / 6) * (v1 + 2 * v2 + 2 * v3 + v4)];
  };
  for (let n = 0; n < beats; n += 1) {
    const dir = theta > 0 ? -1 : 1;
    v = 0;
    const stages: [number, (x: number, w: number) => boolean][] = [
      [0, (x) => dir * x >= -26 * DEG],
      [-dir * resist, (x) => dir * x >= -20 * DEG],
      [dir * push, (x) => dir * x >= 26 * DEG],
      [0, (_x, w) => dir * w <= 0],
    ];
    for (const [torque, done] of stages) {
      for (;;) {
        const [x, w] = step(torque, dt);
        if (!done(x, w)) {
          [theta, v] = [x, w];
          whole += 1;
          continue;
        }
        let [lo, hi] = [0, dt];
        for (let i = 0; i < 60; i += 1) {
          const middle = (lo + hi) / 2;
          if (done(...step(torque, middle))) hi = middle;
          else lo = middle;
        }
        [theta, v] = step(torque, hi);
        rest += hi;
        break;
      }
    }
  }
  return { seconds: whole * dt + rest, swing: theta };
}

describe('振り角と日差（ENG-05・ESC-03）', () => {
  it.each(RATES)('%i 振動/時: 1 分間の日差が、別の方法（ルンゲ・クッタ法）と 0.01 秒/日以内で合う', (beatsPerHour) => {
    const beats = beatsPerHour / 60;
    for (const amplitude of [180, 250, 320]) {
      const state = run(steady(beatsPerHour, amplitude), beats);
      const other = reference(beatsPerHour, steadyTorque(beatsPerHour, amplitude), amplitude, beats, 1e-4);
      const rate = (seconds: number) => (60 / seconds - 1) * 86_400;
      expect(Math.abs(rate(state.elapsed) - rate(other.seconds))).toBeLessThan(1e-5); // 要件は 0.01
      expect(state.swing).toBeCloseTo(other.swing, 8);
    }
  });

  it('摩擦も脱進機もほとんど無ければ、公称の周期で振れる', () => {
    for (const beatsPerHour of RATES) {
      const free = variant({ beatsPerHour, spring: { torqueFull: 1e-9, torqueEmpty: 1e-9 }, wheel: { inertia: 1e-18 }, fork: { unlockRatio: 0 }, balance: { quality: 1e6 } });
      const state = run(free, beatsPerHour / 60);
      expect(Math.abs((60 / state.elapsed - 1) * 86_400)).toBeLessThan(0.001);
      expect(Math.abs(state.swing) / DEG).toBeCloseTo(284, 0);
    }
  });

  it('日差は、次の 1 ビートの長さから求める', () => {
    const state = run(small, 1000);
    const { seconds } = beatOf(small, state);
    expect(inspect(small, state).dailyRate).toBe((0.125 / seconds - 1) * 86_400);
    expect(inspect(small, state).dailyRate).toBeCloseTo(-4.5, 1);
    // 振り角は、どちら向きに振れていても正
    for (const now of [state, beatOf(small, state).next]) expect(inspect(small, now).amplitude).toBeCloseTo(284, 0);
  });

  it('ゼンマイがほどけると、振り角が下がり、遅れが増える', () => {
    const settled = (beat: number) => inspect(small, run(small, 4000, { ...initialState(small), beat }));
    const [full, low] = [settled(0), settled(1_200_000)];
    expect(full.amplitude).toBeGreaterThan(280);
    expect(low.amplitude).toBeLessThan(210);
    expect(low.dailyRate!).toBeLessThan(full.dailyRate! - 1);
    // トルクが半分なら、摩擦で失う量も半分なので、振り角は約 1/√2
    expect(low.amplitude / full.amplitude).toBeCloseTo(Math.SQRT1_2, 2);
  });
});

describe('エネルギーの収支（ESC-02・TST-02）', () => {
  it('合わないぶんは、衝撃の仕事の 100 万分の 1 以下', () => {
    let worst = 0;
    for (const beatsPerHour of RATES) {
      for (let amplitude = 60; amplitude <= 330; amplitude += 15) {
        const movement = steady(beatsPerHour, amplitude);
        for (const state of [initialState(movement), run(movement, 1)]) {
          const energy = energyOf(movement, beatOf(movement, state));
          expect(energy.impulse).toBeGreaterThan(0);
          worst = Math.max(worst, Math.abs(energy.residual) / energy.impulse);
        }
      }
    }
    expect(worst).toBeLessThan(1e-11); // 要件は 1e-6
  });

  it('衝撃の仕事は、ガンギ車のした仕事 × 効率。解放の仕事は、抵抗 × 角度', () => {
    const energy = energyOf(small, beatOf(small));
    const wheel = 0.008 * GEAR_RATIO;
    expect(energy.impulse / (wheel * 7 * DEG * 0.5)).toBeCloseTo(1, 12);
    expect(energy.unlock / (0.081 * wheel * 6 * DEG)).toBeCloseTo(1, 12);
  });

  it('Q 値と衝撃の効率が低くても、合わないぶんは 100 万分の 1 以下', () => {
    for (const quality of [1, 2, 10, 250, 10_000]) {
      for (const efficiency of [0.001, 0.01, 0.5, 1]) {
        const movement = variant({ fork: { efficiency }, balance: { quality } });
        const energy = energyOf(movement, beatOf(movement));
        expect([quality, efficiency, Math.abs(energy.residual) / energy.impulse < 1e-9]).toEqual([quality, efficiency, true]);
      }
    }
  });

  it('解放の抵抗がいちばん強く、衝撃がいちばん弱い端でも、合わないぶんは 100 万分の 1 以下', () => {
    // つり合う角度が数百ラジアンになり、角度を引き算で求めると桁落ちするところ（4.5・付録 B.9 の P2-A1）
    const found = variant({
      spring: { torqueFull: 0.1332662623153348, torqueEmpty: 0.1332662623153348 },
      wheel: { inertia: 1e-18 },
      fork: { liftAngle: 180, unlockAngle: 1, unlockRatio: 10, drop: 8.999869607615748, efficiency: 0.001 },
      balance: { amplitude: 270, quality: 427.10821276584625 },
    });
    const random = randomNumbers(12);
    const ratios: number[] = [];
    const check = (movement: MechanicalMovement): void => {
      const beat = beatFrom(movement, initialState(movement));
      if (typeof beat === 'string') return;
      const { impulse, residual } = energyOf(movement, beat);
      if (impulse < (1e-8 * movement.escapement.stiffness * beat.start.swing ** 2) / 2) return; // ESC-02 の例外
      ratios.push(Math.abs(residual) / impulse);
    };
    check(found);
    expect(ratios).toHaveLength(1);
    for (let i = 0; i < 4000; i += 1) {
      const torque = 0.1332662623153348 * (1 + 0.3 * random());
      check(variant({
        spring: { torqueFull: torque, torqueEmpty: torque },
        wheel: { inertia: 1e-18 },
        fork: { liftAngle: 180, unlockAngle: 1, unlockRatio: 10, drop: 8.99987 - 1e-4 * random(), efficiency: 0.001 },
        balance: { amplitude: 200 + 70 * random(), quality: 10 ** (6 * random()) },
      }));
    }
    expect(ratios.length).toBeGreaterThan(100);
    expect(Math.max(...ratios)).toBeLessThan(5e-7);
  });

  it('摩擦は、動きから別に求めている。差し引きで合わせていない', () => {
    for (const quality of [2, 250]) {
      const movement = variant({ balance: { quality } });
      const beat = beatOf(movement);
      const energy = energyOf(movement, beat);
      // 姿の角速度を、中点則で積分する
      const damping = (INERTIA * Math.PI * 8) / quality;
      let friction = 0;
      for (const { from, seconds } of beat.segments) {
        const step = seconds / 4000;
        for (let i = 0; i < 4000; i += 1) friction += damping * (poseAt(movement, beat, from + step * (i + 0.5)).balanceVelocity * DEG) ** 2 * step;
      }
      expect(energy.friction / friction).toBeCloseTo(1, 6);
      const { impulse, unlock, change, residual } = energy;
      expect(residual).toBe(impulse - unlock - energy.friction - change);
      // 終わりの振り角だけを変えると、増減と残差だけが変わる
      const other = energyOf(movement, { ...beat, next: { ...beat.next, swing: beat.next.swing * 0.9 } });
      expect(other).toMatchObject({ impulse, unlock, friction: energy.friction });
      expect(Math.abs(other.residual)).toBeGreaterThan(impulse / 1000);
    }
  });

  it('振り角が落ち着くと、得たぶんと失ったぶんがつり合う', () => {
    const energy = energyOf(small, beatOf(small, run(small, 4000)));
    expect(Math.abs(energy.change) / energy.impulse).toBeLessThan(1e-4);
    // 弱い振りからは増え、強い振りからは減る
    const change = (amplitude: number) => energyOf(small, beatOf(small, { ...initialState(small), swing: amplitude * DEG })).change;
    expect([Math.sign(change(200)), Math.sign(change(320))]).toEqual([1, -1]);
  });
});

describe('止まる理由（ESC-04・ENG-06）', () => {
  /** 止まるまで進める。止まった後の Step は、状態も履歴も変えない。 */
  const stopOf = (movement: MechanicalMovement): { reason: StopReason; beats: number } => {
    const session = createSession(movement);
    let reason = session.step();
    for (let i = 0; reason === null && i < 10_000; i += 1) reason = session.step();
    if (reason === null) throw new Error('止まりません');
    const { current, latest } = session;
    expect([session.step(), session.current === current, session.latest]).toEqual([reason, true, latest]);
    expect(inspect(movement, current.state)).toMatchObject({ stopped: reason, dailyRate: null });
    expect(inspect(movement, current.state).bodies.every(({ turnsPerSecond }) => turnsPerSecond === 0)).toBe(true);
    return { reason, beats: current.state.beat };
  };
  const spring = (torque: number) => ({ torqueFull: torque, torqueEmpty: torque });

  it('解放の角度に届かない。境目は、振り石がアンクルに触れる角度', () => {
    expect(stopOf(variant({ balance: { amplitude: 10 } }))).toEqual({ reason: 'unlock-not-reached', beats: 0 });
    expect(stopOf(variant({ balance: { amplitude: 25.999 } })).reason).toBe('unlock-not-reached');
    expect(stopOf(variant({ fork: { unlockRatio: 10 }, balance: { amplitude: 26.001 } })).reason).toBe('unlock-blocked');
  });

  it('ちょうど触れる角度からなら解放でき、少しでも手前なら届かない', () => {
    for (let liftAngle = 2; liftAngle <= 180; liftAngle += 1) {
      const from = (amplitude: number) => {
        const movement = variant({ fork: { liftAngle, unlockAngle: 1, unlockRatio: 0 }, balance: { amplitude } });
        const beat = beatFrom(movement, initialState(movement));
        return typeof beat === 'string' ? beat : 'ok';
      };
      const touch = liftAngle / 2;
      expect([liftAngle, from(touch - 1e-6), from(touch), from(touch + 1e-6)]).toEqual([liftAngle, 'unlock-not-reached', 'ok', 'ok']);
    }
  });

  it('解放の抵抗を越えられない', () => {
    expect(stopOf(variant({ fork: { unlockRatio: 0.3 }, balance: { amplitude: 27 } }))).toEqual({ reason: 'unlock-blocked', beats: 0 });
  });

  it('衝撃の区間を抜けられない。止まってもゼンマイは切れていないので、トルクは残る', () => {
    // 見本の満巻きの 1/200 のトルク。ガンギ車は、弱い力でもすぐ落ちる軽さにする
    const weak = variant({ spring: spring(4e-5), wheel: { inertia: 1e-16 } });
    const { reason, beats } = stopOf(weak);
    expect(reason).toBe('impulse-incomplete');
    expect(beats).toBeGreaterThan(100); // 摩擦で少しずつ振り角が下がってから止まる
    expect(inspect(weak, { ...initialState(weak), swing: 26.1 * DEG }).springTorque).toBe(4e-5);
  });

  it('振り当たりになる強さでは、計算できない動きになる前に止める', () => {
    const strong = variant({ spring: spring(0.02), balance: { amplitude: 330 } });
    const session = createSession(strong);
    let reason = session.step();
    while (reason === null) reason = session.step();
    expect(reason).toBe('out-of-model');
    for (let at = session.oldest; at <= session.latest; at += 1) expect(Math.abs(session.record(at).state.swing) / DEG).toBeLessThanOrEqual(334);
    expect(Math.abs(session.current.state.swing) / DEG).toBeGreaterThan(330);
  });

  it('折り返しまでに落下が終わらなければ、計算できない動きとして止める', () => {
    expect(stopOf(variant({ wheel: { inertia: 1e-6 } }))).toEqual({ reason: 'out-of-model', beats: 0 });
  });

  it('けた違いの値でも、NaN や無限大の状態を作らず、理由を返す', () => {
    for (const torque of [1e-12, 1000]) {
      for (const inertia of [1e-18, 1]) {
        for (const quality of [1, 1e6]) {
          const beat = beatFrom(variant({ spring: spring(torque), balance: { inertia, quality } }), initialState(small));
          if (typeof beat !== 'string') expect([beat.seconds, beat.next.swing, beat.next.elapsed].every(Number.isFinite)).toBe(true);
        }
      }
    }
  });

  it('受け付ける範囲のどんな値でも、正しく 1 ビート進むか、理由を返す', () => {
    const random = randomNumbers(8);
    const log = (min: number, max: number) => min * (max / min) ** random();
    const edge = <T>(...values: T[]) => values[Math.floor(random() * values.length)]!;
    const seen = new Map<string, number>();
    for (let i = 0; i < 20_000; i += 1) {
      const liftAngle = edge(2, 52, 180, 2 + 178 * random());
      const unlockAngle = edge(1, liftAngle - 1, 1 + (liftAngle - 2) * random());
      const teeth = edge(1, 15, 20, 1000);
      const inertia = log(1e-18, 1);
      const beatsPerHour = Math.round(log(1, 1e6));
      const stiffness = inertia * ((Math.PI * beatsPerHour) / 3600) ** 2;
      const torque = Math.min(1000, Math.max(1e-12, (stiffness * log(1e-3, 1e6)) / GEAR_RATIO));
      const movement = variant({
        beatsPerHour,
        spring: { torqueFull: torque, torqueEmpty: torque },
        wheel: { teeth, inertia: Math.max(1e-18, inertia * log(1e-8, 1e-2)) },
        fork: { liftAngle, unlockAngle, unlockRatio: edge(0, log(1e-4, 10)), drop: Math.max(0.01, (180 / teeth) * edge(0.2, 0.999, random() * 0.999)), efficiency: edge(1, log(0.001, 1)) },
        balance: { inertia, quality: edge(1, log(1, 1e6)), amplitude: Math.max(1e-3, (360 - liftAngle / 2) * edge(1, random())) },
      });
      const beat = beatFrom(movement, initialState(movement));
      const result = typeof beat === 'string' ? beat : 'ok';
      seen.set(result, (seen.get(result) ?? 0) + 1);
      if (typeof beat === 'string') continue;
      const { impulse, unlock, friction, residual, change } = energyOf(movement, beat);
      // 衝撃の仕事が、折り返しのエネルギーの 1 億分の 1 より小さいビートは除く（ESC-02 の例外。4.5）
      const held = (stiffness * beat.start.swing ** 2) / 2;
      if (impulse >= 1e-8 * held) expect(Math.abs(residual) / impulse).toBeLessThan(1e-6);
      else seen.set('例外', (seen.get('例外') ?? 0) + 1);
      expect(Math.abs(residual) / (held + impulse + unlock + friction + Math.abs(change))).toBeLessThan(1e-13);
      for (const [at, { from }] of beat.segments.entries()) {
        const { progress, balance, bodies } = poseAt(movement, beat, from);
        expect(progress).toBeCloseTo([0, 0, 0, 1 - movement.escapement.fork.drop / (180 / teeth), 1][at]!, 6);
        expect([balance, beat.seconds, beat.next.swing, ...bodies].every(Number.isFinite)).toBe(true);
      }
    }
    for (const result of ['ok', 'unlock-not-reached', 'unlock-blocked', 'impulse-incomplete', 'out-of-model']) expect([result, (seen.get(result) ?? 0) > 100]).toEqual([result, true]);
    expect(seen.get('例外')).toBeGreaterThan(10);
  });

  it('トルクがヒゲゼンマイよりけた違いに強いときの理由は、計算をやめる境目の前後で変わらない', () => {
    // つり合う角度が 1e4 ラジアンを超えたら計算しない（4.4）。境目の手前では計算しても、同じ結果になる
    const reason = (rest: number, fork: Json, quality: number) => {
      const wheelTorque = rest * 1e-18 * (Math.PI / 10) ** 2;
      const movement = variant({
        beatsPerHour: 360,
        spring: spring(wheelTorque / GEAR_RATIO),
        wheel: { inertia: 1e-18 },
        fork: { liftAngle: 2, unlockAngle: 1, ...fork },
        balance: { inertia: 1e-18, quality, amplitude: 359 },
      });
      return beatFrom(movement, initialState(movement));
    };
    const strong = [9e3, 9.9e3, 1.01e4, 1e8, 1e16, 1e18]; // 1e16 では、計算すると角度が丸めで消える
    for (const quality of [1, 250]) {
      expect(strong.map((rest) => reason(rest, { unlockRatio: 1 }, quality))).toEqual(strong.map(() => 'unlock-blocked'));
      const push = { unlockRatio: 0, drop: 0.01, efficiency: 1 / 9 }; // 衝撃のトルクが、ガンギ車のトルクとほぼ同じになる
      expect(strong.map((rest) => reason(rest, push, quality))).toEqual(strong.map(() => 'out-of-model'));
    }
  });

  it('ちょうど触れる角度から始めても、計算が終わる', () => {
    const movement = variant({ balance: { amplitude: 26 }, fork: { unlockRatio: 0 } });
    const beat = beatFrom(movement, initialState(movement));
    expect(typeof beat === 'string' ? beat : beat.segments[0]!.seconds).toBe(0);
  });
});

describe('ビートの中の位置を、段階と割合で表す（5.3・5.9）', () => {
  it('どの段階の、どの割合に直しても、段階は変わらない', () => {
    const random = randomNumbers(21);
    for (const movement of [small, steady(18_000, 90), steady(36_000, 320)]) {
      for (const state of [initialState(movement), run(movement, 7)]) {
        const beat = beatOf(movement, state);
        for (let stage = 0; stage < 5; stage += 1) {
          const { from, seconds } = beat.segments[stage]!;
          for (const part of [0, 2 ** -53, 0.3512, random(), random(), 1 - 2 ** -53]) {
            const time = secondsOf(beat, { stage, part });
            expect(time).toBeCloseTo(from + seconds * part, 15);
            const place = placeOf(beat, time);
            expect([stage, part, place.stage, place.part]).toEqual([stage, part, stage, expect.closeTo(part, 6)]);
          }
          expect(placeOf(beat, from)).toEqual({ stage, part: 0 });
        }
        expect(placeOf(beat, beat.seconds)).toEqual({ stage: 4, part: 1 });
        expect(secondsOf(beat, { stage: 4, part: 1 })).toBe(beat.seconds);
        expect(secondsOf(beat, { stage: 1, part: 1 })).toBeLessThan(beat.segments[2]!.from);
      }
    }
    expect(() => secondsOf(beatOf(small), { stage: 5, part: 0 })).toThrow(RangeError);
  });
});

describe('履歴との組み合わせ（STP-02・AD-12）', () => {
  it('同じ状態から求め直した 1 ビートは、いつも同じ', () => {
    const session = createSession(small);
    for (let i = 0; i < 50; i += 1) session.step();
    const last = session.current.state;
    session.stepBack();
    expect(beatOf(small, session.current.state).next).toEqual(last);
    // 針を合わせても、輪列とテンプの動きは変わらない（UI-10）
    session.setHands(1);
    expect(beatOf(small, session.current.state)).toEqual({ ...beatOf(small, session.record(49).state), start: session.current.state, next: { ...last, hands: 1 } });
  });
});
