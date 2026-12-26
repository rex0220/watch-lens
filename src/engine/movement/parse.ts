import type {
  Connection,
  Diagnostic,
  DiagnosticCode,
  HandKind,
  MovementDefinition,
  Part,
  Spot,
} from './types';

export const FORMAT = 'watch-lens-movement';
export const VERSION = 1;

export type ParseResult =
  | { readonly ok: true; readonly definition: MovementDefinition }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
/** 数の範囲。実際の時計より十分に広く、かつ、計算の途中で小数の桁があふれない大きさにする。 */
interface Range {
  readonly accepts: (value: unknown) => value is number;
  readonly expected: string;
}
const integer = (max: number): Range => ({
  accepts: (value): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max,
  expected: `1 以上 ${max} 以下の整数`,
});
const between = (min: number, max: number): Range => ({
  accepts: (value): value is number => typeof value === 'number' && value >= min && value <= max,
  expected: `${min} 以上 ${max} 以下の数`,
});
const positive = (max: number): Range => ({
  accepts: (value): value is number => typeof value === 'number' && value > 0 && value <= max,
  expected: `0 より大きく ${max} 以下の数`,
});
const TEETH = integer(1000);
const TURNS = integer(1000);
const BEATS_PER_HOUR = integer(1_000_000);
const LENGTH = between(0.001, 1000); // mm
const TORQUE = between(1e-12, 1000); // N·m
const INERTIA = between(1e-18, 1); // kg·m²
const LIFT = between(2, 180); // 度
const UNLOCK = between(1, 179);
/** 衝撃に使う角度（liftAngle − unlockAngle）の下限。狭すぎると、同じ仕事をするトルクがけた違いに強くなる */
const MIN_IMPULSE = 1;
const DROP = between(0.01, 180);
const AMPLITUDE = positive(360);
const COLUMNS = integer(20);
const LEVER_SWING = positive(45);
const KICK = between(0, 180);
/** 回路の 15 段で割って、ちょうど 1 秒に 1 回になる振動数（5.21） */
const FREQUENCY: Range = { accepts: (value): value is number => value === 32_768, expected: '32768 ' };
/** 1 秒のうち、パルスの始まりから 31.25 ミリ秒までに終わる長さ（水晶の振動の数） */
const PULSE = integer(1023);
/** 電池の電圧（V）。実験の「電池の減り」10 で 0.74 V 下がっても（trial.ts）、0 より大きいところまで */
const VOLTAGE = between(0.8, 10);
const MAX_PARTS = 200;
const MAX_CONNECTIONS = 400;

const isAngle = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value < 360;
const EFFICIENCY = between(0.001, 1);
const isSpot = (value: unknown): value is Spot =>
  Array.isArray(value) && value.length === 2 && value.every((each) => typeof each === 'number' && Math.abs(each) <= 1000);
/** 機構の種類（AD-37）。JSON には書かず、中身から決める */
type Kind = 'mechanical' | 'quartz';
/** 部品の型。kind は、その種類の機構でだけ使うもの。only は、その機構に 1 つだけ要るものの呼び名 */
const PART_TYPES: Readonly<Record<Part['type'], { readonly kind: Kind | null; readonly only: string | null }>> = {
  mainspring: { kind: 'mechanical', only: 'ゼンマイ' },
  gear: { kind: null, only: null },
  escapement_wheel: { kind: 'mechanical', only: 'ガンギ車' },
  pallet_fork: { kind: 'mechanical', only: 'アンクル' },
  balance: { kind: 'mechanical', only: 'テンプ' },
  click: { kind: 'mechanical', only: 'コハゼ' },
  hand: { kind: null, only: null },
  heart_cam: { kind: 'mechanical', only: null },
  column_wheel: { kind: 'mechanical', only: null },
  hammer: { kind: 'mechanical', only: null },
  stop_lever: { kind: 'mechanical', only: null },
  battery: { kind: 'quartz', only: '電池' },
  crystal: { kind: 'quartz', only: '水晶' },
  circuit: { kind: 'quartz', only: '回路' },
  coil: { kind: 'quartz', only: 'コイル' },
  stator: { kind: 'quartz', only: 'ステーター' },
  rotor: { kind: 'quartz', only: 'ローター' },
};
const isPartType = (value: unknown): value is Part['type'] => typeof value === 'string' && Object.hasOwn(PART_TYPES, value);
/** 部品を決まった順でつなぐ接続。どれも、機構に 1 つまで。needed は、その種類の機構に必ず要るもの。 */
const SETS = {
  escapement: { label: 'ガンギ車・アンクル・テンプの組', kind: 'mechanical', needed: true, turned: true, parts: [['escapement_wheel', 'ガンギ車'], ['pallet_fork', 'アンクル'], ['balance', 'テンプ']] },
  winding: { label: 'ゼンマイ・角穴車・コハゼの組', kind: 'mechanical', needed: true, turned: true, parts: [['mainspring', 'ゼンマイ'], ['gear', '角穴車'], ['click', 'コハゼ']] },
  // ストップウォッチの部品は、それぞれが場所を持つので、向きは要らない
  stopwatch: { label: 'コラムホイール・ハンマー・レバーの組', kind: 'mechanical', needed: false, turned: false, parts: [['column_wheel', 'コラムホイール'], ['hammer', 'ハンマー'], ['stop_lever', 'テンプを止めるレバー']] },
  motor: { label: '電池・水晶・回路・コイル・ステーター・ローターの組', kind: 'quartz', needed: true, turned: true, parts: [['battery', '電池'], ['crystal', '水晶'], ['circuit', '回路'], ['coil', 'コイル'], ['stator', 'ステーター'], ['rotor', 'ローター']] },
} as const;
type PartSet = keyof typeof SETS;
const isSet = (value: unknown): value is PartSet => typeof value === 'string' && Object.hasOwn(SETS, value);
/** 軸に留めて一緒に回せない部品 */
const LOOSE: ReadonlySet<unknown> = new Set<Part['type']>(['pallet_fork', 'balance', 'click', 'column_wheel', 'hammer', 'stop_lever', 'battery', 'crystal', 'circuit', 'coil', 'stator']);
/** ストップウォッチにだけある部品と、要る数（5.16） */
const STOPWATCH_PARTS = [
  ['heart_cam', 'ハートカム', 2],
  ['column_wheel', 'コラムホイール', 1],
  ['hammer', 'ハンマー', 1],
  ['stop_lever', 'テンプを止めるレバー', 1],
] as const satisfies readonly (readonly [Part['type'], string, number])[];
const isHandKind = (value: unknown): value is HandKind =>
  value === 'hour' || value === 'minute' || value === 'second';
const TIME = /^([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/;

/** `JSON.parse` した値を検査し、機構の定義にする。見つかる誤りは、まとめて返す（MOV-02・MOV-03）。 */
export function parseMovement(input: unknown): ParseResult {
  const diagnostics: Diagnostic[] = [];
  const report = (code: DiagnosticCode, where: string, message: string): void => {
    diagnostics.push({ severity: 'error', code, where, message });
  };

  /** 項目の過不足を調べる。 */
  const checkFields = (fields: Fields, where: string, required: readonly string[], optional: readonly string[] = []) => {
    const prefix = where === '' ? '' : `${where}.`;
    for (const key of required) {
      if (!Object.hasOwn(fields, key)) report('missing-field', `${prefix}${key}`, '項目がありません。');
    }
    for (const key of Object.keys(fields)) {
      if (!required.includes(key) && !optional.includes(key)) {
        report('unknown-field', `${prefix}${key}`, '知らない項目です。');
      }
    }
  };

  /** 項目が条件に合えば、その値を返す。項目が無いことは checkFields が知らせる。 */
  const read = <T>(
    fields: Fields,
    where: string,
    key: string,
    accepts: (value: unknown) => value is T,
    expected: string,
  ): T | undefined => {
    if (!Object.hasOwn(fields, key)) return undefined;
    const value = fields[key];
    if (accepts(value)) return value;
    report('out-of-range', where === '' ? key : `${where}.${key}`, `${expected}にしてください。`);
    return undefined;
  };
  const readNumber = (fields: Fields, where: string, key: string, range: Range): number | undefined =>
    read(fields, where, key, range.accepts, range.expected);
  const readAngle = (fields: Fields, where: string, key: string): number | undefined => read(fields, where, key, isAngle, '0 以上 360 未満の数');
  const readSpot = (fields: Fields, where: string): Spot | undefined => {
    const spot = read(fields, where, 'position', isSpot, '−1000 以上 1000 以下の数 2 つ（mm）');
    return spot === undefined ? undefined : [spot[0], spot[1]];
  };

  if (!isFields(input)) {
    report('wrong-type', '', '機構の JSON は、オブジェクトにしてください。');
    return { ok: false, diagnostics };
  }
  // 形式か版が違えば、ほかの項目の意味も分からないので、ここでやめる
  if (input.format !== FORMAT) {
    report('wrong-format', 'format', `形式は "${FORMAT}" にしてください。`);
    return { ok: false, diagnostics };
  }
  if (input.version !== VERSION) {
    report('wrong-version', 'version', `読める版は ${VERSION} だけです。`);
    return { ok: false, diagnostics };
  }

  checkFields(input, '', ['format', 'version', 'name', 'beatsPerHour', 'start', 'parts', 'connections']);
  const name = read(input, '', 'name', isText, '空でない文字列');
  const beatsPerHour = readNumber(input, '', 'beatsPerHour', BEATS_PER_HOUR);
  const start = read(input, '', 'start', (v): v is string => typeof v === 'string' && TIME.test(v), '"時:分:秒" の時刻');

  const list = (key: 'parts' | 'connections', max: number): readonly unknown[] | undefined => {
    const value = input[key];
    if (Array.isArray(value)) {
      if (value.length <= max) return value;
      report('out-of-range', key, `${max} 個までにしてください。`);
    } else if (Object.hasOwn(input, key)) {
      report('wrong-type', key, '配列にしてください。');
    }
    return undefined;
  };
  const partList = list('parts', MAX_PARTS);
  const connectionList = list('connections', MAX_CONNECTIONS);

  // 部品
  const parsePart = (fields: Fields, where: string, id: string): Part | undefined => {
    switch (fields.type) {
      case 'mainspring': {
        checkFields(fields, where, ['id', 'type', 'turns', 'torqueFull', 'torqueEmpty']);
        const turns = readNumber(fields, where, 'turns', TURNS);
        const torqueFull = readNumber(fields, where, 'torqueFull', TORQUE);
        const torqueEmpty = readNumber(fields, where, 'torqueEmpty', TORQUE);
        if (turns === undefined || torqueFull === undefined || torqueEmpty === undefined) return undefined;
        return { id, type: 'mainspring', turns, torqueFull, torqueEmpty };
      }
      case 'gear': {
        checkFields(fields, where, ['id', 'type', 'teeth', 'module']);
        const teeth = readNumber(fields, where, 'teeth', TEETH);
        const module = readNumber(fields, where, 'module', LENGTH);
        return teeth === undefined || module === undefined ? undefined : { id, type: 'gear', teeth, module };
      }
      case 'escapement_wheel': {
        checkFields(fields, where, ['id', 'type', 'teeth', 'diameter', 'inertia']);
        const teeth = readNumber(fields, where, 'teeth', TEETH);
        const diameter = readNumber(fields, where, 'diameter', LENGTH);
        const inertia = readNumber(fields, where, 'inertia', INERTIA);
        if (teeth === undefined || diameter === undefined || inertia === undefined) return undefined;
        return { id, type: 'escapement_wheel', teeth, diameter, inertia };
      }
      case 'pallet_fork': {
        checkFields(fields, where, ['id', 'type', 'liftAngle', 'unlockAngle', 'unlockRatio', 'drop', 'efficiency', 'travel']);
        const liftAngle = readNumber(fields, where, 'liftAngle', LIFT);
        const unlockAngle = readNumber(fields, where, 'unlockAngle', UNLOCK);
        const unlockRatio = readNumber(fields, where, 'unlockRatio', between(0, 10));
        const drop = readNumber(fields, where, 'drop', DROP);
        const efficiency = readNumber(fields, where, 'efficiency', EFFICIENCY);
        const travel = readNumber(fields, where, 'travel', positive(45));
        if (liftAngle !== undefined && unlockAngle !== undefined && unlockAngle > liftAngle - MIN_IMPULSE) {
          report('out-of-range', `${where}.unlockAngle`, `liftAngle（${liftAngle}）より ${MIN_IMPULSE} 以上小さくしてください。`);
        }
        if (liftAngle === undefined || unlockAngle === undefined || unlockRatio === undefined) return undefined;
        if (drop === undefined || efficiency === undefined || travel === undefined) return undefined;
        return { id, type: 'pallet_fork', liftAngle, unlockAngle, unlockRatio, drop, efficiency, travel };
      }
      case 'balance': {
        checkFields(fields, where, ['id', 'type', 'inertia', 'quality', 'amplitude']);
        const inertia = readNumber(fields, where, 'inertia', INERTIA);
        const quality = readNumber(fields, where, 'quality', between(1, 1_000_000));
        const amplitude = readNumber(fields, where, 'amplitude', AMPLITUDE);
        if (inertia === undefined || quality === undefined || amplitude === undefined) return undefined;
        return { id, type: 'balance', inertia, quality, amplitude };
      }
      case 'click':
        checkFields(fields, where, ['id', 'type']);
        return { id, type: 'click' };
      case 'hand': {
        checkFields(fields, where, ['id', 'type', 'kind']);
        const kind = read(fields, where, 'kind', isHandKind, '"hour"・"minute"・"second" のどれか');
        return kind === undefined ? undefined : { id, type: 'hand', kind };
      }
      case 'heart_cam': {
        checkFields(fields, where, ['id', 'type', 'low', 'high']);
        const low = readNumber(fields, where, 'low', LENGTH);
        const high = readNumber(fields, where, 'high', LENGTH);
        if (low === undefined || high === undefined) return undefined;
        if (low >= high) report('out-of-range', `${where}.low`, `high（${high}）より小さくしてください。`);
        return { id, type: 'heart_cam', low, high };
      }
      case 'column_wheel': {
        checkFields(fields, where, ['id', 'type', 'columns', 'diameter', 'position']);
        const columns = readNumber(fields, where, 'columns', COLUMNS);
        const diameter = readNumber(fields, where, 'diameter', LENGTH);
        const position = readSpot(fields, where);
        if (columns === undefined || diameter === undefined || position === undefined) return undefined;
        return { id, type: 'column_wheel', columns, diameter, position };
      }
      case 'hammer': {
        checkFields(fields, where, ['id', 'type', 'position', 'push', 'nose']);
        const position = readSpot(fields, where);
        const push = readAngle(fields, where, 'push');
        const nose = readAngle(fields, where, 'nose');
        return position === undefined || push === undefined || nose === undefined ? undefined : { id, type: 'hammer', position, push, nose };
      }
      case 'stop_lever': {
        checkFields(fields, where, ['id', 'type', 'position', 'nose', 'swing', 'kick']);
        const position = readSpot(fields, where);
        const nose = readAngle(fields, where, 'nose');
        const swing = readNumber(fields, where, 'swing', LEVER_SWING);
        const kick = readNumber(fields, where, 'kick', KICK);
        if (position === undefined || nose === undefined || swing === undefined || kick === undefined) return undefined;
        return { id, type: 'stop_lever', position, nose, swing, kick };
      }
      case 'battery': {
        checkFields(fields, where, ['id', 'type', 'voltage', 'capacity', 'diameter', 'position']);
        const voltage = readNumber(fields, where, 'voltage', VOLTAGE);
        const capacity = readNumber(fields, where, 'capacity', positive(10_000));
        const diameter = readNumber(fields, where, 'diameter', LENGTH);
        const position = readSpot(fields, where);
        if (voltage === undefined || capacity === undefined || diameter === undefined || position === undefined) return undefined;
        return { id, type: 'battery', voltage, capacity, diameter, position };
      }
      case 'crystal': {
        checkFields(fields, where, ['id', 'type', 'frequency', 'turnover', 'coefficient', 'position', 'length', 'diameter', 'angle']);
        const frequency = readNumber(fields, where, 'frequency', FREQUENCY);
        const turnover = readNumber(fields, where, 'turnover', between(-50, 100));
        const coefficient = readNumber(fields, where, 'coefficient', between(-1, 0));
        const position = readSpot(fields, where);
        const length = readNumber(fields, where, 'length', LENGTH);
        const diameter = readNumber(fields, where, 'diameter', LENGTH);
        const angle = readAngle(fields, where, 'angle');
        if (frequency === undefined || turnover === undefined || coefficient === undefined || position === undefined) return undefined;
        if (length === undefined || diameter === undefined || angle === undefined) return undefined;
        return { id, type: 'crystal', frequency, turnover, coefficient, position, length, diameter, angle };
      }
      case 'circuit': {
        checkFields(fields, where, ['id', 'type', 'pulse', 'current', 'position', 'size']);
        const pulse = readNumber(fields, where, 'pulse', PULSE);
        const current = readNumber(fields, where, 'current', between(0, 1));
        const position = readSpot(fields, where);
        const size = readNumber(fields, where, 'size', LENGTH);
        if (pulse === undefined || current === undefined || position === undefined || size === undefined) return undefined;
        return { id, type: 'circuit', pulse, current, position, size };
      }
      case 'coil': {
        checkFields(fields, where, ['id', 'type', 'turns', 'resistance', 'inductance', 'coupling', 'position', 'length', 'diameter']);
        const turns = readNumber(fields, where, 'turns', integer(1_000_000));
        const resistance = readNumber(fields, where, 'resistance', between(1, 1_000_000));
        const inductance = readNumber(fields, where, 'inductance', between(0.01, 1000));
        const coupling = readNumber(fields, where, 'coupling', between(1e-6, 1));
        const position = readSpot(fields, where);
        const length = readNumber(fields, where, 'length', LENGTH);
        const diameter = readNumber(fields, where, 'diameter', LENGTH);
        if (turns === undefined || resistance === undefined || inductance === undefined || coupling === undefined) return undefined;
        if (position === undefined || length === undefined || diameter === undefined) return undefined;
        return { id, type: 'coil', turns, resistance, inductance, coupling, position, length, diameter };
      }
      case 'stator': {
        checkFields(fields, where, ['id', 'type', 'detent', 'rest']);
        const detent = readNumber(fields, where, 'detent', TORQUE);
        const rest = readNumber(fields, where, 'rest', between(1, 89));
        return detent === undefined || rest === undefined ? undefined : { id, type: 'stator', detent, rest };
      }
      case 'rotor': {
        checkFields(fields, where, ['id', 'type', 'inertia', 'diameter', 'drag', 'load']);
        const inertia = readNumber(fields, where, 'inertia', INERTIA);
        const diameter = readNumber(fields, where, 'diameter', LENGTH);
        const drag = readNumber(fields, where, 'drag', between(0, 1));
        const load = readNumber(fields, where, 'load', between(0, 1000));
        if (inertia === undefined || diameter === undefined || drag === undefined || load === undefined) return undefined;
        return { id, type: 'rotor', inertia, diameter, drag, load };
      }
      default:
        if (Object.hasOwn(fields, 'type')) report('unknown-type', `${where}.type`, '知らない部品の型です。');
        else report('missing-field', `${where}.type`, '項目がありません。');
        return undefined;
    }
  };

  const parts: Part[] = [];
  /** 書かれた部品の型。型が分からないか、ID が重なって決まらないものは null にし、型による検査をしない。 */
  const written = new Map<string, Part['type'] | null>();
  /** 歯車のモジュール。歯数など、ほかの値に誤りがあっても入れる。 */
  const modules = new Map<string, number>();
  const hands = new Set<unknown>();
  /** 型ごとの、書かれた部品と場所 */
  const listed = new Map<Part['type'], (readonly [fields: Fields, where: string])[]>();
  /** 型の分からない部品があるか。足りないゼンマイなどかもしれないので、数の不足を知らせない */
  let untyped = partList === undefined;
  for (const [index, value] of (partList ?? []).entries()) {
    const where = `parts[${index}]`;
    if (!isFields(value)) {
      report('wrong-type', where, '部品は、オブジェクトにしてください。');
      untyped = true;
      continue;
    }
    if (isPartType(value.type)) listed.set(value.type, [...(listed.get(value.type) ?? []), [value, where]]);
    else untyped = true;
    if (!Object.hasOwn(value, 'id')) report('missing-field', `${where}.id`, '項目がありません。');
    const id = read(value, where, 'id', isText, '空でない文字列');
    if (id !== undefined) {
      if (written.has(id)) {
        report('duplicate', `${where}.id`, `ID "${id}" の部品が 2 つあります。`);
        written.set(id, null);
      } else {
        written.set(id, isPartType(value.type) ? value.type : null);
        if (LENGTH.accepts(value.module)) modules.set(id, value.module);
      }
    }
    if (value.type === 'hand' && isHandKind(value.kind)) {
      if (hands.has(value.kind)) report('duplicate', `${where}.kind`, '同じ種類の針は 1 本までです。');
      hands.add(value.kind);
    }
    // id の欠けは上で知らせたので、checkFields には通っているものとして渡す
    const part = parsePart(Object.hasOwn(value, 'id') ? value : { ...value, id: '' }, where, id ?? '');
    if (part !== undefined && id !== undefined) parts.push(part);
  }
  // 2 つの部品にまたがる範囲。ほかの項目に誤りがあっても調べる。同じ型の部品が 2 つあれば、どれのことか決まらないので調べない
  const valueOf = (type: Part['type'], key: string, range: Range): number | undefined => {
    const [first, second] = listed.get(type) ?? [];
    const value = second === undefined ? first?.[0][key] : undefined;
    return range.accepts(value) ? value : undefined;
  };
  const whereOf = (type: Part['type']): string => listed.get(type)?.[0]?.[1] ?? '';
  const teeth = valueOf('escapement_wheel', 'teeth', TEETH);
  const drop = valueOf('pallet_fork', 'drop', DROP);
  const liftAngle = valueOf('pallet_fork', 'liftAngle', LIFT);
  const amplitude = valueOf('balance', 'amplitude', AMPLITUDE);
  if (teeth !== undefined && drop !== undefined && drop >= 180 / teeth) {
    report('out-of-range', `${whereOf('pallet_fork')}.drop`, `ガンギ車の歯の間隔の半分（${180 / teeth} 度）より小さくしてください。`);
  }
  if (liftAngle !== undefined && amplitude !== undefined && amplitude > 360 - liftAngle / 2) {
    report('out-of-range', `${whereOf('balance')}.amplitude`, `360 − liftAngle / 2（${360 - liftAngle / 2} 度）以下にしてください。`);
  }
  // 種類は、その種類でだけ使う部品と接続から決める（AD-37）。どちらも無ければ、機械式の部品が足りないものとして扱う
  const linked = (connectionList ?? []).flatMap((value) => (isFields(value) && isSet(value.type) ? [SETS[value.type].kind] : isFields(value) && value.type === 'slip' ? ['mechanical'] : []));
  const has = (kind: Kind): boolean => linked.includes(kind) || [...listed.keys()].some((type) => PART_TYPES[type].kind === kind);
  const kind: Kind = has('quartz') ? 'quartz' : 'mechanical';
  /** 混ざっていれば、どちらの部品が足りないかは決まらないので、数の不足は知らせない */
  const mixed = kind === 'quartz' && has('mechanical');
  if (mixed) report('mixed-kinds', 'parts', '機械式の部品とクオーツの部品が、混ざっています。どちらかだけにしてください。');
  for (const [type, { kind: owner, only }] of Object.entries(PART_TYPES)) {
    const count = listed.get(type as Part['type'])?.length ?? 0;
    if (only !== null && (count > 1 || (count === 0 && owner === kind && !untyped && !mixed))) {
      report('wrong-count', 'parts', `${only}（${type}）は 1 つにしてください。`);
    }
  }
  if (kind === 'quartz' && !mixed) {
    if (beatsPerHour !== undefined && beatsPerHour !== 3600) report('out-of-range', 'beatsPerHour', 'クオーツでは、3600（1 秒に 1 回）にしてください。');
    if (!untyped && !hands.has('minute')) report('wrong-count', 'parts', 'クオーツには、"minute" の針が要ります。');
  }

  // 接続
  /** つなぐ部品の ID を読む。読めないところは undefined にして、ほかのところは調べ続ける。 */
  const parseEnds = (fields: Fields, where: string, accepts: (count: number) => boolean, expected: string) => {
    if (!Object.hasOwn(fields, 'parts')) return [];
    const value = fields.parts;
    if (!Array.isArray(value)) {
      report('wrong-type', `${where}.parts`, '部品の ID の配列にしてください。');
      return [];
    }
    if (!accepts(value.length)) report('out-of-range', `${where}.parts`, `部品は ${expected}にしてください。`);
    const ends = (value as unknown[]).map((id, index) => {
      if (!isText(id)) report('wrong-type', `${where}.parts[${index}]`, '部品の ID（空でない文字列）にしてください。');
      else if (partList !== undefined && !written.has(id)) report('unknown-part', `${where}.parts[${index}]`, `"${id}" という部品はありません。`);
      else return id;
      return undefined;
    });
    const found = ends.filter((id) => id !== undefined);
    if (new Set(found).size !== found.length) report('duplicate', `${where}.parts`, '同じ部品が 2 回書かれています。');
    return ends;
  };

  const connections: Connection[] = [];
  const meshed = new Set<string>();
  const counts: Record<PartSet, number> = { escapement: 0, winding: 0, stopwatch: 0, motor: 0 };
  /** 摩擦ではまっているハートカム */
  const slipped = new Set<string>();
  /** 角穴車として書かれた歯車と、`fixed`・`mesh` でつながれた部品の場所 */
  const ratchets = new Set<string>();
  const geared: (readonly [id: string, where: string])[] = [];
  const noteGeared = (ends: readonly (string | undefined)[], where: string): void => {
    for (const [end, id] of ends.entries()) if (id !== undefined) geared.push([id, `${where}.parts[${end}]`]);
  };
  /** 型の分からない接続があるか。足りない組かもしれないので、数の不足を知らせない */
  let unlinked = connectionList === undefined;
  for (const [index, value] of (connectionList ?? []).entries()) {
    const where = `connections[${index}]`;
    if (!isFields(value)) {
      report('wrong-type', where, '接続は、オブジェクトにしてください。');
      unlinked = true;
      continue;
    }
    if (value.type === 'fixed') {
      checkFields(value, where, ['type', 'parts'], ['name']);
      const axis = read(value, where, 'name', isText, '空でない文字列');
      // 1 つだけの軸にも、名前を付けるためなら書ける
      const found = parseEnds(value, where, (count) => count >= (axis === undefined ? 2 : 1), '2 つ以上（名前を付けるだけなら 1 つでもよい）');
      noteGeared(found, where);
      for (const [end, id] of found.entries()) {
        if (id === undefined || !LOOSE.has(written.get(id))) continue;
        report('wrong-part', `${where}.parts[${end}]`, `"${id}" は、軸に留めて一緒に回す部品ではありません。`);
      }
      const ends = found.filter((id) => id !== undefined);
      connections.push({ type: 'fixed', ...(axis === undefined ? {} : { name: axis }), parts: ends });
    } else if (value.type === 'mesh') {
      checkFields(value, where, ['type', 'parts', 'angle'], ['efficiency']);
      const angle = readAngle(value, where, 'angle');
      const efficiency = Object.hasOwn(value, 'efficiency')
        ? readNumber(value, where, 'efficiency', EFFICIENCY)
        : 1;
      const ends = parseEnds(value, where, (count) => count === 2, '2 つ');
      noteGeared(ends, where);
      for (const [end, id] of ends.entries()) {
        const type = id === undefined ? undefined : written.get(id);
        if (type === undefined || type === null || type === 'gear') continue;
        report('not-a-gear', `${where}.parts[${end}]`, `"${id}" は歯車ではありません。`);
      }
      const [a, b] = ends;
      if (ends.length !== 2 || a === undefined || b === undefined || a === b) continue;
      const key = JSON.stringify(a < b ? [a, b] : [b, a]);
      if (meshed.has(key)) report('duplicate', `${where}.parts`, '同じ噛み合いが 2 つあります。');
      meshed.add(key);
      if (written.get(a) === 'gear' && written.get(b) === 'gear') {
        const [first, second] = [modules.get(a), modules.get(b)];
        if (first !== undefined && second !== undefined && first !== second) {
          report('module-mismatch', `${where}.parts`, `モジュールが違うので噛み合いません（${first} と ${second}）。`);
        }
      }
      if (angle !== undefined && efficiency !== undefined) {
        connections.push({ type: 'mesh', parts: [a, b], angle, efficiency });
      }
    } else if (isSet(value.type)) {
      const { type } = value;
      const { turned, parts: members } = SETS[type];
      counts[type] += 1;
      checkFields(value, where, turned ? ['type', 'parts', 'angle'] : ['type', 'parts']);
      const angle = turned ? readAngle(value, where, 'angle') : 0;
      const ends = parseEnds(value, where, (count) => count === members.length, `${members.length} つ`);
      for (const [end, [expected, label]] of members.entries()) {
        const id = ends[end];
        const found = id === undefined ? undefined : written.get(id);
        if (found === undefined || found === null || found === expected) continue;
        report('wrong-part', `${where}.parts[${end}]`, `${end + 1} つ目は、${label}（${expected}）にしてください。`);
      }
      const [first, second, third, fourth, fifth, sixth] = ends;
      if (type === 'winding' && second !== undefined && written.get(second) === 'gear') ratchets.add(second);
      if (first === undefined || second === undefined || third === undefined || angle === undefined) continue;
      if (type !== 'motor') connections.push(type === 'stopwatch' ? { type, parts: [first, second, third] } : { type, parts: [first, second, third], angle });
      else if (fourth !== undefined && fifth !== undefined && sixth !== undefined) connections.push({ type, parts: [first, second, third, fourth, fifth, sixth], angle });
    } else if (value.type === 'slip') {
      checkFields(value, where, ['type', 'parts']);
      const ends = parseEnds(value, where, (count) => count === 2, '2 つ');
      noteGeared(ends, where);
      const [axis, heart] = ends;
      const type = heart === undefined ? undefined : written.get(heart);
      if (type !== undefined && type !== null && type !== 'heart_cam') report('wrong-part', `${where}.parts[1]`, '2 つ目は、ハートカム（heart_cam）にしてください。');
      if (axis !== undefined && LOOSE.has(written.get(axis))) report('wrong-part', `${where}.parts[0]`, `"${axis}" は、ハートカムをはめる軸の部品ではありません。`);
      if (heart !== undefined && type === 'heart_cam') {
        if (slipped.has(heart)) report('duplicate', `${where}.parts[1]`, `"${heart}" は、もう別の軸にはまっています。`);
        slipped.add(heart);
      }
      if (ends.length === 2 && axis !== undefined && heart !== undefined && axis !== heart) connections.push({ type: 'slip', parts: [axis, heart] });
    } else {
      unlinked = true;
      if (Object.hasOwn(value, 'type')) report('unknown-type', `${where}.type`, '知らない接続の型です。');
      else report('missing-field', `${where}.type`, '項目がありません。');
    }
  }
  for (const [id, where] of geared) {
    if (ratchets.has(id)) report('wrong-part', where, `"${id}" は角穴車なので、輪列の部品とはつなげません。`);
  }
  for (const [type, { label, kind: owner, needed }] of Object.entries(SETS)) {
    const count = counts[type as PartSet];
    if (count > 1 || (needed && owner === kind && count === 0 && !unlinked && !mixed)) report('wrong-count', 'connections', `${label}（${type}）は 1 つにしてください。`);
  }

  // ストップウォッチの部品は、`stopwatch` の接続のある機構に、決まった数だけ要る。無い機構では使えない（5.16）
  if (counts.stopwatch > 0) {
    for (const [type, label, needed] of STOPWATCH_PARTS) {
      const count = listed.get(type)?.length ?? 0;
      if (count > needed || (count < needed && !untyped)) report('wrong-count', 'parts', `ストップウォッチでは、${label}（${type}）は ${needed} つにしてください。`);
    }
    if (!untyped) {
      for (const kind of ['second', 'minute']) if (!hands.has(kind)) report('wrong-count', 'parts', `ストップウォッチには、"${kind}" の針が要ります。`);
    }
    if (hands.has('hour')) report('not-a-stopwatch', 'parts', 'ストップウォッチには、"hour" の針は付けられません。');
    if (start !== undefined && start !== '00:00:00') report('not-a-stopwatch', 'start', 'ストップウォッチの初めの時刻は "00:00:00" にしてください。');
    for (const [, where] of listed.get('heart_cam')?.filter(([{ id }]) => !unlinked && isText(id) && !slipped.has(id)) ?? []) {
      report('wrong-part', where, 'ハートカムは、摩擦（slip）で軸にはめてください。');
    }
  } else if (!unlinked) {
    for (const [type, label] of STOPWATCH_PARTS) {
      for (const [, where] of listed.get(type) ?? []) report('not-a-stopwatch', where, `${label}（${type}）は、stopwatch の接続のある機構でだけ使えます。`);
    }
  }

  if (diagnostics.length > 0 || name === undefined || beatsPerHour === undefined || start === undefined) {
    return { ok: false, diagnostics };
  }
  const [hours = 0, minutes = 0, seconds = 0] = start.split(':').map(Number);
  const startSeconds = hours * 3600 + minutes * 60 + seconds;
  return { ok: true, definition: { name, beatsPerHour, startSeconds, parts, connections } };
}
