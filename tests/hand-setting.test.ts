import { describe, expect, it } from 'vitest';
import { beatFrom, type Gear, inspect, type Movement, poseAt, settingTurns, type State } from '../src/engine';
import { SAMPLE_IDS, sampleMovement } from '../src/samples';
import { TEXTS } from '../src/text';
import { handAngle } from '../src/ui/model/dial';
import { toothPhases } from '../src/ui/model/geometry';
import { slippedAngle, slips } from '../src/ui/model/look';
import { partDetails } from '../src/ui/model/part-details';
import { partRows } from '../src/ui/model/part-rows';
import { bodyKey, gearsOf } from '../src/ui/model/parts';
import { createPlayer, type Player } from '../src/ui/model/player';
import { handBlurred, teethBlurred } from '../src/ui/model/whirl';
import { CLOCK_IDS, randomNumbers } from './helpers';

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

const handBody = (movement: Movement, kind: 'hour' | 'minute' | 'second'): number => movement.bodies.find(({ parts }) => parts.some((part) => part.type === 'hand' && part.kind === kind))!.index;
/** 日の裏の歯車と、その軸 */
const slipping = (movement: Movement): readonly { readonly gear: Gear; readonly body: number }[] =>
  movement.bodies.flatMap((body) => gearsOf(body).flatMap((gear) => (slips(movement, gear) ? [{ gear, body: body.index }] : [])));
const gearNamed = (movement: Movement, id: string) => slipping(movement).find(({ gear }) => gear.id === id)!;
/** 図に描く、歯車の角度 */
const drawn = (player: Player, { gear, body }: { readonly gear: Gear; readonly body: number }): number => player.pose.bodies[body]! + slippedAngle(player.movement, gear, body, player.handsShown);
/** いまの時計の時刻より ahead ミリ秒だけ先に合わせる */
const setAhead = (player: Player, ahead: number): void => player.sync(wrapped(Math.round(player.clock * 1000) + ahead));
type Id = (typeof SAMPLE_IDS)[number];
/** まとめて進めて、止まった時計の状態。求めるのは 1 度だけ */
const kept = new Map<string, State>();
function skipped(id: Id, seconds: number): Player {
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
const used = (id: Id = 'small-second-1'): Player => skipped(id, 900);
/** ゼンマイの切れた時計 */
const empty = (): Player => skipped('small-second-1', 3 * 86_400);
const finish = (player: Player): void => {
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
    expect(player.moving).toBe(false);
    expect(apart(drawn(player, cannon), start)).toBeCloseTo(60, 6);
    expect(player.pose).toEqual(before);
  });

  it('近いほうへ回り、分針 6 周を超えない。差が無ければ動かない。長さは 1 周 0.6 秒で、短くても 0.8 秒', () => {
    const at = (ahead: number): Player => {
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
      expect([ahead, player.setting, player.handsShown, player.settingSpeed]).toEqual([ahead, false, to, 0]);
    }
    // ちょうど 6 時間なら、どちらへ回してもよいが、6 周を超えない
    const half = at(6 * HOUR);
    expect(Math.abs(half.handsShown - half.record.state.hands)).toBe(6 * HOUR);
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

  it('settingSpeed は、handsShown の進む速さ', () => {
    const player = used();
    setAhead(player, -4 * HOUR);
    for (let i = 0; i < 20; i += 1) {
      player.advance(0.1, always);
      const [before, speed] = [player.handsShown, player.settingSpeed];
      player.advance(1e-5, always);
      expect((player.handsShown - before) / 1e-5 / speed).toBeCloseTo(1, 3);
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
  const middle = (): Player => {
    const player = used();
    setAhead(player, 5 * HOUR);
    player.advance(0.5, always);
    return player;
  };
  const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

  it.each<[string, (player: Player) => void]>([
    ['Pause', (player) => player.pause()],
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

  it.each<[string, (player: Player) => void]>([
    ['Step', (player) => (player.pause(), player.step())],
    ['Step Back', (player) => (player.pause(), player.stepBack())],
    ['次の段階', (player) => (player.pause(), player.nextStage())],
    ['前の段階', (player) => (player.pause(), player.previousStage())],
    ['段階', (player) => (player.pause(), player.goToStage(2))],
    ['1 ビートの中', (player) => (player.pause(), player.moveTo(0.3))],
    ['履歴', (player) => player.seek(0)],
    ['まとめて進める', (player) => (player.pause(), player.skip(60))],
    ['Run', (player) => (player.pause(), player.run())],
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
  const watched = (player: Player, fps: number): { most: number; hidden: number } => {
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
  const longest = (id: Id, sign: 1 | -1, loose: boolean): Player => {
    const player = used(id);
    if (loose) player.setFault({ type: 'remove', part: 'fork' });
    setAhead(player, sign * (6 * HOUR - 1000));
    return player;
  };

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

  it('二番車とそのカナ、秒針は、針合わせの速さでは消えない', () => {
    const player = longest('small-second-1', 1, false);
    player.advance(1.8, always); // いちばん速いところ
    player.advance(0.1, always); // 遅い描画
    const { movement, pose } = player;
    const center = handBody(movement, 'minute');
    expect(teethBlurred(movement, center, 10, pose, player, true)).toBe(true);
    for (const gear of gearsOf(movement.bodies[center]!).filter((each) => !slips(movement, each))) expect(teethBlurred(movement, center, gear.teeth, pose, player, slips(movement, gear))).toBe(false);
    expect(handBlurred(movement, handBody(movement, 'second'), pose, player)).toBe(false);
  });
});

describe('部品の値（UI-05・UI-08）', () => {
  const rowsOf = (player: Player, text = ja) => partRows(player, inspect(player.movement, player.record.state), text);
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
  it('回っている間も、終わった後も、すでに合っているときも、同じ文を出す。秒針も合わせることを書く', () => {
    const say = (text: typeof ja) => text.happening.hands('21:00:00');
    expect(say(ja)).toBe('針を 21:00:00 に合わせました。合わせるときは、筒カナが滑り、日の裏の歯車も針と一緒に回ります（「重ねる」の「分解」で見えます）。秒針も合わせますが、実物のこのしくみではできません。');
    expect(say(en)).toBe('The hands were set to 21:00:00. Setting them makes the cannon pinion slip and turns the motion work too (see “Exploded” in “Overlay”). The seconds hand is set as well, which a real watch of this kind cannot do.');
    // 文の中の画面の名前が、画面の文字と同じ
    for (const text of [ja, en]) for (const name of [text.watch.views.skeleton, text.watch.stances.spread]) expect(say(text)).toContain(name);
  });
});
