import { describe, expect, it } from 'vitest';
import { beatFrom, createSession, initialState, type Movement, poseAt, type State } from '../src/engine';
import { createPlayer, type Player, secondsAt, shareAt, SPEEDS } from '../src/ui/model/player';
import { SMALL_SECOND } from '../src/ui/model/sample';
import { compiled, fixed, gear, machine, mesh, randomNumbers, sample } from './helpers';

const { movement } = compiled(sample('small-second'));
/** 45 ビートでゼンマイが切れる機構。 */
const short = compiled(machine([gear('a', 60), gear('b', 9)], [fixed('spring', 'b'), mesh('b', 'a'), fixed('a', 'escape')])).movement;

const always = () => true;
/** 動きが終わるまで、1/60 秒ずつ進める。 */
const settle = (player: Player): number => {
  let frames = 0;
  for (; player.motion !== 'idle'; frames += 1) {
    if (frames > 100_000) throw new Error('終わりません');
    player.advance(1 / 60, always);
  }
  return frames;
};
/** エンジンだけで beats ビート進めた状態。 */
const direct = (from: Movement, beats: number): State => {
  const session = createSession(from);
  for (let i = 0; i < beats; i += 1) session.step();
  return session.current.state;
};
const at = (player: Player) => [player.record.position, player.seconds];

describe('ビートの中の位置（AD-15）', () => {
  it('引き伸ばした位置と、ビートの中の時刻は、互いに直せる', () => {
    const { beat } = createPlayer(movement);
    let last = -1;
    for (let share = 0; share <= 1; share += 0.01) {
      const seconds = secondsAt(beat!, share);
      expect(seconds).toBeGreaterThan(last);
      expect(shareAt(beat!, seconds)).toBeCloseTo(share, 9);
      last = seconds;
    }
    expect([secondsAt(beat!, 0), secondsAt(beat!, 1), secondsAt(beat!, 2)]).toEqual([0, beat!.seconds, beat!.seconds]);
    expect([shareAt(beat!, 0), shareAt(beat!, beat!.seconds)]).toEqual([0, 1]);
    // 実際には一瞬の段階も、見える長さにする
    const [, unlock, impulse] = beat!.segments;
    expect(shareAt(beat!, impulse!.from) - shareAt(beat!, unlock!.from)).toBeGreaterThan(0.1);
  });

  it('スライダーで動かしても、記録は変わらない', () => {
    const player = createPlayer(movement);
    player.moveTo(0.5);
    expect(player.share).toBeCloseTo(0.5, 9);
    expect(player.pose).toEqual(poseAt(movement, player.beat!, player.seconds));
    expect([player.record.position, player.latest]).toEqual([0, 0]);
    player.moveTo(0);
    expect(player.seconds).toBe(0);
  });
});

describe('Step と Step Back（STP-01・STP-02・UI-02）', () => {
  it('Step は、4 つの段階を順に見せてから、次のビートの初めで止まる', () => {
    const player = createPlayer(movement);
    player.step();
    expect(player.motion).toBe('step');
    const phases: string[] = [];
    let last = 0;
    let frames = 0;
    for (; player.motion === 'step'; frames += 1) {
      if (phases.at(-1) !== player.pose.phase) phases.push(player.pose.phase);
      expect(player.share).toBeGreaterThanOrEqual(last);
      last = player.share;
      player.advance(1 / 60, always);
    }
    expect(phases).toEqual(['rest', 'unlock', 'impulse', 'drop', 'hold']);
    expect(frames / 60).toBeCloseTo(2.4, 1);
    expect(at(player)).toEqual([1, 0]);
    expect(player.record.state).toEqual(direct(movement, 1));
  });

  it('時間が 0 秒しかたっていない描画があっても、動きは続く', () => {
    const player = createPlayer(movement);
    player.step();
    player.advance(0, always);
    expect(player.motion).toBe('step');
    settle(player);
    player.stepBack();
    player.advance(0, always);
    expect(player.motion).toBe('back');
    settle(player);
    expect([...at(player), player.latest]).toEqual([0, 0, 1]);
  });

  it('途中でもう一度押すと、すぐ終わりまで進む。動きを見せない設定なら、初めから結果だけを出す', () => {
    const player = createPlayer(movement);
    player.step();
    player.advance(0.5, always);
    player.step();
    expect([player.motion, ...at(player)]).toEqual(['idle', 1, 0]);
    player.setAnimated(false);
    player.step();
    expect([player.motion, ...at(player)]).toEqual(['idle', 2, 0]);
    player.stepBack();
    expect([player.motion, ...at(player)]).toEqual(['idle', 1, 0]);
  });

  it('Step Back は、直前のビートを終わりから逆にたどり、その初めで止まる', () => {
    const player = createPlayer(movement);
    player.setAnimated(false);
    for (let i = 0; i < 3; i += 1) player.step();
    player.setAnimated(true);
    const before = player.pose;
    player.stepBack();
    // 逆にたどり始めるところは、いまの姿と同じ
    expect(player.record.position).toBe(2);
    expect(player.pose.balance).toBeCloseTo(before.balance, 9);
    expect(player.pose.bodies).toEqual(before.bodies.map((angle) => expect.closeTo(angle, 9)));
    player.advance(0.5, always);
    expect(player.motion).toBe('back');
    settle(player);
    expect([...at(player), player.latest]).toEqual([2, 0, 3]);
    // 逆にたどっている途中でもう一度押すと、すぐ初めに着く
    player.stepBack();
    player.advance(0.1, always);
    player.stepBack();
    expect([player.motion, ...at(player)]).toEqual(['idle', 1, 0]);
  });

  it('ビートの途中で押した Step Back は、そのビートの初めに戻す', () => {
    const player = createPlayer(movement);
    player.setAnimated(false);
    player.step();
    player.moveTo(0.6);
    player.stepBack();
    expect(at(player)).toEqual([1, 0]);
    player.stepBack();
    expect(at(player)).toEqual([0, 0]);
    player.stepBack();
    expect(at(player)).toEqual([0, 0]);
  });

  it('操作の記録は、1 件ずつ、すぐに移る', () => {
    const player = createPlayer(movement);
    player.setAnimated(false);
    for (let i = 0; i < 5; i += 1) player.step();
    player.wind();
    expect([player.record.cause.type, player.record.state.beat]).toEqual(['wind', 5]);
    player.setAnimated(true);
    player.stepBack();
    expect([player.motion, player.record.position, player.record.state.beat]).toEqual(['idle', 5, 5]);
    player.step();
    expect([player.motion, player.record.position, player.record.state.beat]).toEqual(['idle', 6, 5]);
  });
});

describe('Run（UI-02）', () => {
  it.each(SPEEDS)('速度 %d: 進んだ時間の合計が、経過した時間 × 速度になる', (speed) => {
    const player = createPlayer(movement);
    player.setSpeed(speed);
    player.run();
    const random = randomNumbers(3);
    let time = 0;
    for (let i = 0; i < 2000; i += 1) {
      const elapsed = random() * 0.1;
      time += elapsed * speed;
      player.advance(elapsed, always);
    }
    expect(player.record.state.elapsed + player.seconds).toBeCloseTo(time, 9);
    expect(player.record.state).toEqual(direct(movement, player.record.state.beat));
    player.pause();
    const stopped = at(player);
    player.advance(1, always);
    expect(at(player)).toEqual(stopped);
  });

  it('1 回の間に何ビートも過ぎても、抜かさない', () => {
    const player = createPlayer(movement);
    player.setSpeed(1);
    player.run();
    player.advance(3.01, always);
    expect(player.record.state).toEqual(direct(movement, 24));
    expect(player.record.state.elapsed + player.seconds).toBeCloseTo(3.01, 12);
  });

  it('止まるまで進めた結果は、エンジンで直接進めたものと同じ。止まったら、Run は始まらない', () => {
    const player = createPlayer(short);
    player.setSpeed(1);
    player.run();
    settle(player);
    expect(player).toMatchObject({ stopped: 'mainspring-empty', beat: null, seconds: 0, stage: 0, share: 0 });
    expect(player.record.state).toEqual(direct(short, 1000));
    expect(player.pose.balance).toBeCloseTo((player.record.state.swing * 180) / Math.PI, 12);
    for (const act of [player.run, player.step, player.nextStage]) {
      act();
      expect([player.motion, player.record.position]).toEqual(['idle', player.latest]);
    }
    player.wind();
    expect(player.stopped).toBeNull();
  });

  it('過去から動かすと、残っている記録をたどり、操作も通り過ぎる', () => {
    const player = createPlayer(short);
    player.setAnimated(false);
    for (let i = 0; i < 20; i += 1) player.step();
    player.wind();
    player.wind();
    for (let i = 0; i < 20; i += 1) player.step();
    const { latest, record } = player;
    player.seek(0);
    player.setSpeed(1);
    player.run();
    while (player.record.position < latest) player.advance(1 / 60, always);
    expect(player.record).toBe(record);
    // 操作はビート数に数えない
    player.seek(0);
    player.skip(40 / 5);
    settle(player);
    expect(player.record).toBe(record);
    // 1 回の描画で何ビートぶん進んでも、操作は時間に数えない
    const total = (parts: number): [number, number] => {
      player.seek(0);
      player.run();
      for (let i = 0; i < parts; i += 1) player.advance(30.5 * 0.2 / parts, always);
      return [player.record.position, player.seconds];
    };
    const [position, seconds] = total(1);
    expect([position, player.record.state.beat]).toEqual([32, 30]);
    const [again, late] = total(1000);
    expect(again).toBe(position);
    expect(late).toBeCloseTo(seconds, 10);
    // ビートの途中に操作の記録があっても、同じ段階の、同じところから続ける
    player.seek(20);
    player.moveTo(0.5);
    const { share, stage } = player;
    player.run();
    player.advance(0, always);
    expect([player.record.position, player.record.cause.type, player.stage]).toEqual([22, 'wind', stage]);
    expect(player.share).toBeCloseTo(share, 12);
  });
});

describe('巻き上げ（STP-04・UI-02）', () => {
  it('ビートの終わりで巻くと、巻いた後のビートの終わりにいる', () => {
    const player = createPlayer(SMALL_SECOND);
    player.setAnimated(false);
    for (let i = 0; i < 50; i += 1) {
      player.step();
      player.moveTo(1);
      player.wind();
      expect([player.seconds, player.share]).toEqual([player.beat!.seconds, 1]);
    }
  });

  it('ビートの途中で巻いても、位置を保ち、Run は続く。満巻きなら何も変えず、知らせる', () => {
    const player = createPlayer(short);
    player.wind();
    expect([player.windRefused, player.latest]).toEqual([true, 0]);
    player.setSpeed(1);
    player.run();
    expect(player.windRefused).toBe(false);
    player.advance(3.07, always);
    const seconds = player.seconds;
    expect(seconds).toBeGreaterThan(0);
    player.wind();
    expect([player.motion, player.record.cause.type, player.windRefused]).toEqual(['run', 'wind', false]);
    expect(player.seconds).toBeCloseTo(seconds, 6);
    expect(player.beat).toEqual(beatFrom(short, player.record.state));
  });
});

describe('段階ごとの移動（STP-06）', () => {
  it('進めて戻すと、同じ位置に来る。ビートの境目と操作もまたぐ', () => {
    const player = createPlayer(short);
    player.setAnimated(false);
    for (let i = 0; i < 10; i += 1) player.step();
    player.wind();
    player.seek(8);
    const places = [[player.record.state.beat, player.stage]];
    for (let i = 0; i < 20; i += 1) {
      player.nextStage();
      places.push([player.record.state.beat, player.stage]);
    }
    expect(places.slice(0, 7)).toEqual([[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [9, 0], [9, 1]]);
    expect(places.at(-1)).toEqual([12, 0]);
    for (const place of [...places].reverse().slice(1)) {
      player.previousStage();
      expect([player.record.state.beat, player.stage]).toEqual(place);
    }
  });

  it('段階の途中からは、その段階の初めに戻る。名前を押した段階へ移れる', () => {
    const player = createPlayer(movement);
    player.moveTo(0.5);
    expect(player.stage).toBe(2);
    player.previousStage();
    expect(at(player)).toEqual([0, player.beat!.segments[2]!.from]);
    player.goToStage(4);
    expect([player.stage, player.pose.phase]).toEqual([4, 'hold']);
    player.goToStage(0);
    expect(player.seconds).toBe(0);
  });

  it('前のビートが無ければ、動かない。前に操作しか無いときも同じ', () => {
    // 履歴を 3 件までにして、残りが「ビート、巻き上げ、巻き上げ」になるようにする
    const player = createPlayer(short, { limit: 3 });
    player.previousStage();
    expect(at(player)).toEqual([0, 0]);
    player.setAnimated(false);
    for (let i = 0; i < 20; i += 1) player.step();
    player.wind();
    player.previousStage();
    expect([player.record.position, player.stage]).toEqual([19, 4]);
    player.seek(21);
    player.wind();
    expect([player.oldest, player.record.position]).toEqual([20, 22]);
    player.previousStage();
    expect(at(player)).toEqual([22, 0]);
  });

  it('巻いた記録をまたいでも、段階を飛ばさず、同じ段階に戻らない', () => {
    for (let from = 0; from < 5; from += 1) {
      const player = createPlayer(movement);
      player.skip(60);
      settle(player);
      player.wind();
      player.setAnimated(false);
      player.stepBack();
      expect(player.record.position).toBe(480);
      player.goToStage(from);
      player.nextStage();
      const there = [player.record.state.beat, player.stage];
      expect([from, ...there]).toEqual(from < 4 ? [from, 480, from + 1] : [from, 481, 0]);
      player.previousStage();
      expect([player.record.position, player.stage]).toEqual([481, from]);
      expect(player.seconds).toBe(player.beat!.segments[from]!.from);
    }
  });

  it('ビートの途中で巻くと、トルクが変わっても、同じ段階の同じところにいる', () => {
    const player = createPlayer(movement);
    player.skip(21_600);
    settle(player);
    for (let stage = 0; stage < 5; stage += 1) {
      for (const part of [0, 0.5, 0.999]) {
        player.goToStage(stage);
        const place = () => (player.seconds - player.beat!.segments[stage]!.from) / player.beat!.segments[stage]!.seconds;
        const { from, seconds } = player.beat!.segments[stage]!;
        player.moveTo(shareAt(player.beat!, from + seconds * part));
        if (part === 0) player.goToStage(stage);
        const before = [player.stage, place()];
        player.wind();
        expect([player.stage, place()]).toEqual([before[0], expect.closeTo(before[1]!, 9)]);
        player.setAnimated(false);
        while (player.record.cause.type !== 'beat') player.stepBack();
      }
    }
  });
});

describe('まとめて進める（UI-02）', () => {
  it('何回かに分けて進めても、途中でやめて続けても、結果は同じ', () => {
    const player = createPlayer(movement);
    player.skip(60);
    let calls = 0;
    let last = 0;
    while (player.motion === 'skip') {
      player.advance(1 / 60, () => (calls += 1) % 3 !== 0);
      expect(player.progress ?? 1).toBeGreaterThan(last);
      last = player.progress ?? 1;
    }
    expect(player.record.state).toEqual(direct(movement, 480));
    player.skip(60);
    player.advance(1 / 60, () => false);
    player.pause();
    const middle = player.record.state.beat;
    expect(middle).toBeGreaterThan(480);
    expect(middle).toBeLessThan(960);
    player.skip((960 - middle) / 8);
    settle(player);
    expect(player.record.state).toEqual(direct(movement, 960));
    expect(player.progress).toBeNull();
  });

  it('ビートの途中から始めると、ビートの初めに着く。止まれば、そこで終わる', () => {
    const player = createPlayer(short);
    player.moveTo(0.7);
    player.skip(3600);
    settle(player);
    expect(player.record.state).toEqual(direct(short, 1000));
    expect([player.stopped, player.seconds]).toEqual(['mainspring-empty', 0]);
  });
});

describe('履歴のスライダー（STP-03・STP-05）', () => {
  it('古い記録が消えて、表示の範囲が遅れていても、残っている端へ移る', () => {
    const player = createPlayer(short, { limit: 10 });
    player.setAnimated(false);
    for (let i = 0; i < 20; i += 1) player.step();
    player.seek(3);
    expect(player.record.position).toBe(player.oldest);
    player.seek(99);
    expect(player.record.position).toBe(player.latest);
  });
});

describe('でたらめな操作', () => {
  it('いつも、いまの記録から始まるビートの中にいて、どの動きもいつかは終わる', () => {
    const random = randomNumbers(11);
    const player = createPlayer(short);
    const pick = (count: number) => Math.floor(random() * count);
    const acts: (() => void)[] = [
      player.run, player.pause, player.step, player.step, player.stepBack, player.nextStage, player.nextStage, player.previousStage, player.wind,
      () => player.seek(player.oldest + pick(player.latest - player.oldest + 1)),
      () => player.moveTo(random()),
      () => player.goToStage(pick(5)),
      () => player.setSpeed(SPEEDS[pick(3)]!),
      () => player.skip(pick(12)),
      () => player.setAnimated(random() < 0.7),
    ];
    let stops = 0;
    for (let i = 0; i < 20_000; i += 1) {
      if (random() < 0.4) acts[pick(acts.length)]!();
      else player.advance(random() * 0.3, () => random() < 0.5);
      if (random() < 0.002) player.reset();
      const { record, beat, seconds, share, pose, stopped } = player;
      const found = beatFrom(short, record.state);
      expect(typeof found === 'string' ? [stopped, beat] : [beat, stopped]).toEqual([found, null]);
      if (stopped !== null) stops += 1;
      expect(seconds >= 0 && seconds <= (beat?.seconds ?? 0) && share >= 0 && share <= 1).toBe(true);
      expect([pose.balance, pose.fork, ...pose.bodies].every(Number.isFinite)).toBe(true);
      expect(record.position >= player.oldest && record.position <= player.latest).toBe(true);
    }
    expect(stops).toBeGreaterThan(100);
    settle(player);
    player.reset();
    expect([player.record.state, player.latest, player.seconds]).toEqual([initialState(short), 0, 0]);
  });
});
