import { describe, expect, it } from 'vitest';
import { sampleMovement } from '../src/samples';
import { DEMO_IDS } from '../src/ui/model/demo';
import { createPlayer, type Player } from '../src/ui/model/player';
import { soundsIn, type StrikeKind } from '../src/ui/model/sounds';
import { VOICES } from '../src/ui/sound/voices';
import { type Booked, type Box, EDGE, levelAt, pending, play, start } from './silent-sound';

// モデルが替わるとき、2 つの時計の音が交ざらないこと（DEM-06、docs/architecture.md AD-55）。デモでも、手で選び直したときも、同じ道を通る。

/** 1 秒の標本の数。長さだけを見るので、小さくして速く動かす */
const RATE = 4000;

describe('時計が替わるときの、音の引き渡し（DEM-06・AD-55）', () => {
  /** 10 時 8 分から milliseconds 過ぎた時刻に合わせて、実際の速さで動いている時計 */
  const live = (id: (typeof DEMO_IDS)[number], milliseconds: number): Player => {
    const player = createPlayer(sampleMovement(id));
    player.setTimed(true);
    player.sync(Math.floor(36_480_000 + milliseconds), false);
    return player;
  };
  /** その音が鳴り終わる時刻 */
  const endOf = ({ at, data }: Booked): number => at + data.length / RATE;
  /** 替わった後に予約した音。known は、替わるまでに予約した数 */
  const split = ({ log }: Box, known: number) => ({
    before: log.booked.slice(0, known).filter(({ stopped }) => !stopped),
    after: log.booked.slice(known).filter(({ stopped }) => !stopped),
  });
  /** 前の時計の音が、時刻 at より後に聞こえるか。鳴り終わるまでを、0.5 ミリ秒おきに調べる */
  const leaks = (before: readonly Booked[], at: number): boolean =>
    before.some((each) => {
      for (let time = Math.max(at, each.at); time < endOf(each); time += 0.0005) if (levelAt(each.volume, time) > 1e-9) return true;
      return false;
    });
  const DELAYS = [0, 0.05, 0.2, 0.3];
  /** 決まった 1 ビートの長さ（秒）。クオーツは 1 秒。針を合わせた直後の、半端な長さは使わない */
  const beatOf = (id: (typeof DEMO_IDS)[number]): number => {
    const movement = sampleMovement(id);
    return movement.kind === 'quartz' ? 1 : 3600 / movement.beatsPerHour;
  };
  /** 時計 player から、音の時計の時刻 from から until までに鳴り始めるはずの音。予約のしくみ（schedule.ts）を通さず、ビートを順にたどって求める */
  const due = (player: Player, from: number, until: number, delay: number): readonly (readonly [StrikeKind, number])[] => {
    const found: (readonly [StrikeKind, number])[] = [];
    let start = from - player.seconds - delay;
    for (const { beat } of player.coming()) {
      if (start > until) break;
      for (const { kind, at } of soundsIn(beat)) if (start + at >= from && start + at < until) found.push([kind, start + at]);
      start += beat.seconds;
    }
    return found;
  };

  it.each(VOICES)('%s: 次の時計の最初の音より後に、前の時計の音は聞こえない。間は、2 つの時計の 1 ビートの和まで', (voice) => {
    for (const [index, id] of DEMO_IDS.entries()) {
      const next = DEMO_IDS[(index + 1) % DEMO_IDS.length]!;
      for (const delay of DELAYS) {
        for (let moment = 0; moment < 12; moment += 1) {
          const box = start(delay, RATE);
          box.ticker.choose(voice);
          const first = live(id, 0);
          const longest = beatOf(id) + beatOf(next);
          // 1 ビートの中の、いろいろな時に替える
          const seconds = 1.5 + (moment * longest) / 12;
          play(first, box, seconds);
          const known = box.log.booked.length;
          const { now } = box.log;
          const second = live(next, seconds * 1000);
          const wanted = due(live(next, seconds * 1000), now, now + 2.4, delay);
          box.ticker.follow(second, true);
          play(second, box, 2.5);
          const { before, after } = split(box, known);
          expect([id, delay, moment, leaks(before, after[0]!.at)]).toEqual([id, delay, moment, false]);
          expect(after[0]!.at - before.at(-1)!.at).toBeLessThanOrEqual(longest);
          // 初めの音から、抜けも重なりも無い
          const heard = after.filter(({ at }) => at < now + 2.4);
          expect([id, delay, moment, heard.map(({ voice }) => voice.split('/')[1])]).toEqual([id, delay, moment, wanted.map(([kind]) => kind)]);
          expect(Math.max(...heard.map(({ at }, i) => Math.abs(at - wanted[i]![1])))).toBeLessThan(0.001);
          expect(after.every((each) => levelAt(each.volume, each.at) === 1)).toBe(true); // 次の時計の音は、小さくしない
          expect(box.log.volumes.filter(({ connected }) => connected)).toHaveLength(1);
        }
      }
    }
  });

  it('鳴り始めるまで 20 ミリ秒の直前と直後に替えても、前の時計の音と交ざらない', () => {
    for (const delay of DELAYS) {
      for (const before of [0.0005, 0.005, 0.0195, 0.0205, 0.03]) {
        const box = start(delay, RATE);
        const first = live('small-second-1', 0);
        play(first, box, 2);
        const next = pending(box).find(({ at }) => at > box.log.now + before)!;
        const step = next.at - before - box.log.now;
        first.advance(step, () => true);
        box.log.now += step;
        const known = box.log.booked.length;
        const second = live('sweep-second-1', 2000 + step * 1000);
        box.ticker.follow(second, true);
        expect([delay, before, next.stopped]).toEqual([delay, before, before > EDGE]);
        play(second, box, 1);
        const found = split(box, known);
        expect([delay, before, leaks(found.before, found.after[0]!.at)]).toEqual([delay, before, false]);
      }
    }
  });

  it('3 台か 4 台を続けて替えても、残っている前の時計の全部が消え、音量の部品は残らない', () => {
    for (const delay of DELAYS) {
      for (let round = 0; round < 60; round += 1) {
        const box = start(delay, RATE);
        box.ticker.choose(VOICES[round % VOICES.length]!);
        let passed = 0;
        const run = (player: Player, seconds: number): void => {
          play(player, box, seconds);
          passed += Math.round(seconds * 60) / 60;
        };
        const at = (step: number): (typeof DEMO_IDS)[number] => DEMO_IDS[(round + step) % DEMO_IDS.length]!;
        run(live(at(0), 0), 0.6 + (round % 12) * 0.08);
        let known = 0;
        for (let step = 1; step < 3 + (round % 2); step += 1) {
          known = box.log.booked.length;
          const player = live(at(step), passed * 1000);
          box.ticker.follow(player, true);
          const wait = [0.005, 0.017, 0.03, 0.055][(round + step) % 4]!;
          player.advance(wait, () => true);
          box.log.now += wait;
          passed += wait;
          box.ticker.follow(player, false);
          if (step === 2 + (round % 2)) run(player, 1.6);
        }
        const { before, after } = split(box, known);
        expect([delay, round, leaks(before, after[0]!.at)]).toEqual([delay, round, false]);
        expect(box.log.volumes.filter(({ connected }) => connected)).toHaveLength(1);
      }
    }
  });

  it('途中の時計の最初の音に合わせて消え始めたところで、もっと早く鳴る時計に替えても、音量は上がらず、残っている 2 台とも、その音までに消える', () => {
    // クオーツは、秒の変わり目の 6.45 ミリ秒後に鳴る。その直前に開くと、取り消せない途中の時計の音より、先に鳴る
    for (const remaining of [0.0076, 0.0082, 0.009, 0.0099]) {
      const box = start(0, RATE);
      play(live('small-second-1', 0), box, 1.3);
      const known = box.log.booked.length;
      const old = box.log.volumes[0]!;
      const middle = live('low-beat-1', 1300);
      box.ticker.follow(middle, true);
      const [, end] = old.steps;
      const wait = end!.at - remaining - box.log.now;
      middle.advance(wait, () => true);
      box.log.now += wait;
      const { now } = box.log;
      const level = levelAt(old, now);
      expect([remaining, level > 0.7, level < 1]).toEqual([remaining, true, true]);
      box.ticker.follow(live('quartz-1', 999), true);
      const { before, after } = split(box, known);
      const [late, first] = [1, 2].map((order) => after.find(({ volume }) => volume === box.log.volumes[order])!) as [Booked, Booked];
      expect([late.at > first.at, first.at - now < remaining]).toEqual([true, true]);
      for (let time = now; time < end!.at; time += 0.0005) expect(levelAt(old, time)).toBeLessThanOrEqual(level + 1e-9);
      expect([remaining, leaks([...before, late], first.at)]).toEqual([remaining, false]);
    }
  });

  it('同じ時計の間は、止める・巻く・種類を替えるときも、同じ音量の部品を使い、音量に触らない', () => {
    const box = start(0.05, RATE);
    const player = live('small-second-1', 0);
    play(player, box, 1);
    for (const operate of [() => player.pause(), () => player.run(), () => player.wind(), () => player.setSpeed(0.1), () => player.setSpeed(1)]) {
      operate();
      box.ticker.follow(player, true);
      play(player, box, 0.3);
    }
    box.ticker.choose('wall');
    play(player, box, 0.3);
    box.ticker.cancel();
    play(player, box, 0.3);
    expect(box.log.volumes).toHaveLength(1);
    expect(box.log.volumes[0]!.steps).toEqual([]);
  });

  it('閉じると、前の時計のものも含めて、つないだ部品が残らない。開き直したら、新しい部品につなぐ', () => {
    const box = start(0.05, RATE);
    play(live('small-second-1', 0), box, 1);
    const second = live('quartz-1', 1000);
    box.ticker.follow(second, true);
    box.ticker.close();
    expect(box.log.volumes.filter(({ connected }) => connected)).toEqual([]);
    box.ticker.unlock();
    box.log.now = 1;
    play(second, box, 2); // 古い部品につなぐと、模擬の部品が間違いとして止める
    expect(box.log.volumes.filter(({ connected, made }) => connected && made === 2)).toHaveLength(1);
  });
});
