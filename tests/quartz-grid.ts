import { expect, it } from 'vitest';
import { initialState, NO_TRIAL, type Push, type QuartzMovement, quartzOf, runPulse, SNAGS, type State, type Trial, TURNED_CURRENT } from '../src/engine';
import { pushOf } from '../src/engine/quartz';
import { sampleMovement } from '../src/samples';

// 実験の目盛りの、すべての組み合わせ（QTZ-11〜13、docs/architecture.md 5.21）。出し方 3 × 電池 11 × 重さ 11 × 引っかかり 3 × 向き 2 = 2,178 通り。
// 計算が多いので、quartz-grid-*.test.ts の 4 つのファイルに分けて、同時に走らせる。

const movement = sampleMovement('quartz-1') as QuartzMovement;
export const LEVELS = Array.from({ length: 11 }, (_, level) => level);
export const pushAt = (trial: Partial<Trial>, aligned: boolean): Push => {
  const start: State = initialState(movement);
  return pushOf(movement, { ...quartzOf(start), polarity: aligned ? 1 : -1, trial: { ...NO_TRIAL, ...trial } });
};
/** 境目からの余裕を見る、電圧と重さのずれ。1 つは弱い側、1 つは強い側 */
const SHIFTS = [[1.003, 0.99], [0.997, 1.01]] as const;

interface Found {
  /** 回ったか、送り直したか、を並べたもの */
  readonly outcome: string;
  readonly step: number;
  readonly resent: boolean;
  readonly seen: number | null;
  /** 電池から出たぶんに対する、捨てるぶんの割合 */
  readonly left: number;
  readonly trimmed: number;
}
export const find = (given: Push): Found => {
  const { pulse } = runPulse(movement, given);
  return { outcome: `${pulse.step} ${pulse.resent}`, step: pulse.step, resent: pulse.resent, seen: pulse.seen, left: Math.abs(pulse.energy.left) / pulse.energy.battery, trimmed: Math.abs(pulse.trimmed) };
};

/** 出し方 drive の、電池の減り levels の組み合わせを、すべて確かめる */
export function testGrid(drive: Trial['drive'], levels: readonly number[]): void {
  it.each(levels)(`${drive}・電池の減り %i: 境目から離れていて、収支が合い、補正の見分けが、回ったかと合う（QTZ-12・QTZ-13）`, (battery) => {
    let count = 0;
    for (const load of LEVELS) {
      for (const snag of SNAGS) {
        for (const aligned of [true, false]) {
          const at = pushAt({ battery, load, snag, drive }, aligned);
          const found = find(at);
          count += 1;
          const name = [load, snag, aligned].join();
          for (const [voltage, weight] of SHIFTS) expect([name, find({ ...at, voltage: at.voltage * voltage, load: at.load * weight }).outcome]).toEqual([name, found.outcome]);
          expect([name, found.left < 1e-6, found.trimmed < 0.14]).toEqual([name, true, true]);
          if (!aligned) expect([name, found.step]).toEqual([name, 0]);
          if (found.seen === null) continue;
          // 電流だけの見分けが、初めのパルスだけを計算したときの答えと合う。どちらの側も、しきい値から 4 µA より離れている
          const { step } = runPulse(movement, { ...at, resend: null }).pulse;
          expect([name, found.resent]).toEqual([name, step === 0]);
          expect([name, Math.abs(found.seen - TURNED_CURRENT) > 4e-6]).toEqual([name, true]);
        }
      }
    }
    expect(count).toBe(66);
  });
}
