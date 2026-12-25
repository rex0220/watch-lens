import { beatFrom, type Faults, type Held, isLevel, KNOBS, MAX_SHARED_BEATS, type MissingTooth, type Movement, type Place, placeOf, restoreState, secondsOf, type State, type Train, type Zero } from '../engine';

// 共有 URL の `#` の後ろ（docs/architecture.md 5.9・5.16・5.17）。機構は見本の ID で、状態は、その値で表す。

/** これより長い文字は読まない */
const MAX_LENGTH = 1000;
const NUMBERS = ['beat', 'wound', 'hands', 'swing', 'elapsed', 'stage', 'part'] as const;
type NumberKey = (typeof NUMBERS)[number];
/** `,` でつないで書く値と、その順 */
const HELD = ['stage', 'angle', 'share'] as const satisfies readonly (keyof Held)[];
const ZERO = ['beat', 'progress', 'share', 'elapsed'] as const satisfies readonly (keyof Zero)[];
/** `faults` は、5 つの目盛りと、アンクル・コハゼを外したか（外したら 1） */
const FAULTS = [...KNOBS, 'fork', 'click'] as const satisfies readonly (keyof Faults)[];
const TOOTH = ['mesh', 'at'] as const satisfies readonly (keyof MissingTooth)[];
const TRAIN = ['beat', 'progress', 'speed'] as const satisfies readonly (keyof Train)[];
/** 版ごとの鍵。1 は時計、2 はストップウォッチ、3 は故障のある時計 */
const KEYS = {
  '1': ['v', 'm', 'beat', 'wound', 'hands', 'swing', 'elapsed', 'stage', 'part'],
  '2': ['v', 'm', 'beat', 'wound', 'swing', 'elapsed', 'pushes', 'from', 'zero', 'stage', 'part'],
  '3': ['v', 'm', 'beat', 'wound', 'hands', 'swing', 'elapsed', 'faults', 'tooth', 'train', 'stage', 'part'],
} as const satisfies Readonly<Record<string, readonly string[]>>;
/** 持つときだけ書く鍵。押さえた位置、欠けた歯、輪列の位置 */
const OPTIONAL: ReadonlySet<string> = new Set(['from', 'tooth', 'train']);
type Version = keyof typeof KEYS;
const isVersion = (value: string | undefined): value is Version => value !== undefined && Object.hasOwn(KEYS, value);

export interface Shared<Id extends string = string> {
  /** 見本の ID */
  readonly sample: Id;
  readonly state: State;
  readonly place: Place;
}

/**
 * 開けない理由。unreadable: 形が違う、newer: 知らない版、unknown-sample: 知らない見本、
 * impossible: この機構ではありえない状態。
 */
export type ShareProblem = 'unreadable' | 'newer' | 'unknown-sample' | 'impossible';
export type ShareResult<Id extends string> = { readonly ok: true; readonly shared: Shared<Id> } | { readonly ok: false; readonly problem: ShareProblem };

/** `#` の後ろに書く文字を作る。ビート数が多すぎて、開けるものにならなければ null。 */
export function encodeShare({ sample, state, place }: Shared): string | null {
  const { stopwatch, faults, train } = state;
  if (state.beat > MAX_SHARED_BEATS || (stopwatch !== undefined && stopwatch.pushes > MAX_SHARED_BEATS) || (train !== undefined && train.beat > MAX_SHARED_BEATS)) return null;
  const version: Version = faults !== undefined ? '3' : stopwatch === undefined ? '1' : '2';
  // String は、読み戻すとビットまで同じ値になる、いちばん短い 10 進で書く（言語仕様）
  const values: Readonly<Record<string, string | number | undefined>> = {
    v: version,
    m: sample,
    beat: state.beat,
    wound: state.wound,
    hands: state.hands,
    swing: state.swing,
    elapsed: state.elapsed,
    ...place,
    pushes: stopwatch?.pushes,
    from: stopwatch?.from == null ? undefined : HELD.map((key) => stopwatch.from?.[key]).join(),
    zero: stopwatch === undefined ? undefined : ZERO.map((key) => stopwatch.zero[key]).join(),
    faults: faults === undefined ? undefined : FAULTS.map((key) => Number(faults[key])).join(),
    tooth: faults?.tooth == null ? undefined : TOOTH.map((key) => faults.tooth?.[key]).join(),
    train: train === undefined ? undefined : TRAIN.map((key) => train[key]).join(),
  };
  return KEYS[version].flatMap((key) => (values[key] === undefined ? [] : [`${key}=${values[key]}`])).join('&');
}

/** 数を読む。同じ値の書き方を 1 通りにするため、書き戻して同じ文字になるものだけを受け付ける。ほかは NaN。 */
function readNumber(written = ''): number {
  const value = Number(written);
  return Number.isFinite(value) && String(value) === written ? value : Number.NaN;
}

/** `,` でつないだ数を読む。数が合わないか、読めないものがあれば null。 */
function readGroup<Key extends string>(written: string | undefined, keys: readonly Key[]): Readonly<Record<Key, number>> | null {
  const values = (written ?? '').split(',').map(readNumber);
  if (values.length !== keys.length || values.some(Number.isNaN)) return null;
  return Object.fromEntries(keys.map((key, index) => [key, values[index]])) as Record<Key, number>;
}

/** 共有 URL の `#` の後ろを読む。他人が作ったものとして検査する（SHR-02）。例外は出さない。 */
export function decodeShare<Id extends string>(
  text: string,
  isSample: (value: string) => value is Id,
  movementOf: (id: Id) => Movement,
): ShareResult<Id> {
  const no = (problem: ShareProblem): ShareResult<Id> => ({ ok: false, problem });
  if (text.length > MAX_LENGTH) return no('unreadable');
  const values = new Map<string, string>();
  for (const item of text.split('&')) {
    const at = item.indexOf('=');
    const key = item.slice(0, Math.max(at, 0));
    // 同じ鍵が 2 つあると、どちらの値か決まらない。知らない鍵は、知らない版のものかもしれないので、後で見る
    if (values.has(key) && Object.values(KEYS).some((keys) => (keys as readonly string[]).includes(key))) return no('unreadable');
    values.set(key, item.slice(at + 1));
  }
  // 版が違えば、ほかの鍵の意味も分からないので、先に見る
  const version = values.get('v');
  if (!isVersion(version)) return no(version !== undefined && /^[1-9]\d{0,3}$/.test(version) ? 'newer' : 'unreadable');
  const keys: readonly string[] = KEYS[version];
  if ([...values.keys()].some((key) => !keys.includes(key)) || keys.some((key) => !OPTIONAL.has(key) && !values.has(key))) return no('unreadable');

  // 2 では、針を合わせないので hands を書かない
  const numbers = Object.fromEntries(NUMBERS.map((key) => [key, key === 'hands' && version === '2' ? 0 : readNumber(values.get(key))])) as Record<NumberKey, number>;
  const { stage, part, ...base } = numbers;
  if (Object.values(numbers).some(Number.isNaN)) return no('unreadable');
  let given: State = base;
  if (version === '2') {
    const pushes = readNumber(values.get('pushes'));
    const from = values.has('from') ? readGroup(values.get('from'), HELD) : null;
    const zero = readGroup(values.get('zero'), ZERO);
    if (Number.isNaN(pushes) || zero === null || (from === null && values.has('from'))) return no('unreadable');
    given = { ...base, stopwatch: { pushes, from, zero } };
  }
  if (version === '3') {
    const faults = readGroup(values.get('faults'), FAULTS);
    const tooth = values.has('tooth') ? readGroup(values.get('tooth'), TOOTH) : null;
    const train = values.has('train') ? readGroup(values.get('train'), TRAIN) : null;
    if (faults === null || (tooth === null && values.has('tooth')) || (train === null && values.has('train'))) return no('unreadable');
    const { fork, click, ...levels } = faults;
    if (![fork, click].every((value) => value === 0 || value === 1) || !Object.values(levels).every(isLevel)) return no('impossible');
    given = { ...base, faults: { ...levels, tooth, fork: fork === 1, click: click === 1 }, ...(train === null ? {} : { train }) };
  }

  const sample = values.get('m') ?? '';
  if (!isSample(sample)) return no('unknown-sample');
  const movement = movementOf(sample);
  const state = restoreState(movement, given);
  if (typeof state === 'string') return no('impossible');
  const next = beatFrom(movement, state);
  const last = typeof next === 'string' ? 0 : next.segments.length - 1;
  // 段階の終わり（割合 1）は、次の段階の初めと同じところなので、最後の段階でだけ使う
  const inside = part >= 0 && (part < 1 || (part === 1 && stage === last));
  if (!Number.isInteger(stage) || stage < 0 || stage > last || !inside || (last === 0 && part !== 0)) return no('impossible');
  // 長さが 0 の段階（振り石がアンクルに触れる角度ちょうどからの、初めの静止。途中から始まるビートの、飛ばした段階）には、いられない
  if (typeof next !== 'string' && placeOf(next, secondsOf(next, { stage, part })).stage !== stage) return no('impossible');
  return { ok: true, shared: { sample, state, place: { stage, part } } };
}
