import { describe, expect, it } from 'vitest';
import { beatFrom, initialState, type Movement } from '../src/engine';
import { SAMPLE_IDS, sampleMovement } from '../src/samples';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createSchedule, type Strike, STRIKES } from '../src/ui/sound/schedule';
import { randomNumbers } from './helpers';

/** 音の時計の、図の時計に対するずれ（秒） */
const OFFSET = 7.25;

/** 続けて動かしたときの、音の鳴るはずの時刻（動き始めから、時計の中の秒数） */
function expected(movement: Movement, beats: number): Strike[] {
  const found: Strike[] = [];
  let state = initialState(movement);
  let start = 0;
  for (let count = 0; count < beats; count += 1) {
    const beat = beatFrom(movement, state);
    if (typeof beat === 'string') break;
    for (const { phase, from } of beat.segments) {
      const kind = STRIKES.find((each) => each === phase);
      if (kind !== undefined) found.push({ beat: count, kind, at: start + from });
    }
    start += beat.seconds;
    state = beat.next;
  }
  return found;
}

/** 画面と同じように、描画のたびに進めて予約する。times は描画の時刻、heard は描画が呼ばれるまでの遅れ。 */
function listen(player: Player, times: readonly number[], late: () => number = () => 0, delay = 0) {
  const schedule = createSchedule();
  const strikes: Strike[] = [];
  let before = 0;
  for (const time of times) {
    player.advance(time - before, () => true);
    before = time;
    if (player.beat === null || player.motion !== 'run') {
      schedule.reset();
      continue;
    }
    strikes.push(...schedule.next({ movement: player.movement, count: player.record.state.beat, beat: player.beat, seconds: player.seconds, speed: player.speed, now: OFFSET + time + late(), delay }));
  }
  return strikes;
}
const frames = (seconds: number, step = 1 / 60): number[] => Array.from({ length: Math.ceil(seconds / step) }, (_, i) => i * step);
const running = (movement: Movement, speed: 1 | 0.1 | 0.02 = 1): Player => {
  const player = createPlayer(movement);
  player.setSpeed(speed);
  player.run();
  return player;
};

describe('チクタクの音の時刻（UI-11・AD-20）', () => {
  it.each(SAMPLE_IDS)('%s: 描画がそろっていれば、区切りの時刻と同じ。抜けも重なりも無い', (id) => {
    const movement = sampleMovement(id);
    const strikes = listen(running(movement), frames(5));
    const right = expected(movement, 60).slice(0, strikes.length);
    expect(strikes.length).toBeGreaterThan(70);
    expect(strikes.map(({ beat, kind }) => `${beat}/${kind}`)).toEqual(right.map(({ beat, kind }) => `${beat}/${kind}`));
    for (const [i, { at }] of strikes.entries()) expect(Math.abs(at - OFFSET - right[i]!.at)).toBeLessThan(1e-9);
  });

  it('スピーカーまでの遅れが大きくても抜けず、そのぶん早く鳴らし始める', () => {
    const movement = sampleMovement('small-second-1');
    const right = expected(movement, 100);
    for (const delay of [0.016, 0.25, 0.3, 0.5]) {
      const strikes = listen(running(movement), frames(5), () => 0, delay);
      // 初めの、間に合わなかったぶんだけが無い
      const first = right.findIndex(({ at }) => at >= delay);
      expect(strikes.length).toBeGreaterThan(110);
      for (const [i, { beat, kind, at }] of strikes.entries()) {
        const { at: shown, ...same } = right[first + i]!;
        expect({ beat, kind }).toEqual(same);
        expect(at - OFFSET + delay).toBeCloseTo(shown, 9);
      }
    }
  });

  it('遅くすると、間隔もそのぶん延びる', () => {
    const strikes = listen(running(sampleMovement('small-second-1'), 0.1), frames(5));
    const right = expected(sampleMovement('small-second-1'), 5);
    expect(strikes.length).toBeGreaterThan(9);
    for (const [i, { at }] of strikes.entries()) expect(at - OFFSET).toBeCloseTo(right[i]!.at * 10, 9);
  });

  it('描画の時刻が数ミリ秒ゆれても、抜けも重なりも無く、間隔が保たれる', () => {
    const movement = sampleMovement('small-second-1');
    const random = randomNumbers(5);
    const strikes = listen(running(movement), frames(20), () => random() * 0.008);
    const right = expected(movement, 200).slice(0, strikes.length);
    expect(strikes.map(({ beat, kind }) => `${beat}/${kind}`)).toEqual(right.map(({ beat, kind }) => `${beat}/${kind}`));
    // 止めの音の間隔。ゆれをそのまま出すと、8 ミリ秒まで乱れる
    const holds = strikes.filter(({ kind }) => kind === 'hold').map(({ at }) => at);
    const gaps = holds.slice(1).map((at, i) => at - holds[i]!);
    expect(gaps.length).toBeGreaterThan(150);
    for (const gap of gaps) expect(Math.abs(gap - 0.125)).toBeLessThan(0.0011);
    // 図の時刻から、離れていかない
    for (const [i, { at }] of strikes.entries()) expect(Math.abs(at - OFFSET - right[i]!.at)).toBeLessThan(0.009);
  });

  it('遅くしたときも、ゆれを出さない', () => {
    const random = randomNumbers(6);
    const strikes = listen(running(sampleMovement('small-second-1'), 0.1), frames(30), () => random() * 0.008);
    const holds = strikes.filter(({ kind }) => kind === 'hold').map(({ at }) => at);
    const gaps = holds.slice(1).map((at, i) => at - holds[i]!);
    expect(gaps.length).toBeGreaterThan(20);
    for (const gap of gaps) expect(Math.abs(gap - 1.25)).toBeLessThan(0.0011);
  });

  it('描画が 0.1 秒おきになっても、抜けない', () => {
    const movement = sampleMovement('small-second-1');
    const strikes = listen(running(movement), frames(5, 0.1));
    const right = expected(movement, 60).slice(0, strikes.length);
    expect(strikes.length).toBeGreaterThan(110);
    expect(strikes.map(({ beat, kind }) => `${beat}/${kind}`)).toEqual(right.map(({ beat, kind }) => `${beat}/${kind}`));
  });

  it('音の時計の進み方が、図と少し違っても、ずれがたまらない', () => {
    const movement = sampleMovement('small-second-1');
    const player = running(movement);
    const schedule = createSchedule();
    const right = expected(movement, 500);
    const fast = 1.0005; // 1 分で 30 ミリ秒進む
    let checked = 0;
    let before = 0;
    for (const time of frames(50)) {
      player.advance(time - before, () => true);
      before = time;
      for (const { beat, kind, at } of schedule.next({ movement, count: player.record.state.beat, beat: player.beat!, seconds: player.seconds, speed: 1, now: OFFSET + time * fast, delay: 0 })) {
        const shown = right.find((each) => each.beat === beat && each.kind === kind)!.at;
        expect(Math.abs(at - OFFSET - shown * fast)).toBeLessThan(0.002);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('音の時計が図より進んだら、いまの位置に合わせ直す', () => {
    const movement = sampleMovement('small-second-1');
    const player = running(movement);
    const schedule = createSchedule();
    const next = (now: number) => schedule.next({ movement, count: player.record.state.beat, beat: player.beat!, seconds: player.seconds, speed: 1, now, delay: 0 });
    next(OFFSET);
    // 0.17 秒たったが、図は 0.1 秒しか進まなかった
    player.advance(0.1, () => true);
    const after = next(OFFSET + 0.17);
    const right = expected(movement, 10);
    expect(after.length).toBeGreaterThan(0);
    for (const { beat, kind, at } of after) expect(at - OFFSET - 0.07).toBeCloseTo(right.find((each) => each.beat === beat && each.kind === kind)!.at, 9);
  });

  it('描画がしばらく止まっても、過ぎた音は鳴らさず、いまの位置から続ける', () => {
    const movement = sampleMovement('small-second-1');
    const player = running(movement);
    const schedule = createSchedule();
    const next = (now: number) => schedule.next({ movement, count: player.record.state.beat, beat: player.beat!, seconds: player.seconds, speed: 1, now, delay: 0 });
    next(OFFSET);
    player.advance(1, () => true);
    const after = next(OFFSET + 1);
    const right = expected(movement, 20).filter(({ at }) => at >= 1);
    expect(after.length).toBeGreaterThan(2);
    for (const [i, strike] of after.entries()) {
      expect([strike.beat, strike.kind]).toEqual([right[i]!.beat, right[i]!.kind]);
      expect(strike.at - OFFSET).toBeCloseTo(right[i]!.at, 9);
    }
  });

  it('捨てて予約し直すと、いまの位置から先の音だけを、もう一度返す', () => {
    const movement = sampleMovement('small-second-1');
    const player = running(movement);
    const schedule = createSchedule();
    const next = (now: number) => schedule.next({ movement, count: player.record.state.beat, beat: player.beat!, seconds: player.seconds, speed: player.speed, now, delay: 0 });
    const first = next(OFFSET);
    expect(next(OFFSET)).toEqual([]);
    // 解放と衝撃の後、落下の終わりの前（ビートの初めから 0.065 秒）で捨てる
    player.advance(0.065, () => true);
    schedule.reset();
    const again = next(OFFSET + 0.065);
    expect(first.filter(({ at }) => at >= OFFSET + 0.065).map(({ beat, kind }) => [beat, kind])).toEqual(again.slice(0, first.filter(({ at }) => at >= OFFSET + 0.065).length).map(({ beat, kind }) => [beat, kind]));
    expect(again.every(({ at }) => at >= OFFSET + 0.065)).toBe(true);
    // 速さを変えたら、新しい速さで予約する
    player.setSpeed(0.1);
    schedule.reset();
    expect(next(OFFSET + 0.065)[0]!.at - (OFFSET + 0.065)).toBeCloseTo((again[0]!.at - (OFFSET + 0.065)) * 10, 9);
  });

  it('ゼンマイが切れるビートの先は、予約しない', () => {
    const movement = sampleMovement('small-second-1');
    const player = createPlayer(movement, { opening: { state: { ...initialState(movement), beat: 1_209_598 }, place: { stage: 0, part: 0 } } });
    player.setSpeed(1);
    player.run();
    const strikes = listen(player, frames(1));
    expect(strikes.map(({ beat, kind }) => `${beat}/${kind}`)).toEqual([1_209_598, 1_209_599].flatMap((beat) => STRIKES.map((kind) => `${beat}/${kind}`)));
    expect(player.beat).toBeNull();
  });
});
