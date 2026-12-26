import { describe, expect, it } from 'vitest';
import {
  beatsLeft, breakable, changeFault, checkMovement, clockJumped, clockTime, createSession, DIAL_RANGE, DRIVES, handBody, initialState, inspect, isPaced, jumpingOf, type MechanicalMovement, type Movement, paceOf, quartzBeat, quartzClock, type QuartzMovement, quartzOf, restartCount, restoreState, setHands, settingOf, settingTurns, SNAGS, toNumber, type TrialChange
} from '../src/engine';
import { outlookOf } from '../src/explain';
import { LANGUAGES, tellHappening, TEXTS, type Text } from '../src/text';
import { handAngle } from '../src/ui/model/dial';
import { comparedWave, dashedPath } from '../src/ui/model/motor';
import { createPlayer, type QuartzPlayer } from '../src/ui/model/player';
import { lostAt } from '../src/ui/model/pulses';
import { storyOf } from '../src/ui/model/story';
import { altered, fixed, gear, type Json, mesh, part, randomNumbers, sample, without } from './helpers';

// 歯車の比が、針の速さと合わない時計（BLD-09・BLD-11、docs/architecture.md 5.22・AD-47）と、計算できない設定。

const clock = (change: (json: Json) => void): MechanicalMovement => altered('small-second', change) as MechanicalMovement;
const quartz = (change: (json: Json) => void): QuartzMovement => altered('quartz', change) as QuartzMovement;
const always = () => true;
/** 1 時間の中でのずれ（秒、−1,800〜1,800） */
const within = (seconds: number): number => ((((seconds + 1800) % 3600) + 3600) % 3600) - 1800;
/** 三番車を 74 歯にした時計。分針は 59 分 12 秒で 1 回転する */
const FAST = clock((json) => (part(json, 'third-wheel').teeth = 74));

/** 分針を、二番車から 1 対 997 で 8 回増やした軸に付けた時計。1 時間に 8 × 10²² 回ほど回る */
const WILD = clock((json) => {
  for (const link of json.connections) if (link.type === 'fixed') link.parts = link.parts.filter((id: string) => id !== 'minute-hand');
  let last = 'center-wheel';
  part(json, last).module = part(json, 'third-pinion').module = 0.001;
  for (let i = 0; i < 8; i += 1) {
    json.parts.push(gear(`small-${i}`, 1, 0.001), gear(`big-${i}`, 997, 0.001));
    json.connections.push(mesh(last, `small-${i}`), fixed(`small-${i}`, `big-${i}`));
    last = `big-${i}`;
  }
  json.connections.push(fixed('small-7', 'minute-hand'));
});

describe('時計の時刻は、分針の読み（BLD-09・AD-47）', () => {
  it('分針が 1 時間に回る数は、歯数の比。モデルでは、ちょうど 1', () => {
    expect([paceOf(FAST), isPaced(FAST)]).toEqual([{ num: 75n, den: 74n }, false]);
    for (const name of ['small-second', 'sweep-second', 'low-beat', 'eight-day', 'quartz'] as const) expect([paceOf(altered(name, () => {})), isPaced(altered(name, () => {}))]).toEqual([{ num: 1n, den: 1n }, true]);
    expect(toNumber(paceOf(WILD))).toBeGreaterThan(1e22);
  });

  /** 記録の初めの、時刻の数字と、分針の角度からの読みとの差（秒） */
  const gap = (movement: MechanicalMovement, state: ReturnType<typeof initialState>): number => {
    const { angle } = inspect(movement, state).hands.find(({ kind }) => kind === 'minute')!;
    return Math.abs(within(clockTime(movement, state) - angle * 10));
  };

  it('記録の境目では、時刻の数字が、分針の角度の読みと同じ。大きな比でも、桁が残る', () => {
    const next = randomNumbers(3);
    const some = Array.from({ length: 12 }, () => {
      const teeth = { 'center-wheel': 60 + Math.floor(next() * 40), 'third-wheel': 60 + Math.floor(next() * 40), 'fourth-pinion': 8 + Math.floor(next() * 5), 'cannon-pinion': 8 + Math.floor(next() * 5) };
      return clock((json) => {
        for (const [id, count] of Object.entries(teeth)) part(json, id).teeth = count;
      });
    });
    for (const movement of [...some, WILD]) {
      for (let i = 0; i < 20; i += 1) {
        const beat = Math.floor(next() * 1_000_000);
        const state = setHands({ ...initialState(movement), beat }, Math.floor(next() * 86_400_000));
        expect(clockTime(movement, state)).toBeGreaterThanOrEqual(0);
        expect(clockTime(movement, state)).toBeLessThan(86_400);
        expect(gap(movement, state)).toBeLessThan(1e-6);
      }
    }
  });

  it('案内の手順 4 のとおり: 74 歯で 1 日ぶん進めると、時刻は初めの 10:08:00 から 19 分 27.6 秒先になる', () => {
    const start = initialState(FAST);
    expect(clockTime(FAST, start)).toBeCloseTo(36_480, 9);
    expect(clockTime(FAST, { ...start, beat: 691_200 })).toBeCloseTo(36_480 + 1_167 + 21 / 37, 6); // 86,400 ÷ 74 秒
  });

  it('ビートの途中でも、時刻は、過ぎた時間の pace 倍だけ進み、次の記録の初めへ続く', () => {
    const slow = clock((json) => (part(json, 'center-wheel').teeth = 40)); // 分針は 2 倍の速さ
    expect(toNumber(paceOf(slow))).toBeCloseTo(2, 12);
    const state = { ...initialState(slow), beat: 1000 };
    const start = clockTime(slow, state);
    for (const share of [0.25, 0.5, 1]) expect(clockTime(slow, state, share) - start).toBeCloseTo((2 * share) / 8, 9);
    expect(clockTime(slow, state, 1)).toBeCloseTo(clockTime(slow, { ...state, beat: 1001 }), 9);
  });

  it('歯が飛んだ後も同じ。飛ぶ量は、分針の読みの秒数', () => {
    for (const mesh of [1, 2, 3]) {
      const session = createSession(FAST, { limit: 2 });
      session.setFault({ type: 'tooth', mesh }, false);
      for (let i = 0; i < 1500; i += 1) {
        session.step();
        if (i % 10 === 0) expect(gap(FAST, session.current.state)).toBeLessThan(1e-6);
      }
      const { seconds, every } = jumpingOf(FAST, session.current.state)!;
      const jumped = clockJumped(FAST, session.current.state);
      expect(jumped).toBeGreaterThan(0);
      expect(jumped / seconds).toBeCloseTo(Math.round(jumped / seconds), 9);
      // 同じ歯車の、モデルでの値と比べる。間隔は、公称の振動数での時間なので、倍率が掛からない
      const plain = altered('small-second', () => {}) as MechanicalMovement;
      const usual = jumpingOf(plain, changeFault(plain, initialState(plain), { type: 'tooth', mesh }))!;
      if (mesh === 3) expect([seconds / usual.seconds, every]).toEqual([expect.closeTo(75 / 74, 12), usual.every]);
    }
  });

  it('「実時間」は、押したときに時刻をそろえ、その後の歯車のずれも「合わせてからの進み」に入れる', () => {
    const player = createPlayer(FAST);
    player.setSpeed(1);
    for (let i = 0; i < 37; i += 1) player.step();
    player.advance(5, always);
    player.sync(45_296_000);
    player.advance(1e-9, always);
    expect(player.clock).toBeCloseTo(45_296, 3);
    for (let i = 0; i < 200; i += 1) player.advance(0.5, always);
    expect(player.ahead! / 100).toBeCloseTo(75 / 74 - 1, 3);
    expect(player.clock).toBeCloseTo(45_296 + 100 * (75 / 74), 1);
  });
});

describe('クオーツの、分針の速さの違う時計（BLD-09・QTZ-12）', () => {
  /** 三番車を 59 歯にする。分針は 60/59 倍の速さ */
  const odd = quartz((json) => (part(json, 'third-wheel').teeth = 59));
  const pace = 60 / 59;
  /** 図の分針の読み（秒） */
  const reading = (player: QuartzPlayer): number => handAngle(player.movement, 'minute', player.record.state.hands, player.pose.bodies[handBody(player.movement, 'minute')]!) * 10;

  it('時刻は、分針の読みより、0〜1 秒の pace 倍だけ先にいる。空振りしても同じ', () => {
    expect(toNumber(paceOf(odd))).toBeCloseTo(pace, 12);
    const next = randomNumbers(8);
    const player = createPlayer(odd) as QuartzPlayer;
    player.setAnimated(false);
    let missed = 0;
    for (let i = 0; i < 300; i += 1) {
      if (i % 40 === 20) player.setTrial({ type: 'battery', value: i % 80 === 20 ? 10 : 0 });
      if (i % 90 === 50) player.sync(Math.floor(next() * 86_400_000), false);
      if (player.motion !== 'idle') player.pause();
      player.step();
      // 収まる途中は、ローターの行き過ぎたぶんだけ、図の針が先に出る
      for (const stage of [0, 1, 4]) {
        player.goToStage(stage);
        const ahead = within(player.clock - reading(player));
        expect(ahead).toBeGreaterThan(-1e-3);
        expect(ahead).toBeLessThan(pace + 1e-3);
      }
      missed += 1 - player.beat.pulse.step;
    }
    expect(missed).toBeGreaterThan(20);
  });

  it('合わせると、分針の読みが、いまの時刻になる。針はミリ秒の整数で、URL の検査も通る', () => {
    const next = randomNumbers(21);
    for (const movement of [odd, quartz(() => {})]) {
      let state = initialState(movement);
      for (let i = 0; i < 200; i += 1) {
        const now = Math.floor(next() * 86_400_000);
        const beat = quartzBeat(movement, state);
        state = restartCount(movement, i % 3 === 0 ? beat.next : state, i % 3 === 0 ? 0 : next() * beat.seconds, now);
        const { hands } = state;
        expect([Number.isInteger(hands), hands % 1000 === 0 || movement === odd]).toEqual([true, true]);
        expect(Math.abs(quartzClock(movement, state, 0) - now / 1000)).toBeLessThan(6e-4);
        expect(restoreState(movement, state)).toEqual(state);
        state = quartzBeat(movement, state).next;
      }
      // 半端な針は、分針が 1 時間に 1 回転する時計では受け付けない
      const half = { ...initialState(movement), hands: 1500 };
      expect(restoreState(movement, half)).toEqual(movement === odd ? half : 'hands');
    }
  });

  it('針の遅れの秒数は、空振りの数の pace 倍。数も書く', () => {
    // 分針が 2 倍の速さの時計
    const double = quartz((json) => (part(json, 'third-pinion').teeth = 16));
    expect(toNumber(paceOf(double))).toBe(2);
    const told = (movement: QuartzMovement, text: Text): readonly string[] => {
      const player = createPlayer(movement) as QuartzPlayer;
      player.setAnimated(false);
      player.setTrial({ type: 'battery', value: 10 });
      const { happening: changed } = storyOf(player);
      for (let i = 0; i < 2; i += 1) player.step();
      expect(lostAt(player)).toBe(2);
      const { happening } = storyOf(player);
      return [...tellHappening(changed!, text), ...tellHappening(happening!, text)];
    };
    const [ja, en] = [told(double, TEXTS.ja).join(''), told(double, TEXTS.en).join(' ')];
    expect(ja).toContain('針は、空振りで 4 秒遅れています（2 回ぶん）。');
    expect(ja).toContain('針は、1 秒ごとに 2 秒ずつ遅れていきます。');
    expect(en).toContain('2 missed steps have put the hands 4 s behind.');
    expect(en).toContain('The hands fall behind by 2 seconds every second.');
    // モデルの文は、変わらない
    const usual = told(quartz(() => {}), TEXTS.ja).join('');
    expect(usual).toContain('針は、空振りで 2 秒遅れています。');
    expect(usual).toContain('針は、1 秒ごとに 1 秒ずつ遅れていきます。');
    expect(TEXTS.ja.meters.lostText('4', '2')).toBe('4 秒（2 回）');
    expect(Object.keys(LANGUAGES)).toHaveLength(2);
  });
});

describe('針合わせで回る歯車（P61・AD-36）', () => {
  const gears = (movement: Movement): readonly string[] | null => {
    const setting = settingOf(movement);
    return setting === null ? null : [...setting.gears].sort();
  };
  const MOTION_WORK = ['cannon-pinion', 'hour-wheel', 'minute-pinion', 'minute-wheel'];

  it('筒カナから、日の裏をたどって着く歯車だけ。力の道に付いた遊び車は回らない', () => {
    for (const name of ['small-second', 'sweep-second', 'low-beat', 'eight-day', 'quartz'] as const) expect([name, gears(altered(name, () => {}))]).toEqual([name, MOTION_WORK]);
    expect(gears(FAST)).toEqual(MOTION_WORK); // 分針の比だけが違っても、同じ
    const idle = clock((json) => {
      json.parts.push(gear('idle', 20));
      json.connections.push(mesh('third-wheel', 'idle', 10));
    });
    expect(gears(idle)).toEqual(MOTION_WORK);
    expect(settingTurns(idle, idle.bodies.findIndex(({ parts }) => parts.some(({ id }) => id === 'idle')), 3_600_000)).toBe(0);
    // 日の裏が無ければ、回るものも無い
    expect(gears(clock((json) => without(json, 'cannon-pinion', 'minute-wheel', 'minute-pinion', 'hour-wheel', 'hour-hand')))).toEqual([]);
  });

  it('時針の比が違う・12 時間で元の姿に戻らない・力の道の歯車とぶつかる機構では、針だけを合わせる', () => {
    const wrong: Readonly<Record<string, (json: Json) => void>> = {
      時針の比: (json) => (part(json, 'hour-wheel').teeth = 31),
      '12 時間で 17 と 1/7 回転': (json) => {
        json.parts.push(gear('idle', 7));
        json.connections.push(mesh('cannon-pinion', 'idle', 180));
      },
      // 筒カナからも、力を伝える二番カナからも、噛み合いで着く車
      力の道の歯車: (json) => {
        json.parts.push(gear('one', 30), gear('two', 28), gear('far', 10), gear('beside', 12));
        json.connections.push(fixed('far', 'beside'), mesh('cannon-pinion', 'one', 130), mesh('one', 'far', 220), mesh('center-pinion', 'two', 220), mesh('two', 'beside', 130));
      },
    };
    for (const [why, change] of Object.entries(wrong)) {
      const movement = clock(change);
      expect([why, gears(movement)]).toEqual([why, null]);
      // 針は合わせられる。歯車は、輪列の送りのほかには回らない
      expect(movement.bodies.map(({ index }) => settingTurns(movement, index, 3_600_000))).toEqual(movement.bodies.map(() => 0));
      const player = createPlayer(movement);
      player.setAnimated(false);
      player.sync(3_600_000, false);
      expect(player.clock).toBeCloseTo(3600, 3);
    }
    // 12 時間で 24 回転するなら、かまわない
    const fine = clock((json) => {
      json.parts.push(gear('idle', 5));
      json.connections.push(mesh('cannon-pinion', 'idle', 180));
    });
    expect(gears(fine)).toEqual(['cannon-pinion', 'hour-wheel', 'idle', 'minute-pinion', 'minute-wheel']);
  });
});

describe('歯が 1 枚だけの歯車（LAB-03）', () => {
  it('欠くことができない。URL の値でも断る', () => {
    const one = clock((json) => (part(json, 'third-wheel').teeth = 1));
    expect(breakable(one).map(({ gear: id }) => id)).toEqual(['barrel', 'center-wheel', 'fourth-wheel']);
    expect(() => changeFault(one, initialState(one), { type: 'tooth', mesh: 2 })).toThrow(RangeError);
    const plain = clock(() => {});
    const { faults } = changeFault(plain, initialState(plain), { type: 'tooth', mesh: 2 });
    expect(restoreState(one, { ...initialState(one), faults: faults! })).toBe('faults');
    expect(beatsLeft(one, initialState(one))).toBeGreaterThan(0);
  });
});

describe('クオーツの、計算できない設定（BLD-11）', () => {
  it('変えられた設定では、先の 100 ビートと、解説・電流の線に例外が無い。変えられなければ、何も変わらない', () => {
    const next = randomNumbers(34);
    const KEYS = [['coil', 'resistance'], ['coil', 'inductance'], ['coil', 'coupling'], ['stator', 'detent'], ['rotor', 'inertia'], ['rotor', 'load'], ['rotor', 'drag']] as const;
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    const change = (): TrialChange => {
      const type = pick(['battery', 'load', 'drive', 'alternate', 'snag', 'reset'] as const);
      if (type === 'reset') return { type };
      if (type === 'drive') return { type, value: pick(DRIVES) };
      if (type === 'snag') return { type, value: pick(SNAGS) };
      if (type === 'alternate') return { type, value: next() < 0.5 };
      return { type, value: Math.round(next() * DIAL_RANGE[type].most) };
    };
    let [made, refused, accepted] = [0, 0, 0];
    while (made < 12) {
      const json = sample('quartz');
      for (const [type, key] of KEYS) json.parts.find((each: Json) => each.type === type)[key] *= 2 ** ((next() - 0.5) * 3); // 1/2.8〜2.8 倍
      const result = checkMovement(json);
      if (!result.ok || result.movement.kind !== 'quartz') continue;
      made += 1;
      const { movement } = result;
      const player = createPlayer(movement) as QuartzPlayer;
      player.setAnimated(false);
      for (let i = 0; i < 25; i += 1) {
        player.goToStage(pick([0, 1, 4]));
        const before = [player.record.position, player.latest, player.record.state, player.seconds];
        player.setTrial(change());
        if (player.refused !== null) {
          refused += 1;
          expect([player.refused, player.record.position, player.latest, player.record.state, player.seconds]).toEqual(['pulse', ...before]);
        } else accepted += 1;
        for (const text of [TEXTS.ja, TEXTS.en]) {
          const { happening } = storyOf(player);
          if (happening !== null) expect(tellHappening(happening, text).join('')).not.toMatch(/NaN|undefined|Infinity/);
        }
        let { state } = player.record;
        expect(outlookOf(movement, state).draw.current).toBeGreaterThan(0);
        for (let count = 0; count < 100; count += 1) {
          const beat = quartzBeat(movement, state);
          if (count < 6) dashedPath(movement, comparedWave(movement, beat));
          state = beat.next;
        }
        expect(quartzOf(state).steps).toBeGreaterThanOrEqual(0);
        if (next() < 0.6) player.step();
        expect(player.refused === null || player.refused === 'pulse').toBe(true);
      }
    }
    expect([refused > 10, accepted > 200]).toEqual([true, true]);
  });

  it('比べる電流の線だけを計算できなければ、その線を省く', () => {
    const strong = quartz((json) => {
      Object.assign(part(json, 'coil'), { resistance: 6000, inductance: 3.15, coupling: 0.00564 });
      Object.assign(part(json, 'stator'), { detent: 1.08e-7 });
      Object.assign(part(json, 'rotor'), { inertia: 0.876e-12, load: 5.13e-8, drag: 1.36e-10 });
    });
    const player = createPlayer(strong) as QuartzPlayer;
    player.setAnimated(false);
    const line = () => dashedPath(strong, comparedWave(strong, player.beat));
    expect(line()).toMatch(/^M/);
    player.setTrial({ type: 'drive', value: 'narrow' }); // ふつうの電圧の、細いパルスは計算できない
    expect([player.refused, player.latest]).toEqual(['pulse', 0]);
    player.setTrial({ type: 'battery', value: 4 });
    player.setTrial({ type: 'drive', value: 'narrow' });
    expect([player.refused, player.latest, line()]).toEqual([null, 2, null]);
    player.setTrial({ type: 'battery', value: 0 }); // 電池だけを戻すこともできない
    expect([player.refused, player.latest]).toEqual(['pulse', 2]);
    player.setTrial({ type: 'reset' });
    expect([player.refused, line()]).toEqual([null, expect.stringMatching(/^M/)]);
  });
});
