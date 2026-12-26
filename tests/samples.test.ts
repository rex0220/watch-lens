import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { beatFrom, initialState, inspect, isUnwound, type MechanicalMovement, type State, toNumber } from '../src/engine';
import { isSampleId, SAMPLE_IDS, sampleMovement } from '../src/samples';
import { bodyWith, compiled, sample } from './helpers';

const NAMES = { 'small-second-1': 'small-second', 'sweep-second-1': 'sweep-second', 'low-beat-1': 'low-beat', 'eight-day-1': 'eight-day', 'stopwatch-1': 'stopwatch', 'quartz-1': 'quartz' } as const;
const hour = 3600;

describe('見本の時計（UI-07・5.5）', () => {
  it('公開した見本の中身は変わらない（AD-18）。直すときは、版を足した新しいファイルを作る', () => {
    const hashes = Object.fromEntries(
      Object.entries(NAMES).map(([id, name]) => [id, createHash('sha256').update(JSON.stringify(sample(name))).digest('hex').slice(0, 16)]),
    );
    expect(hashes).toEqual({
      'small-second-1': 'e0716b7239dd730c',
      'sweep-second-1': '3b60eb2cd379b93b',
      'low-beat-1': 'd4b08e6a88649251',
      'eight-day-1': '235f813f6be881ff',
      'stopwatch-1': 'e2c463ce252884dd',
      'quartz-1': '58aa83e25b394609',
    });
  });

  it('置いてあるファイルは、すべて一覧にある。知らない ID は見本ではない', () => {
    const files = readdirSync(new URL('../src/samples', import.meta.url)).filter((name) => name.endsWith('.json'));
    expect(files.map((name) => name.replace('.json', '')).filter((id) => !isSampleId(id))).toEqual([]);
    expect([...SAMPLE_IDS].sort()).toEqual(Object.keys(NAMES).sort());
    for (const id of ['', 'small-second', 'toString', '__proto__', 'constructor']) expect(isSampleId(id)).toBe(false);
    expect(sampleMovement('low-beat-1')).toBe(sampleMovement('low-beat-1')); // 計算は 1 回だけ
  });

  // 秒針の軸の位置は、二番車から見たもの（mm。y は下が正）。小さな秒針は 6 時の側に来る。振り角は、動き始めと切れる直前（付録 C.3）
  const table = [
    ['small-second-1', 'スモールセコンド', 28_800, 42, [0, 4.4], 284, 200.7],
    ['sweep-second-1', '中三針', 28_800, 42, [0, 0], 284, 200.7],
    ['low-beat-1', 'ロービート', 18_000, 42, [0, 4.4], 290, 205.2],
    ['eight-day-1', '8 日巻き', 28_800, 192, [0, 4.4], 284, 200.7],
  ] as const;

  it.each(table)('%s: 針の速さと向き、秒針の位置、満巻きの時間が、設計書 5.5 の表のとおり', (id, name, beatsPerHour, hours, [x, y]) => {
    const { movement, warnings } = compiled(sample(NAMES[id]));
    expect([movement.name, movement.beatsPerHour, warnings]).toEqual([name, beatsPerHour, []]);
    const seconds = (part: string) => 3600 / beatsPerHour / toNumber(bodyWith(movement, part).rate);
    expect(['second-hand', 'minute-hand', 'hour-hand'].map(seconds)).toEqual([60, hour, 12 * hour].map((value) => expect.closeTo(value, 9)));
    const { winding, spring } = movement;
    expect(winding.fullTeeth / toNumber(winding.teethPerBeat) / beatsPerHour).toBeCloseTo(hours, 9);
    expect([winding.ratchet.teeth, winding.fullTeeth]).toEqual([48, spring.turns * 48]);
    const [center, second] = ['minute-hand', 'second-hand'].map((part) => bodyWith(movement, part).position!) as [{ x: number; y: number }, { x: number; y: number }];
    expect(Math.hypot(second.x - center.x - x, second.y - center.y - y)).toBeLessThan(0.01);
  });

  /**
   * 切れるまで、とびとびに動かす。1 ビートの結果はトルクと振り角だけで決まり、どちらもゆっくり変わるので、間を飛ばしてよい。
   * すべてのビートを続けて動かした記録は、付録 C.3 にある。visit には、止まる直前の状態も渡す。
   */
  const sweep = (movement: MechanicalMovement, visit: (state: State) => void): string => {
    const end = Math.floor(movement.winding.fullTeeth / toNumber(movement.winding.teethPerBeat));
    let state = initialState(movement);
    for (let i = 0; i <= 60; i += 1) {
      const beat = Math.floor(((end - 1000) * i) / 60 / 2) * 2;
      state = { ...state, beat, swing: Math.abs(state.swing) };
      for (let count = 0; count < (i === 60 ? 2000 : 400); count += 1) {
        const next = beatFrom(movement, state);
        if (typeof next === 'string') return `${end - state.beat} ${next}`;
        if (state.beat === end - 1) visit(state);
        state = next.next;
      }
      visit(state);
    }
    return '止まらない';
  };

  it.each(table)('%s: ゼンマイが切れるまで、ほかの理由では止まらず、振り角が表の値に下がる', (id, _name, _beats, _hours, _place, full, empty) => {
    const movement = sampleMovement(id);
    const angles: number[] = [];
    let last = initialState(movement);
    expect(sweep(movement, (state) => {
      angles.push(inspect(movement, state).amplitude);
      last = state;
    })).toBe('0 mainspring-empty');
    expect(isUnwound(movement, last)).toBe(false);
    expect(inspect(movement, initialState(movement)).amplitude).toBeCloseTo(full, 9);
    expect(angles.at(-1)!).toBeCloseTo(empty, 1);
    for (const [i, angle] of angles.slice(1).entries()) expect(angle).toBeLessThan(angles[i]!); // 下がり続ける
  });
});
