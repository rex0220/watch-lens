import { compileMovement, type Diagnostic, type MechanicalMovement, type Movement, parseMovement, type QuartzMovement } from '../engine';
import eightDay1 from './eight-day-1.json';
import lowBeat1 from './low-beat-1.json';
import quartz1 from './quartz-1.json';
import smallSecond1 from './small-second-1.json';
import stopwatch1 from './stopwatch-1.json';
import sweepSecond1 from './sweep-second-1.json';

// 見本の時計とストップウォッチ（UI-07・SWT-01・QTZ-01）。見分けるときは、機構の `kind` と `control` を見る。公開した JSON は書き換えない。直すときは `small-second-2` のように足し、
// 古いほうも、共有 URL のために残す（AD-18）。tests/samples.test.ts が、中身の変わったことを見つける。
const SOURCES = {
  'small-second-1': smallSecond1,
  'sweep-second-1': sweepSecond1,
  'low-beat-1': lowBeat1,
  'eight-day-1': eightDay1,
  'stopwatch-1': stopwatch1,
  'quartz-1': quartz1,
} as const satisfies Readonly<Record<string, unknown>>;

export type SampleId = keyof typeof SOURCES;

/** 選ぶ欄に出す見本。機械式とクオーツに分けて並べる（QTZ-10）。版が増えても、出すのは新しいものだけ */
export const MECHANICAL_IDS = ['small-second-1', 'sweep-second-1', 'low-beat-1', 'eight-day-1', 'stopwatch-1'] as const satisfies readonly SampleId[];
export const QUARTZ_IDS = ['quartz-1'] as const satisfies readonly SampleId[];
export const SAMPLE_IDS: readonly SampleId[] = [...MECHANICAL_IDS, ...QUARTZ_IDS];
/** 機械式の見本 */
export type MechanicalId = (typeof MECHANICAL_IDS)[number];
/** 見本の機構の種類。ID が決まっていれば、型も決まる */
export type MovementFor<Id extends SampleId> = Id extends (typeof QUARTZ_IDS)[number] ? QuartzMovement : MechanicalMovement;

export const isSampleId = (value: string): value is SampleId => Object.hasOwn(SOURCES, value);

/** 見本の機構 JSON。「作る」で写すときに使う。書き換えない */
export const sampleJson = (id: SampleId): unknown => SOURCES[id];

const compiled = new Map<SampleId, Movement>();

/** 見本の機構。計算は、初めて使うときに 1 回だけ行う。 */
export function sampleMovement<Id extends SampleId>(id: Id): MovementFor<Id> {
  const known = compiled.get(id);
  if (known !== undefined) return known as MovementFor<Id>; // 種類が ID のとおりであることは、テストが確かめる
  // 見本はテストで確かめてあるので、診断が出るのは、見本を書き間違えたときだけ
  const fail = (diagnostics: readonly Diagnostic[]): never => {
    throw new Error([id, ...diagnostics.map((diagnostic) => JSON.stringify(diagnostic))].join('\n'));
  };
  const parsed = parseMovement(SOURCES[id]);
  if (!parsed.ok) return fail(parsed.diagnostics);
  const result = compileMovement(parsed.definition);
  if (!result.ok) return fail(result.diagnostics);
  compiled.set(id, result.movement);
  return result.movement as MovementFor<Id>;
}
