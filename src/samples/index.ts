import { compileMovement, type Movement, parseMovement } from '../engine';
import eightDay1 from './eight-day-1.json';
import lowBeat1 from './low-beat-1.json';
import smallSecond1 from './small-second-1.json';
import stopwatch1 from './stopwatch-1.json';
import sweepSecond1 from './sweep-second-1.json';

// 見本の時計とストップウォッチ（UI-07・SWT-01）。見分けるときは、機構の `control` を見る。公開した JSON は書き換えない。直すときは `small-second-2` のように足し、
// 古いほうも、共有 URL のために残す（AD-18）。tests/samples.test.ts が、中身の変わったことを見つける。
const SOURCES = {
  'small-second-1': smallSecond1,
  'sweep-second-1': sweepSecond1,
  'low-beat-1': lowBeat1,
  'eight-day-1': eightDay1,
  'stopwatch-1': stopwatch1,
} as const satisfies Readonly<Record<string, unknown>>;

export type SampleId = keyof typeof SOURCES;

/** 選ぶボタンに出す見本。版が増えても、出すのは新しいものだけ */
export const SAMPLE_IDS: readonly SampleId[] = ['small-second-1', 'sweep-second-1', 'low-beat-1', 'eight-day-1', 'stopwatch-1'];

export const isSampleId = (value: string): value is SampleId => Object.hasOwn(SOURCES, value);

const compiled = new Map<SampleId, Movement>();

/** 見本の機構。計算は、初めて使うときに 1 回だけ行う。 */
export function sampleMovement(id: SampleId): Movement {
  const known = compiled.get(id);
  if (known !== undefined) return known;
  // 見本はテストで確かめてあるので、診断が出るのは、見本を書き間違えたときだけ
  const fail = (diagnostics: readonly { readonly where: string; readonly message: string }[]): never => {
    throw new Error([id, ...diagnostics.map(({ where, message }) => `${where}: ${message}`)].join('\n'));
  };
  const parsed = parseMovement(SOURCES[id]);
  if (!parsed.ok) return fail(parsed.diagnostics);
  const result = compileMovement(parsed.definition);
  if (!result.ok) return fail(result.diagnostics);
  compiled.set(id, result.movement);
  return result.movement;
}
