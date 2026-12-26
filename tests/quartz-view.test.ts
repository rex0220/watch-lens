import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { beatFrom, initialState, inspect, poseAt, pulseOf, type QuartzBeat, type State } from '../src/engine';
import { quartzScene } from '../src/explain/quartz';
import { isSampleId, MECHANICAL_IDS, sampleMovement } from '../src/samples';
import { decodeShare, encodeShare } from '../src/share';
import { type Language, LANGUAGES, tellHappening, tellScene, TEXTS, textsFor } from '../src/text';
import { digits, withUnit } from '../src/text/format';
import { bodyCenter, DIAL_MARKS, extentOf, SCALE } from '../src/ui/model/geometry';
import { barsLab, FIRST_LAYERS, LAYERS, layerOfGear, layersIn, modeAfter, revealing, switchMode } from '../src/ui/model/look';
import { currentRoute, flowOpacity, forceRoute } from '../src/ui/model/marks';
import { CLOSEUP, closeupStator, lampsAt, magnetAngle, motorReach, motorShape, PLOT, plotAt, rotorSense, STAGES, WAVE, waveOf } from '../src/ui/model/motor';
import { partDetails } from '../src/ui/model/part-details';
import { partRows } from '../src/ui/model/part-rows';
import { gearsOf, outsideBodies, partColor, partKeys, partName, POWER_KEYS } from '../src/ui/model/parts';
import { createPlayer, type QuartzPlayer, screenSeconds, speedsOf, stretchOf } from '../src/ui/model/player';
import { fresh, openShared, shareText } from '../src/ui/model/shared-look';
import { soundsIn } from '../src/ui/model/sounds';
import { floorsOf, stackOf } from '../src/ui/model/stack';
import { storyOf } from '../src/ui/model/story';
import { teethBlurred } from '../src/ui/model/whirl';
import { createSchedule, type Strike } from '../src/ui/sound/schedule';
import { randomNumbers } from './helpers';

// クオーツの再生・音・図・値・共有 URL（QTZ-03・04・06〜10、docs/architecture.md 5.21）。エンジンは tests/quartz.test.ts、画面は tests/ui/quartz.test.tsx。

const movement = sampleMovement('quartz-1');
const languages = Object.keys(LANGUAGES) as Language[];
const always = (): boolean => true;
const DAY = 86_400;
const make = (animated = false, opening?: Parameters<typeof createPlayer>[1]): QuartzPlayer => {
  const player = createPlayer(movement, opening);
  player.setAnimated(animated);
  return player;
};
type Pose = QuartzPlayer['pose'];
const quartzBeatOf = (state: State): QuartzBeat => {
  const beat = beatFrom(movement, state);
  if (typeof beat === 'string') throw new Error(beat);
  return beat;
};
const FIRST = quartzBeatOf(initialState(movement));
const MISSED = quartzBeatOf({ ...initialState(movement), beat: 1, elapsed: 1, quartz: { steps: 0, polarity: -1, from: 0, lost: 1 } });
/** 0.125 秒は、パルスの後の待つぶん */
const LEAD = 0.125;

describe('再生（QTZ-03・QTZ-07）', () => {
  it('速さは、実際と「引き伸ばす」の 2 つ。初めは「引き伸ばす」。機械式の速さは選べない', () => {
    const player = make();
    expect([speedsOf(movement), player.speed]).toEqual([[1, 'stretch'], 'stretch']);
    for (const wrong of [0.1, 0.02] as const) {
      player.setSpeed(wrong);
      expect(player.speed).toBe('stretch');
    }
    player.setSpeed(1);
    expect(player.speed).toBe(1);
    const mechanical = createPlayer(sampleMovement('small-second-1'));
    mechanical.setSpeed('stretch');
    expect([speedsOf(mechanical.movement), mechanical.speed]).toEqual([[1, 0.1, 0.02], 0.1]);
    // 「眺める」に入ると、実際の速さ
    const other = make();
    other.setTimed(true);
    expect(other.speed).toBe(1);
  });

  it('「引き伸ばす」の 1 ビートは 3.6 秒。段階は 0.8・1.36・1.04・0・0.4 秒', () => {
    const { segments, seconds } = FIRST;
    const shown = [...segments.map(({ from }) => from), seconds].map((at) => screenSeconds(FIRST, at, 'stretch'));
    expect(shown.slice(1).map((end, i) => end - shown[i]!)).toEqual([0.8, 1.36, 1.04, 0, 0.4].map((value) => expect.closeTo(value, 9)));
    expect([0, 1, 2, 4].map((stage) => stretchOf(FIRST, stage))).toEqual([expect.closeTo(0.914, 3), expect.closeTo(174.08, 2), expect.closeTo(44.4, 1), expect.closeTo(4.27, 2)]);

    const player = make();
    player.run();
    player.advance(0.8 - 1e-9, always);
    expect(player.stage).toBe(0);
    for (const [more, stage, beat] of [[2e-9, 1, 0], [1.36, 2, 0], [1.04, 4, 0], [0.4, 0, 1]] as const) {
      player.advance(more, always);
      expect([player.stage, player.record.state.beat]).toEqual([stage, beat]);
    }
  });

  it('実際の速さでは、1 秒に 1 ビート。針の時刻は、経過した時間とずれない', () => {
    const player = make();
    player.setSpeed(1);
    player.run();
    const random = randomNumbers(3);
    let ran = 0;
    for (let i = 0; i < 3000; i += 1) {
      const step = random() * 0.05;
      ran += step;
      player.advance(step, always);
      expect(player.clock).toBeCloseTo(36_480 + LEAD + ran, 7);
      expect(player.record.state.elapsed + player.seconds).toBeCloseTo(ran, 7);
    }
  });

  it('途中から数え始めるビートの「数える」は、長さに比例させる', () => {
    const player = make();
    player.sync(45_296_375, false); // from = 250
    player.pause();
    player.setSpeed('stretch');
    const { beat } = player;
    expect(beat.segments[0]!.seconds).toBeCloseTo(0.625, 12);
    expect(screenSeconds(beat, beat.seconds, 'stretch')).toBeCloseTo((0.8 * 0.625) / 0.875 + 2.8, 9);
    player.run();
    player.advance((0.8 * 0.625) / 0.875 + 1e-9, always);
    expect(player.stage).toBe(1);
  });

  it('Step は 2.16 秒で 1 ビート進み、Step Back は 1.44 秒で戻る。途中からなら、残りのぶんだけ', () => {
    const player = make(true);
    const time = (): number => {
      let count = 0;
      while (player.motion !== 'idle') {
        player.advance(1 / 1000, always);
        count += 1;
      }
      return count / 1000;
    };
    player.step();
    expect([time(), player.record.state.beat, player.seconds]).toEqual([expect.closeTo(2.16, 2), 1, 0]);
    player.stepBack();
    expect([time(), player.record.state, player.seconds]).toEqual([expect.closeTo(1.44, 2), initialState(movement), 0]);
    player.goToStage(2);
    player.step();
    expect([time(), player.record.state.beat]).toEqual([expect.closeTo(((1.04 + 0.4) * 2.4) / 4, 2), 1]);
    // もう一度押すと、すぐ終わりまで
    player.step();
    player.advance(0.1, always);
    player.step();
    expect([player.motion, player.record.state.beat, player.seconds]).toEqual(['idle', 2, 0]);
  });

  it('Step Back は、段階ごとに、Step の 3 分の 2 の時間で逆にたどる', () => {
    const stages = (player: QuartzPlayer): readonly (readonly [number, number])[] => {
      const seen: [number, number][] = [];
      for (let count = 0; player.motion !== 'idle'; count += 1) {
        const last = seen.at(-1);
        if (last === undefined || last[0] !== player.stage) seen.push([player.stage, 1]);
        else last[1] += 1;
        player.advance(1 / 2000, always);
      }
      return seen.map(([stage, count]) => [stage, count / 2000]);
    };
    const player = make(true);
    player.step();
    expect(stages(player)).toEqual([[0, 0.48], [1, 0.816], [2, 0.624], [4, 0.24]].map(([stage, long]) => [stage, expect.closeTo(long!, 2)]));
    player.stepBack();
    player.advance(1e-6, always);
    expect(stages(player)).toEqual([[4, 0.16], [2, 0.416], [1, 0.544], [0, 0.32]].map(([stage, long]) => [stage, expect.closeTo(long!, 2)]));
  });

  it('長さ 0 の「押し直す」は、選べず、飛ばす', () => {
    const player = make();
    expect(player.reachable).toEqual([true, true, true, false, true]);
    player.goToStage(3);
    expect([player.stage, player.seconds]).toEqual([0, 0]);
    const visited = Array.from({ length: 6 }, () => {
      player.nextStage();
      return [player.record.state.beat, player.stage];
    });
    expect(visited).toEqual([[0, 1], [0, 2], [0, 4], [1, 0], [1, 1], [1, 2]]);
    const back = Array.from({ length: 6 }, () => {
      player.previousStage();
      return [player.record.state.beat, player.stage];
    });
    expect(back).toEqual([[1, 1], [1, 0], [0, 4], [0, 2], [0, 1], [0, 0]]);
    expect(player.canGoBack).toBe(false);
  });

  it('巻く・故障・ボタンは、何もしない。まとめて進めると、1 日は 86,400 ビートで、元の位置まで戻れる', () => {
    const player = make();
    player.wind();
    player.setFault({ type: 'remove', part: 'fork' });
    player.press('start');
    player.restore('all');
    expect([player.latest, player.windRefused, player.woundShown, player.action, player.measured, player.healthy]).toEqual([0, false, 0, null, null, null]);
    player.skip(DAY);
    let turns = 0;
    while (player.motion === 'skip') {
      player.advance(1 / 60, () => (turns += 1) % 50 !== 0);
    }
    const { state } = player.record;
    expect([state.beat, state.quartz!.steps, state.elapsed, player.oldest, player.skippedThrough]).toEqual([DAY, DAY, DAY, 0, [initialState(movement)]]);
    expect(player.clock).toBeCloseTo(36_480 + LEAD, 6);
    player.seek(0);
    expect(player.record.state).toEqual(initialState(movement));
  });
});

describe('実時間（QTZ-08・UI-10）', () => {
  const NOW = 45_296_789; // 12:34:56.789

  it('合わせると、実際の速さで動く。時刻はいまと同じで、秒針は、次の秒の変わり目に動き始める', () => {
    for (const before of [0, 0.4, 0.876, 0.9, 0.97]) {
      const player = make();
      player.setSpeed(1);
      player.run();
      player.advance(before, always);
      player.sync(NOW, false);
      expect([player.motion, player.speed, player.ahead, player.syncedAt]).toEqual(['live', 1, 0, NOW / 1000]);
      expect(player.clock).toBeCloseTo(NOW / 1000, 9);
      const still = player.pose.bodies;
      player.advance(0.2109, always);
      expect(player.pose.bodies).toEqual(still);
      player.advance(0.0041, always); // パルスの始まりから 4 ミリ秒
      expect(player.pose.phase).toBe('drive');
      expect(player.pose.bodies).not.toEqual(still);
      player.advance(100, always);
      expect(player.clock).toBeCloseTo(NOW / 1000 + 100.215, 6);
      expect(player.ahead!).toBeCloseTo(0, 6);
    }
  });

  it('「前の段階」は、長く動かした後でも、合わせたときにいた段階へ戻る（端数 1,000 通り）', () => {
    const player = make();
    player.skip(21_600);
    player.advance(0.01, always);
    for (let inside = 0; inside < 1000; inside += 1) {
      player.sync(43_200_000 + inside, false);
      player.pause();
      player.goToStage(1);
      const [before, at] = [player.record, player.seconds];
      player.sync(43_210_000 + inside, false);
      player.advance(0, always);
      player.pause();
      player.goToStage(0);
      player.previousStage();
      expect([inside, player.record, player.pose.phase, player.seconds]).toEqual([inside, before, 'drive', at]);
    }
  });

  it('途中から数え始めたビートを、ちょうど終わりまで動かすと、次の記録の初めにいる。「前の段階」と Step Back で、そのビートへ戻れる（端数 1,000 通り）', () => {
    for (let inside = 0; inside < 1000; inside += 1) {
      const player = make();
      const toEnd = (): void => {
        player.sync(inside, false);
        player.advance((1125 - inside) / 1000, always); // ミリ秒から求めた、ビートの終わり
        player.pause();
      };
      toEnd();
      expect([inside, player.record.position, player.seconds]).toEqual([inside, 2, 0]);
      player.previousStage();
      expect([inside, player.record.position, player.pose.phase]).toEqual([inside, 1, 'rest']);
      player.reset();
      toEnd();
      player.stepBack();
      player.advance(10, always);
      expect([inside, player.record.position, player.seconds]).toEqual([inside, 1, 0]);
    }
  });

  it('初めのビートの途中で合わせたときも、「前の段階」で戻れる。動き始める前に合わせただけなら、戻れない', () => {
    const player = make();
    player.goToStage(2);
    player.sync(NOW, false);
    player.pause();
    player.goToStage(0);
    expect([player.record.position, player.seconds, player.canGoBack]).toEqual([1, 0, true]);
    player.sync(NOW, false); // 時間を進めずに、もう一度合わせる
    player.pause();
    expect([player.record.position, player.canGoBack]).toEqual([2, true]);
    player.previousStage();
    expect([player.record.position, player.pose.phase, player.place.part]).toEqual([0, 'settle', 0]);

    const still = make();
    still.sync(NOW, false);
    still.pause();
    expect([still.record.position, still.canGoBack]).toEqual([1, false]);
    still.previousStage();
    expect([still.record.position, still.seconds]).toEqual([1, 0]);
  });

  it('Step Back で、押したときの位置へ戻る。「前の段階」なら、押したときにいた段階の初めへ', () => {
    for (const [share, stage] of [[0.1, 0], [0.3, 1], [0.7, 2], [0.95, 4]] as const) {
      const player = make();
      player.step();
      player.moveTo(share);
      const [before, at] = [player.record.state, player.seconds];
      expect(player.stage).toBe(stage);
      player.sync(NOW, false);
      player.pause();
      expect(player.record.position).toBe(2);
      player.stepBack();
      expect([player.record.state, player.seconds]).toEqual([before, at]);
      // Step で、合わせた記録へもう一度進むと、数え始めたところから
      player.step();
      expect([player.record.position, player.record.cause.type, player.seconds]).toEqual([2, 'hands', 0]);
      player.stepBack();
      player.sync(NOW, false);
      player.advance(0.01, always);
      player.pause();
      player.goToStage(0);
      player.previousStage();
      expect([player.record.state, player.stage, player.place.part]).toEqual([before, stage, 0]);
    }
  });

  it('針を合わせる動きの間は、日の裏だけが余分に回り、輪列は止まったまま', () => {
    const player = make(true);
    const from = player.handsShown;
    player.sync(NOW);
    expect(player.setting).toBe(true);
    const seen = [player.handsShown];
    while (player.setting) {
      player.advance(1 / 60, always);
      seen.push(player.handsShown);
    }
    expect(seen.at(-1)).toBe(player.record.state.hands);
    expect(Math.abs(seen[0]! - from) % 43_200_000).toBe(0);
    expect(new Set(seen).size).toBeGreaterThan(20);
  });

  it('画面を隠していたぶんを、追い付かせる。1 回で計算しきれなければ、残りは次に回す', () => {
    const player = make();
    player.sync(NOW, false);
    player.advance(5000, () => false);
    expect([player.behind, player.motion]).toEqual([true, 'live']);
    player.step(); // 追い付くまでは、効かない
    while (player.behind) player.advance(0, () => false);
    expect(player.clock).toBeCloseTo(NOW / 1000 + 5000, 5);
    expect(player.ahead!).toBeCloseTo(0, 5);
  });

  it('でたらめに操作しても、時刻・段階・位置が、つじつまの合ったまま', () => {
    const random = randomNumbers(2026);
    for (let round = 0; round < 12; round += 1) {
      const player = make(round % 2 === 0, { limit: 60 });
      for (let i = 0; i < 400; i += 1) {
        const operate = [
          () => player.run(),
          () => player.pause(),
          () => player.step(),
          () => player.stepBack(),
          () => player.nextStage(),
          () => player.previousStage(),
          () => player.goToStage(Math.floor(random() * 5)),
          () => player.moveTo(random()),
          () => player.seek(player.oldest + Math.floor(random() * 60)),
          () => player.setSpeed(random() < 0.5 ? 1 : 'stretch'),
          () => player.sync(Math.floor(random() * 86_400_000)),
          () => player.skip(random() * 100),
          () => player.wind(),
        ];
        operate[Math.floor(random() * operate.length)]!();
        player.advance(random() * (random() < 0.2 ? 5 : 0.05), always);
        const { beat, seconds, stage, clock, record: { state }, pose } = player;
        expect([seconds >= 0 && seconds <= beat.seconds, clock >= 0 && clock < DAY, stage !== 3]).toEqual([true, true, true]);
        expect(state.quartz).toMatchObject({ steps: state.beat, polarity: state.beat % 2 === 0 ? 1 : -1 });
        // 時刻は、合わせた針と、回った数と、ビートの中の位置から決まる
        const expected = (36_480 + state.hands / 1000 + state.quartz!.steps + state.quartz!.from / 1000 + seconds + LEAD) % DAY;
        expect(Math.min(Math.abs(clock - expected), DAY - Math.abs(clock - expected))).toBeLessThan(1e-6);
        expect(pose).toEqual(poseAt(movement, beat, seconds));
        if (player.motion === 'live') expect(Math.abs(player.ahead!)).toBeLessThan(1e-6);
      }
    }
  });
});

describe('音（QTZ-09・UI-11）', () => {
  it('ローターが 170° に初めて届くときに 1 回だけ。空振りでは鳴らない', () => {
    const [sound, ...rest] = soundsIn(FIRST);
    expect([sound!.kind, rest]).toEqual(['hold', []]);
    expect([poseAt(movement, FIRST, sound!.at - 1e-5).moved < 170, poseAt(movement, FIRST, sound!.at + 1e-5).moved > 170]).toEqual([true, true]);
    expect(MISSED.pulse.step).toBe(0);
    expect(soundsIn(MISSED)).toEqual([]);
  });

  it.each([1, 'stretch'] as const)('予約した時刻は、図のローターが 170° に届く時刻と同じ（速さ %s）', (speed) => {
    const schedule = createSchedule();
    const player = make();
    player.setSpeed(speed);
    player.run();
    const strikes: Strike[] = [];
    const reached: number[] = [];
    let now = 0;
    const FRAME = 1 / 240;
    while (now < 14) {
      strikes.push(...schedule.next({ coming: player.coming(), seconds: player.seconds, speed, now: 5 + now, delay: 0 }));
      player.advance(FRAME, always);
      now += FRAME;
      const { pose: { moved }, record: { state } } = player;
      if (moved >= 170) reached[state.beat] ??= 5 + now; // 行き過ぎて戻るときに、170° を何度か通る
    }
    const heard = strikes.filter(({ at }) => at < 5 + now - FRAME);
    expect(heard.length).toBe(speed === 1 ? 14 : 4);
    expect(heard.map(({ beat }) => beat)).toEqual(heard.map((_, i) => i));
    // 図は、届いた後の初めの描画なので、描画 1 回ぶんまで遅れる
    heard.forEach(({ at }, i) => expect(reached[i]! - at).toBeGreaterThan(-1e-6));
    heard.forEach(({ at }, i) => expect(reached[i]! - at).toBeLessThan(FRAME + 1e-6));
  });

  it('途中から数え始めたビートでも、次の秒の変わり目のすぐ後に鳴る', () => {
    const player = make();
    player.sync(45_296_789, false);
    const [strike] = createSchedule().next({ coming: player.coming(), seconds: player.seconds, speed: 1, now: 0, delay: 0 });
    expect(strike!.at).toBeCloseTo(0.211 + FIRST.pulse.strikeAt!, 9);
  });
});

describe('時計の図とモーターの拡大図（QTZ-06）', () => {
  const shape = motorShape(movement);

  it('半径 11 mm に収まり、電池は歯車と重ならない', () => {
    expect(motorReach(shape)).toBeLessThanOrEqual(11 * SCALE);
    // 電池とコイルは、文字盤の目盛りの内側にある
    expect(motorReach(shape)).toBeLessThanOrEqual(extentOf(movement) * DIAL_MARKS + 1e-9);
    for (const { index, parts } of movement.bodies) {
      const [x, y] = bodyCenter(movement, index)!;
      for (const part of parts) {
        if (part.type !== 'gear') continue;
        const [cx, cy] = shape.battery.center;
        expect([part.id, Math.hypot(x - cx, y - cy) > shape.battery.radius + (part.teeth * part.module * SCALE) / 2]).toEqual([part.id, true]);
      }
    }
  });

  it('15 段の灯りは、数えた数を 2 進で表したもの。1 回の描画の間に点いて消える段は、見分けられない', () => {
    expect(2 ** STAGES).toBe(movement.motor.crystal.frequency);
    for (const count of [0, 1, 2, 4096, 20_480, 32_767]) {
      const lamps = lampsAt(count, 0);
      expect([count, lamps.length, lamps.reduce((sum, lamp, stage) => sum + (lamp === 'on' ? 2 ** stage : 0), 0)]).toEqual([count, 15, count]);
    }
    // 実際の速さで、毎秒 60 回描くと、546 回ずつ数える。1 回の描画の間に入れ替わる、上の 10 段が見分けられない
    const fast = lampsAt(20_480, 32_768 / 60);
    expect(fast.filter((lamp) => lamp === 'blurred')).toHaveLength(10);
    expect(fast.slice(0, 10).every((lamp) => lamp === 'blurred')).toBe(true);
    // 押す段階を 170 倍に延ばせば、どの段も… 1 回の描画で 3 回ほどなので、上の 2 段だけが見分けられない
    expect(lampsAt(5, 32_768 / 60 / 174).filter((lamp) => lamp === 'blurred')).toHaveLength(2);
    expect(lampsAt(5, 1)).not.toContain('blurred');
    // ちょうど 4 つずつ数えるなら、1・2・4 で割る段まで
    expect(lampsAt(5, 4).filter((lamp) => lamp === 'blurred')).toHaveLength(3);
  });

  it('電流の線は、パルスの始まりから 31 ミリ秒まで。回るときだけ、パルスの間に下がるところがある', () => {
    const { circuit, crystal } = movement.motor;
    expect(WAVE).toBe(1 / 32);
    const dips = (push: Parameters<typeof waveOf>[1]): boolean => {
      const inside = waveOf(movement, push).filter(({ at }) => at < circuit.pulse / crystal.frequency);
      let [most, dipped] = [0, false];
      for (const { current } of inside) {
        if (current < most * 0.9) dipped = true;
        most = Math.max(most, current);
      }
      return dipped;
    };
    expect([dips(FIRST.push), dips(MISSED.push)]).toEqual([true, false]);
    for (const { push } of [FIRST, MISSED]) {
      for (const sample of waveOf(movement, push)) {
        const [x, y] = plotAt(sample);
        expect([x >= PLOT.left && x <= PLOT.right, y > 190 && y < 276]).toEqual([true, true]);
      }
    }
  });

  it('磁石は 45° で止まり、正の電流で 180° の側へ、次は逆の電流で 0° の側へ引かれて、同じ向きに回り続ける', () => {
    const sense = rotorSense(movement);
    const turnsOf = (state: State): readonly number[] => [0, 0.88, 0.882, 1].map((at) => magnetAngle(movement, poseAt(movement, quartzBeatOf(state), at)) * sense);
    const [first, second] = [turnsOf(initialState(movement)), turnsOf(FIRST.next)];
    expect([first[0], first.at(-1), second[0], second.at(-1)]).toEqual([45, 225, 225, 45].map((value) => expect.closeTo(value, 9)));
    expect([first[1]! > 45, first[2]! > first[1]!, second[1]! > 225]).toEqual([true, true, true]);
    // 図の磁石の回る向きは、ローターの軸の回る向きと同じ（図の角度は、どちらも時計回りが正）
    const [before, after] = [0.88, 0.882].map((at) => poseAt(movement, FIRST, at)) as [Pose, Pose];
    const axis = after.bodies[movement.rotorBody]! - before.bodies[movement.rotorBody]!;
    expect(magnetAngle(movement, after) - magnetAngle(movement, before)).toBeCloseTo(axis, 9);
    // 切り欠きは、止まる向きと直角。穴から、いちばん遠いところ
    const points = closeupStator(movement).split('Z').at(-2)!.slice(1).split('L').map((each) => each.split(' ').map(Number) as [number, number]);
    const [cx, cy] = CLOSEUP.rotor.center;
    const far = points.reduce((a, b) => (Math.hypot(b[0] - cx, b[1] - cy) > Math.hypot(a[0] - cx, a[1] - cy) + 1e-6 ? b : a));
    const angle = (Math.atan2(far[1] - cy, far[0] - cx) * 180) / Math.PI;
    expect(Math.abs((((angle - sense * 45) % 180) + 180) % 180 - 90)).toBeLessThanOrEqual(1.01); // 輪郭の点は 2° おき
  });

  it('部品は、電池からコイル、ローターから分針の車、日の裏の順。名前と色が、機械式と同じ車は同じ', () => {
    const ja = textsFor('ja', 'quartz');
    const keys = partKeys(movement);
    expect(keys.map((key) => partName(movement, key, ja))).toEqual(['電池', '水晶', '回路', 'コイル', 'ステーター', 'ローター', '五番車', '四番車', '三番車', '二番車', '日の裏車', '筒車']);
    expect(new Set(keys.slice(0, 10).map((key) => partColor(movement, key))).size).toBe(10);
    const colors = (id: (typeof MECHANICAL_IDS)[number] | 'quartz-1'): Map<string, string> => {
      const each = sampleMovement(id);
      return new Map(partKeys(each).map((key) => [partName(each, key, ja), partColor(each, key)]));
    };
    const [mechanical, quartz] = [colors('small-second-1'), colors('quartz-1')];
    for (const name of ['二番車', '三番車', '四番車', '日の裏車', '筒車']) expect([name, quartz.get(name)]).toEqual([name, mechanical.get(name)]);
  });

  it('層: 電気の部品とモーターがあり、脱進機・巻き上げ・ボタンは無い。選んだ部品の層は、隠れていれば出す', () => {
    expect(layersIn(movement)).toEqual(['main', 'motor', 'power', 'motion', 'force', 'names', 'sizes']);
    for (const id of MECHANICAL_IDS) expect(layersIn(sampleMovement(id)).filter((layer) => layer === 'motor' || layer === 'power')).toEqual([]);
    const names = movement.bodies.flatMap((body) => gearsOf(body).map((gear) => [gear.id, layerOfGear(movement, gear)]));
    expect(names.filter(([, layer]) => layer === 'motion').map(([id]) => id).sort()).toEqual(['cannon-pinion', 'hour-wheel', 'minute-pinion', 'minute-wheel']);
    const none = Object.fromEntries(LAYERS.map((layer) => [layer, false])) as Record<(typeof LAYERS)[number], boolean>;
    const shown = (key: Parameters<typeof revealing>[3]): readonly string[] => {
      const { usual } = revealing(movement, { usual: none, spread: none }, 'front', key);
      return LAYERS.filter((layer) => usual[layer]);
    };
    expect([...POWER_KEYS].map(shown)).toEqual([['power'], ['power'], ['power'], ['motor'], ['motor']]);
    expect([shown(`body-${movement.rotorBody}`), shown(`body-${outsideBodies(movement).order[0]!}`)]).toEqual([['main', 'motor'], ['motion']]);
  });

  it('立体と分解: いちばん奥が電気の部品。ローターから、噛み合いごとに 1 段ずつ、文字盤の側へ上がる', () => {
    const stack = stackOf(movement);
    if (stack.kind !== 'quartz') throw new Error('層の種類が違います');
    const levels = movement.path.slice(1).map((to, i) => {
      const from = movement.path[i]!;
      const { gears } = movement.meshes.find(({ bodies }) => bodies.includes(from) && bodies.includes(to))!;
      expect(stack.wheels.get(gears[0].id)).toBe(stack.wheels.get(gears[1].id));
      return stack.wheels.get(gears[0].id)!;
    });
    expect(levels).toEqual(levels.map((_, i) => levels[0]! + i));
    expect(stack.power).toBeLessThan(levels[0]!);
    expect(stack.dial).toBeGreaterThan(Math.max(...stack.wheels.values()));
    // すべての歯車が、どこかの層にある。四番車の軸は、二番車の層を通り抜けて、秒針まで伸びる
    for (const gear of movement.bodies.flatMap(gearsOf)) expect([gear.id, stack.wheels.has(gear.id)]).toEqual([gear.id, true]);
    const floors = floorsOf(movement, stack, { ...FIRST_LAYERS.spread }, true);
    const slabs = floors.flatMap(({ slabs: list }) => list.map(({ key }) => key));
    expect(new Set(slabs).size).toBe(slabs.length);
    expect(['battery', 'crystal', 'circuit', 'coil', 'stator', 'rotor'].filter((key) => !slabs.includes(key))).toEqual([]);
    const fourth = `body-${movement.bodies.findIndex(({ name }) => name === '四番車')}`;
    const through = floors.filter(({ rods }) => rods.some(({ part }) => part === fourth)).map(({ level }) => level);
    expect([through.includes(levels.at(-1)!), through.includes(stack.hands.get('second')!)]).toEqual([true, true]);
  });

  it('力の道は、電池からローターまでの電気と、ローターから二番車までの力に分かれる', () => {
    const stack = stackOf(movement);
    if (stack.kind !== 'quartz') throw new Error('層の種類が違います');
    const [current, force] = [currentRoute(movement, stack), forceRoute(movement, stack)];
    const rotor = bodyCenter(movement, movement.rotorBody);
    expect([current[0]!.at, current.at(-1)!.at, force[0]!.at]).toEqual([shape.battery.center, rotor, rotor]);
    expect([current.at(-1)!.level, force[0]!.level]).toEqual([stack.power, stack.power]);
    expect(force.at(-1)!.at).toEqual(bodyCenter(movement, movement.path.at(-1)!));
    const rises = force.map(({ level }) => level);
    expect([...rises].sort((a, b) => a - b)).toEqual(rises);
    // 電気の道は、押している間だけはっきり見せる
    const phases = ['count', 'drive', 'settle', 'redrive', 'rest'] as const;
    expect(phases.map((phase) => flowOpacity('current', phase))).toEqual(['0.5', '1', '0.5', '1', '0.5']);
    expect(phases.map((phase) => flowOpacity('force', phase))).toEqual(['0.5', '1', '1', '1', '0.5']);
  });

  it('輪列の歯は、ぼかさない', () => {
    const player = make();
    player.setSpeed(1);
    player.run();
    for (let i = 0; i < 300; i += 1) {
      player.advance(1 / 30, always);
      for (const index of movement.path) expect(teethBlurred(movement, index, 8, player.pose, player)).toBe(false);
    }
  });
});

describe('値と解説（QTZ-01・QTZ-04・GEN-04）', () => {
  /** 値の出どころ。付録 C.27 の表から写したもの。無ければ、計算か、数えた値 */
  const SOURCES: Readonly<Record<string, readonly (readonly [value: string, source: 'data' | 'estimate' | 'assumed' | null])[]>> = {
    電池: [['1.55 V', 'data'], ['28 mAh', 'data'], ['6.8 mm', 'data'], ['2.48 µA', null], ['1.3 年', null]],
    水晶: [['32,768 Hz', null], ['25°C', 'data'], ['-0.034 ppm/°C²', 'data'], ['0.00 秒/日（25°C）', null]],
    回路: [['15', null], ['7.8 ミリ秒（水晶の 256 回ぶん）', 'data'], ['200 nA', 'assumed']],
    コイル: [['0 A', null], ['10,000', 'data'], ['3 kΩ', 'data'], ['5 H', 'data'], ['2 mN·m/A', 'assumed']],
    ステーター: [['コイルの磁力の向きから 45°', 'assumed'], ['300 nN·m', 'assumed']],
    ローター: [['2 秒（時計回り）', null], ['30 回転/分', null], ['30 nN·m', null], ['0.0°', null], ['1.3 mm', 'data'], ['0.012 mg·cm²', 'estimate'], ['200 pN·m·s/rad', 'assumed'], ['30 nN·m', 'assumed']],
  };

  it('部品の値の出どころ（資料・見積もり・仮）は、付録 C.27 の表のとおり。英語でも同じ', () => {
    const player = make();
    const reading = inspect(movement, player.record.state);
    const factsOf = (language: Language, key: ReturnType<typeof partKeys>[number]) => partDetails(player, reading, key, textsFor(language, 'quartz'));
    // 画面の辞書を使わずに書く。辞書の取り違えも見つけるため
    const MARKS = { ja: { data: '（資料）', estimate: '（見積もり）', assumed: '（仮）' }, en: { data: '(data)', estimate: '(estimate)', assumed: '(placeholder)' } } as const;
    const seen: string[] = [];
    for (const key of partKeys(movement)) {
      const { name, facts } = factsOf('ja', key);
      const expected = SOURCES[name];
      if (expected === undefined) {
        // ほかの歯車の値は、歯数の比から求めたものと、輪列の重さから直したトルクだけ
        expect([name, facts.filter(({ value }) => /（(資料|見積もり|仮)）/.test(value))]).toEqual([name, []]);
        continue;
      }
      seen.push(name);
      expect([name, facts.map(({ value }) => value)]).toEqual([name, expected.map(([value, from]) => (from === null ? value : value + MARKS.ja[from]))]);
      const marks = Object.entries(MARKS.en);
      expect([name, factsOf('en', key).facts.map(({ value }) => marks.find(([, mark]) => value.endsWith(mark))?.[0] ?? null)]).toEqual([name, expected.map(([, from]) => from)]);
    }
    expect(seen.sort()).toEqual(Object.keys(SOURCES).sort());
  });

  it('どの部品にも、名前と値と注がある', () => {
    for (const language of languages) {
      const text = textsFor(language, 'quartz');
      const player = make();
      const reading = inspect(movement, player.record.state);
      const all = partKeys(movement).map((key) => partDetails(player, reading, key, text));
      expect(new Set(all.map(({ name }) => name)).size).toBe(partKeys(movement).length);
      for (const { name, facts, note } of all) {
        expect([name, name.length > 0, facts.length > 0, (note ?? '').length > 0]).toEqual([name, true, true, true]);
        expect(facts.filter(({ label, value }) => label === '' || value === '' || /undefined|NaN/.test(value))).toEqual([]);
      }
    }
  });

  it('輪列の表は、ローターから。動くのは、押す段階と収まる段階だけ', () => {
    const text = textsFor('ja', 'quartz');
    const player = make();
    const rows = () => partRows(player, inspect(movement, player.record.state), text);
    expect(rows().map(({ name, outside }) => [name, outside])).toEqual([['ローター', false], ['五番車', false], ['四番車', false], ['三番車', false], ['二番車', false], ['日の裏車', true], ['筒車', true]]);
    const states = [0, 1, 2, 4].map((stage) => {
      player.goToStage(stage);
      return [...new Set(rows().map(({ state }) => state))].join();
    });
    expect(states).toEqual(['still', 'turning', 'turning', 'still']);
    expect(rows().map(({ torque }) => torque)).toEqual(['30 nN·m', '171 nN·m', '812 nN·m', '5.79 µN·m', '44 µN·m', '—', '—']);
  });

  it('解説の文は、設計書 5.21 の表のとおり', () => {
    const doc = readFileSync(new URL('../docs/architecture.md', import.meta.url), 'utf8');
    const table = doc.slice(doc.indexOf('**解説**（場面の文。値は計算から入れる）'));
    for (const [index, language] of languages.entries()) {
      const player = make();
      for (const [stage, name] of [[0, '数える'], [1, '押す'], [2, '収まる'], [4, '待つ']] as const) {
        player.goToStage(stage);
        const row = table.split('\n').find((line) => line.startsWith(`| ${name} |`))!;
        expect(tellScene(storyOf(player).scene, textsFor(language, 'quartz'))).toBe(row.split(' | ')[index + 1]!.replace(/ \|$/, ''));
      }
    }
  });

  it('1 ビート終えたこと・まとめて進めたこと・針を合わせたことを、計算の値で書く', () => {
    const ja = textsFor('ja', 'quartz');
    const told = (player: QuartzPlayer): string => tellHappening(storyOf(player).happening!, ja).join('');
    const { battery, copper, load, current } = inspect(movement, initialState(movement)).consumption;
    const player = make();
    player.step();
    expect(told(player)).toContain(`電池から出た ${withUnit(battery, 'J')} のうち、${withUnit(copper, 'J')} はコイルの熱になり`);
    expect([told(player).includes(withUnit(load, 'J')), told(player).includes('6°')]).toEqual([true, true]);
    player.skip(DAY);
    while (player.motion === 'skip') player.advance(1, always);
    expect(told(player)).toContain('86,400 ビート進めました');
    expect(told(player)).toContain(`${withUnit(battery * DAY, 'J')}`);
    expect(told(player)).toContain(`${digits(((current * DAY) / (28e-3 * 3600)) * 100, 2)}%`);
    player.sync(45_296_789, false);
    expect(told(player)).toContain('針を 12:34:56 に合わせ');
  });

  it('空振りのビートの場面は、山を越えず、秒針も進まない', () => {
    const scene = quartzScene(movement, MISSED, 2);
    expect(scene).toMatchObject({ tale: 'return', final: true });
    expect([quartzScene(movement, FIRST, 1), quartzScene(movement, FIRST, 2)]).toEqual([expect.objectContaining({ tale: 'over', over: FIRST.pulse.overAt }), expect.objectContaining({ tale: 'settle', secondHand: 6 })]);
  });

  it('クオーツのときの辞書は、替えるところのほかは、元の辞書と同じ', () => {
    for (const language of languages) {
      const [base, quartz] = [TEXTS[language], textsFor(language, 'quartz')];
      expect(textsFor(language, 'mechanical')).toBe(base);
      expect([quartz.lang, quartz.title, quartz.name('二番車')]).toEqual([base.lang, base.title, base.name('二番車')]);
      expect([quartz.stage.names.rest, quartz.watch.views.escapement, quartz.lab.barred]).not.toEqual([base.stage.names.rest, base.watch.views.escapement, base.lab.barred]);
    }
  });
});

describe('表示（QTZ-09）', () => {
  it('「試す」も選べる。モデルを替えても、いまの表示のまま（QTZ-11）', () => {
    expect(barsLab(movement)).toBe(false);
    expect(switchMode('learn', 'lab', movement)).toEqual({ mode: 'lab', barred: false, enjoy: null });
    expect([modeAfter('lab', movement), modeAfter('enjoy', movement), modeAfter('learn', movement)]).toEqual(['lab', 'enjoy', 'learn']);
  });
});

interface Kept {
  readonly text: string;
  readonly state: readonly [beat: number, hands: number, elapsed: number, from: number];
  readonly place: readonly [stage: number, part: number];
  readonly look: Record<string, unknown>;
}

describe('共有 URL の版 7（SHR-01〜03・5.21）', () => {
  // v1.7.0 を公開した後は、この文字と結果を変えない
  const kept = JSON.parse(readFileSync(new URL('data/v7.json', import.meta.url), 'utf8')) as { readonly opened: readonly Kept[]; readonly refused: Readonly<Record<string, readonly string[]>> };

  it.each(kept.opened)('決めた URL を開くと、いつも同じ時計と見え方になり、同じ文字に書き直す: $text', ({ text, state: [beat, hands, elapsed, from], place: [stage, part], look: { usual, ...look } }) => {
    const { problem, sample, opening, look: opened } = openShared(text, 'both');
    const first = fresh('both').look;
    expect([problem, sample]).toEqual([null, 'quartz-1']);
    expect(opening).toEqual({ state: { beat, wound: 0, hands, swing: 0, elapsed, quartz: { steps: beat, polarity: beat % 2 === 0 ? 1 : -1, from, lost: 0 } }, place: { stage, part }, clean: undefined });
    expect(opened).toEqual({ ...first, ...look, layers: usual === undefined ? first.layers : { ...first.layers, usual: { ...first.layers.usual, ...(usual as object) } } });
    const player = createPlayer(movement, { opening });
    expect(player.place.stage).toBe(stage);
    const again = shareText('quartz-1', player, opened, 'both', 'fit')!;
    const position = /part=([^&]*)/;
    expect(again.replace(position, '')).toBe(text.replace(position, ''));
    expect(Number(position.exec(again)![1])).toBeCloseTo(part, 9);
  });

  it.each(Object.entries(kept.refused))('断る URL: %s', (expected, list) => {
    // 版 8 は、v1.8.0 で読めるようになった。版 7 の鍵だけでは、足りない
    for (const text of list) expect([text, openShared(text, 'both').problem]).toEqual([text, text.startsWith('v=8') ? 'unreadable' : expected]);
  });

  it('でたらめに動かした時計を書いて読むと、ビットまで同じ。前からの版の機械式も、いままでどおり', () => {
    const random = randomNumbers(7);
    const player = make();
    for (let i = 0; i < 400; i += 1) {
      if (random() < 0.3) player.sync(Math.floor(random() * 86_400_000), false);
      player.setSpeed(1);
      player.run();
      player.advance(random() * 3, always);
      player.pause();
      const { record: { state }, place } = player;
      const text = encodeShare({ sample: 'quartz-1', state, place })!;
      expect(text).toMatch(/^v=7&m=quartz-1&/);
      expect(decodeShare(text, isSampleId, sampleMovement)).toEqual({ ok: true, shared: { sample: 'quartz-1', state, place } });
    }
    for (const id of MECHANICAL_IDS) expect(shareText(id, createPlayer(sampleMovement(id)), fresh('both').look, 'both', 'fit')).toMatch(/^v=[12]&/);
  });

  it('経過した時間が 20 億秒を超えたら、開けない URL を作らずに、作れないと答える', () => {
    const state = { ...initialState(movement), elapsed: 2_000_000_000 };
    const place = { stage: 0, part: 0 };
    const text = encodeShare({ sample: 'quartz-1', state, place })!;
    expect(openShared(text, 'both').problem).toBeNull();
    const { next } = quartzBeatOf(state);
    expect([next.elapsed, encodeShare({ sample: 'quartz-1', state: next, place })]).toEqual([2_000_000_001, null]);
    for (const language of languages) expect(textsFor(language, 'quartz').share.tooFar).toMatch(/20 億秒|two billion seconds/);
    for (const language of languages) expect(TEXTS[language].share.tooFar).not.toMatch(/秒|seconds/);
  });

  it('1 文字ずつ壊しても、例外を出さず、開けたものは、ありうる時計だけ', () => {
    const random = randomNumbers(99);
    const base = kept.opened.map(({ text }) => text);
    const letters = '0123456789.-&=,abmv';
    const seen = new Map<string, number>();
    for (let i = 0; i < 20_000; i += 1) {
      const text = base[Math.floor(random() * base.length)]!;
      const at = Math.floor(random() * text.length);
      const letter = letters[Math.floor(random() * letters.length)]!;
      const broken = text.slice(0, at) + (random() < 0.3 ? '' : letter) + text.slice(at + (random() < 0.7 ? 1 : 0));
      const { problem, sample, opening } = openShared(broken, 'both');
      seen.set(problem ?? 'ok', (seen.get(problem ?? 'ok') ?? 0) + 1);
      if (problem !== null || sample !== 'quartz-1') continue;
      const player = createPlayer(movement, { opening });
      expect([player.stage !== 3, [player.clock, player.seconds, player.pose.rotor, ...player.pose.bodies].every(Number.isFinite)]).toEqual([true, true]);
    }
    for (const name of ['ok', 'unreadable', 'impossible']) expect([name, (seen.get(name) ?? 0) > 500]).toEqual([name, true]);
  });
});

it('向きの合わないパルスの電流は、同じ条件なら、いつも同じ結果を使う（QTZ-02）', () => {
  expect(pulseOf(movement, MISSED.push)).toBe(MISSED.pulse);
});
