import { describe, expect, it } from 'vitest';
import { type Before, changeFault, type FaultChange, type Faults, initialState, jumpsAt, type Knob, KNOBS, type Lost, type MechanicalMovement, NO_FAULTS, restoreState, type State, turnedAt } from '../src/engine';
import { sampleMovement } from '../src/samples';
import { createPlayer, type MechanicalPlayer } from '../src/ui/model/player';
import { type Opened, openShared, shareText } from '../src/ui/model/shared-look';
import { storyOf } from '../src/ui/model/story';
import { listen, measureSounds, standardOf } from '../src/ui/model/timegrapher';
import { randomNumbers } from './helpers';

// 外した部品と欠けた歯を戻すこと、「故障の前へ戻る」（docs/architecture.md 5.19、AD-34）

const small = sampleMovement('small-second-1');
const always = () => true;
const knob = (name: Knob, level: number): FaultChange => ({ type: 'knob', knob: name, level });
const PARTS = ['tooth', 'fork', 'click'] as const;
const LOSE: Readonly<Record<Lost, FaultChange>> = { fork: { type: 'remove', part: 'fork' }, click: { type: 'remove', part: 'click' }, tooth: { type: 'tooth', mesh: 2 } };
const lost = ({ faults }: State, part: Lost): boolean => (part === 'tooth' ? faults?.tooth != null : faults?.[part] === true);

const make = (movement: MechanicalMovement = small, options: Parameters<typeof createPlayer>[1] = {}): MechanicalPlayer => {
  const player = createPlayer(movement, options);
  player.setAnimated(false);
  player.setSpeed(1);
  return player;
};
/** 動かす。1 回の描画は 1/50 秒 */
const played = (player: MechanicalPlayer, seconds: number): MechanicalPlayer => {
  for (let i = Math.round(seconds * 50); i > 0; i -= 1) player.advance(0.02, always);
  return player;
};
const ran = (player: MechanicalPlayer, seconds: number): MechanicalPlayer => {
  player.run();
  played(player, seconds).pause();
  return player;
};
const skipped = (player: MechanicalPlayer, seconds: number): MechanicalPlayer => {
  player.skip(seconds);
  while (player.motion !== 'idle') player.advance(0, always);
  return player;
};
/** 共有 URL に書いて、開く。必ず開ける */
const shared = (player: MechanicalPlayer): Opened => {
  const { look } = openShared('', 'both');
  const text = shareText('small-second-1', player, { ...look, mode: 'lab' }, 'both', 'fit')!;
  const opened = openShared(text, 'both');
  expect([text, opened.problem]).toEqual([text, null]);
  return opened;
};
/** いまの時計と、ビートの中の時刻 */
const watch = (player: MechanicalPlayer): readonly [State, number] => [player.record.state, player.seconds];
/** ビートの時間の、どれだけが過ぎたか */
const passed = (player: MechanicalPlayer): number => (player.beat === null ? 0 : player.seconds / player.beat.seconds);
const orders = <T>(list: readonly T[]): T[][] => (list.length === 0 ? [[]] : list.flatMap((first, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [first, ...rest])));
const deepFrozen = (value: unknown): boolean => typeof value !== 'object' || value === null || (Object.isFrozen(value) && Object.values(value).every(deepFrozen));

describe('外す前の時計に戻す（LAB-03・LAB-09）', () => {
  it('何度繰り返しても、外す直前と同じ状態・同じ時刻に戻る。その後は、初めから外さなかった時計と同じに動く', () => {
    for (const part of PARTS) {
      const player = ran(make(), 3.07);
      const before = watch(player);
      expect(passed(player)).toBeGreaterThan(0);
      for (let i = 0; i < 4; i += 1) {
        player.setFault(LOSE[part]);
        expect(player.record.losses.map((loss) => loss.part)).toEqual([part]);
        ran(player, 2 * i);
        player.restore(part);
        expect([part, ...watch(player)]).toEqual([part, ...before]);
        expect([player.motion, player.healthy, player.record.losses]).toEqual(['idle', null, []]);
      }
      ran(player, 5);
      const plain = ran(ran(make(), 3.07), 5);
      expect(player.record.state).toEqual(plain.record.state);
      expect(player.seconds).toBeCloseTo(plain.seconds, 12);
    }
  });

  it('「故障の前へ戻る」も同じ。続けて動かしても、同じ故障は入らない', () => {
    const player = ran(make(), 2.05);
    const before = watch(player);
    expect(player.healthy).toBeNull();
    player.setFault(knob('magnet', 5));
    ran(player, 1);
    player.setFault(LOSE.fork);
    ran(player, 1);
    const { position } = player.record;
    expect(player.healthy!.state).toEqual(before[0]);
    player.restore('all');
    expect(watch(player)).toEqual(before);
    expect([player.record.position, player.record.cause]).toEqual([position + 1, { type: 'restore', what: 'all', place: player.place }]);
    ran(player, 5);
    expect(player.record.state.faults).toBeUndefined();
    // 故障が無ければ、何もしない
    const kept = player.record;
    for (const what of [...PARTS, 'all'] as const) player.restore(what);
    expect(player.record).toBe(kept);
  });

  it('履歴の 1 件として足す。Step Back で押す前の位置に、Step でまた戻した先に移る', () => {
    const player = ran(make(), 1.09);
    player.setFault(LOSE.fork);
    ran(player, 0.71);
    const [out, { position }] = [watch(player), player.record];
    player.restore('fork');
    const back = watch(player);
    expect(player.latest).toBe(position + 1);
    player.stepBack();
    expect([player.record.position, ...watch(player)]).toEqual([position, ...out]);
    player.step();
    expect([player.record.position, ...watch(player)]).toEqual([position + 1, ...back]);
    // 過去の位置で戻すと、後の記録を捨てる（STP-04）
    ran(player, 3);
    player.seek(position - 1);
    player.restore('fork');
    expect([player.latest, player.record.state]).toEqual([position, back[0]]);
  });

  it('外す直前の記録が、上限を超えて捨てられた後でも戻せる', () => {
    const player = ran(make(), 3.07);
    const before = watch(player);
    player.setFault(LOSE.tooth);
    skipped(player, 86_400);
    expect(player.oldest).toBeGreaterThan(1000);
    const { position } = player.record;
    player.restore('tooth');
    expect(watch(player)).toEqual(before);
    player.stepBack();
    expect(player.record.position).toBe(position);

    const short = ran(make(small, { limit: 1 }), 1);
    const kept = watch(short);
    short.setFault(knob('magnet', 3));
    ran(short, 2);
    short.restore('all');
    expect(watch(short)).toEqual(kept);
  });

  it('3 つを、どの順で外して、どの順で戻しても、付けたままの部品と、ビートの中の位置を保つ', () => {
    for (const share of [0.1, 0.5, 0.95]) {
      const start = ran(make(), 1);
      start.moveTo(share);
      const [state, whole] = [start.record.state, passed(start)];
      for (const out of orders(PARTS)) {
        for (const back of orders(PARTS)) {
          const player = ran(make(), 1);
          player.moveTo(share);
          for (const part of out) player.setFault(LOSE[part]);
          const opened = make(small, { opening: shared(player).opening });
          // URL から開いた時計では、歯・アンクル・コハゼの順に外したことにする
          for (const [each, order] of [[player, out], [opened, PARTS]] as const) {
            let rest: readonly Lost[] = order;
            for (const part of back) {
              each.restore(part);
              rest = rest.filter((other) => other !== part);
              expect(each.record.state).toEqual(rest.reduce((now, other) => changeFault(small, now, LOSE[other]), state));
              expect(each.record.losses.map((loss) => loss.part)).toEqual(rest);
              expect(passed(each)).toBeCloseTo(whole, 12);
              const here = watch(each);
              each.stepBack();
              each.step();
              expect(watch(each)).toEqual(here);
            }
            expect(each.record.state).toEqual(state);
            expect(each.seconds).toBeCloseTo(start.seconds, 14);
          }
        }
      }
    }
  });

  it('ほかの故障は、つまみをいまの強さで、後から外した部品をその順で、かけ直す', () => {
    const player = ran(make(), 1.03);
    player.setFault(knob('trainOil', 4));
    ran(player, 1.03);
    player.setFault(LOSE.tooth);
    ran(player, 5);
    const beforeFork = player.record.state;
    player.setFault(LOSE.fork);
    ran(player, 1.03);
    player.setFault(knob('trainOil', 0));
    player.setFault(knob('magnet', 7));
    player.setFault(LOSE.click);
    ran(player, 1.03);
    player.restore('fork');
    const expected = [knob('trainOil', 0), knob('magnet', 7), LOSE.click].reduce((now, change) => changeFault(small, now, change), beforeFork);
    expect(player.record.state).toEqual(expected);
    expect(player.record.losses.map(({ part }) => part)).toEqual(['tooth', 'click']);
    // 先に欠いた歯の「直前」は、変わらない。後から外したコハゼの「直前」は、いま作った時計
    const [tooth, click] = player.record.losses;
    expect([lost(tooth!.before.state, 'tooth'), tooth!.before.state.beat < beforeFork.beat]).toEqual([false, true]);
    expect(click!.before.state).toEqual([knob('trainOil', 0), knob('magnet', 7)].reduce((now, change) => changeFault(small, now, change), beforeFork));
    player.restore('click');
    player.restore('tooth');
    expect(player.record.state.faults).toEqual({ ...NO_FAULTS, magnet: 7 });
    player.restore('all');
    expect([player.record.state.faults, player.record.state.beat]).toEqual([undefined, ran(make(), 1.03).record.state.beat]);
  });

  it('動いている時計は、戻しても動き続ける。実時間からは離れる。まとめて進めている途中なら、止まる', () => {
    const player = ran(make(), 2.05);
    const before = watch(player);
    player.setFault(LOSE.click);
    player.run();
    played(player, 0.5);
    player.restore('click');
    expect([player.motion, ...watch(player)]).toEqual(['run', ...before]);
    expect(storyOf(player).happening).toMatchObject({ kind: 'restore', what: 'click', others: 'none' });
    played(player, 1);
    expect(player.record.state.elapsed).toBeGreaterThan(before[0].elapsed + 0.7);

    player.sync(45_000_000);
    player.setFault(LOSE.fork);
    expect(player.motion).toBe('live');
    played(player, 0.5);
    player.restore('fork');
    expect([player.motion, player.syncedAt, player.ahead, player.speed]).toEqual(['run', null, null, 1]);
    player.pause();

    player.setFault(LOSE.fork);
    player.skip(600);
    player.advance(0, () => false);
    expect(player.motion).toBe('skip');
    player.restore('fork');
    expect([player.motion, player.progress, player.record.state.faults]).toEqual(['idle', null, undefined]);

    // 追い付いている間は、戻せない（5.4）
    player.setFault(LOSE.fork);
    player.sync(0);
    player.advance(100, () => false);
    expect(player.behind).toBe(true);
    const { record } = player;
    player.restore('fork');
    player.restore('all');
    expect(player.record).toBe(record);
  });

  it('止まった時計でも戻せる。戻した先が止まっていれば、止まったまま', () => {
    const player = ran(make(), 1.03);
    const before = watch(player);
    player.setFault(LOSE.click);
    skipped(player, 600);
    expect(player.stopped).toBe('run-down');
    player.restore('click');
    expect([player.stopped, ...watch(player)]).toEqual([null, ...before]);

    const empty = make(small, { opening: { state: { ...initialState(small), beat: 1_209_600 }, place: { stage: 0, part: 0 } } });
    expect(empty.stopped).toBe('mainspring-empty');
    empty.setFault(LOSE.fork);
    empty.run();
    played(empty, 0.3);
    empty.restore('fork');
    expect([empty.stopped, empty.motion, empty.seconds]).toEqual(['mainspring-empty', 'idle', 0]);
  });

  it('角穴車は、コハゼを戻すと、すぐに外す前の姿になる', () => {
    const player = skipped(make(), 3600);
    const { woundShown } = player;
    player.setAnimated(true);
    player.setFault(LOSE.click);
    player.advance(0.1, always);
    expect(player.unwinding).toBe(true);
    player.restore('click');
    expect([player.unwinding, player.woundShown, player.moving]).toEqual([false, woundShown, false]);
  });
});

describe('戻る先が分かる部品だけを戻せる（LAB-03・LAB-10）', () => {
  const faults = (change: Partial<Faults>): Faults => ({ ...NO_FAULTS, ...change });
  const START = { stage: 0, part: 0 };

  it('故障の前の時計が分からなければ、初めから外れていた部品は戻せない。後から外した部品は戻せる', () => {
    const train = { beat: 0, progress: 0, speed: 0 };
    const player = make(small, { opening: { state: { ...initialState(small), faults: faults({ fork: true, magnet: 2 }), train }, place: START } });
    ran(player, 1.03);
    const before = watch(player);
    expect([player.healthy, player.record.losses]).toEqual([null, []]);
    player.setFault(LOSE.click);
    ran(player, 0.5);
    const kept = watch(player);
    player.restore('fork');
    player.restore('all');
    expect(watch(player)).toEqual(kept);
    expect(player.record.losses.map(({ part }) => part)).toEqual(['click']);
    player.restore('click');
    expect(watch(player)).toEqual(before);
    expect([player.healthy, player.record.losses]).toEqual([null, []]);
  });

  it('つまみの故障だけでも同じ。すべてを 0 にすれば、次の故障からは戻れる', () => {
    const player = make(small, { opening: { state: { ...initialState(small), faults: faults({ magnet: 2 }) }, place: START } });
    player.setFault(LOSE.fork);
    expect([player.healthy, player.record.losses.length]).toEqual([null, 1]);
    player.restore('fork');
    expect(player.record.state.faults).toEqual(faults({ magnet: 2 }));
    ran(player, 1);
    player.setFault(knob('magnet', 0));
    expect(player.healthy).toBeNull();
    const sound = player.record.state;
    player.setFault(LOSE.fork);
    expect(player.healthy!.state).toEqual(sound);
  });

  it('故障の前の時計があれば、開いた後もすべて戻せる。つまみを変えて動かした後に外していても、決まりのとおりになる', () => {
    const player = ran(make(), 2.05);
    const clean = watch(player);
    player.setFault(knob('magnet', 3));
    ran(player, 1.03);
    player.setFault(LOSE.fork);
    ran(player, 0.5);
    const opened = make(small, { opening: shared(player).opening });
    expect([opened.healthy, opened.record.losses.length]).toEqual([player.healthy, 1]);
    // 戻る先は、コピーした人の「外す直前」でなく、故障の前の時計に、つまみをかけ直したもの
    opened.restore('fork');
    expect(opened.record.state).toEqual(changeFault(small, clean[0], knob('magnet', 3)));
    opened.restore('all');
    expect(opened.record.state).toEqual(clean[0]);
    expect(opened.seconds).toBeCloseTo(clean[1], 12);
    opened.reset();
    expect([opened.record.state, opened.healthy, opened.record.losses.length]).toEqual([player.record.state, player.healthy, 1]);
  });

  it('記録は、中まで凍結してある。渡した「故障の前の時計」を後で書き換えても、変わらない（STP-02）', () => {
    const state = changeFault(small, initialState(small), LOSE.fork);
    const clean = { state: { ...initialState(small) }, place: { stage: 2, part: 0.5 } } satisfies Before;
    const player = make(small, { opening: { state, place: START, clean } });
    player.setFault(LOSE.click);
    player.restore('fork');
    const [seen, seconds] = [structuredClone(player.record), player.seconds];
    clean.place.part = 0.9;
    clean.place.stage = 1;
    (clean.state as { beat: number }).beat = 7;
    expect(deepFrozen(player.record)).toBe(true);
    player.stepBack();
    expect(deepFrozen(player.record)).toBe(true);
    player.step();
    expect([player.record, player.seconds]).toEqual([seen, seconds]);
    player.reset();
    expect(deepFrozen(player.record)).toBe(true);
    player.restore('all');
    expect([player.record.state, player.place]).toEqual([initialState(small), { stage: 2, part: expect.closeTo(0.5, 12) }]);
  });
});

describe('「戻す」の記録の手前で止まる（LAB-09）', () => {
  /** 故障を入れて動かし、戻してから、また動かした時計。out は、戻す直前の記録の位置 */
  const history = (): { player: MechanicalPlayer; out: number; restored: readonly [State, number] } => {
    const player = ran(make(), 2.05);
    player.setFault(knob('magnet', 3));
    ran(player, 2.03);
    const out = player.record.position;
    player.restore('all');
    const restored = watch(player);
    ran(player, 3);
    return { player, out, restored };
  };

  it('Run は手前で止まり、もう一度 Run で、戻した先から動く。履歴は変わらない', () => {
    const { player, out, restored } = history();
    const { latest } = player;
    player.seek(out - 5);
    expect(player.takesBack).toBe(false);
    player.run();
    played(player, 5);
    expect([player.motion, player.record.position, player.seconds, player.takesBack, player.latest]).toEqual(['idle', out, 0, true, latest]);
    player.run();
    expect([player.motion, player.takesBack, ...watch(player)]).toEqual(['run', false, ...restored]);
    played(player, 1);
    expect([player.record.state.faults, player.record.position > out + 1, player.latest]).toEqual([undefined, true, latest]);
  });

  it('動いている間に、時計の時間が戻らない。同じビートの中で時刻だけが戻る場合も', () => {
    const player = ran(make(), 1);
    player.moveTo(0.3);
    player.setFault(knob('magnet', 3));
    player.moveTo(0.8);
    const { position } = player.record;
    player.restore('all');
    expect(player.record.state.beat).toBe(player.previous!.state.beat);
    ran(player, 1);
    player.seek(position - 4);
    player.run();
    let last = player.record.state.elapsed + player.seconds;
    for (let i = 0; i < 200; i += 1) {
      player.advance(0.01, always);
      const now = player.record.state.elapsed + player.seconds;
      expect(now).toBeGreaterThanOrEqual(last - 1e-12);
      last = now;
    }
    expect([player.record.position, player.takesBack]).toEqual([position, true]);
  });

  it('Step Back でビートの初めへ戻る動きの間は、わけを出さない。着いたら出す', () => {
    const player = ran(make(), 1.03);
    player.setFault(LOSE.tooth);
    ran(player, 0.06);
    player.restore('tooth');
    player.stepBack();
    player.setAnimated(true);
    expect([player.motion, player.takesBack, player.seconds > 0]).toEqual(['idle', true, true]);
    player.stepBack();
    expect([player.motion, player.takesBack]).toEqual(['back', false]);
    played(player, 5);
    expect([player.motion, player.takesBack, player.seconds]).toEqual(['idle', true, 0]);
  });

  it('Step と「次の段階」は、戻した先へ移る。Step Back で手前に戻る', () => {
    const { player, out, restored } = history();
    player.seek(out);
    player.step();
    expect(watch(player)).toEqual(restored);
    player.stepBack();
    expect([player.record.position, player.takesBack]).toEqual([out, true]);
    const { stage } = make(small, { opening: { state: restored[0], place: player.place } });
    player.nextStage();
    expect([player.record.position >= out + 1, player.stage === stage && player.seconds === 0]).toEqual([true, false]);
  });

  it.each([
    ['Run', (player: MechanicalPlayer) => player.run()],
    ['まとめて進める', (player: MechanicalPlayer) => player.skip(60)],
    ['次の段階', (player: MechanicalPlayer) => player.nextStage()],
  ] as const)('%s: 時間を進めない操作のすぐ先にあっても、手前で止まる。押すたびに、1 つずつ越える', (name, push) => {
    const player = ran(make(), 1);
    const from = player.record.position;
    const { beat } = player.record.state;
    player.moveTo(0.2);
    // 記録は、外す・戻すの 2 回と、続けて戻す（歯・アンクル）と、つまみ
    for (const act of [
      () => player.setFault(LOSE.tooth),
      () => player.moveTo(0.8),
      () => player.restore('tooth'),
      () => player.setFault(LOSE.fork),
      () => player.setFault(LOSE.tooth),
      () => player.restore('fork'),
      () => player.restore('tooth'),
      () => player.setFault(knob('magnet', 2)),
    ]) act();
    expect(player.record.position).toBe(from + 7);
    player.seek(from);
    player.moveTo(0.1);
    const seen: unknown[] = [];
    for (let i = 0; i < 3; i += 1) {
      const { seconds } = player;
      push(player);
      seen.push([player.motion, player.record.position - from, player.record.state.beat, player.takesBack, i > 0 || player.seconds === seconds]);
    }
    expect([name, seen]).toEqual([name, [1, 4, 5].map((at) => ['idle', at, beat, true, true])]);
    // 最後の 1 つを越えたら、動き出す
    push(player);
    while (player.motion === 'skip') player.advance(0, always);
    expect([player.takesBack, player.latest]).toEqual([false, name === 'まとめて進める' ? from + 7 + 480 : from + 7]);
    expect([player.motion, player.record.state.beat - beat, player.record.state.faults?.magnet]).toEqual([name === 'Run' ? 'run' : 'idle', name === 'まとめて進める' ? 480 : 0, 2]);
  });

  it('まとめて進めた量と、針の飛んだ回数は、止まったところまでのぶん', () => {
    const player = make();
    player.setFault({ type: 'tooth', mesh: 3 });
    skipped(player, 600);
    const [end, jumps] = [player.record.position, Number(jumpsAt(small, player.record.state, turnedAt(player.record.state)))];
    expect(jumps).toBeGreaterThan(5);
    player.restore('all');
    skipped(player, 60);
    const { latest } = player;
    player.seek(1);
    skipped(player, 3600);
    expect([player.record.position, player.takesBack, player.latest]).toEqual([end, true, latest]);
    expect(storyOf(player).happening).toMatchObject({ kind: 'skip', beats: 4800, jumps: { count: jumps } });
    // もう一度進めると、戻した先から数える
    skipped(player, 120);
    expect(player.record.state).toEqual(skipped(make(), 120).record.state);
    expect(storyOf(player).happening).toMatchObject({ kind: 'skip', beats: 960, jumps: null });
  });

  it('音の予約に使うビートは、手前で終わる。もう一度動かすと、続く', () => {
    const { player, out } = history();
    player.seek(out - 3);
    expect([...player.coming()].map(({ beat }) => beat.start.beat)).toEqual([3, 2, 1].map((left) => player.record.state.beat + 3 - left));
    player.seek(out);
    expect([...player.coming()]).toEqual([]);
    player.run();
    const coming = player.coming()[Symbol.iterator]();
    expect(coming.next().value).toMatchObject({ beat: { start: player.record.state } });
    expect(coming.next().done).toBe(false);
  });
});

describe('戻した後のタイムグラファー（LAB-07）', () => {
  const standard = standardOf(small);
  const measured = (player: MechanicalPlayer) => measureSounds(player, listen(player), standard);

  it('戻した直後は日差と片振りが出ず、3 ビートの音がそろうと出る。前の時刻の音は混ざらない', () => {
    const player = ran(make(), 5);
    player.setFault(LOSE.fork);
    ran(player, 3);
    player.restore('fork');
    expect(measured(player)).toMatchObject({ silence: 'changed', rate: null, beatError: null });
    expect(listen(player).changes).toEqual([player.record.state.elapsed]);
    ran(player, 0.6);
    const { rate, amplitude, silence } = measured(player);
    expect(silence).toBeNull();
    const plain = measured(ran(ran(make(), 5), 0.6));
    expect([rate, amplitude]).toEqual([expect.closeTo(plain.rate!, 6), expect.closeTo(plain.amplitude!, 6)]);
    expect(player.recent(1e9)[0]!.cause.type).toBe('restore');
  });
});

it('でたらめな操作でも、戻した先が正しく、どの記録も検査に通る（LAB-03・LAB-04・LAB-09）', () => {
  const random = randomNumbers(151);
  const below = (n: number): number => Math.floor(random() * n);
  let restores = 0;
  for (let round = 0; round < 60; round += 1) {
    let player = make(small, { limit: below(3) === 0 ? 30 : undefined });
    for (let i = 0; i < 25; i += 1) {
      const kind = below(13);
      if (kind < 3) ran(player, below(100) / 40);
      else if (kind < 6) player.setFault(LOSE[PARTS[below(3)]!]);
      else if (kind < 8) player.setFault(knob(KNOBS[below(5)]!, below(11)));
      else if (kind === 8) player.stepBack();
      else if (kind === 9) player.wind();
      else if (kind === 10) player.step();
      else if (kind === 11 && below(4) === 0) player = make(small, { opening: shared(player).opening });
      else {
        const what = ([...PARTS, 'all'] as const)[below(4)]!;
        const running = below(2) === 0;
        if (running) player.run();
        const [now, here] = [player.record, watch(player)];
        player.restore(what);
        if (player.record === now) {
          expect(what === 'all' ? now.state.faults !== undefined : lost(now.state, what)).toBe(false);
          player.pause();
          continue;
        }
        restores += 1;
        const { state } = player.record;
        if (what === 'all') expect(state.faults).toBeUndefined();
        else {
          for (const part of PARTS) expect([part, lost(state, part)]).toEqual([part, part !== what && lost(now.state, part)]);
          for (const name of KNOBS) expect(state.faults?.[name] ?? 0).toBe(now.state.faults?.[name] ?? 0);
        }
        player.pause();
        const back = watch(player);
        player.stepBack();
        expect(watch(player)).toEqual(here);
        player.step();
        expect(watch(player)).toEqual(back);
      }
      const { state, clean, losses } = player.record;
      expect(restoreState(small, state)).toEqual(state);
      const { opening } = shared(player);
      expect([opening!.state, opening!.place, opening!.clean ?? null]).toEqual([state, player.place, clean]);
      expect(losses.map(({ part }) => part).sort()).toEqual([...PARTS].filter((part) => lost(state, part)).sort());
      expect([clean !== null, clean?.state.faults]).toEqual([state.faults !== undefined, undefined]);
      for (const { part, before } of losses) {
        expect(lost(before.state, part)).toBe(false);
        // どの「直前」でも、いま付いている部品は付いている
        for (const other of PARTS) if (!lost(state, other)) expect(lost(before.state, other)).toBe(false);
      }
      const { ticks, now } = listen(player);
      const times = ticks.flatMap(({ at }) => at);
      expect(times.every((time, n) => time <= now + 1e-9 && (n === 0 || time > times[n - 1]!))).toBe(true);
    }
  }
  expect(restores).toBeGreaterThan(60);
});
