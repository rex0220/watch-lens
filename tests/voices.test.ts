import { describe, expect, it } from 'vitest';
import { beatFrom } from '../src/engine';
import { MECHANICAL_IDS, sampleMovement } from '../src/samples';
import { type StrikeKind, STRIKES } from '../src/ui/model/sounds';
import { isVoice, type Voice, VOICES, wave } from '../src/ui/sound/voices';
import { startedState } from './helpers';

// 音の種類の波形（UI-11・5.14）。聞こえ方は確かめられないので、壊れた音にならないことと、互いに違うことを見る。

const RATE = 48_000;
const SIDES = [0, 1] as const;
const peak = (data: Float32Array): number => data.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
const every = VOICES.flatMap((voice) => SIDES.flatMap((side) => STRIKES.map((kind) => ({ voice, side, kind }))));

/** 止めの音の、波の細かさ（1 秒に 0 をまたぐ回数の半分）と、大きさが 1 割になるまでの長さ（秒） */
function character(voice: Voice): { readonly pitch: number; readonly length: number } {
  const data = wave(voice, 'hold', 0, RATE);
  const top = peak(data);
  let last = 0;
  for (const [i, value] of data.entries()) if (Math.abs(value) > top * 0.1) last = i;
  let crossings = 0;
  for (let i = 1; i <= last; i += 1) if (data[i - 1]! < 0 !== data[i]! < 0) crossings += 1;
  return { pitch: ((crossings / 2) * RATE) / last, length: last / RATE };
}

describe('音の種類（UI-11）', () => {
  it('5 つあり、覚えておいた文字から選べる', () => {
    expect(new Set(VOICES).size).toBe(5);
    expect(VOICES.every(isVoice)).toBe(true);
    for (const other of [null, '', 'on', 'Wrist', 0]) expect(isVoice(other)).toBe(false);
  });

  it.each(every)('$voice・$side・$kind: 無音から始まり、途切れずに消える', ({ voice, side, kind }) => {
    const data = wave(voice, kind, side, RATE);
    const top = peak(data);
    expect(data.every(Number.isFinite)).toBe(true);
    expect(Math.abs(data[0]!)).toBe(0);
    expect(top).toBeGreaterThan(0.03);
    expect(peak(data.slice(-RATE / 1000))).toBeLessThan(top * 0.001);
    expect(wave(voice, kind, side, RATE)).toEqual(data); // 何度作っても同じ
  });

  it('「腕時計」は、v1.0.0 の音のまま', () => {
    const old: Readonly<Record<StrikeKind, readonly [number, readonly (readonly [number, number])[]]>> = {
      unlock: [0.45, [[4300, 0.0016], [6900, 0.001], [1900, 0.004]]],
      impulse: [0.25, [[5200, 0.0012], [8100, 0.0008]]],
      hold: [0.9, [[3100, 0.0028], [5600, 0.0016], [1250, 0.009]]],
    };
    for (const [side, pitch] of [[0, 1], [1, 0.93]] as const) {
      for (const kind of STRIKES) {
        const [level, tones] = old[kind];
        const data = wave('wrist', kind, side, RATE);
        let seed = 1;
        const expected = Float32Array.from({ length: Math.ceil(RATE * 0.06) }, (_, i) => {
          const at = i / RATE;
          seed = (seed * 16807) % 2147483647;
          let value = ((seed / 2147483647) * 2 - 1) * 0.5 * Math.exp(-at / 0.0006);
          for (const [hertz, decay] of tones) value += (Math.sin(2 * Math.PI * hertz * pitch * at) * Math.exp(-at / decay)) / tones.length;
          return value * level * Math.min(1, at / 0.0001);
        });
        expect(data).toEqual(expected);
      }
    }
  });

  it('どの 2 つも、高さか長さが 2 割以上違う', () => {
    const all = VOICES.map(character);
    for (const [i, a] of all.entries()) {
      for (const b of all.slice(i + 1)) {
        const apart = Math.max(...(['pitch', 'length'] as const).map((key) => Math.max(a[key], b[key]) / Math.min(a[key], b[key])));
        expect(apart).toBeGreaterThan(1.2);
      }
    }
  });

  it('入りヅメの側と出ヅメの側で、音が違う。止めの音が、いちばん大きい', () => {
    for (const voice of VOICES) {
      for (const kind of STRIKES) expect(wave(voice, kind, 0, RATE)).not.toEqual(wave(voice, kind, 1, RATE));
      const [unlock = 1, impulse = 1, hold = 0] = STRIKES.map((kind) => peak(wave(voice, kind, 0, RATE)));
      expect(hold).toBeGreaterThan(Math.max(unlock, impulse));
    }
  });

  it.each(MECHANICAL_IDS)('%s を実際の速さで動かして、音が重なっても割れない', (id) => {
    const movement = sampleMovement(id);
    for (const voice of VOICES) {
      const mixed = new Float32Array(RATE * 3);
      let state = startedState(movement);
      let from = 0;
      for (let count = 0; count < 10; count += 1) {
        const beat = beatFrom(movement, state);
        if (typeof beat === 'string') throw new Error('止まりました');
        for (const { phase, from: inside } of beat.segments) {
          const kind = STRIKES.find((each) => each === phase);
          if (kind === undefined) continue;
          const offset = Math.round((from + inside) * RATE);
          for (const [i, value] of wave(voice, kind, (count % 2) as 0 | 1, RATE).entries()) mixed[offset + i]! += value;
        }
        from += beat.seconds;
        state = beat.next;
      }
      expect(peak(mixed)).toBeLessThan(1);
      expect(peak(mixed)).toBeGreaterThan(0.2);
    }
  });
});
