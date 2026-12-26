import { describe, expect, it } from 'vitest';
import { beatFrom, createSession, initialState, type MechanicalMovement, poseAt, type State } from '../src/engine';
import { sampleMovement } from '../src/samples';
import { createPlayer, type MechanicalPlayer, secondsAt, shareAt, SPEEDS } from '../src/ui/model/player';
import { compiled, fixed, gear, machine, mesh, randomNumbers, sample } from './helpers';

const SMALL_SECOND = sampleMovement('small-second-1');

const { movement } = compiled(sample('small-second'));
/** 45 ビートでゼンマイが切れる機構。 */
const short = compiled(machine([gear('a', 60), gear('b', 9)], [fixed('spring', 'b'), mesh('b', 'a'), fixed('a', 'escape')])).movement;

const always = () => true;
/** 動きが終わるまで、1/60 秒ずつ進める。 */
const settle = (player: MechanicalPlayer): number => {
  let frames = 0;
  for (; player.motion !== 'idle'; frames += 1) {
    if (frames > 100_000) throw new Error('終わりません');
    player.advance(1 / 60, always);
  }
  return frames;
};
/** エンジンだけで beats ビート進めた状態。 */
const direct = (from: MechanicalMovement, beats: number): State => {
  const session = createSession(from);
  for (let i = 0; i < beats; i += 1) session.step();
  return session.current.state;
};
const at = (player: MechanicalPlayer) => [player.record.position, player.seconds];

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

  it.each(['small-second-1', 'quartz-1'] as const)('動きの途中で、動きを減らす設定にしたら、Step はビートの終わり、Step Back は初めで、すぐ止まる。Run と実時間は続く（%s）', (id) => {
    const player = createPlayer(sampleMovement(id));
    player.step();
    player.advance(0.1, always);
    expect(player.motion).toBe('step');
    player.setAnimated(false);
    expect([player.motion, player.moving, player.record.position, player.seconds]).toEqual(['idle', false, 1, 0]);
    player.setAnimated(true);
    player.stepBack();
    player.advance(0.05, always);
    expect([player.motion, player.seconds > 0]).toEqual(['back', true]);
    player.setAnimated(false);
    expect([player.motion, player.moving, player.record.position, player.seconds, player.latest]).toEqual(['idle', false, 0, 0, 1]);
    player.setAnimated(true);
    player.run();
    player.setAnimated(false);
    expect(player.motion).toBe('run');
    player.sync(45_296_789);
    player.setAnimated(true);
    player.setAnimated(false);
    expect(player.motion).toBe('live');
  });

  it('巻く・ボタンを押す動きも、設定を変えたら、終わりの姿にする', () => {
    const player = createPlayer(short);
    for (let i = 0; i < 5; i += 1) {
      player.step();
      player.step();
    }
    player.wind();
    player.advance(0.01, always);
    expect([player.moving, player.woundShown < player.record.state.wound]).toEqual([true, true]);
    player.setAnimated(false);
    expect([player.moving, player.woundShown]).toEqual([false, player.record.state.wound]);
    const watch = createPlayer(sampleMovement('stopwatch-1'));
    watch.press('start');
    watch.advance(0.5, always);
    watch.press('stop');
    expect([watch.moving, watch.pressShown]).toEqual([true, 0]);
    watch.setAnimated(false);
    expect([watch.moving, watch.pressShown]).toEqual([false, 1]);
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
    const player = createPlayer(short);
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
      player.skip(450); // 1 歯ぶん
      settle(player);
      player.wind();
      player.setAnimated(false);
      player.stepBack();
      expect(player.record.position).toBe(3600);
      player.goToStage(from);
      player.nextStage();
      const there = [player.record.state.beat, player.stage];
      expect([from, ...there]).toEqual(from < 4 ? [from, 3600, from + 1] : [from, 3601, 0]);
      player.previousStage();
      expect([player.record.position, player.stage]).toEqual([3601, from]);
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

describe('操作の取り消し（STP-02・5.3）', () => {
  it('どの段階で操作しても、直後の Step Back で、元の位置へ正確に戻る', () => {
    const player = createPlayer(short);
    player.setAnimated(false);
    for (let i = 0; i < 20; i += 1) player.step();
    const random = randomNumbers(4);
    for (let stage = 0; stage < 5; stage += 1) {
      for (const share of [0, random(), random(), 1]) {
        player.goToStage(stage);
        const { from, seconds: long } = player.beat!.segments[stage]!;
        player.moveTo(shareAt(player.beat!, from + long * share));
        const [record, seconds, pose] = [player.record, player.seconds, player.pose];
        // 巻く、針を合わせる、もう一度巻く、の後、1 件ずつ取り消す
        player.wind();
        const wound = [player.record, player.seconds];
        player.sync(1000);
        const hands = [player.record, player.seconds];
        player.advance(0, always); // 時間のたっていない描画があっても、取り消せる
        player.wind();
        expect([player.motion, player.latest]).toEqual(['live', 23]);
        player.stepBack();
        expect([player.motion, player.record, player.seconds]).toEqual(['idle', ...hands]);
        player.stepBack();
        expect([player.record, player.seconds]).toEqual(wound);
        player.stepBack();
        expect(player.record).toBe(record);
        expect([player.seconds, player.pose, player.latest]).toEqual([seconds, pose, 23]);
        // 取り消した操作へ、Step で移り直せる。その後の Step Back でも、元の位置へ戻る
        player.step();
        expect([player.record.cause.type, player.seconds]).toEqual(['wind', wound[1]]);
        player.stepBack();
        expect(at(player)).toEqual([20, seconds]);
      }
    }
  });

  it('操作の後に時計を進めたら、まずビートの初めへ戻り、次に操作を取り消す', () => {
    const player = createPlayer(short);
    player.setAnimated(false);
    for (let i = 0; i < 20; i += 1) player.step();
    player.moveTo(0.3);
    player.setSpeed(0.02);
    player.wind();
    player.run();
    player.advance(0.01, always);
    player.pause();
    player.stepBack();
    expect(at(player)).toEqual([21, 0]);
    player.setAnimated(true); // 操作は、動きを見せずに、すぐ取り消す
    player.stepBack();
    expect([player.motion, ...at(player)]).toEqual(['idle', 20, 0]);
    player.setAnimated(false);
    player.stepBack();
    expect(at(player)).toEqual([19, 0]);
    // 動いている間に操作し、そのまま進んだときも同じ
    player.moveTo(0.3);
    player.run();
    player.advance(0.001, always);
    player.wind();
    player.advance(0.001, always);
    player.pause();
    const { position } = player.record;
    player.stepBack();
    expect([player.record.cause.type, ...at(player)]).toEqual(['wind', position, 0]);
  });
});

describe('巻く動き（5.2）', () => {
  it('巻いた歯の数だけ、0.8 秒かけて回して見せる。時計の時間は進まない', () => {
    const player = createPlayer(short);
    player.setAnimated(false);
    for (let i = 0; i < 20; i += 1) player.step();
    player.setAnimated(true);
    player.wind();
    expect([player.moving, player.motion, player.woundShown]).toEqual([true, 'idle', 90]);
    const seen: number[] = [];
    while (player.moving) {
      player.advance(1 / 60, always);
      seen.push(player.woundShown);
    }
    expect(seen.length / 60).toBeCloseTo(0.8, 1);
    expect(seen.at(-1)).toBe(99);
    for (const [i, value] of seen.slice(1).entries()) expect(value).toBeGreaterThan(seen[i]!);
    expect([...at(player), player.latest]).toEqual([21, 0, 21]);
    // 回っている途中でまた巻くと、そこから続ける。取り消せば、すぐ元に戻る
    player.wind();
    player.advance(0.4, always);
    const middle = player.woundShown;
    expect(middle).toBeCloseTo(103.5, 6);
    player.wind();
    expect(player.woundShown).toBe(middle);
    player.stepBack();
    expect([player.moving, player.woundShown]).toEqual([false, 108]);
  });

  it('Run の間に巻いても、テンプの動きは止まらない。動きを見せない設定なら、結果だけを出す', () => {
    const player = createPlayer(short);
    player.setSpeed(1);
    player.run();
    player.advance(3.07, always);
    player.wind();
    const { beat } = player.record.state;
    player.advance(0.4, always);
    expect(player.record.state.beat).toBe(beat + 2);
    expect(player.woundShown).toBeCloseTo(94.5, 6);
    player.pause();
    expect(player.moving).toBe(true); // 時計を止めても、手の動きは終わりまで見せる
    player.setAnimated(false);
    player.advance(1, always);
    player.wind();
    expect([player.moving, player.woundShown]).toEqual([false, player.record.state.wound]);
  });
});

describe('始まりの状態（5.5・5.9）', () => {
  it('途中の状態と位置から始められ、Reset でそこへ戻る', () => {
    const state = direct(movement, 101);
    for (const place of [{ stage: 0, part: 0 }, { stage: 2, part: 0.3512 }, { stage: 4, part: 1 }]) {
      const player = createPlayer(movement, { opening: { state, place } });
      const first = [player.record.state, player.seconds, player.place];
      expect(first).toEqual([state, expect.any(Number), { stage: place.stage, part: expect.closeTo(place.part, 9) }]);
      player.setAnimated(false);
      player.step();
      expect(player.record.state).toEqual(direct(movement, 102));
      player.reset();
      expect([player.record.state, player.seconds, player.place]).toEqual(first);
      expect(player.latest).toBe(0);
    }
  });

  it('まとめて進めた直後だけ、進める前の状態を渡す（5.7）', () => {
    const player = createPlayer(movement);
    const before = player.record.state;
    player.skip(60);
    expect(player.skippedThrough).toBeNull();
    player.pause(); // 1 ビートも進んでいない
    expect(player.skippedThrough).toBeNull();
    player.sync(0); // 操作の記録を通り過ぎただけのときも、進めたことにならない
    player.stepBack();
    player.skip(0.125);
    player.advance(0, always);
    player.stepBack();
    player.reset();
    player.skip(60);
    player.advance(1 / 60, () => false);
    player.pause();
    expect(player.skippedThrough?.[0]).toBe(before);
    for (const act of [() => player.pause(), () => player.stepBack(), () => player.moveTo(0.5), () => player.sync(0)]) {
      player.reset();
      player.skip(60);
      settle(player);
      expect(player.skippedThrough?.[0]).toBe(before);
      act();
      expect(player.skippedThrough).toBeNull();
    }
  });
});

describe('実時間（UI-10・5.4）', () => {
  const DAY = 86_400;
  /** 時計の時刻と時刻 now（0 時からの秒数）の差。真夜中をまたいでも近いほうで数える */
  const gap = (player: MechanicalPlayer, now: number) => ((player.clock - now + DAY * 1.5) % DAY) - DAY / 2;
  const synced = (now: number): MechanicalPlayer => {
    const player = createPlayer(movement);
    player.setAnimated(false);
    for (let i = 0; i < 7; i += 1) player.step();
    player.moveTo(0.4);
    player.sync(now * 1000);
    return player;
  };

  it('合わせた直後の差は 0.5 ミリ秒以下で、針のほかは変わらない', () => {
    for (const now of [0, 0.123, 36_480, 36_479.9996, 43_200, 86_399.999, 12_345.6784]) {
      const player = createPlayer(movement);
      player.setAnimated(false);
      for (let i = 0; i < 7; i += 1) player.step();
      player.moveTo(0.4);
      const [{ state }, seconds] = [player.record, player.seconds];
      player.sync(now * 1000);
      expect(Math.abs(gap(player, now))).toBeLessThanOrEqual(0.0005 + 1e-9);
      expect(player.record).toMatchObject({ cause: { type: 'hands', clock: now }, state: { ...state, hands: player.record.state.hands } });
      expect([player.seconds, player.motion, player.speed, player.ahead]).toEqual([seconds, 'live', 1, 0]);
    }
  });

  it('1 時間を、1 回で・細かく・中断しながら、のどれで進めても、同じところに着く。差は日差どおり', () => {
    const now = 86_000; // 途中で午前 0 時をまたぐ
    const whole = synced(now);
    whole.advance(3600, always);
    const fine = synced(now);
    for (let i = 0; i < 36_000; i += 1) fine.advance(0.1, always);
    const random = randomNumbers(9);
    const broken = synced(now);
    let left = 3600;
    while (left > 0) {
      const given = Math.min(left, random() * 700);
      left -= given;
      broken.advance(given, () => false);
      expect(broken.behind).toBe(true);
      while (broken.behind) broken.advance(0, () => random() < 0.9);
    }
    for (const player of [fine, broken]) {
      expect(player.record.state).toEqual(whole.record.state);
      expect(Math.abs(player.seconds - whole.seconds)).toBeLessThan(1e-9);
      expect(player.ahead).toBeCloseTo(whole.ahead!, 8);
    }
    // 日差 -4.5 秒/日の時計は、1 時間に 0.19 秒ほど遅れる。時刻どうしを引いた差とも合う
    expect(whole.ahead).toBeCloseTo(-0.19, 2);
    expect(gap(whole, (now + 3600) % DAY)).toBeCloseTo(whole.ahead!, 3);
    const start = synced(now);
    const real = whole.record.state.elapsed + whole.seconds - start.record.state.elapsed - start.seconds;
    expect(real).toBeCloseTo(3600, 7);
  });

  it('ビートの境目ちょうどに着くときは、分け方で境目の前後に分かれることがある。時間の差は 1e-9 秒以内', () => {
    const at = (parts: number): MechanicalPlayer => {
      const player = createPlayer(movement);
      player.moveTo(0.5812176356685159);
      player.sync(0);
      for (let i = 0; i < parts; i += 1) player.advance(3600 / parts, always);
      return player;
    };
    const [whole, fine] = [at(1), at(36_000)];
    const passed = ({ record, seconds }: MechanicalPlayer) => record.state.elapsed + seconds;
    expect(Math.abs(whole.record.state.beat - fine.record.state.beat)).toBeLessThanOrEqual(1);
    expect(Math.abs(passed(whole) - passed(fine))).toBeLessThan(1e-9);
    expect(Math.abs(whole.ahead! - fine.ahead!)).toBeLessThan(1e-7);
  });

  it('計算を区切るちょうどのビートで切れても、すぐに止まり、巻ける', () => {
    const state = { ...createPlayer(movement).record.state, beat: 1_209_600 - 64, elapsed: 151_192 };
    const player = createPlayer(movement, { opening: { state, place: { stage: 0, part: 0 } } });
    player.sync(0);
    player.advance(10, () => false);
    expect([player.stopped, player.behind, player.motion]).toEqual(['mainspring-empty', false, 'idle']);
    player.wind();
    expect(player.record.cause.type).toBe('wind');
  });

  it('追い付いている間は Pause だけを受け付け、残りの時間は捨てる', () => {
    const player = synced(0);
    player.advance(8 * 3600, () => false);
    const { latest } = player;
    expect([player.behind, player.motion]).toEqual([true, 'live']);
    expect(player.ahead).toBeGreaterThan(-0.001); // まだ進めていない時間は、時計の遅れに数えない
    const before = [player.record, player.seconds, player.speed];
    const acts: (() => void)[] = [
      player.run, player.step, player.stepBack, player.reset, player.wind, player.nextStage, player.previousStage,
      () => player.seek(0), () => player.moveTo(0.9), () => player.goToStage(1), () => player.setSpeed(0.1), () => player.skip(60), () => player.sync(5),
    ];
    for (const act of acts) act();
    expect([player.record, player.seconds, player.speed, player.latest, player.motion]).toEqual([...before, latest, 'live']);
    player.pause();
    expect([player.behind, player.motion, player.ahead]).toEqual([false, 'idle', null]);
    player.advance(1, always);
    expect([player.record, player.seconds]).toEqual(before.slice(0, 2));
    // 捨てた時間は、次に動かしても戻らない
    player.setSpeed(1);
    player.run();
    player.advance(0.5, always);
    expect(player.record.state.beat - (before[0] as MechanicalPlayer['record']).state.beat).toBeLessThanOrEqual(5);
  });

  it('戻った直後に巻いても、先に時間を進め切っていれば、巻く前の時間は巻く前のトルクで進む', () => {
    const player = synced(0);
    player.advance(3600, always);
    const { beat } = player.record.state;
    player.wind();
    expect([player.motion, player.record.cause.type, player.record.state.beat]).toEqual(['live', 'wind', beat]);
    expect(player.ahead).toBeCloseTo(-0.19, 2);
    player.advance(10, always);
    expect(player.motion).toBe('live');
  });

  it('ゼンマイが切れたら、残りの時間を捨てて止まる。初めから切れていれば、針だけを合わせる', () => {
    const player = createPlayer(short);
    player.sync(0);
    player.advance(1e6, always);
    expect([player.motion, player.stopped, player.behind, player.ahead, player.record.state.beat]).toEqual(['idle', 'mainspring-empty', false, null, 45]);
    player.advance(5, always);
    const { latest } = player;
    player.sync(1_234_567);
    expect([player.motion, player.latest, player.record.cause.type]).toEqual(['idle', latest + 1, 'hands']);
    expect(gap(player, 1234.567)).toBeCloseTo(0, 6);
    // 巻いても、勝手には動き出さず、捨てた時間も戻らない
    player.wind();
    player.advance(5, always);
    expect([player.motion, player.record.state.beat]).toEqual(['idle', 45]);
  });

  it('時計を戻された（0 秒たった）ときも動き続ける。速さを変えると、実時間から離れる。巻いても離れない', () => {
    const player = synced(100);
    player.advance(0, always);
    expect([player.motion, player.behind]).toEqual(['live', false]);
    player.wind();
    player.setSpeed(1);
    expect(player.motion).toBe('live');
    player.setSpeed(0.1);
    expect([player.motion, player.ahead]).toEqual(['run', null]);
    for (const act of [() => player.pause(), () => player.step(), () => player.stepBack(), () => player.skip(60), () => player.seek(3), () => player.moveTo(0.2), () => player.run()]) {
      player.sync(0);
      player.advance(1, always);
      expect(player.motion).toBe('live');
      act();
      expect([player.motion === 'live', player.ahead]).toEqual([false, null]);
    }
  });

  it('満巻きの知らせは、合わせると消える', () => {
    const player = createPlayer(movement);
    player.wind();
    expect(player.windRefused).toBe(true);
    player.sync(0);
    expect(player.windRefused).toBe(false);
  });

  it('過去の位置で合わせると、それより後の記録を捨てる（STP-04）', () => {
    const player = createPlayer(movement);
    player.setAnimated(false);
    for (let i = 0; i < 20; i += 1) player.step();
    player.seek(5);
    player.sync(0);
    expect([player.record.position, player.latest]).toEqual([6, 6]);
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
      () => player.sync(random() * 86_400_000),
      player.wind,
    ];
    let stops = 0;
    let undone = 0;
    for (let i = 0; i < 20_000; i += 1) {
      if (random() < 0.4) acts[pick(acts.length)]!();
      else player.advance(random() * 0.3, () => random() < 0.5);
      if (random() < 0.002) player.reset();
      if (!player.behind && random() < 0.1) {
        // 操作は、直後の Step Back で、いつでも元に戻る
        const before = [player.record, player.seconds];
        if (random() < 0.5) player.wind();
        else player.sync(random() * 86_400_000);
        if (!player.windRefused) {
          if (random() < 0.3) player.advance(0, always);
          player.stepBack();
          expect([player.record, player.seconds]).toEqual(before);
          undone += 1;
        }
      }
      const { record, beat, seconds, share, pose, stopped } = player;
      expect(player.clock >= 0 && player.clock < 86_400 && Number.isFinite(player.ahead ?? 0)).toBe(true);
      expect(player.woundShown >= 90 && player.woundShown <= record.state.wound).toBe(true);
      const found = beatFrom(short, record.state);
      expect(typeof found === 'string' ? [stopped, beat] : [beat, stopped]).toEqual([found, null]);
      if (stopped !== null) stops += 1;
      expect(seconds >= 0 && seconds <= (beat?.seconds ?? 0) && share >= 0 && share <= 1).toBe(true);
      expect([pose.balance, pose.fork, ...pose.bodies].every(Number.isFinite)).toBe(true);
      expect(record.position >= player.oldest && record.position <= player.latest).toBe(true);
    }
    expect(stops).toBeGreaterThan(100);
    expect(undone).toBeGreaterThan(500);
    player.pause();
    settle(player);
    player.reset();
    expect([player.record.state, player.latest, player.seconds]).toEqual([initialState(short), 0, 0]);
  });
});
