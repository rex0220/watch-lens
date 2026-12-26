import { describe, expect, it } from 'vitest';
import { beatFrom, type Gear, initialState, inspect, type MechanicalMovement, poseAt, settingTurns, type State } from '../src/engine';
import { MECHANICAL_IDS, sampleMovement } from '../src/samples';
import { tellHappening, tellScene, TEXTS } from '../src/text';
import { handAngle } from '../src/ui/model/dial';
import { toothPhases } from '../src/ui/model/geometry';
import { slippedAngle, slips } from '../src/ui/model/look';
import { partDetails } from '../src/ui/model/part-details';
import { partRows } from '../src/ui/model/part-rows';
import { bodyKey, gearsOf } from '../src/ui/model/parts';
import { createPlayer, type MechanicalPlayer } from '../src/ui/model/player';
import { storyOf } from '../src/ui/model/story';
import { handBlurred, teethBlurred } from '../src/ui/model/whirl';
import { altered, CLOCK_IDS, fixed, gear, type Json, mesh, randomNumbers } from './helpers';

// 針を合わせるとき、日の裏の歯車も針と一緒に回る（UI-10、docs/architecture.md 5.20）。

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const always = () => true;
const { ja, en } = TEXTS;
/** 周期 period の中での、0 からのずれ */
const off = (value: number, period: number): number => Math.min(((value % period) + period) % period, period - (((value % period) + period) % period));
/** 角度の差（-180〜180°） */
const apart = (to: number, from: number): number => ((((to - from + 540) % 360) + 360) % 360) - 180;
const wrapped = (milliseconds: number): number => ((milliseconds % DAY) + DAY) % DAY;

const handBody = (movement: MechanicalMovement, kind: 'hour' | 'minute' | 'second'): number => movement.bodies.find(({ parts }) => parts.some((part) => part.type === 'hand' && part.kind === kind))!.index;
/** 日の裏の歯車と、その軸 */
const slipping = (movement: MechanicalMovement): readonly { readonly gear: Gear; readonly body: number }[] =>
  movement.bodies.flatMap((body) => gearsOf(body).flatMap((gear) => (slips(movement, gear) ? [{ gear, body: body.index }] : [])));
const gearNamed = (movement: MechanicalMovement, id: string) => slipping(movement).find(({ gear }) => gear.id === id)!;
/** 図に描く、歯車の角度 */
const drawn = (player: MechanicalPlayer, { gear, body }: { readonly gear: Gear; readonly body: number }): number => player.pose.bodies[body]! + slippedAngle(player.movement, gear, body, player.handsShown);
/** いまの時計の時刻より ahead ミリ秒だけ先に合わせる */
const setAhead = (player: MechanicalPlayer, ahead: number): void => player.sync(wrapped(Math.round(player.clock * 1000) + ahead));
type Id = (typeof MECHANICAL_IDS)[number];
/** まとめて進めて、止まった時計の状態。求めるのは 1 度だけ */
const kept = new Map<string, State>();
function skipped(id: Id, seconds: number): MechanicalPlayer {
  const key = `${id} ${seconds}`;
  const movement = sampleMovement(id);
  if (!kept.has(key)) {
    const player = createPlayer(movement);
    player.skip(seconds);
    while (player.motion === 'skip') player.advance(1 / 60, always);
    kept.set(key, player.record.state);
  }
  return createPlayer(movement, { opening: { state: kept.get(key)!, place: { stage: 0, part: 0 } } });
}
/** 15 分ぶん動かした時計。少し巻ける */
const used = (id: Id = 'small-second-1'): MechanicalPlayer => skipped(id, 900);
/** ゼンマイの切れた時計 */
const empty = (): MechanicalPlayer => skipped('small-second-1', 3 * 86_400);
const finish = (player: MechanicalPlayer): void => {
  for (let count = 0; player.setting; count += 1) {
    if (count > 400) throw new Error('針を合わせる動きが終わりません');
    player.advance(1 / 60, always);
  }
};

describe('歯車の角度（UI-10・AD-36）', () => {
  it.each(CLOCK_IDS)('%s: この求め方が正しい、3 つの条件を満たす', (id) => {
    const movement = sampleMovement(id);
    const { bodies, meshes, path } = movement;
    const minute = handBody(movement, 'minute');
    // 1. 分針の軸がある。2. 日の裏の層は、筒カナから、噛み合いと同じ軸をたどって着く歯車にちょうど一致する
    const reached = new Set(gearsOf(bodies[minute]!).flatMap(({ id: gear }) => (gear === 'cannon-pinion' ? [gear] : [])));
    for (let size = 0; size !== reached.size; ) {
      size = reached.size;
      for (const { gears, bodies: ends } of meshes) {
        for (const side of [0, 1] as const) {
          if (!reached.has(gears[side].id)) continue;
          const next = ends[side === 0 ? 1 : 0];
          if (next !== minute) for (const { id: gear } of gearsOf(bodies[next]!)) reached.add(gear); // 二番車の軸へは、滑るので伝わらない
        }
      }
    }
    expect(reached.size).toBeGreaterThan(1);
    expect(slipping(movement).map(({ gear }) => gear.id).sort()).toEqual([...reached].sort());
    // 3. 針を 12 時間進めると、どの軸も整数回だけ回る
    const turns = Object.fromEntries(slipping(movement).map(({ gear, body }) => [gear.id, settingTurns(movement, body, 12 * HOUR)]));
    for (const each of Object.values(turns)) expect(off(each, 1)).toBeLessThan(1e-9);
    expect(turns['cannon-pinion']).toBeCloseTo(12, 9);
    expect(turns['minute-wheel']).toBeCloseTo(-4, 9);
    expect(turns['hour-wheel']).toBeCloseTo(1, 9);
    // 力の道の歯車は、筒カナと同じ軸にあっても滑らない
    expect(slipping(movement).filter(({ body }) => path.includes(body)).map(({ gear }) => gear.id)).toEqual(['cannon-pinion']);
  });

  it('ストップウォッチには、滑る歯車が無い', () => {
    expect(slipping(sampleMovement('stopwatch-1'))).toEqual([]);
  });

  it.each(CLOCK_IDS)('%s: どれだけ合わせても、歯と谷がそろい、針と歯車の角度の差が変わらない', (id) => {
    const movement = sampleMovement(id);
    const random = randomNumbers(160);
    const phases = toothPhases(movement);
    const beat = beatFrom(movement, used(id).record.state);
    if (typeof beat === 'string') throw new Error(beat);
    const ties = [['minute', gearNamed(movement, 'cannon-pinion')], ['hour', gearNamed(movement, 'hour-wheel')]] as const;
    for (let i = 0; i < 300; i += 1) {
      const hands = random() * DAY;
      const pose = poseAt(movement, beat, random() * beat.seconds);
      const angle = (gear: Gear, body: number): number => pose.bodies[body]! + slippedAngle(movement, gear, body, hands) + (phases.get(gear.id) ?? 0);
      for (const { gears, bodies, angle: toward } of movement.meshes) {
        const [a, b] = [((toward - angle(gears[0], bodies[0])) * gears[0].teeth) / 360, ((toward + 180 - angle(gears[1], bodies[1])) * gears[1].teeth) / 360];
        expect(off(a + b - 0.5, 1)).toBeLessThan(1e-9);
      }
      for (const [kind, { gear, body }] of ties) {
        const turned = pose.bodies[body]!;
        const gap = handAngle(movement, kind, hands, turned) - (turned + slippedAngle(movement, gear, body, hands));
        expect(off(gap - handAngle(movement, kind, 0, 0), 360)).toBeLessThan(1e-7);
      }
    }
  });
});

describe('けた違いの比の歯車（BLD-09、付録 B.37 の A2）', () => {
  /** 筒カナと同じ軸から、997 対 1 で 7 回増やした、日の裏の輪列 */
  const wild = altered('small-second', (json) => {
    json.parts.push(gear('a0', 997, 0.001));
    json.connections.find(({ type, parts }: Json) => type === 'fixed' && parts.includes('cannon-pinion')).parts.push('a0');
    for (let i = 1; i <= 7; i += 1) {
      json.parts.push(gear(`b${i}`, 1, 0.001), gear(`a${i}`, 997, 0.001));
      json.connections.push(mesh(`a${i - 1}`, `b${i}`), fixed(`b${i}`, `a${i}`));
    }
  }) as MechanicalMovement;

  it('針を合わせた後も、合わせている途中も、どの噛み合いの歯と谷もそろう', () => {
    const phases = toothPhases(wild);
    const beat = beatFrom(wild, initialState(wild));
    if (typeof beat === 'string') throw new Error(beat);
    expect(slipping(wild).map(({ gear: { id } }) => id)).toContain('a7');
    const pose = poseAt(wild, beat, 0);
    for (const hands of [1000, 1, 12 * HOUR, DAY - 1, 123.456, 86_399_999.9]) {
      const angle = (each: Gear, body: number): number => pose.bodies[body]! + slippedAngle(wild, each, body, hands) + (phases.get(each.id) ?? 0);
      for (const { gears, bodies, angle: toward } of wild.meshes) {
        const [a, b] = [((toward - angle(gears[0], bodies[0])) * gears[0].teeth) / 360, ((toward + 180 - angle(gears[1], bodies[1])) * gears[1].teeth) / 360];
        expect([hands, gears.map(({ id }) => id), off(a + b - 0.5, 1) < 1e-9]).toEqual([hands, gears.map(({ id }) => id), true]);
      }
    }
    // 1 秒ぶんの余りは、分数で求めた値と同じ。7 段目は 997 の 7 乗 ÷ 3,600 回転
    const seventh = slippedAngle(wild, gearNamed(wild, 'a7').gear, gearNamed(wild, 'a7').body, 1000);
    expect(off(seventh - (-Number(997n ** 7n % 3600n) / 3600) * 360, 360)).toBeLessThan(1e-9);
  });
});

describe('針を合わせる動き（UI-10・P39）', () => {
  it.each(CLOCK_IDS)('%s: 合わせても、輪列・テンプ・残量・経過時間は、合わせなかった時計と同じ', (id) => {
    const [set, plain] = [used(id), used(id)];
    setAhead(set, 5 * HOUR);
    plain.setSpeed(1);
    plain.run();
    for (let i = 0; i < 250; i += 1) {
      set.advance(1 / 60, always);
      plain.advance(1 / 60, always);
      expect(set.pose).toEqual(plain.pose);
      const { hands: _, ...rest } = set.record.state;
      const { hands: before, ...others } = plain.record.state;
      expect([rest, before]).toEqual([others, 0]);
    }
    expect(set.setting).toBe(false);
  });

  it('ゼンマイの切れた時計でも、針と日の裏の歯車だけが回る', () => {
    const player = empty();
    expect(player.stopped).toBe('mainspring-empty');
    const [{ movement }, before] = [player, player.pose];
    const cannon = gearNamed(movement, 'cannon-pinion');
    const start = drawn(player, cannon);
    setAhead(player, 2 * HOUR + 10 * 60_000);
    expect([player.motion, player.moving, player.setting]).toEqual(['idle', true, true]);
    player.advance(0.5, always);
    expect(Math.abs(apart(drawn(player, cannon), start))).toBeGreaterThan(1);
    expect(player.pose).toEqual(before);
    finish(player);
    player.advance(1 / 60, always);
    expect(player.moving).toBe(false);
    expect(apart(drawn(player, cannon), start)).toBeCloseTo(60, 6);
    expect(player.pose).toEqual(before);
  });

  it('近いほうへ回り、分針 6 周を超えない。差が無ければ動かない。長さは 1 周 0.6 秒で、短くても 0.8 秒', () => {
    const at = (ahead: number): MechanicalPlayer => {
      const player = used();
      player.moveTo(0);
      // 履歴の位置を動かしたので、いまの時刻を整数のミリ秒にそろえてから、差を付ける
      player.setAnimated(false);
      player.sync(HOUR);
      player.pause();
      player.setAnimated(true);
      player.sync(wrapped(HOUR + ahead));
      return player;
    };
    const cases = [
      [0, 0], [60_000, 60_000], [-60_000, -60_000], [HOUR, HOUR], [-2 * HOUR, -2 * HOUR], [5.5 * HOUR, 5.5 * HOUR],
      [6 * HOUR + 1, -6 * HOUR + 1], [7 * HOUR, -5 * HOUR], [12 * HOUR, 0], [12 * HOUR + 1000, 1000], [18 * HOUR - 1, 6 * HOUR - 1], [23 * HOUR, -HOUR],
    ] as const;
    for (const [ahead, way] of cases) {
      const player = at(ahead);
      const to = player.record.state.hands;
      if (way === 0) {
        expect([ahead, player.setting, player.handsShown]).toEqual([ahead, false, to]);
        continue;
      }
      const from = to - way;
      const length = Math.max(0.8, (0.6 * Math.abs(way)) / HOUR);
      expect(player.handsShown).toBeCloseTo(from, 6);
      let passed = 0;
      for (const share of [1 / 4, 1 / 2, 3 / 4]) {
        player.advance(length * share - passed, always);
        passed = length * share;
        expect(player.handsShown).toBeCloseTo(from + way * { [1 / 4]: 5 / 32, [1 / 2]: 1 / 2, [3 / 4]: 27 / 32 }[share]!, 3);
      }
      player.advance(length * 0.25 - 0.001, always);
      expect([ahead, player.setting]).toEqual([ahead, true]);
      player.advance(0.002, always);
      expect([ahead, player.setting, player.handsShown]).toEqual([ahead, false, to]);
    }
    // ちょうど 6 時間なら、どちらへ回してもよいが、6 周を超えない
    const half = at(6 * HOUR);
    expect(Math.abs(half.handsShown - half.record.state.hands)).toBe(6 * HOUR);
  });

  it.each([60, 50, 144])('毎秒 %i 回に分けて進めても、決めた長さちょうどで終わる。次の描画で、すべて止まる', (fps) => {
    for (const hours of [2, 5, 4.5]) {
      const player = used();
      setAhead(player, hours * HOUR);
      player.pause();
      const frames = Math.round(hours * 0.6 * fps);
      for (let i = 0; i < frames - 1; i += 1) player.advance(1 / fps, always);
      expect(player.setting).toBe(true);
      player.advance(1 / fps, always);
      expect([fps, hours, player.setting, player.handsShown]).toEqual([fps, hours, false, player.record.state.hands]);
      player.advance(1 / fps, always);
      expect([player.moving, player.settingSpeed]).toEqual([false, 0]);
    }
  });

  it('午前 0 時をまたいでも、近いほうへ回る', () => {
    const player = used();
    player.setAnimated(false);
    player.sync(DAY - 10 * 60_000);
    player.pause();
    player.setAnimated(true);
    player.sync(10 * 60_000);
    expect(Math.abs(player.handsShown - player.record.state.hands)).toBeCloseTo(20 * 60_000, 6);
  });

  it('settingSpeed は、前の描画から handsShown が進んだ速さ。12 時間の付け替えは入れない', () => {
    const player = used();
    setAhead(player, -4 * HOUR);
    expect(player.settingSpeed).toBe(0);
    for (let i = 0; player.setting; i += 1) {
      const before = player.handsShown;
      player.advance(0.1, always);
      expect(player.settingSpeed).toBeCloseTo((player.handsShown - before) / 0.1, 3);
      if (i !== 10) continue;
      // 途中で、12 時間の境をまたぐ時刻へ合わせ直す。姿は変わらないので、速さも、すぐには変えない
      const speed = player.settingSpeed;
      setAhead(player, 11 * HOUR);
      expect(player.settingSpeed).toBe(speed);
    }
  });

  it('途中でもう一度合わせても、針と歯車の姿がつながる', () => {
    const { movement } = used();
    for (const next of [3 * HOUR, 9.7 * HOUR, 22 * HOUR]) {
      const player = used();
      setAhead(player, 5 * HOUR);
      player.advance(1.1, always);
      const before = slipping(movement).map((each) => drawn(player, each));
      const hands = (['hour', 'minute'] as const).map((kind) => handAngle(movement, kind, player.handsShown, player.pose.bodies[handBody(movement, kind)]!));
      player.sync(next);
      slipping(movement).forEach((each, i) => expect(apart(drawn(player, each), before[i]!)).toBeCloseTo(0, 6));
      (['hour', 'minute'] as const).forEach((kind, i) => expect(apart(handAngle(movement, kind, player.handsShown, player.pose.bodies[handBody(movement, kind)]!), hands[i]!)).toBeCloseTo(0, 6));
      finish(player);
      expect(player.handsShown).toBe(player.record.state.hands);
    }
  });
});

describe('動きの途中でほかの操作をしたとき（UI-10・5.20 の表）', () => {
  const middle = (): MechanicalPlayer => {
    const player = used();
    setAhead(player, 5 * HOUR);
    player.advance(0.5, always);
    return player;
  };
  const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

  it.each<[string, (player: MechanicalPlayer) => void]>([
    ['Pause', (player) => player.pause()],
    ['Pause の後の Run', (player) => (player.pause(), player.run())],
    ['速度', (player) => player.setSpeed(0.1)],
    ['巻く', (player) => player.wind()],
    ['つまみ', (player) => player.setFault({ type: 'knob', knob: 'magnet', level: 5 })],
    ['歯を欠く', (player) => player.setFault({ type: 'tooth', mesh: 1 })],
    ['アンクルを外す', (player) => player.setFault({ type: 'remove', part: 'fork' })],
    ['コハゼを外す', (player) => player.setFault({ type: 'remove', part: 'click' })],
    ['「眺める」を出る', (player) => player.setTimed(false)],
  ])('%s: 飛ばずに続けて、合わせた先で終わる', (_, operate) => {
    const player = middle();
    const { handsShown } = player;
    const { hands } = player.record.state;
    operate(player);
    expect([player.setting, player.moving, player.record.state.hands]).toEqual([true, true, hands]);
    near(player.handsShown, handsShown);
    finish(player);
    expect(player.handsShown).toBe(hands);
  });

  it.each<[string, (player: MechanicalPlayer) => void]>([
    ['Step', (player) => (player.pause(), player.step())],
    ['Step Back', (player) => (player.pause(), player.stepBack())],
    ['次の段階', (player) => (player.pause(), player.nextStage())],
    ['前の段階', (player) => (player.pause(), player.previousStage())],
    ['段階', (player) => (player.pause(), player.goToStage(2))],
    ['1 ビートの中', (player) => (player.pause(), player.moveTo(0.3))],
    ['履歴', (player) => player.seek(0)],
    ['まとめて進める', (player) => (player.pause(), player.skip(60))],
    ['Reset', (player) => player.reset()],
    ['動きを減らす', (player) => player.setAnimated(false)],
  ])('%s: 動きをやめて、その操作の後の姿になる', (_, operate) => {
    const player = middle();
    operate(player);
    expect([player.setting, player.settingSpeed, player.handsShown]).toEqual([false, 0, player.record.state.hands]);
    // 設定を戻しても、続きは出さない
    player.setAnimated(true);
    expect(player.setting).toBe(false);
  });

  it('でたらめな順に操作しても、針は、合わせ直したときのほかは飛ばず、いまの記録の時刻で終わる', () => {
    const random = randomNumbers(30);
    const player = used();
    const keeps: readonly ((player: MechanicalPlayer) => void)[] = [(each) => each.pause(), (each) => each.run(), (each) => each.setSpeed(random() < 0.5 ? 1 : 0.1), (each) => each.wind(), (each) => each.setFault({ type: 'knob', knob: 'magnet', level: Math.floor(random() * 6) })];
    const ends: readonly ((player: MechanicalPlayer) => void)[] = [(each) => each.step(), (each) => each.stepBack(), (each) => each.seek(Math.floor(random() * (each.latest + 1))), (each) => each.nextStage(), (each) => each.moveTo(random()), (each) => each.skip(60), (each) => each.reset()];
    const count = { kept: 0, ended: 0, again: 0 };
    for (let i = 0; i < 3000; i += 1) {
      const [was, shown, hands] = [player.setting, player.handsShown, player.record.state.hands];
      const pick = random();
      if (pick < 0.25) {
        player.sync(random() * DAY);
        expect(off(player.handsShown - shown, 12 * HOUR)).toBeLessThan(1e-3);
        count.again += was ? 1 : 0;
      } else if (pick < 0.8) {
        keeps[Math.floor(random() * keeps.length)]!(player);
        if (was) {
          expect([player.setting, player.handsShown, player.record.state.hands]).toEqual([true, shown, hands]);
          count.kept += 1;
        }
      } else {
        ends[Math.floor(random() * ends.length)]!(player);
        expect([player.setting, player.settingSpeed, player.handsShown]).toEqual([false, 0, player.record.state.hands]);
        count.ended += was ? 1 : 0;
      }
      for (let k = Math.floor(random() * 4); k > 0; k -= 1) player.advance(random() * 0.3, always);
      if (!player.setting) expect(player.handsShown).toBe(player.record.state.hands);
    }
    for (const each of Object.values(count)) expect(each).toBeGreaterThan(100);
  });

  it('「戻す」と「故障の前へ戻る」: やめて、戻した時計の針になる', () => {
    for (const what of ['fork', 'all'] as const) {
      const player = used();
      player.setFault({ type: 'remove', part: 'fork' });
      setAhead(player, 5 * HOUR);
      player.advance(0.5, always);
      player.restore(what);
      expect([player.setting, player.handsShown, player.record.state.hands]).toEqual([false, 0, 0]);
    }
  });

  it('動きを減らす設定と、見せないと決めたときは、すぐに合わせ終わる', () => {
    const calm = used();
    calm.setAnimated(false);
    setAhead(calm, 5 * HOUR);
    const unseen = used();
    unseen.sync(0, false);
    for (const player of [calm, unseen]) expect([player.setting, player.handsShown]).toEqual([false, player.record.state.hands]);
  });

  it('秒針と時計の時刻は、押したときに合わせ終わっている（P38）', () => {
    const player = used();
    player.sync(3 * HOUR + 25_000);
    expect(player.setting).toBe(true);
    expect(player.clock).toBeCloseTo(3 * 3600 + 25, 3);
    expect(player.syncedAt).toBe(3 * 3600 + 25);
  });

  it('記録は 1 件。時計を進める前なら、1 回の Step Back で、押す前の位置と針に戻る（STP-02）', () => {
    const player = used();
    player.moveTo(0.4);
    const [{ position, state }, seconds] = [player.record, player.seconds];
    const cannon = gearNamed(player.movement, 'cannon-pinion');
    const angle = drawn(player, cannon);
    setAhead(player, 5 * HOUR);
    expect(player.record.position).toBe(position + 1);
    player.pause();
    player.advance(0.4, always); // 針だけが動いた。時計は進んでいない
    expect(player.setting).toBe(true);
    player.stepBack();
    expect([player.record.position, player.record.state, player.seconds, player.setting]).toEqual([position, state, seconds, false]);
    expect(apart(drawn(player, cannon), angle)).toBeCloseTo(0, 9);
  });

  it('時計が進んだ後は、進んだビートから順に戻り、針合わせを取り消したところで、押す前の針に戻る（STP-02）', () => {
    const player = used();
    const { position, state } = player.record;
    setAhead(player, 5 * HOUR);
    player.advance(0.5, always);
    player.pause();
    expect(player.record.position).toBeGreaterThan(position + 1);
    const seen: number[] = [];
    for (let i = 0; player.record.position > position && i < 20; i += 1) {
      player.stepBack();
      while (player.moving) player.advance(1 / 60, always);
      seen.push(player.handsShown);
    }
    expect(player.record.state).toEqual(state);
    expect(new Set(seen.slice(0, -1)).size).toBe(1);
    expect([seen.at(-2) === state.hands, seen.at(-1)]).toEqual([false, state.hands]);
  });
});

describe('速すぎて歯を描けないとき（UI-10・5.17）', () => {
  /** 動きの間の、歯を描いたコマの最大の動き（歯）と、隠したコマの数 */
  const watched = (player: MechanicalPlayer, fps: number): { most: number; hidden: number } => {
    const { movement } = player;
    const list = slipping(movement).map((each) => ({ ...each, last: drawn(player, each) }));
    const result = { most: 0, hidden: 0 };
    for (let count = 0; player.setting && count < 400; count += 1) {
      player.advance(1 / fps, always);
      for (const each of list) {
        const now = drawn(player, each);
        const moved = (Math.abs(apart(now, each.last)) * each.gear.teeth) / 360;
        each.last = now;
        if (teethBlurred(movement, each.body, each.gear.teeth, player.pose, player, true)) result.hidden += 1;
        else result.most = Math.max(result.most, moved);
      }
    }
    return result;
  };
  const setBy = (ahead: number, loose = false, id: Id = 'small-second-1'): MechanicalPlayer => {
    const player = used(id);
    if (loose) player.setFault({ type: 'remove', part: 'fork' });
    setAhead(player, ahead);
    return player;
  };
  const longest = (id: Id, sign: 1 | -1, loose: boolean): MechanicalPlayer => setBy(sign * (6 * HOUR - 1000), loose, id);

  it.each(CLOCK_IDS)('%s: 毎秒 60 回なら、いちばん長い動きでも歯が消えず、1 コマに 0.42 歯まで', (id) => {
    for (const sign of [1, -1] as const) {
      const { most, hidden } = watched(longest(id, sign, false), 60);
      expect(hidden).toBe(0);
      expect(most).toBeGreaterThan(0.4);
      expect(most).toBeLessThan(0.42);
    }
  });

  it.each(CLOCK_IDS)('%s: アンクルを外した時計では、輪列の回転と足して決める。逆向きなら打ち消し合う', (id) => {
    const same = watched(longest(id, 1, true), 60);
    expect(same.hidden).toBeGreaterThan(0);
    expect(same.most).toBeLessThan(0.53);
    const against = watched(longest(id, -1, true), 60);
    expect(against.hidden).toBe(0);
    expect(against.most).toBeLessThan(0.42);
  });

  it('描画が遅いときも、半歯より大きく動くコマでは、歯を描かない', () => {
    for (const fps of [30, 20]) {
      for (const loose of [false, true]) {
        const { most, hidden } = watched(longest('small-second-1', 1, loose), fps);
        expect(hidden).toBeGreaterThan(0);
        expect(most).toBeLessThan(0.53);
      }
    }
  });

  it('どれだけ合わせても、減速しているときも、動いた量で決める', () => {
    for (const fps of [30, 20]) {
      for (let minutes = 1; minutes < 360; minutes += 4) expect([fps, minutes, watched(setBy(minutes * 60_000), fps).most < 0.53]).toEqual([fps, minutes, true]);
      for (const minutes of [73, 98]) expect(watched(setBy(minutes * 60_000), fps).most).toBeLessThan(0.53);
    }
  });

  it('終わる直前の描画が遅れても、そのコマは歯と針を描かず、次の描画で元に戻る', () => {
    const player = setBy(80 * 60_000);
    const { movement } = player;
    const cannon = gearNamed(movement, 'cannon-pinion');
    const blurred = () => [teethBlurred(movement, cannon.body, cannon.gear.teeth, player.pose, player, true), handBlurred(movement, cannon.body, 'minute', player.pose, player, true)];
    for (let i = 0; i < 30; i += 1) player.advance(1 / 60, always);
    player.pause();
    const before = drawn(player, cannon);
    player.advance(0.3, always); // 筒カナは 4 歯ぶん進み、合わせ終わる
    expect(Math.abs(apart(drawn(player, cannon), before))).toBeGreaterThan(100);
    expect([player.setting, player.moving, blurred()]).toEqual([false, true, [true, true]]);
    player.advance(1 / 60, always);
    expect([player.setting, player.moving, player.settingSpeed, blurred()]).toEqual([false, false, 0, [false, false]]);
  });

  it('時間の過ぎない描画では、歯の描き方が変わらない', () => {
    const player = longest('small-second-1', 1, false);
    player.advance(1.8, always);
    player.advance(0.05, always);
    const speed = player.settingSpeed;
    expect(speed).toBeGreaterThan(0);
    player.advance(0, always);
    expect(player.settingSpeed).toBe(speed);
  });

  it('二番車とそのカナ、秒針は、針合わせの速さでは消えない', () => {
    const player = longest('small-second-1', 1, false);
    player.advance(1.8, always); // いちばん速いところ
    player.advance(0.1, always); // 遅い描画
    const { movement, pose } = player;
    const center = handBody(movement, 'minute');
    expect(teethBlurred(movement, center, 10, pose, player, true)).toBe(true);
    for (const gear of gearsOf(movement.bodies[center]!).filter((each) => !slips(movement, each))) expect(teethBlurred(movement, center, gear.teeth, pose, player, slips(movement, gear))).toBe(false);
    expect(handBlurred(movement, handBody(movement, 'second'), 'second', pose, player)).toBe(false);
  });
});

describe('部品の値（UI-05・UI-08）', () => {
  const rowsOf = (player: MechanicalPlayer, text = ja) => partRows(player, inspect(player.movement, player.record.state), text);
  const shown = (angle: number): string => `${(((Number(angle.toFixed(1)) % 360) + 360) % 360).toFixed(1)}°`;

  it('日の裏車と筒車の「角度」は、動きの途中でも図と同じ。回っている間だけ「動いている」になる', () => {
    for (const make of [used, empty]) {
      const player = make();
      const train = () => rowsOf(player).flatMap(({ outside: beyond, key, state }) => (beyond ? [] : [[key, state]]));
      const before = train();
      setAhead(player, 5 * HOUR);
      player.pause(); // 輪列を止めて、針合わせの動きだけを見る
      const { movement } = player;
      const outside = (['minute-wheel', 'hour-wheel'] as const).map((id) => gearNamed(movement, id));
      const look = () => outside.map((each) => rowsOf(player).find(({ key }) => key === bodyKey(each.body))!);
      const angles: string[] = [];
      for (let i = 0; i < 5; i += 1) {
        player.advance(0.3, always);
        look().forEach((row, k) => {
          expect(row).toMatchObject({ outside: true, state: 'turning', torque: '—', angle: shown(drawn(player, outside[k]!)) });
          angles.push(row.angle);
        });
      }
      expect(new Set(angles).size).toBe(angles.length);
      // 輪列の部品は、針合わせでは「動いている」にならない
      expect(train()).toEqual(before);
      finish(player);
      for (const [k, row] of look().entries()) expect(row).toMatchObject({ state: 'still', angle: shown(drawn(player, outside[k]!)) });
    }
  });

  it('二番車の「角度」は、針を合わせても変わらない。回る速さに、針合わせのぶんは入れない', () => {
    const player = used();
    const key = bodyKey(handBody(player.movement, 'minute'));
    const before = rowsOf(player);
    setAhead(player, 5 * HOUR);
    player.pause();
    player.advance(1, always);
    const after = rowsOf(player);
    expect(after.find((row) => row.key === key)).toEqual(before.find((row) => row.key === key));
    expect(after.map(({ speed }) => speed)).toEqual(before.map(({ speed }) => speed));
  });

  it('二番車に付くのは「分針（筒カナに付く）」。ほかの針と、ストップウォッチの針の書き方は変えない', () => {
    const handsOf = (id: Id, text = ja): string[] => {
      const player = createPlayer(sampleMovement(id));
      const { movement } = player;
      return movement.bodies.flatMap((body) => partDetails(player, inspect(movement, player.record.state), bodyKey(body.index), text).facts.flatMap(({ label, value }) => (label === text.part.labels.hands ? [value] : [])));
    };
    for (const id of CLOCK_IDS) {
      expect(handsOf(id).sort()).toEqual(['分針（筒カナに付く）', '時針', '秒針'].sort());
      expect(handsOf(id, en).sort()).toEqual(['hour hand', 'minute hand (on the cannon pinion)', 'seconds hand']);
    }
    expect(handsOf('stopwatch-1').join()).not.toContain('筒カナ');
  });
});

describe('解説（UI-04・UI-10）', () => {
  /** 解説の欄に出る、いまの場面と、いまの状態になったわけ */
  const told = (player: MechanicalPlayer, text: typeof ja): readonly string[] => {
    const { scene, happening } = storyOf(player);
    return [tellScene(scene, text), ...(happening === null ? [] : tellHappening(happening, text))];
  };

  it('回っている間も、終わった後も、すでに合っているときも、履歴で戻ったときも、同じ文を出す。場面の文は、針が止まっているとは言わない', () => {
    for (const text of [ja, en]) {
      const set = text.happening.hands('21:00:00', 'works', true);
      const player = used();
      player.moveTo(0.05); // 静止の間
      player.sync(21 * HOUR);
      player.pause();
      const rest = told(player, text);
      expect([player.setting, rest.slice(1)]).toEqual([true, [set]]);
      expect(rest[0]).toContain(text === ja ? '輪列も止まって、針を進めていません' : 'the gear train stands still and is not moving the hands');
      player.advance(0.4, always);
      expect([player.setting, told(player, text)]).toEqual([true, rest]);
      finish(player);
      expect(told(player, text)).toEqual(rest);
      const { position } = player.record;
      player.sync(Math.round(player.clock * 1000)); // もう合っている
      player.pause();
      expect([player.setting, told(player, text)[1]]).toEqual([false, set]);
      player.step();
      player.advance(5, always);
      player.seek(position);
      expect([player.setting, told(player, text)[1]]).toEqual([false, set]);
    }
    expect([ja.scene.rest('出ヅメ', '284', '59', false), en.scene.rest('exit pallet', '284', '59', false)]).toEqual([
      'テンプが 284° の折り返しから戻ってきます。ガンギ車は出ヅメに止められ、輪列も止まって、針を進めていません。ゼンマイの力は、ガンギ車まで来て待っています。この段階は 59 ミリ秒で、振り石がアンクルに触れると終わります。',
      'The balance is swinging back from 284°. The exit pallet holds the escape wheel, so the gear train stands still and is not moving the hands. The force of the mainspring has come as far as the escape wheel and is waiting there. This stage lasts 59 ms and ends when the impulse jewel meets the pallet fork.',
    ]);
  });

  it('アンクルを外した時計では、速さに、針を合わせる動きを入れていないと書く', () => {
    for (const text of [ja, en]) {
      const noteOf = (loose: boolean): string | null => {
        const player = used();
        if (loose) player.setFault({ type: 'remove', part: 'fork' });
        setAhead(player, 5 * HOUR);
        player.advance(0.5, always);
        return partDetails(player, inspect(player.movement, player.record.state), bodyKey(gearNamed(player.movement, 'hour-wheel').body), text).note;
      };
      expect(noteOf(true)).toContain(text.part.notes.driven);
      expect(noteOf(false)).toBe(text.part.notes.outside);
    }
    expect([ja.parts.speedNowNote.includes('針を合わせるために回す動きは入れていません'), en.parts.speedNowNote.includes('leave out the turning that sets the hands')]).toEqual([true, true]);
  });

  it('文は、秒針も合わせることを書く。画面の名前は、画面の文字と同じ', () => {
    const say = (text: typeof ja) => text.happening.hands('21:00:00', 'works', true);
    expect(say(ja)).toBe('針を 21:00:00 に合わせました。合わせるときは、筒カナが滑り、日の裏の歯車も針と一緒に回ります（「重ねる」の「分解」で見えます）。秒針も合わせますが、実物のこのしくみではできません。');
    expect(say(en)).toBe('The hands were set to 21:00:00. Setting them makes the cannon pinion slip and turns the motion work too (see “Exploded” in “Overlay”). The seconds hand is set as well, which a real watch of this kind cannot do.');
    // 文の中の画面の名前が、画面の文字と同じ
    for (const text of [ja, en]) for (const name of [text.watch.views.skeleton, text.watch.stances.spread]) expect(say(text)).toContain(name);
  });
});
