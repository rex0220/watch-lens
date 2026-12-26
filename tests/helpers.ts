import { readFileSync } from 'node:fs';
import { type Body, checkMovement, compileMovement, type Diagnostic, initialState, type MechanicalMovement, type Movement, parseMovement, type Path, pressButton, type State } from '../src/engine';
import { MECHANICAL_IDS, type SampleId, sampleMovement } from '../src/samples';
import { LANGUAGES, type Language, tellProblem } from '../src/text';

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
export type Json = any;

export const gear = (id: string, teeth: number, module = 0.1): Json => ({ id, type: 'gear', teeth, module });
export const mesh = (a: string, b: string, angle = 90, efficiency?: number): Json => ({
  type: 'mesh',
  parts: [a, b],
  angle,
  ...(efficiency === undefined ? {} : { efficiency }),
});
export const fixed = (...parts: string[]): Json => ({ type: 'fixed', parts });

/** 機構 JSON の、その ID の部品 */
export const part = (json: Json, id: string): Json => json.parts.find((each: Json) => each.id === id);
/** 部品と、そのつながりを取り除く */
export function without(json: Json, ...ids: string[]): void {
  json.parts = json.parts.filter(({ id }: Json) => !ids.includes(id));
  json.connections = json.connections.flatMap((link: Json) => {
    if (link.type === 'mesh') return link.parts.some((id: string) => ids.includes(id)) ? [] : [link];
    const parts = link.parts.filter((id: string) => !ids.includes(id));
    return parts.length === 0 ? [] : [{ ...link, parts }];
  });
}
/** 軸から外す。部品は残る */
export function loosen(json: Json, id: string): void {
  for (const link of json.connections) if (link.type === 'fixed') link.parts = link.parts.filter((each: string) => each !== id);
}
/** 見本の機構 JSON を書き換えて、検査を通した機構（5.22）。通らなければ例外 */
export function altered(name: Parameters<typeof sample>[0], change: (json: Json) => void): Movement {
  const json = sample(name);
  change(json);
  const result = checkMovement(json);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.movement;
}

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

/** JSON の中の場所を、`parts[3].teeth` の形の文字にする。JSON ぜんたいなら空 */
export const pathText = (path: Path): string => path.map((step) => (typeof step === 'number' ? `[${step}]` : `.${step}`)).join('').replace(/^\./, '');
/** 診断の種類。日本語と英語の文があることも確かめる（MOV-03・BLD-05） */
function named(found: Diagnostic): string {
  for (const language of Object.keys(LANGUAGES) as Language[]) {
    const text = tellProblem(found, language);
    if (/^$|undefined|NaN|\[object/.test(text)) throw new Error(`${language} の文がありません: ${JSON.stringify(found)} → ${text}`);
  }
  return found.code;
}
/** 形の検査の診断を「コード 場所」にする */
export const placed = (found: Diagnostic): string => `${named(found)} ${pathText(found.where[0])}`;
/** 機構の検査の診断を「コード 関わる部品の ID」にする */
export const involved = (json: Json, found: Diagnostic): string =>
  `${named(found)} ${found.where.flatMap(([list, index]) => (list === 'parts' && typeof index === 'number' ? [json.parts[index].id] : [])).join(', ')}`;
/** 形の検査と機構の検査の、診断。通れば、注意だけを返す */
export function problemsOf(json: Json): string[] {
  const parsed = parseMovement(json);
  if (!parsed.ok) return parsed.diagnostics.map(placed);
  const result = compileMovement(parsed.definition);
  return (result.ok ? result.warnings : result.diagnostics).map((found) => involved(json, found));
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
