import { accepts, alongAxis, AMPLITUDE, BEATS_PER_HOUR, DROP, type Field, LENGTH, LIFT, LINK_FIELDS, MAX_CONNECTIONS, MAX_NAME, MAX_PARTS, PART_FIELDS, TEETH } from './fields';
import type { Connection, Diagnostic, Expected, HandKind, MovementDefinition, Part, PartSet, Path, Problem, Rule } from './types';

export const FORMAT = 'watch-lens-movement';
export const VERSION = 1;

export type ParseResult =
  | { readonly ok: true; readonly definition: MovementDefinition }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
/** 名前と ID に使えない文字。制御文字、改行にあたる文字、文字の向きを変える文字、片方だけのサロゲート */
const NOT_PLAIN = /[\p{Cc}\p{Zl}\p{Zp}\p{Cs}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
/** 衝撃に使う角度（liftAngle − unlockAngle）の下限。狭すぎると、同じ仕事をするトルクがけた違いに強くなる */
const MIN_IMPULSE = 1;
/** 機構の種類（AD-37）。JSON には書かず、中身から決める */
type Kind = 'mechanical' | 'quartz';
/** 部品の型。kind は、その種類の機構でだけ使うもの。only は、その機構に 1 つだけ要るか */
const PART_TYPES: Readonly<Record<Part['type'], { readonly kind: Kind | null; readonly only: boolean }>> = {
  mainspring: { kind: 'mechanical', only: true },
  gear: { kind: null, only: false },
  escapement_wheel: { kind: 'mechanical', only: true },
  pallet_fork: { kind: 'mechanical', only: true },
  balance: { kind: 'mechanical', only: true },
  click: { kind: 'mechanical', only: true },
  hand: { kind: null, only: false },
  heart_cam: { kind: 'mechanical', only: false },
  column_wheel: { kind: 'mechanical', only: false },
  hammer: { kind: 'mechanical', only: false },
  stop_lever: { kind: 'mechanical', only: false },
  battery: { kind: 'quartz', only: true },
  crystal: { kind: 'quartz', only: true },
  circuit: { kind: 'quartz', only: true },
  coil: { kind: 'quartz', only: true },
  stator: { kind: 'quartz', only: true },
  rotor: { kind: 'quartz', only: true },
};
const isPartType = (value: unknown): value is Part['type'] => typeof value === 'string' && Object.hasOwn(PART_TYPES, value);
/** 部品を決まった順でつなぐ接続。どれも、機構に 1 つまで。needed は、その種類の機構に必ず要るもの。 */
export const SETS = {
  escapement: { kind: 'mechanical', needed: true, turned: true, parts: ['escapement_wheel', 'pallet_fork', 'balance'] },
  winding: { kind: 'mechanical', needed: true, turned: true, parts: ['mainspring', 'gear', 'click'] },
  // ストップウォッチの部品は、それぞれが場所を持つので、向きは要らない
  stopwatch: { kind: 'mechanical', needed: false, turned: false, parts: ['column_wheel', 'hammer', 'stop_lever'] },
  motor: { kind: 'quartz', needed: true, turned: true, parts: ['battery', 'crystal', 'circuit', 'coil', 'stator', 'rotor'] },
} as const satisfies Readonly<Record<PartSet, { readonly kind: Kind; readonly needed: boolean; readonly turned: boolean; readonly parts: readonly Part['type'][] }>>;
const isSet = (value: unknown): value is PartSet => typeof value === 'string' && Object.hasOwn(SETS, value);
/** 軸に留めて一緒に回せない部品 */
const LOOSE: ReadonlySet<unknown> = new Set<Part['type']>(['pallet_fork', 'balance', 'click', 'column_wheel', 'hammer', 'stop_lever', 'battery', 'crystal', 'circuit', 'coil', 'stator']);
/** ストップウォッチにだけある部品と、要る数（5.16） */
const STOPWATCH_PARTS = [
  ['heart_cam', 2],
  ['column_wheel', 1],
  ['hammer', 1],
  ['stop_lever', 1],
] as const satisfies readonly (readonly [Part['type'], number])[];
const isHandKind = (value: unknown): value is HandKind => accepts({ kind: 'hand' }, value);
const TIME = /^([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/;

/** `JSON.parse` した値を検査し、機構の定義にする。見つかる誤りは、まとめて返す（MOV-02・MOV-03）。 */
export function parseMovement(input: unknown): ParseResult {
  const diagnostics: Diagnostic[] = [];
  const report = (problem: Problem, ...where: readonly [Path, ...Path[]]): void => {
    diagnostics.push({ severity: 'error', ...problem, where });
  };
  const outOfRange = (expected: Expected, where: Path): void => report({ code: 'out-of-range', expected }, where);

  /** 項目の過不足を調べる。 */
  const checkFields = (fields: Fields, where: Path, required: readonly string[], optional: readonly string[] = []) => {
    for (const key of required) {
      if (!Object.hasOwn(fields, key)) report({ code: 'missing-field' }, [...where, key]);
    }
    for (const key of Object.keys(fields)) {
      if (!required.includes(key) && !optional.includes(key)) report({ code: 'unknown-field' }, [...where, key]);
    }
  };

  /** 項目が範囲に入っていれば、その値を返す。項目が無いことは checkFields が知らせる。 */
  const read = (fields: Fields, where: Path, key: string, rule: Rule): unknown => {
    if (!Object.hasOwn(fields, key)) return undefined;
    const value = fields[key];
    if (accepts(rule, value)) return value;
    if (rule.kind === 'spot' && Array.isArray(value) && value.length === 2) {
      // 形は合っているので、範囲の外の数だけを知らせる
      const along = alongAxis(rule);
      for (const [at, each] of value.entries()) if (!accepts(along, each)) outOfRange(along, [...where, key, at]);
    } else outOfRange(rule, [...where, key]);
    return undefined;
  };
  const readNumber = (fields: Fields, where: Path, key: string, { rule }: Pick<Field, 'rule'>): number | undefined => read(fields, where, key, rule) as number | undefined;
  /** 名前か ID。長すぎるものと、使えない文字のあるものは、知らせてから、そのまま返す。同じ ID を書いた接続まで、誤りにしないため */
  const readName = (fields: Fields, where: Path, key: string): string | undefined => {
    if (!Object.hasOwn(fields, key)) return undefined;
    const value = fields[key];
    if (!isText(value)) {
      outOfRange({ kind: 'text' }, [...where, key]);
      return undefined;
    }
    if ([...value].length > MAX_NAME) outOfRange({ kind: 'short', most: MAX_NAME }, [...where, key]);
    else if (NOT_PLAIN.test(value)) outOfRange({ kind: 'plain' }, [...where, key]);
    return value;
  };

  if (!isFields(input)) {
    report({ code: 'wrong-type', expected: 'movement' }, []);
    return { ok: false, diagnostics };
  }
  // 形式か版が違えば、ほかの項目の意味も分からないので、ここでやめる
  if (input.format !== FORMAT) {
    report({ code: 'wrong-format' }, ['format']);
    return { ok: false, diagnostics };
  }
  if (input.version !== VERSION) {
    report({ code: 'wrong-version' }, ['version']);
    return { ok: false, diagnostics };
  }

  checkFields(input, [], ['format', 'version', 'name', 'beatsPerHour', 'start', 'parts', 'connections']);
  const name = readName(input, [], 'name');
  const beatsPerHour = readNumber(input, [], 'beatsPerHour', { rule: BEATS_PER_HOUR });
  const start = typeof input.start === 'string' && TIME.test(input.start) ? input.start : undefined;
  if (start === undefined && Object.hasOwn(input, 'start')) outOfRange({ kind: 'time' }, ['start']);

  const list = (key: 'parts' | 'connections', max: number): readonly unknown[] | undefined => {
    const value = input[key];
    if (Array.isArray(value)) {
      if (value.length <= max) return value;
      outOfRange({ kind: 'most', most: max }, [key]);
    } else if (Object.hasOwn(input, key)) {
      report({ code: 'wrong-type', expected: 'list' }, [key]);
    }
    return undefined;
  };
  const partList = list('parts', MAX_PARTS);
  const connectionList = list('connections', MAX_CONNECTIONS);

  // 部品
  const parsePart = (fields: Fields, where: Path, id: string): Part | undefined => {
    const { type } = fields;
    if (!isPartType(type)) {
      if (Object.hasOwn(fields, 'type')) report({ code: 'unknown-type', of: 'part' }, [...where, 'type']);
      else report({ code: 'missing-field' }, [...where, 'type']);
      return undefined;
    }
    const table: Readonly<Record<string, Field>> = PART_FIELDS[type];
    const keys = Object.keys(table);
    checkFields(fields, where, ['id', 'type', ...keys]);
    const values = Object.fromEntries(Object.entries(table).map(([key, { rule }]) => [key, read(fields, where, key, rule)]));
    // 1 つの部品の中で、2 つの項目にまたがる範囲
    const { liftAngle, unlockAngle, low, high } = values as Readonly<Record<string, number | undefined>>;
    if (type === 'pallet_fork' && liftAngle !== undefined && unlockAngle !== undefined && unlockAngle > liftAngle - MIN_IMPULSE) {
      outOfRange({ kind: 'less', field: 'liftAngle', value: liftAngle, by: MIN_IMPULSE }, [...where, 'unlockAngle']);
    }
    if (type === 'heart_cam' && low !== undefined && high !== undefined && low >= high) outOfRange({ kind: 'less', field: 'high', value: high, by: null }, [...where, 'low']);
    if (keys.some((key) => values[key] === undefined)) return undefined;
    // 位置の配列は、渡された JSON と分けておく
    if (Array.isArray(values.position)) values.position = [...(values.position as readonly unknown[])];
    return { id, type, ...values } as Part;
  };

  const parts: Part[] = [];
  /** 書かれた部品の型。型が分からないか、ID が重なって決まらないものは null にし、型による検査をしない。 */
  const written = new Map<string, Part['type'] | null>();
  /** 歯車のモジュール。歯数など、ほかの値に誤りがあっても入れる。 */
  const modules = new Map<string, number>();
  const hands = new Set<unknown>();
  /** 型ごとの、書かれた部品と場所 */
  const listed = new Map<Part['type'], (readonly [fields: Fields, where: Path])[]>();
  /** 型の分からない部品があるか。足りないゼンマイなどかもしれないので、数の不足を知らせない */
  let untyped = partList === undefined;
  for (const [index, value] of (partList ?? []).entries()) {
    const where = ['parts', index];
    if (!isFields(value)) {
      report({ code: 'wrong-type', expected: 'part' }, where);
      untyped = true;
      continue;
    }
    if (isPartType(value.type)) listed.set(value.type, [...(listed.get(value.type) ?? []), [value, where]]);
    else untyped = true;
    if (!Object.hasOwn(value, 'id')) report({ code: 'missing-field' }, [...where, 'id']);
    const id = readName(value, where, 'id');
    if (id !== undefined) {
      if (written.has(id)) {
        report({ code: 'duplicate', of: 'id', id }, [...where, 'id']);
        written.set(id, null);
      } else {
        written.set(id, isPartType(value.type) ? value.type : null);
        if (accepts(LENGTH, value.module)) modules.set(id, value.module as number);
      }
    }
    if (value.type === 'hand' && isHandKind(value.kind)) {
      if (hands.has(value.kind)) report({ code: 'duplicate', of: 'hand' }, [...where, 'kind']);
      hands.add(value.kind);
    }
    // id の欠けは上で知らせたので、checkFields には通っているものとして渡す
    const part = parsePart(Object.hasOwn(value, 'id') ? value : { ...value, id: '' }, where, id ?? '');
    if (part !== undefined && id !== undefined) parts.push(part);
  }
  // 2 つの部品にまたがる範囲。ほかの項目に誤りがあっても調べる。同じ型の部品が 2 つあれば、どれのことか決まらないので調べない
  const valueOf = (type: Part['type'], key: string, rule: Rule): number | undefined => {
    const [first, second] = listed.get(type) ?? [];
    const value = second === undefined ? first?.[0][key] : undefined;
    return accepts(rule, value) ? (value as number) : undefined;
  };
  const whereOf = (type: Part['type']): Path => listed.get(type)?.[0]?.[1] ?? [];
  const teeth = valueOf('escapement_wheel', 'teeth', TEETH);
  const drop = valueOf('pallet_fork', 'drop', DROP);
  const liftAngle = valueOf('pallet_fork', 'liftAngle', LIFT);
  const amplitude = valueOf('balance', 'amplitude', AMPLITUDE);
  if (teeth !== undefined && drop !== undefined && drop >= 180 / teeth) {
    outOfRange({ kind: 'half-pitch', limit: 180 / teeth }, [...whereOf('pallet_fork'), 'drop']);
  }
  if (liftAngle !== undefined && amplitude !== undefined && amplitude > 360 - liftAngle / 2) {
    outOfRange({ kind: 'free-swing', limit: 360 - liftAngle / 2 }, [...whereOf('balance'), 'amplitude']);
  }
  // 種類は、その種類でだけ使う部品と接続から決める（AD-37）。どちらも無ければ、機械式の部品が足りないものとして扱う
  const linked = (connectionList ?? []).flatMap((value) => (isFields(value) && isSet(value.type) ? [SETS[value.type].kind] : isFields(value) && value.type === 'slip' ? ['mechanical'] : []));
  const has = (kind: Kind): boolean => linked.includes(kind) || [...listed.keys()].some((type) => PART_TYPES[type].kind === kind);
  const kind: Kind = has('quartz') ? 'quartz' : 'mechanical';
  /** 混ざっていれば、どちらの部品が足りないかは決まらないので、数の不足は知らせない */
  const mixed = kind === 'quartz' && has('mechanical');
  if (mixed) report({ code: 'mixed-kinds' }, ['parts']);
  for (const [type, { kind: owner, only }] of Object.entries(PART_TYPES)) {
    const count = listed.get(type as Part['type'])?.length ?? 0;
    if (only && (count > 1 || (count === 0 && owner === kind && !untyped && !mixed))) {
      report({ code: 'wrong-count', of: 'part', type: type as Part['type'], count: 1, stopwatch: false }, ['parts']);
    }
  }
  if (kind === 'quartz' && !mixed) {
    if (beatsPerHour !== undefined && beatsPerHour !== 3600) outOfRange({ kind: 'quartz-beats' }, ['beatsPerHour']);
    if (!untyped && !hands.has('minute')) report({ code: 'wrong-count', of: 'hand', hand: 'minute', stopwatch: false }, ['parts']);
  }

  // 接続
  /** つなぐ部品の ID を読む。読めないところは undefined にして、ほかのところは調べ続ける。 */
  const parseEnds = (fields: Fields, where: Path, count: number | 'named', accepted = (found: number): boolean => found === count) => {
    if (!Object.hasOwn(fields, 'parts')) return [];
    const value = fields.parts;
    const at = [...where, 'parts'];
    if (!Array.isArray(value)) {
      report({ code: 'wrong-type', expected: 'ids' }, at);
      return [];
    }
    // 同じ部品は 2 回書けないので、部品の上限を超えることは無い。長い配列の中身を、1 つずつ知らせない
    if (value.length > MAX_PARTS) {
      outOfRange({ kind: 'most', most: MAX_PARTS }, at);
      return [];
    }
    if (!accepted(value.length)) outOfRange({ kind: 'ends', count }, at);
    const ends = (value as unknown[]).map((id, index) => {
      if (!isText(id)) report({ code: 'wrong-type', expected: 'id' }, [...at, index]);
      else if (partList !== undefined && !written.has(id)) report({ code: 'unknown-part', id }, [...at, index]);
      else return id;
      return undefined;
    });
    const found = ends.filter((id) => id !== undefined);
    if (new Set(found).size !== found.length) report({ code: 'duplicate', of: 'part' }, at);
    return ends;
  };

  const connections: Connection[] = [];
  const meshed = new Set<string>();
  const counts: Record<PartSet, number> = { escapement: 0, winding: 0, stopwatch: 0, motor: 0 };
  /** 摩擦ではまっているハートカム */
  const slipped = new Set<string>();
  /** 角穴車として書かれた歯車と、`fixed`・`mesh` でつながれた部品の場所 */
  const ratchets = new Set<string>();
  const geared: (readonly [id: string, where: Path])[] = [];
  const noteGeared = (ends: readonly (string | undefined)[], where: Path): void => {
    for (const [end, id] of ends.entries()) if (id !== undefined) geared.push([id, [...where, 'parts', end]]);
  };
  /** 型の分からない接続があるか。足りない組かもしれないので、数の不足を知らせない */
  let unlinked = connectionList === undefined;
  for (const [index, value] of (connectionList ?? []).entries()) {
    const where = ['connections', index];
    if (!isFields(value)) {
      report({ code: 'wrong-type', expected: 'connection' }, where);
      unlinked = true;
      continue;
    }
    if (value.type === 'fixed') {
      checkFields(value, where, ['type', 'parts'], ['name']);
      const axis = readName(value, where, 'name');
      // 1 つだけの軸にも、名前を付けるためなら書ける
      const found = parseEnds(value, where, 'named', (count) => count >= (axis === undefined ? 2 : 1));
      noteGeared(found, where);
      for (const [end, id] of found.entries()) {
        if (id === undefined || !LOOSE.has(written.get(id))) continue;
        report({ code: 'wrong-part', why: 'loose', id }, [...where, 'parts', end]);
      }
      const ends = found.filter((id) => id !== undefined);
      connections.push({ type: 'fixed', ...(axis === undefined ? {} : { name: axis }), parts: ends });
    } else if (value.type === 'mesh') {
      checkFields(value, where, ['type', 'parts', 'angle'], ['efficiency']);
      const angle = readNumber(value, where, 'angle', LINK_FIELDS.angle);
      const efficiency = Object.hasOwn(value, 'efficiency') ? readNumber(value, where, 'efficiency', LINK_FIELDS.efficiency) : 1;
      const ends = parseEnds(value, where, 2);
      noteGeared(ends, where);
      for (const [end, id] of ends.entries()) {
        const type = id === undefined ? undefined : written.get(id);
        if (id === undefined || type === undefined || type === null || type === 'gear') continue;
        report({ code: 'not-a-gear', id }, [...where, 'parts', end]);
      }
      const [a, b] = ends;
      if (ends.length !== 2 || a === undefined || b === undefined || a === b) continue;
      const key = JSON.stringify(a < b ? [a, b] : [b, a]);
      if (meshed.has(key)) report({ code: 'duplicate', of: 'mesh' }, [...where, 'parts']);
      meshed.add(key);
      if (written.get(a) === 'gear' && written.get(b) === 'gear') {
        const [first, second] = [modules.get(a), modules.get(b)];
        if (first !== undefined && second !== undefined && first !== second) {
          report({ code: 'module-mismatch', modules: [first, second] }, [...where, 'parts']);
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
      const angle = turned ? readNumber(value, where, 'angle', LINK_FIELDS.angle) : 0;
      const ends = parseEnds(value, where, members.length);
      for (const [end, expected] of members.entries()) {
        const id = ends[end];
        const found = id === undefined ? undefined : written.get(id);
        if (found === undefined || found === null || found === expected) continue;
        report({ code: 'wrong-part', why: 'order', nth: end + 1, expected }, [...where, 'parts', end]);
      }
      const [first, second, third, fourth, fifth, sixth] = ends;
      if (type === 'winding' && second !== undefined && written.get(second) === 'gear') ratchets.add(second);
      if (first === undefined || second === undefined || third === undefined || angle === undefined) continue;
      if (type !== 'motor') connections.push(type === 'stopwatch' ? { type, parts: [first, second, third] } : { type, parts: [first, second, third], angle });
      else if (fourth !== undefined && fifth !== undefined && sixth !== undefined) connections.push({ type, parts: [first, second, third, fourth, fifth, sixth], angle });
    } else if (value.type === 'slip') {
      checkFields(value, where, ['type', 'parts']);
      const ends = parseEnds(value, where, 2);
      noteGeared(ends, where);
      const [axis, heart] = ends;
      const type = heart === undefined ? undefined : written.get(heart);
      if (type !== undefined && type !== null && type !== 'heart_cam') report({ code: 'wrong-part', why: 'slip' }, [...where, 'parts', 1]);
      if (axis !== undefined && LOOSE.has(written.get(axis))) report({ code: 'wrong-part', why: 'axis', id: axis }, [...where, 'parts', 0]);
      if (heart !== undefined && type === 'heart_cam') {
        if (slipped.has(heart)) report({ code: 'duplicate', of: 'slip', id: heart }, [...where, 'parts', 1]);
        slipped.add(heart);
      }
      if (ends.length === 2 && axis !== undefined && heart !== undefined && axis !== heart) connections.push({ type: 'slip', parts: [axis, heart] });
    } else {
      unlinked = true;
      if (Object.hasOwn(value, 'type')) report({ code: 'unknown-type', of: 'connection' }, [...where, 'type']);
      else report({ code: 'missing-field' }, [...where, 'type']);
    }
  }
  for (const [id, where] of geared) {
    if (ratchets.has(id)) report({ code: 'wrong-part', why: 'ratchet', id }, where);
  }
  for (const [type, { kind: owner, needed }] of Object.entries(SETS)) {
    const count = counts[type as PartSet];
    if (count > 1 || (needed && owner === kind && count === 0 && !unlinked && !mixed)) report({ code: 'wrong-count', of: 'connection', type: type as PartSet }, ['connections']);
  }

  // ストップウォッチの部品は、`stopwatch` の接続のある機構に、決まった数だけ要る。無い機構では使えない（5.16）
  if (counts.stopwatch > 0) {
    for (const [type, needed] of STOPWATCH_PARTS) {
      const count = listed.get(type)?.length ?? 0;
      if (count > needed || (count < needed && !untyped)) report({ code: 'wrong-count', of: 'part', type, count: needed, stopwatch: true }, ['parts']);
    }
    if (!untyped) {
      for (const hand of ['second', 'minute'] as const) if (!hands.has(hand)) report({ code: 'wrong-count', of: 'hand', hand, stopwatch: true }, ['parts']);
    }
    if (hands.has('hour')) report({ code: 'not-a-stopwatch', why: 'hour' }, ['parts']);
    if (start !== undefined && start !== '00:00:00') report({ code: 'not-a-stopwatch', why: 'start' }, ['start']);
    for (const [, where] of listed.get('heart_cam')?.filter(([{ id }]) => !unlinked && isText(id) && !slipped.has(id)) ?? []) {
      report({ code: 'wrong-part', why: 'apart' }, where);
    }
  } else if (!unlinked) {
    for (const [type] of STOPWATCH_PARTS) {
      for (const [, where] of listed.get(type) ?? []) report({ code: 'not-a-stopwatch', why: 'part', type }, where);
    }
  }

  if (diagnostics.length > 0 || name === undefined || beatsPerHour === undefined || start === undefined) {
    return { ok: false, diagnostics };
  }
  const [hours = 0, minutes = 0, seconds = 0] = start.split(':').map(Number);
  const startSeconds = hours * 3600 + minutes * 60 + seconds;
  return { ok: true, definition: { name, beatsPerHour, startSeconds, parts, connections } };
}
