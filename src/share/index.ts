import { beatFrom, type Before, DRIVES, type Faults, type Held, isEarlier, isLevel, KNOBS, MAX_SHARED_BEATS, MAX_SHARED_SECONDS, type MissingTooth, type Movement, type Place, placeOf, type Quartz, restoreState, secondsOf, SNAGS, type State, type Train, type Trial, type Zero } from '../engine';

// 共有 URL の `#` の後ろ（docs/architecture.md 5.9・5.16・5.17・5.19・5.22）。機構は見本の ID か、縮めた機構 JSON で、状態は、その値で表す。
// 見え方の値の意味は、ここでは調べない。画面は、すべてを調べる `src/ui/model/shared-look.ts` だけを使う。

/** 機構の入った URL の、長さの上限（P60）。作るときは、アドレスまで入れて数えるので、作ったものは、いつも開ける */
export const MAX_URL = 16_000;
/** `#` の後ろが、これより長ければ読まない。own は、機構の入ったもの（版 9〜11） */
const MAX_LENGTH = { model: 1000, own: MAX_URL } as const;
/** 機構の入った URL の、`m` の値。見本の ID に、この名前は無い */
const OWN = 'own';
const NUMBERS = ['beat', 'wound', 'hands', 'swing', 'elapsed', 'stage', 'part'] as const;
type NumberKey = (typeof NUMBERS)[number];
/** `,` でつないで書く値と、その順 */
const HELD = ['stage', 'angle', 'share'] as const satisfies readonly (keyof Held)[];
const ZERO = ['beat', 'progress', 'share', 'elapsed'] as const satisfies readonly (keyof Zero)[];
/** `faults` は、5 つの目盛りと、アンクル・コハゼを外したか（外したら 1） */
const FAULTS = [...KNOBS, 'fork', 'click'] as const satisfies readonly (keyof Faults)[];
const TOOTH = ['mesh', 'at'] as const satisfies readonly (keyof MissingTooth)[];
const TRAIN = ['beat', 'progress', 'speed'] as const satisfies readonly (keyof Train)[];
/** `trial` と `next`。パルスの出し方と引っかかりは、一覧の番号（0 から）で、向きを入れ替えるなら 1 */
const TRIAL = ['battery', 'load', 'temperature', 'drive', 'alternate', 'snag'] as const satisfies readonly (keyof Trial)[];
/** 図の見え方の鍵（SHR-03）。表示、大きく見る図、見え方、立体か分解か、向き、裏ぶたの側か、図に出すもの、選んだ部品、下に出す値 */
export const LOOK_KEYS = ['mode', 'figure', 'view', 'stance', 'orbit', 'back', 'layers', 'pick', 'value'] as const;
export type LookKey = (typeof LOOK_KEYS)[number];
/** 見え方の鍵と、書いてある文字。初めの見え方と同じものは書かない */
export type LookText = Readonly<Partial<Record<LookKey, string>>>;

type Kind = 'clock' | 'stopwatch' | 'faulty' | 'quartz';
interface Format {
  readonly kind: Kind;
  readonly keys: readonly string[];
}
/** 版ごとの、書くものと鍵の順。1 は時計、2 はストップウォッチ、3 は故障のある時計。4〜6 は、1〜3 に、見え方と、故障を入れる前の時計を足したもの。7 はクオーツで、見え方も書ける。8 は、7 に、空振りと実験の設定を足したもの（5.21）。9〜11 は、4・6・8 に、機構（`w`）を足したもの（5.22） */
const FORMATS = {
  '1': { kind: 'clock', keys: ['v', 'm', 'beat', 'wound', 'hands', 'swing', 'elapsed', 'stage', 'part'] },
  '2': { kind: 'stopwatch', keys: ['v', 'm', 'beat', 'wound', 'swing', 'elapsed', 'pushes', 'from', 'zero', 'stage', 'part'] },
  '3': { kind: 'faulty', keys: ['v', 'm', 'beat', 'wound', 'hands', 'swing', 'elapsed', 'faults', 'tooth', 'train', 'stage', 'part'] },
  '4': { kind: 'clock', keys: ['v', 'm', 'beat', 'wound', 'hands', 'swing', 'elapsed', 'stage', 'part', ...LOOK_KEYS] },
  '5': { kind: 'stopwatch', keys: ['v', 'm', 'beat', 'wound', 'swing', 'elapsed', 'pushes', 'from', 'zero', 'stage', 'part', ...LOOK_KEYS] },
  '6': { kind: 'faulty', keys: ['v', 'm', 'beat', 'wound', 'hands', 'swing', 'elapsed', 'faults', 'tooth', 'train', 'before', 'stage', 'part', ...LOOK_KEYS] },
  '7': { kind: 'quartz', keys: ['v', 'm', 'beat', 'hands', 'elapsed', 'from', 'stage', 'part', ...LOOK_KEYS] },
  '8': { kind: 'quartz', keys: ['v', 'm', 'beat', 'steps', 'polarity', 'lost', 'hands', 'elapsed', 'from', 'trial', 'next', 'stage', 'part', ...LOOK_KEYS] },
  '9': { kind: 'clock', keys: ['v', 'm', 'w', 'beat', 'wound', 'hands', 'swing', 'elapsed', 'stage', 'part', ...LOOK_KEYS] },
  '10': { kind: 'faulty', keys: ['v', 'm', 'w', 'beat', 'wound', 'hands', 'swing', 'elapsed', 'faults', 'tooth', 'train', 'before', 'stage', 'part', ...LOOK_KEYS] },
  '11': { kind: 'quartz', keys: ['v', 'm', 'w', 'beat', 'steps', 'polarity', 'lost', 'hands', 'elapsed', 'from', 'trial', 'next', 'stage', 'part', ...LOOK_KEYS] },
} as const satisfies Readonly<Record<string, Format>>;
type Version = keyof typeof FORMATS;
/** 足すものが無いときと、あるときの版 */
const VERSIONS = { clock: ['1', '4'], stopwatch: ['2', '5'], faulty: ['3', '6'], quartz: ['7', '8'] } as const satisfies Readonly<Record<Kind, readonly [Version, Version]>>;
/** 機構の入ったものの版。短い版は無い */
const OWN_VERSIONS = { clock: '9', faulty: '10', quartz: '11' } as const satisfies Readonly<Record<Exclude<Kind, 'stopwatch'>, Version>>;
const isOwn = (version: Version): boolean => Object.values<Version>(OWN_VERSIONS).includes(version);
const ALL_KEYS: ReadonlySet<string> = new Set(Object.values(FORMATS).flatMap(({ keys }) => keys));
/** 持つときだけ書く鍵。押さえた位置、欠けた歯、輪列の位置、故障を入れる前の時計、実験の設定、見え方。クオーツの `from` は、数え始めた位置で、いつも書く */
const OPTIONAL: ReadonlySet<string> = new Set(['from', 'tooth', 'train', 'before', 'trial', 'next', ...LOOK_KEYS]);
const isOptional = (kind: Kind, key: string): boolean => OPTIONAL.has(key) && !(kind === 'quartz' && key === 'from');
const isVersion = (value: string | undefined): value is Version => value !== undefined && Object.hasOwn(FORMATS, value);

export interface Shared<Id extends string = string> {
  /** 見本の ID */
  readonly sample: Id;
  readonly state: State;
  readonly place: Place;
  /** 故障があるとき、それを入れる直前の時計。分からなければ省く */
  readonly clean?: Before | undefined;
  /** 見え方。読んだものは、まだ文字のまま */
  readonly look?: LookText | undefined;
}

/**
 * 開けない理由。unreadable: 形が違う、newer: 知らない版、unknown-sample: 知らない見本、
 * impossible: この機構ではありえない状態、unbuildable: 入っている機構が、検査を通らない、cannot-unpack: 展開できないブラウザー。
 */
export type ShareProblem = 'unreadable' | 'newer' | 'unknown-sample' | 'impossible' | 'unbuildable' | 'cannot-unpack';
export type ShareResult<Id extends string> = { readonly ok: true; readonly shared: Shared<Id> } | { readonly ok: false; readonly problem: ShareProblem };

/** 版 7 の時計は空振りしないので、回った数とパルスの向きは、ビート数で決まる */
const usualQuartz = (beat: number, from: number): Quartz => ({ steps: beat, polarity: beat % 2 === 0 ? 1 : -1, from, lost: 0 });
/** 版 7 で書いても、同じ状態と見え方で開けるか。v1.7.0 のページには、「試す」が無い */
function isUsual({ beat, quartz }: State, { mode }: LookText): boolean {
  if (quartz === undefined) return true;
  const { steps, polarity, trial, next } = quartz;
  const usual = usualQuartz(beat, quartz.from);
  return steps === usual.steps && polarity === usual.polarity && trial === undefined && next === undefined && mode !== 'lab';
}
const writeTrial = (trial: Trial | undefined): string | undefined =>
  trial === undefined ? undefined : [trial.battery, trial.load, trial.temperature, DRIVES.indexOf(trial.drive), Number(trial.alternate), SNAGS.indexOf(trial.snag)].join();

/** ビート数か、クオーツの経過した時間が大きすぎて、開けるものにならないか */
const isTooFar = ({ beat, elapsed, stopwatch, train, quartz }: State): boolean =>
  beat > MAX_SHARED_BEATS || (stopwatch !== undefined && stopwatch.pushes > MAX_SHARED_BEATS) || (train !== undefined && train.beat > MAX_SHARED_BEATS) || (quartz !== undefined && elapsed > MAX_SHARED_SECONDS);

/** `#` の後ろに書く文字を作る。ビート数か、クオーツの経過した時間が大きすぎて、開けるものにならなければ null。 */
export function encodeShare(shared: Shared): string | null {
  const { state, clean, look = {} } = shared;
  const { stopwatch, faults, quartz } = state;
  if (isTooFar(state)) return null;
  // 足すものが無ければ、前からの版で書く。前からのページでも開ける（SHR-01）
  const extended = quartz !== undefined ? !isUsual(state, look) : (faults !== undefined && clean !== undefined) || Object.keys(look).length > 0;
  return written(shared, VERSIONS[quartz !== undefined ? 'quartz' : faults !== undefined ? 'faulty' : stopwatch === undefined ? 'clock' : 'stopwatch'][extended ? 1 : 0]);
}

/** 機構の入ったものを作れないわけ。too-far: 動かしすぎた、too-large: 機構が大きくて、URL に収まらない（P60） */
export type OwnRefusal = 'too-far' | 'too-large';
/** 同じく、機構を入れて書く。packed は、縮めた機構 JSON（`w`） */
export function encodeOwn(packed: string, shared: Omit<Shared, 'sample'>): { readonly text: string } | OwnRefusal {
  const { state } = shared;
  if (isTooFar(state)) return 'too-far';
  const text = written({ ...shared, sample: OWN }, OWN_VERSIONS[state.quartz !== undefined ? 'quartz' : state.faults !== undefined ? 'faulty' : 'clock'], packed);
  return text.length > MAX_LENGTH.own ? 'too-large' : { text };
}

function written({ sample, state, place, clean, look = {} }: Shared, version: Version, packed?: string): string {
  const { stopwatch, faults, train, quartz } = state;
  const before = faults === undefined ? undefined : clean;
  // String は、読み戻すとビットまで同じ値になる、いちばん短い 10 進で書く（言語仕様）
  const values: Readonly<Record<string, string | number | undefined>> = {
    v: version,
    m: sample,
    w: packed,
    beat: state.beat,
    wound: state.wound,
    hands: state.hands,
    swing: state.swing,
    elapsed: state.elapsed,
    ...place,
    pushes: stopwatch?.pushes,
    from: quartz !== undefined ? quartz.from : stopwatch?.from == null ? undefined : HELD.map((key) => stopwatch.from?.[key]).join(),
    steps: quartz?.steps,
    polarity: quartz?.polarity,
    lost: quartz?.lost,
    trial: writeTrial(quartz?.trial),
    next: writeTrial(quartz?.next),
    zero: stopwatch === undefined ? undefined : ZERO.map((key) => stopwatch.zero[key]).join(),
    faults: faults === undefined ? undefined : FAULTS.map((key) => Number(faults[key])).join(),
    tooth: faults?.tooth == null ? undefined : TOOTH.map((key) => faults.tooth?.[key]).join(),
    train: train === undefined ? undefined : TRAIN.map((key) => train[key]).join(),
    before: before === undefined ? undefined : NUMBERS.map((key) => ({ ...before.state, ...before.place })[key]).join(),
    ...look,
  };
  return FORMATS[version].keys.flatMap((key) => (values[key] === undefined ? [] : [`${key}=${values[key]}`])).join('&');
}

/** 数を読む。同じ値の書き方を 1 通りにするため、書き戻して同じ文字になるものだけを受け付ける。ほかは NaN。 */
function readNumber(written = ''): number {
  const value = Number(written);
  return Number.isFinite(value) && String(value) === written ? value : Number.NaN;
}

/** `,` でつないだ数を読む。数が合わないか、読めないものがあれば null。 */
export function readGroup<Key extends string>(written: string | undefined, keys: readonly Key[]): Readonly<Record<Key, number>> | null {
  const values = (written ?? '').split(',').map(readNumber);
  if (values.length !== keys.length || values.some(Number.isNaN)) return null;
  return Object.fromEntries(keys.map((key, index) => [key, values[index]])) as Record<Key, number>;
}

/** 実験の設定を読む。書いてなければ undefined。選べる値だけかは、restoreState が調べる */
function readTrial(written: string | undefined): Trial | ShareProblem | undefined {
  if (written === undefined) return undefined;
  const numbers = readGroup(written, TRIAL);
  if (numbers === null) return 'unreadable';
  const { battery, load, temperature } = numbers;
  const [drive, snag] = [DRIVES[numbers.drive], SNAGS[numbers.snag]];
  if (drive === undefined || snag === undefined || (numbers.alternate !== 0 && numbers.alternate !== 1)) return 'impossible';
  return { battery, load, temperature, drive, alternate: numbers.alternate === 1, snag };
}

/** そのビートの中に、ありうる位置か。 */
function isPlace(movement: Movement, state: State, { stage, part }: Place): boolean {
  const next = beatFrom(movement, state);
  if (typeof next === 'string') return stage === 0 && part === 0;
  const last = next.segments.length - 1;
  if (!Number.isInteger(stage) || stage < 0 || stage > last) return false;
  // 段階の終わり（割合 1）は、次の段階の初めと同じところなので、最後の段階でだけ使う
  if (part < 0 || part > 1 || (part === 1 && stage !== last)) return false;
  // 長さが 0 の段階（振り石がアンクルに触れる角度ちょうどからの、初めの静止。途中から始まるビートの、飛ばした段階）には、いられない
  return placeOf(next, secondsOf(next, { stage, part })).stage === stage;
}

/** 故障を入れる直前の時計を読む。故障の無い時計として、また、いまの時計 now より前のものとして、ありうることを調べる（5.19）。 */
function readBefore(movement: Movement, now: State, written: string | undefined): Before | ShareProblem {
  if (movement.kind === 'quartz') return 'impossible';
  const numbers = readGroup(written, NUMBERS);
  if (numbers === null) return 'unreadable';
  const { stage, part, ...given } = numbers;
  const state = restoreState(movement, given);
  if (typeof state === 'string' || !isPlace(movement, state, { stage, part }) || !isEarlier(movement, state, now)) return 'impossible';
  return { state, place: { stage, part } };
}

/** 鍵ごとの値と、その版。形が違えば、そのわけ */
function readKeys(text: string): { readonly values: ReadonlyMap<string, string>; readonly version: Version } | ShareProblem {
  if (text.length > MAX_LENGTH.own) return 'unreadable';
  const values = new Map<string, string>();
  for (const item of text.split('&')) {
    const at = item.indexOf('=');
    const key = item.slice(0, Math.max(at, 0));
    // 同じ鍵が 2 つあると、どちらの値か決まらない。知らない鍵は、知らない版のものかもしれないので、後で見る
    if (values.has(key) && ALL_KEYS.has(key)) return 'unreadable';
    values.set(key, item.slice(at + 1));
  }
  // 版が違えば、ほかの鍵の意味も分からないので、先に見る
  const version = values.get('v');
  if (!isVersion(version)) return version !== undefined && /^[1-9]\d{0,3}$/.test(version) ? 'newer' : 'unreadable';
  const { kind, keys }: Format = FORMATS[version];
  if ((!isOwn(version) && text.length > MAX_LENGTH.model) || [...values.keys()].some((key) => !keys.includes(key)) || keys.some((key) => !isOptional(kind, key) && !values.has(key))) return 'unreadable';
  return { values, version };
}

/** 機構の入った URL なら、縮めた機構（`w`）。展開してから、decodeOwn で、状態と見え方を読む。見本の URL か、読めないものなら null で、decodeShare がわけを返す */
export function packedIn(text: string): string | null {
  const read = readKeys(text);
  return typeof read === 'string' || !isOwn(read.version) ? null : (read.values.get('w') ?? null);
}

/**
 * 共有 URL の `#` の後ろを読む。他人が作ったものとして検査する（SHR-02）。例外は出さない。
 * 見え方は、鍵の過不足だけを調べ、値は文字のまま返す。
 */
export const decodeShare = <Id extends string>(text: string, isSample: (value: string) => value is Id, movementOf: (id: Id) => Movement): ShareResult<Id> =>
  decode(text, false, (m) => (isSample(m) ? { sample: m, movement: movementOf(m) } : null));
/** 機構の入ったものを読む。movement は、`w` を展開して、検査を通ったもの */
export const decodeOwn = (text: string, movement: Movement): ShareResult<typeof OWN> => decode(text, true, (m) => (m === OWN ? { sample: OWN, movement } : null));

function decode<Id extends string>(text: string, own: boolean, find: (m: string) => { readonly sample: Id; readonly movement: Movement } | null): ShareResult<Id> {
  const no = (problem: ShareProblem): ShareResult<Id> => ({ ok: false, problem });
  const read = readKeys(text);
  if (typeof read === 'string') return no(read);
  const { values, version } = read;
  if (isOwn(version) !== own) return no('unreadable');
  const { kind, keys }: Format = FORMATS[version];

  // ストップウォッチでは、針を合わせないので hands を、クオーツでは wound と swing を書かない
  const numbers = Object.fromEntries(NUMBERS.map((key) => [key, keys.includes(key) ? readNumber(values.get(key)) : 0])) as Record<NumberKey, number>;
  const { stage, part, ...base } = numbers;
  if (Object.values(numbers).some(Number.isNaN)) return no('unreadable');
  let given: State = base;
  if (kind === 'stopwatch') {
    const pushes = readNumber(values.get('pushes'));
    const from = values.has('from') ? readGroup(values.get('from'), HELD) : null;
    const zero = readGroup(values.get('zero'), ZERO);
    if (Number.isNaN(pushes) || zero === null || (from === null && values.has('from'))) return no('unreadable');
    given = { ...base, stopwatch: { pushes, from, zero } };
  }
  if (kind === 'quartz') {
    const from = readNumber(values.get('from'));
    if (Number.isNaN(from)) return no('unreadable');
    let quartz = usualQuartz(base.beat, from);
    if (version !== '7') {
      const [steps, polarity, lost] = [readNumber(values.get('steps')), readNumber(values.get('polarity')), readNumber(values.get('lost'))];
      if ([steps, polarity, lost].some(Number.isNaN)) return no('unreadable');
      if (polarity !== 1 && polarity !== -1) return no('impossible');
      const [trial, next] = [readTrial(values.get('trial')), readTrial(values.get('next'))];
      if (typeof trial === 'string') return no(trial);
      if (typeof next === 'string') return no(next);
      quartz = { steps, polarity, from, lost, ...(trial === undefined ? {} : { trial }), ...(next === undefined ? {} : { next }) };
    } else if (values.get('mode') === 'lab') return no('impossible'); // v1.7.0 に、クオーツの「試す」は無い
    given = { ...base, quartz };
  }
  if (kind === 'faulty') {
    const faults = readGroup(values.get('faults'), FAULTS);
    const tooth = values.has('tooth') ? readGroup(values.get('tooth'), TOOTH) : null;
    const train = values.has('train') ? readGroup(values.get('train'), TRAIN) : null;
    if (faults === null || (tooth === null && values.has('tooth')) || (train === null && values.has('train'))) return no('unreadable');
    const { fork, click, ...levels } = faults;
    if (![fork, click].every((value) => value === 0 || value === 1) || !Object.values(levels).every(isLevel)) return no('impossible');
    given = { ...base, faults: { ...levels, tooth, fork: fork === 1, click: click === 1 }, ...(train === null ? {} : { train }) };
  }

  const found = find(values.get('m') ?? '');
  if (found === null) return no(own ? 'unreadable' : 'unknown-sample');
  const { sample, movement } = found;
  const state = restoreState(movement, given);
  if (typeof state === 'string') return no('impossible');
  if (!isPlace(movement, state, { stage, part })) return no('impossible');
  const clean = values.has('before') ? readBefore(movement, state, values.get('before')) : undefined;
  if (typeof clean === 'string') return no(clean);
  const look: LookText = Object.fromEntries(LOOK_KEYS.flatMap((key) => (values.has(key) ? [[key, values.get(key)]] : [])));
  return { ok: true, shared: { sample, state, place: { stage, part }, ...(clean === undefined ? {} : { clean }), ...(Object.keys(look).length === 0 ? {} : { look }) } };
}
