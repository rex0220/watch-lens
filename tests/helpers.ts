import { readFileSync } from 'node:fs';
import { type Body, compileMovement, type Diagnostic, initialState, type MechanicalMovement, parseMovement, pressButton, type State } from '../src/engine';
import { MECHANICAL_IDS, type SampleId, sampleMovement } from '../src/samples';

/** 機械式の見本のうち、時計（ストップウォッチでないもの）。針を合わせられ、満巻きから、すぐに動く */
export const CLOCK_IDS = MECHANICAL_IDS.filter((id) => sampleMovement(id).control === null);

/** 機械式の見本の機構。型では ID を絞れないところ（共有 URL を読んだ後など）で使う */
export function mechanicalSample(id: SampleId): MechanicalMovement {
  const movement = sampleMovement(id);
  if (movement.kind !== 'mechanical') throw new Error(`${id} は機械式ではありません`);
  return movement;
}

/** 動き始めの状態。ストップウォッチなら、「スタート」を押したところ */
export function startedState(movement: MechanicalMovement): State {
  const state = initialState(movement);
  return movement.control === null ? state : pressButton(movement, state, 0).state;
}

/** 見本の機構 JSON を読む。呼ぶたびに新しい値なので、書き換えてよい。 */
// oxlint-disable-next-line typescript/no-explicit-any -- テストで、JSON をわざと壊すため
export const sample = (name: 'small-second' | 'sweep-second' | 'low-beat' | 'eight-day' | 'stopwatch' | 'quartz'): any =>
  JSON.parse(readFileSync(new URL(`../src/samples/${name}-1.json`, import.meta.url), 'utf8'));

// oxlint-disable-next-line typescript/no-explicit-any -- 同上
type Json = any;

export const gear = (id: string, teeth: number, module = 0.1): Json => ({ id, type: 'gear', teeth, module });
export const mesh = (a: string, b: string, angle = 90, efficiency?: number): Json => ({
  type: 'mesh',
  parts: [a, b],
  angle,
  ...(efficiency === undefined ? {} : { efficiency }),
});
export const fixed = (...parts: string[]): Json => ({ type: 'fixed', parts });

/**
 * ゼンマイ（10 巻き、2 → 1 N·m）、角穴車（9 歯）とコハゼ、ガンギ車（15 歯）、アンクル、テンプに、部品と接続を足した機構。
 * トルクがけた違いに大きいので、動かすテストでは、振り角が範囲に収まるようにテンプの慣性を選ぶ。
 */
export const machine = (parts: Json[], connections: Json[], balance: Json = {}): Json => ({
  format: 'watch-lens-movement',
  version: 1,
  name: 'テスト',
  beatsPerHour: 18000,
  start: '00:00:00',
  parts: [
    { id: 'spring', type: 'mainspring', turns: 10, torqueFull: 2, torqueEmpty: 1 },
    { id: 'escape', type: 'escapement_wheel', teeth: 15, diameter: 4, inertia: 1e-6 },
    ...parts,
    { id: 'fork', type: 'pallet_fork', liftAngle: 52, unlockAngle: 6, unlockRatio: 0.08, drop: 2, efficiency: 0.5, travel: 10 },
    { id: 'balance', type: 'balance', inertia: 0.04, quality: 250, amplitude: 200, ...balance },
    { id: 'ratchet', type: 'gear', teeth: 9, module: 0.1 },
    { id: 'click', type: 'click' },
  ],
  connections: [
    ...connections,
    { type: 'escapement', parts: ['escape', 'fork', 'balance'], angle: 0 },
    { type: 'winding', parts: ['spring', 'ratchet', 'click'], angle: 0 },
  ],
});

export function compiled(json: Json): { movement: MechanicalMovement; warnings: readonly Diagnostic[] } {
  const parsed = parseMovement(json);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  const result = compileMovement(parsed.definition);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  const { movement, warnings } = result;
  if (movement.kind !== 'mechanical') throw new Error('機械式ではありません');
  return { movement, warnings };
}

/** 動かせない機構の診断。形の検査は通ること。 */
export function rejected(json: Json): readonly Diagnostic[] {
  const parsed = parseMovement(json);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  const result = compileMovement(parsed.definition);
  if (result.ok) throw new Error('通ってしまいました');
  return result.diagnostics;
}

export function bodyWith(movement: MechanicalMovement, partId: string): Body {
  const body = movement.bodies.find(({ parts }) => parts.some(({ id }) => id === partId));
  if (body === undefined) throw new Error(`${partId} がありません`);
  return body;
}

/** 決まった順のでたらめな数（0 以上 1 未満）。 */
export function randomNumbers(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled<T>(list: readonly T[], random: () => number): T[] {
  return list
    .map((item) => [random(), item] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, item]) => item);
}
