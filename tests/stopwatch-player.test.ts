import { describe, expect, it } from 'vitest';
import { beatFrom, type ButtonAction, initialState, type MechanicalPose, poseAt, type State } from '../src/engine';
import { sampleMovement } from '../src/samples';
import { controlPose, controlShape, faceGap, hammerLifted, heartReach, leverLifted, NOSE_RADIUS, struckAngle, TIP_RADIUS, touchesOf, touchOf, turnOf, zeroing } from '../src/ui/model/control';
import { createPace } from '../src/ui/model/pace';
import { createPlayer, type MechanicalPlayer, secondsAt, shareAt, SPEEDS } from '../src/ui/model/player';
import { CLOCK_IDS, randomNumbers } from './helpers';

const movement = sampleMovement('stopwatch-1');
const N = 3600 / movement.beatsPerHour;
const ACTIONS = ['start', 'stop', 'zero'] as const;
const always = () => true;
const never = () => false;

const make = (options: Parameters<typeof createPlayer>[1] = {}): MechanicalPlayer => {
  const player = createPlayer(movement, options);
  player.setAnimated(false);
  return player;
};
const push = (player: MechanicalPlayer): ButtonAction => {
  const action = player.action!;
  player.press(action);
  return action;
};
/** 画面に出るものすべて */
const view = (player: MechanicalPlayer) => ({ state: player.record.state, position: player.record.position, seconds: player.seconds, pose: player.pose, stage: player.stage, measured: player.measured });
/** 動きが止まるまで、少しずつ進める */
const settle = (player: MechanicalPlayer, step = 0.05): void => {
  for (let i = 0; player.motion !== 'idle'; i += 1) {
    if (i > 1e6) throw new Error('止まりません');
    player.advance(step, always);
  }
};
/** 始めて、seconds 秒進めて、止める */
const measured = (player: MechanicalPlayer, seconds: number, speed: (typeof SPEEDS)[number] = 1): void => {
  player.setSpeed(speed);
  player.press('start');
  player.advance(seconds / speed, always);
  player.press('stop');
};
/** ゼンマイが切れる beats ビート前の、計っているところから始める */
const nearEnd = (beats: number): MechanicalPlayer => {
  const at = (beat: number): State => ({ ...initialState(movement), beat, stopwatch: { pushes: 1, from: null, zero: { beat: 0, progress: 0, share: 0, elapsed: 0 } } });
  let [alive, empty] = [0, 1e9];
  while (empty - alive > 1) {
    const middle = Math.floor((alive + empty) / 2);
    if (beatFrom(movement, at(middle)) === 'mainspring-empty') empty = middle;
    else alive = middle;
  }
  return make({ opening: { state: { ...at(empty - beats), elapsed: (empty - beats) * N }, place: { stage: 0, part: 0 } } });
};
const causes = (player: MechanicalPlayer): string[] => {
  const at = player.record.position;
  const list: string[] = [];
  for (let i = player.oldest; i <= player.latest; i += 1) {
    player.seek(i);
    list.push(player.record.cause.type);
  }
  player.seek(at);
  return list;
};

describe('ストップウォッチの再生（SWT-05・5.16）', () => {
  it('スタートで動き出し、ストップで止まる。Step Back は、止める前の位置に戻し、止まったまま待つ', () => {
    const player = make();
    expect([player.action, player.motion, player.stopped, player.beat]).toEqual(['start', 'idle', 'held', null]);
    player.run();
    player.step();
    expect([player.motion, player.latest]).toEqual(['idle', 0]); // 止めてある間は、動かない
    player.setSpeed(1);
    push(player);
    expect([player.motion, player.action, player.started?.cause.type]).toEqual(['run', 'stop', 'start']);
    player.advance(1.234, always);
    expect([player.motion, player.record.state.beat, player.started?.cause.type]).toEqual(['run', 6, 'start']);
    const before = view(player);
    push(player);
    expect([player.motion, player.stopped, player.record.cause.type, player.action, player.started]).toEqual(['idle', 'held', 'stop', 'zero', null]);
    expect(player.measured!.ran).toBeCloseTo(1.234, 12);
    expect(player.pose.balance).toBeCloseTo(before.pose.balance, 9);
    player.stepBack();
    expect(view(player)).toEqual(before);
    expect(player.motion).toBe('idle');
    // 続けて行った操作も、1 つずつ戻る
    push(player);
    const stopped = view(player);
    push(player);
    expect([player.record.cause.type, player.measured!.shown, player.measured!.ran]).toEqual(['zero', 0, 0]);
    player.stepBack();
    expect(view(player)).toEqual(stopped);
    player.stepBack();
    expect(view(player)).toEqual(before);
  });

  it('時間の進め方と、押した人に見えていた動きが違えば、何もしない', () => {
    const player = make();
    for (const wrong of ['stop', 'zero'] as const) player.press(wrong);
    expect(player.latest).toBe(0);
    const clock = createPlayer(sampleMovement('low-beat-1'));
    for (const action of ACTIONS) clock.press(action);
    clock.setTimed(true);
    expect([clock.latest, clock.action, clock.measured, clock.motion]).toEqual([0, null, null, 'idle']);
  });

  it('記録を Step・Run・段階の移動でたどると、止めたところまで進み、同じ姿で止まる', () => {
    const random = randomNumbers(1);
    const player = make();
    /** 止めた記録の位置と、止めたときの姿 */
    const stops: { position: number; before: ReturnType<typeof view>; after: ReturnType<typeof view> }[] = [];
    for (let i = 0; i < 25; i += 1) {
      player.setSpeed(1);
      player.press('start');
      player.advance(random() * (i % 3 === 0 ? 0.2 : 2), always);
      const before = view(player);
      player.press('stop');
      stops.push({ position: player.record.position, before, after: view(player) });
      if (i % 4 === 1) player.wind();
      player.press('zero');
    }
    const [last, whole] = [player.latest, causes(player)];
    /** 止めた記録に着いたときの、その手前と着いた後の姿 */
    const same = (at: number) => {
      const stop = stops.find(({ position }) => position === player.record.position)!;
      expect(view(player)).toEqual(stop.after);
      expect(stop.position).toBe(stops[at]!.position);
    };

    player.seek(0);
    for (let i = 0; i < stops.length; i += 1) {
      player.run();
      const seen: number[] = [];
      while (player.motion !== 'idle') {
        seen.push(player.record.state.elapsed + player.seconds);
        player.advance(0.013, always);
      }
      expect(seen.every((time, k) => k === 0 || time > seen[k - 1]!)).toBe(true);
      same(i);
    }
    player.run();
    settle(player);
    expect([player.record.position, player.latest]).toEqual([last, last]);

    player.seek(0);
    for (let at = 0, i = 0; at < last; at += 1) {
      player.step();
      expect(player.record.position).toBe(at + 1);
      if (player.record.cause.type === 'stop') same(i++);
    }
    player.step();
    expect([player.record.position, causes(player)]).toEqual([last, whole]);

    // 段階を 1 つずつ。止めた位置より先の段階は通らない
    player.seek(0);
    const forward: string[] = [];
    while (player.record.position < last) {
      player.nextStage();
      const place = `${player.record.position}/${player.stage}`;
      if (player.beat !== null) {
        expect(player.reachable[player.stage]).toBe(true);
        expect(player.beat.segments[player.stage]!.seconds).toBeGreaterThan(0);
        const next = player.record.position < last ? stops.find(({ position }) => position === player.record.position + 1) : undefined;
        if (next !== undefined) expect(player.seconds).toBeLessThanOrEqual(next.before.seconds);
      }
      forward.push(place);
    }
    // 戻るときは、時間を進めた記録の段階だけを、逆の順に通る
    const back: string[] = [];
    for (;;) {
      const before = [player.record.position, player.seconds];
      player.previousStage();
      if (player.record.position === before[0] && player.seconds === before[1]) break;
      back.push(`${player.record.position}/${player.stage}`);
    }
    const moments = (list: string[]) => new Set(list);
    expect(back.length).toBeGreaterThan(300);
    expect([...moments(forward)].filter((place) => !moments(back).has(place) && !whole[Number(place.split('/')[0])]!.match(/stop|zero|start|wind/))).toEqual([]);
  });

  it('止める前に巻いた記録でも、巻く前のビートのつまみと段階は、止めたところで終わる（付録 B.20 の B-2）', () => {
    for (const winds of [1, 2]) {
      const player = make();
      player.setSpeed(1);
      player.press('start');
      player.advance(500, always);
      player.pause();
      player.moveTo(0.05);
      for (let i = 0; i < winds; i += 1) {
        player.wind();
        player.advance(0, always);
      }
      // 満巻きにならないように、巻いた後の記録を作る
      const wound = player.latest;
      player.press('stop');
      const stop = view(player);
      const before = wound - causes(player).filter((type) => type === 'wind').length;
      player.seek(before);
      expect([player.record.cause.type, player.latest]).toEqual(['beat', wound + 1]);
      expect(player.reachable).toEqual([true, false, false, false, false]);
      player.goToStage(4);
      expect(player.stage).toBe(0);
      let last = -1;
      for (const share of [0, 0.3, 0.7, 1]) {
        player.seek(before);
        player.moveTo(share);
        // つまみのどこから動かしても、計った時間は戻らず、止めた記録に着く
        const { ran } = player.measured!;
        expect(ran).toBeGreaterThan(last);
        expect(ran).toBeLessThanOrEqual(stop.measured!.ran + 1e-12);
        last = ran;
        player.run();
        player.advance(0.001, always);
        expect(player.measured!.ran).toBeGreaterThanOrEqual(ran - 1e-12);
        settle(player);
        expect(view(player)).toEqual(stop);
      }
      player.seek(before);
      player.nextStage();
      for (let i = 0; i <= winds; i += 1) player.step();
      expect(view(player)).toEqual(stop);
    }
  });

  it('Run を押したら、時間を進めない記録はその場で通り過ぎる。動いている間、ボタンの名前は変わらない（付録 B.21 の B-1・B-3）', () => {
    const player = make();
    measured(player, 0.3);
    push(player);
    measured(player, 0.4);
    push(player);
    push(player);
    player.advance(0.2, always);
    player.pause();
    const stops = causes(player).flatMap((type, at) => (type === 'stop' ? [at + player.oldest] : []));
    expect(stops).toHaveLength(2);
    for (const from of [player.oldest, ...stops]) {
      for (const go of [() => player.run(), () => player.skip(10)]) {
        player.seek(from);
        go();
        expect([from, player.moving, player.action, player.beat === null]).toEqual([from, true, 'stop', false]);
        player.pause();
      }
      player.seek(from);
      player.run();
      while (player.motion === 'run') {
        expect(player.action).toBe('stop');
        player.advance(1 / 60, always);
        if (player.record.position === player.latest) break;
      }
      player.pause();
    }
    // 「ストップ」の記録は、押しただけでは通り過ぎない
    player.seek(stops[0]! - 1);
    player.moveTo(1);
    player.run();
    expect([player.record.position, player.action]).toEqual([stops[0]! - 1, 'stop']);
  });

  it('まとめて進めるときは「ストップ」の記録で止まらず、ビート数で数える', () => {
    const player = make();
    for (let i = 0; i < 5; i += 1) {
      measured(player, 3.05);
      player.press('zero');
    }
    player.press('start');
    player.pause();
    const [position, beat] = [player.latest, player.record.state.beat];
    player.seek(0);
    player.skip(beat * N);
    settle(player);
    expect(player.record.state.beat).toBe(beat);
    expect(player.latest).toBe(position);
    // 記録の先まで進める
    player.seek(0);
    player.skip(60);
    settle(player);
    expect([player.record.state.beat, player.beat === null]).toEqual([300, false]);
    // 止めた状態で終わる記録なら、そこで終わる
    player.press('stop');
    player.seek(0);
    player.skip(3600);
    settle(player);
    expect([player.record.position, player.record.cause.type]).toEqual([player.latest, 'stop']);
  });

  it('過去の位置で押すと、後の記録を捨てる。履歴の上限を超えても壊れない', () => {
    const player = make();
    measured(player, 2);
    push(player);
    player.seek(4);
    player.moveTo(0.4);
    const before = view(player);
    push(player);
    expect([player.latest, player.record.position, player.record.cause.type]).toEqual([5, 5, 'stop']);
    player.stepBack();
    expect(view(player)).toEqual(before);

    const short = make({ limit: 8 });
    const random = randomNumbers(2);
    for (let i = 0; i < 300; i += 1) {
      if (random() < 0.4) push(short);
      else if (random() < 0.5) {
        if (short.motion === 'idle') short.run();
        short.advance(random(), always);
      } else short.seek(Math.floor(random() * (short.latest + 2)));
      expect(short.latest - short.oldest).toBeLessThan(8);
      expect(Number.isFinite(short.pose.balance + short.share + short.measured!.shown)).toBe(true);
    }
  });

  it('でたらめに操作しても、記録は変わらず、同じ位置では同じ姿になる', () => {
    for (let seed = 1; seed <= 12; seed += 1) {
      const random = randomNumbers(seed);
      const player = make();
      let known = new Map<number, State>();
      for (let i = 0; i < 400; i += 1) {
        const pick = random();
        const past = player.record.position < player.latest;
        const before = view(player);
        if (pick < 0.25) {
          push(player);
          if (past) known = new Map([...known].filter(([at]) => at < player.record.position));
          if (random() < 0.3) {
            player.stepBack();
            // スタートの後は Run になっているので、止まって戻る
            expect(view(player)).toEqual(before);
          }
        } else if (pick < 0.3) {
          player.wind();
          if (past && !player.windRefused) known = new Map([...known].filter(([at]) => at < player.record.position));
          if (random() < 0.5 && !player.windRefused) {
            player.stepBack();
            expect(view(player)).toEqual(before);
          }
        } else if (pick < 0.5) player.step();
        else if (pick < 0.6) player.stepBack();
        else if (pick < 0.65) player.nextStage();
        else if (pick < 0.7) player.previousStage();
        else if (pick < 0.75) player.moveTo(random());
        else if (pick < 0.8) player.goToStage(Math.floor(random() * 5));
        else if (pick < 0.85) player.seek(Math.floor(random() * (player.latest + 1)));
        else {
          if (random() < 0.5) player.run();
          player.advance(random() * 0.7, always);
        }
        const { position, state } = player.record;
        if (known.has(position)) expect(state).toBe(known.get(position));
        else known.set(position, state);
        if (player.beat !== null) {
          expect(player.pose).toEqual(poseAt(movement, player.beat, player.seconds));
          expect(player.beat).toEqual(beatFrom(movement, state));
          expect(player.reachable[player.stage]).toBe(true);
        }
        expect(player.share >= 0 && player.share <= 1).toBe(true);
        expect(player.record.state.hands).toBe(0);
      }
    }
  });
});

describe('途中から始まる・途中で終わるビートの見せ方（SWT-05・5.16）', () => {
  it('引き伸ばした位置は、再生できる段階だけに配る。何も動かない区間が無い', () => {
    const random = randomNumbers(3);
    const player = make();
    for (let i = 0; i < 60; i += 1) {
      measured(player, 0.05 + random() * 0.6);
      player.press('zero');
    }
    let held = 0;
    for (let at = 0; at < player.latest; at += 1) {
      player.seek(at);
      const { beat } = player;
      if (beat === null) continue;
      player.moveTo(1);
      const until = player.seconds;
      if (until === 0) continue;
      if (until < beat.seconds || beat.start.stopwatch!.from !== null) held += 1;
      let last = -1;
      for (let k = 0; k <= 50; k += 1) {
        const seconds = secondsAt(beat, k / 50, until);
        expect(seconds).toBeGreaterThan(last);
        expect(shareAt(beat, seconds, until)).toBeCloseTo(k / 50, 9);
        last = seconds;
      }
      expect(last).toBe(until);
    }
    expect(held).toBeGreaterThan(80);
  });

  it('Step にかける時間も、見せる幅のぶんだけ短い', () => {
    const player = make();
    player.press('start');
    player.advance(0.5, always);
    player.pause();
    player.goToStage(4); // 落下の後で止める
    player.press('stop');
    player.press('zero');
    player.press('start');
    player.setAnimated(true);
    player.setSpeed(1);
    const time = (): number => {
      player.step();
      let spent = 0;
      for (; player.motion === 'step'; spent += 0.01) player.advance(0.01, always);
      return spent;
    };
    player.pause();
    const [rest, whole] = [time(), time()];
    expect(whole).toBeCloseTo(2.4, 1);
    expect(rest).toBeCloseTo(2.4 * 0.22, 1); // 最後の静止だけ
    expect(player.record.cause.type).toBe('beat');
    // 記録にある、途中で終わるビート
    player.seek(player.oldest);
    while (player.record.cause.type !== 'stop') {
      const spent = time();
      expect(spent).toBeLessThanOrEqual(2.41);
    }
  });

  it('飛ばした段階と、止めた位置より後の段階は、選べない', () => {
    const player = make();
    player.press('start');
    player.pause();
    player.goToStage(2);
    player.moveTo(player.share + 0.1); // 衝撃の途中
    expect(player.stage).toBe(2);
    push(player);
    push(player);
    push(player);
    player.pause();
    expect(player.reachable).toEqual([false, false, true, true, true]);
    player.goToStage(0);
    expect([player.stage, player.seconds]).toEqual([2, 0]);
    player.goToStage(4);
    expect(player.stage).toBe(4);
    player.seek(1);
    expect(player.reachable).toEqual([true, true, true, false, false]);
    player.goToStage(3);
    expect(player.stage).toBe(0);
    player.moveTo(1);
    expect(player.stage).toBe(2);
    player.nextStage();
    expect(player.record.cause.type).toBe('stop');
  });

  it('これから続くビートは、記録にある「ストップ」で終わる。記録が無ければ、計算して続ける', () => {
    const player = make();
    expect([...player.coming()]).toEqual([]);
    measured(player, 0.7);
    player.press('zero');
    player.press('start');
    player.pause();
    player.seek(1);
    const list = [...player.coming()];
    expect(list.length).toBe(player.latest - 3); // スタートからストップまでのビート
    const total = list.reduce((sum, { until }) => sum + until, 0);
    expect(total).toBeCloseTo(0.7, 12);
    player.seek(player.latest);
    let count = 0;
    for (const { beat, until } of player.coming()) {
      expect(until).toBe(beat.seconds);
      count += 1;
      if (count === 40) break;
    }
    expect(player.latest).toBe(player.record.position);
  });
});

describe('実際の速さで計る（SWT-06・5.16）', () => {
  it('1 時間ぶんを 1 回で進めても、細かく分けて進めても、同じところに着く', () => {
    const [once, often] = [make(), make()];
    for (const player of [once, often]) {
      player.setTimed(true);
      player.press('start');
      expect([player.motion, player.speed, player.ahead, player.syncedAt]).toEqual(['live', 1, null, null]);
    }
    once.advance(3600, always);
    for (let i = 0; i < 3600 * 7; i += 1) often.advance(1 / 7, always);
    for (const player of [once, often]) player.press('stop');
    expect(once.record.state.beat).toBe(often.record.state.beat);
    expect(once.measured!.ran).toBeCloseTo(3600, 6);
    expect(Math.abs(once.measured!.ran - often.measured!.ran)).toBeLessThan(1e-6);
    expect(Math.abs(once.measured!.shown - often.measured!.shown)).toBeLessThan(1e-3);
  });

  it('追い付いている間のストップは、押した時刻までのぶんで止まる。後から過ぎた時間は足さない', () => {
    const player = make();
    player.setTimed(true);
    player.press('start');
    player.advance(1000, never);
    expect([player.behind, player.motion, player.stopping]).toEqual([true, 'live', false]);
    for (const other of ['start', 'zero'] as const) player.press(other);
    player.step();
    player.stepBack();
    player.reset();
    player.setSpeed(0.1);
    expect([player.behind, player.stopping, player.speed]).toEqual([true, false, 1]);
    player.press('stop');
    expect([player.behind, player.stopping, player.action]).toEqual([true, true, 'stop']);
    player.press('stop'); // 2 度押しても、同じ
    let frames = 0;
    for (; player.motion !== 'idle'; frames += 1) player.advance(0.5, never);
    expect(frames).toBeGreaterThan(10);
    expect([player.record.cause.type, player.behind, player.stopping, player.action]).toEqual(['stop', false, false, 'zero']);
    expect(player.measured!.ran).toBeCloseTo(1000, 6);
    player.stepBack();
    expect([player.motion, player.action]).toEqual(['idle', 'stop']);
  });

  it('追い付く途中でゼンマイが切れたら、切れた折り返しで止める。Pause なら、残りと「ストップ」を取り消す', () => {
    const dead = nearEnd(1000);
    dead.setTimed(true);
    dead.run();
    dead.advance(3600, never);
    expect(dead.behind).toBe(true);
    dead.press('stop');
    while (dead.motion !== 'idle') dead.advance(1, always);
    expect([dead.record.cause.type, dead.record.state.stopwatch!.from]).toEqual(['stop', { stage: 0, angle: dead.record.state.swing, share: 0 }]);
    dead.stepBack();
    expect(dead.stopped).toBe('mainspring-empty');
    expect(dead.latest).toBe(1001);

    const paused = make();
    paused.setTimed(true);
    paused.press('start');
    paused.advance(1000, never);
    paused.press('stop');
    paused.advance(0, never);
    paused.pause();
    expect([paused.motion, paused.behind, paused.stopping, paused.action, paused.record.cause.type]).toEqual(['idle', false, false, 'stop', 'beat']);
    const { ran } = paused.measured!;
    paused.run();
    paused.advance(2, always);
    expect(paused.measured!.ran).toBeCloseTo(ran + 2, 9);
  });

  it('記録をたどっていて「ストップ」の記録で止まったら、押しかけた「ストップ」は「0 に戻す」に化けない', () => {
    const player = make();
    player.setTimed(true);
    player.press('start');
    player.advance(1000, always);
    player.press('stop');
    const [latest, stopped] = [player.latest, view(player)];
    player.seek(0);
    player.run();
    expect(player.motion).toBe('live');
    player.advance(5000, never);
    player.press('stop');
    while (player.motion !== 'idle') player.advance(1, never);
    expect([player.latest, view(player)]).toEqual([latest, stopped]);
    player.press('stop'); // 画面には、まだ「ストップ」と出ていた
    expect(player.latest).toBe(latest);
  });

  it('「学ぶ」と「眺める」、速さ、Pause の切り替え', () => {
    const player = make();
    player.press('start');
    expect([player.motion, player.speed]).toEqual(['run', 0.1]); // 「学ぶ」では、いまの速さの Run
    player.setTimed(true);
    expect([player.motion, player.speed]).toEqual(['live', 1]);
    player.setSpeed(0.02);
    expect([player.motion, player.speed]).toEqual(['run', 0.02]);
    player.setSpeed(1);
    expect(player.motion).toBe('live');
    player.pause();
    player.run();
    expect(player.motion).toBe('live');
    player.pause();
    player.setSpeed(0.1);
    player.run();
    expect([player.motion, player.speed]).toEqual(['run', 0.1]);
    player.press('stop');
    player.press('zero');
    player.press('start');
    expect([player.motion, player.speed]).toEqual(['live', 1]); // 「眺める」のスタートは、実際の速さで計る
    player.setTimed(false);
    expect(player.motion).toBe('live'); // 「学ぶ」へ戻っても、そのまま動き続ける
    player.press('stop');
    player.setTimed(false);
    player.setSpeed(0.1);
    player.setTimed(true);
    expect([player.motion, player.speed]).toEqual(['idle', 1]); // 止まっていれば、止まったまま
    player.press('zero');
    player.setTimed(false);
    player.press('start');
    expect(player.motion).toBe('run');
    player.sync(1000);
    expect([player.motion, player.record.cause.type]).toEqual(['run', 'start']); // 針は合わせない
    expect(causes(player)).not.toContain('hands');
  });

  it('遅い速さで切れても、「眺める」で巻けば、実際の速さで計る（付録 B.20 の B-4）', () => {
    for (const speed of [0.1, 0.02] as const) {
      const player = nearEnd(100);
      player.setTimed(true);
      player.setSpeed(speed);
      player.run();
      player.advance(100_000, always);
      expect([player.stopped, player.speed]).toEqual(['mainspring-empty', speed]);
      const { ran } = player.measured!;
      player.wind();
      expect([player.motion, player.speed]).toEqual(['live', 1]);
      player.advance(1, always);
      expect(player.measured!.ran).toBeCloseTo(ran + 1, 6);
    }
  });

  it('「眺める」でゼンマイが切れたら、残りの時間を捨てて止まる。計っているときに巻けば、また計る', () => {
    const player = nearEnd(1000);
    player.setTimed(true);
    player.run();
    player.advance(3600, always);
    expect([player.stopped, player.motion]).toEqual(['mainspring-empty', 'idle']);
    const { ran } = player.measured!;
    player.advance(100, always);
    expect(player.measured!.ran).toBe(ran);
    player.wind();
    expect(player.motion).toBe('live');
    player.advance(1, always);
    expect(player.measured!.ran).toBeCloseTo(ran + 1, 6);
    // 止めてあれば、巻いても動かない
    player.press('stop');
    player.wind();
    expect([player.motion, player.stopped]).toEqual(['idle', 'held']);
    // 「学ぶ」では、いまと同じく、巻いただけでは動かない
    const learning = nearEnd(0);
    expect(learning.stopped).toBe('mainspring-empty');
    learning.wind();
    expect([learning.motion, learning.stopped]).toEqual(['idle', null]);
  });
});

describe('描画と操作の時刻（5.4・5.16）', () => {
  /** 描画の時刻と外の時計が、同じ速さで進む画面。ms は、始めてからのミリ秒 */
  const screen = () => {
    const player = make();
    const pace = createPace(player, 1e12);
    let started = false;
    return {
      player,
      pace,
      draw: (ms: number, keepGoing = always): void => pace.draw(1e12 + ms, ms, keepGoing),
      act: (ms: number, change: () => void, keepGoing = always): void => {
        pace.operate(1e12 + ms, ms, keepGoing);
        change();
        if (!started) pace.start(ms);
        started = true;
      },
    };
  };

  it('「ストップ」を待っている間に Pause を押したら、残りがわずかでも、「ストップ」を取り消す（付録 B.20 の B-1）', () => {
    for (const [away, left] of [[15_000, 'わずか'], [600_000, 'たくさん']] as const) {
      const { player, act } = screen();
      act(0, () => {
        player.setTimed(true);
        player.press('start');
      });
      act(away, () => player.press('stop'), never);
      expect([left, player.behind, player.stopping]).toEqual([left, true, true]);
      act(away + 1, () => player.pause(), never);
      expect([left, player.motion, player.stopping, player.action]).toEqual([left, 'idle', false, 'stop']);
      expect(player.measured!.ran).toBeLessThan(away / 1000 - 1);
    }
  });

  it('外の時計の差から、遅い速さへ替えた後は、替えたときからの時間だけを進める（付録 B.20 の B-3）', () => {
    for (const away of [1000, 60_000]) {
      const { player, act, draw } = screen();
      act(0, () => {
        player.setTimed(true);
        player.press('start');
      });
      draw(16);
      act(away, () => player.setSpeed(0.1)); // ほかのタブから戻った直後でも同じ
      expect([player.motion, player.measured!.ran]).toEqual(['run', expect.closeTo(away / 1000, 9)]);
      draw(away + 16);
      expect(player.measured!.ran).toBeCloseTo(away / 1000 + 0.0016, 9);
      act(away + 20, () => player.setSpeed(1));
      draw(away + 50);
      expect([player.motion, player.measured!.ran]).toEqual(['live', expect.closeTo(away / 1000 + 0.0016 + 0.03, 9)]);
    }
  });

  it('描画の時刻が、操作の時刻より少し前でも、同じ時間を 2 度数えない（付録 B.21 の B-2）', () => {
    // ブラウザーが渡す描画の時刻は、直前の操作で読んだ時刻より、前のことがある
    const { player, act, draw, pace } = screen();
    act(0, () => {
      player.setTimed(true);
      player.press('start');
    });
    draw(16);
    act(1000, () => player.setSpeed(0.1));
    pace.draw(1e12 + 1002, 995, always);
    expect(player.measured!.ran).toBeCloseTo(1, 9);
    pace.draw(1e12 + 1018, 1011, always);
    expect(player.measured!.ran).toBeCloseTo(1.0011, 9);
    // 描画を始めたすぐ後も同じ
    const other = screen();
    other.act(1000, () => {
      other.player.setSpeed(1);
      other.player.press('start');
    });
    other.draw(995);
    other.draw(1011);
    expect(other.player.measured!.ran).toBeCloseTo(0.011, 9);
  });

  it('止まっている間に過ぎた時間は、数えない。パソコンの時計が戻されても、戻らない', () => {
    const { player, act, draw, pace } = screen();
    act(0, () => player.setTimed(true));
    act(5000, () => player.press('start'));
    draw(5016);
    expect(player.measured!.ran).toBeCloseTo(0.016, 12);
    pace.draw(1e12 - 3_600_000, 5032, always);
    expect(player.measured!.ran).toBeCloseTo(0.016, 12);
    pace.draw(1e12 - 3_600_000 + 500, 5048, always);
    expect(player.measured!.ran).toBeCloseTo(0.516, 9);
    expect(pace.reached).toBe(1e12 - 3_600_000 + 500);
  });
});

describe('0 に戻す動き（SWT-03・5.16）', () => {
  const shape = controlShape(movement)!;
  const { hammer, column, lever, balance } = shape;

  it('ハートを押す面までの距離は、傾けるほど大きい。探して求めた値とも合う', () => {
    for (const { heart } of hammer.faces) {
      const slow = (lean: number): number => {
        let best = -Infinity;
        for (let at = -180; at <= 180; at += 0.02) best = Math.max(best, 10 * (heart.low + ((heart.high - heart.low) * Math.abs(at)) / 180) * Math.cos(((at - lean) * Math.PI) / 180));
        return best;
      };
      let last = -Infinity;
      for (let lean = 0; lean <= 180; lean += 0.25) {
        const reach = heartReach(heart, lean);
        expect(reach).toBeGreaterThan(last);
        last = reach;
        if (lean % 15 === 0) expect(Math.abs(reach - slow(lean))).toBeLessThan(1e-5);
      }
      expect(last).toBeCloseTo(heart.high * 10, 12);
    }
  });

  it('0.1° ごとのどの向きからも、触れるまで動かず、逆に回らず、0 に着く', () => {
    expect(Math.abs(hammer.lift)).toBeGreaterThan(6);
    expect(Math.abs(hammer.lift)).toBeLessThan(9);
    const steps = 30;
    const angles = Array.from({ length: steps + 1 }, (_, i) => hammer.lift * (1 - i / steps));
    for (const face of hammer.faces) {
      const bad: string[] = [];
      const sides = new Set<number>();
      for (let from = 0; from < 3600; from += 1) {
        const touch = touchOf(hammer, face, from / 10);
        let last = touch.start;
        for (const at of angles) {
          const angle = struckAngle(hammer, touch, at);
          const move = ((((angle - last + 180) % 360) + 360) % 360) - 180;
          // 触れるまでは動かず、触れてからは、同じ側（1 は反時計回り）へだけ回る
          if (Math.abs(at) > Math.abs(touch.at) ? move !== 0 : touch.side * move > 1e-6) bad.push(`${from / 10}° ${at} ${move}`);
          last = angle;
        }
        // 触れるところの前後で、針が飛ばない
        const [before, after] = [touch.at + Math.sign(hammer.lift) * 1e-7, touch.at].map((at) => struckAngle(hammer, touch, at)) as [number, number];
        if (Math.abs(((((after - before + 180) % 360) + 360) % 360) - 180) > 1e-3) bad.push(`${from / 10}° ${before} → ${after}`);
        if (Math.abs(last) > 1e-6) bad.push(`${from / 10}° 着いたところ ${last}`);
        // 回った角度の合計は、着くまでの向きと合う
        const turned = turnOf(touch);
        if (from !== 0 && (Math.sign(turned) !== -touch.side || Math.abs(((((from / 10 + turned + 180) % 360) + 360) % 360) - 180) > 1e-9)) bad.push(`${from / 10}° 回った角度 ${turned}`);
        sides.add(touch.side);
      }
      expect(bad).toEqual([]);
      expect(sides).toEqual(new Set([1, -1]));
    }
    const turns = (from: number): number[] => touchesOf(shape, movement.bodies.map(() => from)).map(turnOf);
    expect([turns(0), turns(90), turns(270)]).toEqual([[0, 0], [-90, -90], [90, 90]]);
  });

  it('離れたハンマーは、ハートがどちらを向いていても当たらない。押し切ると、ちょうど 0 の向きを押さえる', () => {
    for (const face of hammer.faces) {
      expect(faceGap(hammer, face, hammer.lift)).toBeGreaterThan(face.heart.high * 10 + 0.99);
      expect(faceGap(hammer, face, 0)).toBeCloseTo(heartReach(face.heart, 0), 12);
    }
  });

  it('つめと柱: 動きと合い、乗ったつめは外周に触れ、降りたつめは柱に当たらない（SWT-01）', () => {
    const [cx, cy] = column.center;
    const spin = ([px, py]: readonly [number, number], [x, y]: readonly [number, number], degrees: number): readonly [number, number] => {
      const [s, c] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
      return [px + (x - px) * c - (y - py) * s, py + (x - px) * s + (y - py) * c];
    };
    /** 点から、pushes 回押したときの柱までの距離。中なら 0 */
    const toColumns = ([x, y]: readonly [number, number], pushes: number): number => {
      const [radius, toward] = [Math.hypot(x - cx, y - cy), (Math.atan2(x - cx, -(y - cy)) * 180) / Math.PI];
      const pitch = 360 / column.columns;
      const off = Math.abs(((((toward - column.start - column.step * pushes + pitch / 2) % pitch) + pitch) % pitch) - pitch / 2);
      if (off <= column.half) return Math.max(0, radius - column.radius);
      const beside = ((off - column.half) * Math.PI) / 180;
      const along = Math.min(Math.max(radius * Math.cos(beside), column.radius * 0.65), column.radius);
      return Math.hypot(radius * Math.cos(beside) - along, radius * Math.sin(beside));
    };
    for (let pushes = 0; pushes < 30; pushes += 1) {
      const pose = controlPose(shape, pushes, 1);
      expect(pose.column).toBeCloseTo(24 * pushes, 9);
      for (const [part, lifted, angle] of [[hammer, hammerLifted(pushes), pose.hammer], [lever, leverLifted(pushes), pose.lever]] as const) {
        const nose = spin(part.pivot, part.nose, angle);
        expect(angle).toBe(lifted ? part.lift : 0);
        const gap = toColumns(nose, pushes) - NOSE_RADIUS;
        if (lifted) expect(Math.abs(gap)).toBeLessThan(1e-6);
        else expect(gap).toBeGreaterThan(0.3); // 0.03 mm
      }
      expect([hammerLifted(pushes), leverLifted(pushes)]).toEqual([[false, false], [true, true], [true, false]][pushes % 3]);
      // レバーの先は、止めるとテンプの縁に触れ、離れると当たらない
      const tip = spin(lever.pivot, lever.tip, pose.lever);
      const apart = Math.hypot(tip[0] - balance.center[0], tip[1] - balance.center[1]) - balance.radius - TIP_RADIUS;
      if (leverLifted(pushes)) expect(apart).toBeGreaterThan(3);
      else expect(Math.abs(apart)).toBeLessThan(1e-9);
    }
  });

  it('画面では 0.3 秒かけて戻す。時計の時間も、輪列も、テンプも動かない', () => {
    const player = createPlayer(movement);
    player.setSpeed(1);
    player.press('start');
    player.advance(37.4, always);
    player.press('stop');
    while (player.moving) player.advance(0.02, always);
    const before = player.pose;
    player.press('zero');
    const latest = player.latest;
    const hearts = hammer.faces.map(({ body }) => body);
    const others = (pose: MechanicalPose) => [pose.balance, pose.fork, pose.progress, ...pose.bodies.filter((_, index) => !hearts.includes(index))];
    let frames = 0;
    for (; player.moving; frames += 1) {
      expect(others(player.pose)).toEqual(others(before));
      expect(hearts.map((index) => player.pose.bodies[index])).toEqual(hearts.map((index) => zeroing(shape, touchesOf(shape, before.bodies), player.pressShown).get(index)));
      player.advance(1 / 60, always);
    }
    expect(frames).toBe(18);
    expect(hearts.map((index) => player.pose.bodies[index])).toEqual([0, 0]);
    expect([player.latest, player.record.state.elapsed, others(player.pose)]).toEqual([latest, player.previous!.state.elapsed, others(before)]);
  });

  it('スタートで針が回り出すとき、ハンマーは先に離れていて、ハートに当たらない（付録 B.21 の A-3）', () => {
    /** 面からハートまでの、いちばん狭いすき間（図の長さ） */
    const gap = (player: MechanicalPlayer): number => {
      const { hammer: degrees } = controlPose(shape, player.record.state.stopwatch!.pushes, player.pressShown);
      return Math.min(...hammer.faces.map((face) => faceGap(hammer, face, degrees) - heartReach(face.heart, Math.abs(((((player.pose.bodies[face.body]! + 180) % 360) + 360) % 360) - 180))));
    };
    for (const share of [null, 0.05, 0.3, 0.6, 0.95]) {
      const player = createPlayer(movement);
      player.setSpeed(1);
      if (share !== null) {
        // 衝撃の途中で 0 に戻しておくと、スタートしたとたんに針が回る
        player.press('start');
        player.advance(5, always);
        player.pause();
        const { from, seconds } = player.beat!.segments[2]!;
        player.moveTo(shareAt(player.beat!, from + seconds * share));
        player.press('stop');
        player.press('zero');
        while (player.moving) player.advance(0.02, always);
      }
      player.press('start');
      let least = Infinity;
      for (let i = 0; i < 350; i += 1) {
        least = Math.min(least, gap(player));
        player.advance(0.001, always);
      }
      // 図の長さの 1/1000 は、0.1 マイクロメートル
      expect([share, least]).toEqual([share, expect.closeTo(0, 3)]);
      expect(gap(player)).toBeGreaterThan(0.9);
    }
  });

  it('時計には、ボタンのしくみが無い', () => {
    for (const id of CLOCK_IDS) expect(controlShape(sampleMovement(id))).toBeNull();
  });
});
