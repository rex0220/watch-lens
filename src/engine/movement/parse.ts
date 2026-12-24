import type { Connection, Diagnostic, DiagnosticCode, Gear, HandKind, MovementDefinition, Part } from './types';

export const FORMAT = 'watch-lens-movement';
export const VERSION = 1;

export type ParseResult =
  | { readonly ok: true; readonly definition: MovementDefinition }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const isPositive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;
const isAngle = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value < 360;
const isEfficiency = (value: unknown): value is number => isPositive(value) && value <= 1;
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
  const beatsPerHour = read(input, '', 'beatsPerHour', isCount, '1 以上の整数');
  const start = read(input, '', 'start', (v): v is string => typeof v === 'string' && TIME.test(v), '"時:分:秒" の時刻');

  const list = (key: 'parts' | 'connections'): readonly unknown[] => {
    const value = input[key];
    if (Array.isArray(value)) return value;
    if (value !== undefined) report('wrong-type', key, '配列にしてください。');
    return [];
  };

  // 部品
  const COUNT = '1 以上の整数';
  const POSITIVE = '0 より大きい数';
  const parsePart = (fields: Fields, where: string, id: string): Part | undefined => {
    switch (fields.type) {
      case 'mainspring': {
        checkFields(fields, where, ['id', 'type', 'turns', 'torqueFull', 'torqueEmpty']);
        const turns = read(fields, where, 'turns', isCount, COUNT);
        const torqueFull = read(fields, where, 'torqueFull', isPositive, POSITIVE);
        const torqueEmpty = read(fields, where, 'torqueEmpty', isPositive, POSITIVE);
        if (turns === undefined || torqueFull === undefined || torqueEmpty === undefined) return undefined;
        return { id, type: 'mainspring', turns, torqueFull, torqueEmpty };
      }
      case 'gear': {
        checkFields(fields, where, ['id', 'type', 'teeth', 'module']);
        const teeth = read(fields, where, 'teeth', isCount, COUNT);
        const module = read(fields, where, 'module', isPositive, POSITIVE);
        return teeth === undefined || module === undefined ? undefined : { id, type: 'gear', teeth, module };
      }
      case 'escapement_wheel': {
        checkFields(fields, where, ['id', 'type', 'teeth', 'diameter']);
        const teeth = read(fields, where, 'teeth', isCount, COUNT);
        const diameter = read(fields, where, 'diameter', isPositive, POSITIVE);
        return teeth === undefined || diameter === undefined
          ? undefined
          : { id, type: 'escapement_wheel', teeth, diameter };
      }
      case 'hand': {
        checkFields(fields, where, ['id', 'type', 'kind']);
        const kind = read(fields, where, 'kind', isHandKind, '"hour"・"minute"・"second" のどれか');
        return kind === undefined ? undefined : { id, type: 'hand', kind };
      }
      default:
        if (Object.hasOwn(fields, 'type')) report('unknown-type', `${where}.type`, '知らない部品の型です。');
        else report('missing-field', `${where}.type`, '項目がありません。');
        return undefined;
    }
  };

  const parts: Part[] = [];
  /** 書かれた部品の型。値に誤りのある部品も入れて、そこを指す接続まで誤りにしない。 */
  const written = new Map<string, unknown>();
  const hands = new Set<unknown>();
  const counts = { mainspring: 0, escapement_wheel: 0 };
  for (const [index, value] of list('parts').entries()) {
    const where = `parts[${index}]`;
    if (!isFields(value)) {
      report('wrong-type', where, '部品は、オブジェクトにしてください。');
      continue;
    }
    if (!Object.hasOwn(value, 'id')) report('missing-field', `${where}.id`, '項目がありません。');
    const id = read(value, where, 'id', isText, '空でない文字列');
    if (id !== undefined) {
      if (written.has(id)) report('duplicate', `${where}.id`, `ID "${id}" の部品が 2 つあります。`);
      written.set(id, value.type);
    }
    if (value.type === 'mainspring' || value.type === 'escapement_wheel') counts[value.type] += 1;
    if (value.type === 'hand' && isHandKind(value.kind)) {
      if (hands.has(value.kind)) report('duplicate', `${where}.kind`, '同じ種類の針は 1 本までです。');
      hands.add(value.kind);
    }
    // id の欠けは上で知らせたので、checkFields には通っているものとして渡す
    const part = parsePart(Object.hasOwn(value, 'id') ? value : { ...value, id: '' }, where, id ?? '');
    if (part !== undefined && id !== undefined) parts.push(part);
  }
  if (Array.isArray(input.parts)) {
    if (counts.mainspring !== 1) report('wrong-count', 'parts', 'ゼンマイ（mainspring）は 1 つにしてください。');
    if (counts.escapement_wheel !== 1) {
      report('wrong-count', 'parts', 'ガンギ車（escapement_wheel）は 1 つにしてください。');
    }
  }

  // 接続
  const gears = new Map<string, Gear>();
  for (const part of parts) if (part.type === 'gear') gears.set(part.id, part);

  /** つなぐ部品の ID を読む。1 つでも誤りがあれば undefined。 */
  const parseEnds = (fields: Fields, where: string, accepts: (count: number) => boolean, expected: string) => {
    if (!Object.hasOwn(fields, 'parts')) return undefined;
    const value = fields.parts;
    if (!Array.isArray(value) || !value.every(isText)) {
      report('wrong-type', `${where}.parts`, '部品の ID の配列にしてください。');
      return undefined;
    }
    let sound = true;
    if (!accepts(value.length)) {
      report('out-of-range', `${where}.parts`, `部品は ${expected}にしてください。`);
      sound = false;
    }
    if (new Set(value).size !== value.length) {
      report('duplicate', `${where}.parts`, '同じ部品が 2 回書かれています。');
      sound = false;
    }
    for (const [index, id] of value.entries()) {
      if (written.has(id)) continue;
      report('unknown-part', `${where}.parts[${index}]`, `"${id}" という部品はありません。`);
      sound = false;
    }
    return sound ? (value as string[]) : undefined;
  };

  const connections: Connection[] = [];
  const meshed = new Set<string>();
  for (const [index, value] of list('connections').entries()) {
    const where = `connections[${index}]`;
    if (!isFields(value)) {
      report('wrong-type', where, '接続は、オブジェクトにしてください。');
      continue;
    }
    if (value.type === 'fixed') {
      checkFields(value, where, ['type', 'parts'], ['name']);
      const axis = read(value, where, 'name', isText, '空でない文字列');
      const ends = parseEnds(value, where, (count) => count >= 2, '2 つ以上');
      if (ends !== undefined) {
        connections.push({ type: 'fixed', ...(axis === undefined ? {} : { name: axis }), parts: [...ends] });
      }
    } else if (value.type === 'mesh') {
      checkFields(value, where, ['type', 'parts', 'angle'], ['efficiency']);
      const angle = read(value, where, 'angle', isAngle, '0 以上 360 未満の数');
      const efficiency = Object.hasOwn(value, 'efficiency')
        ? read(value, where, 'efficiency', isEfficiency, '0 より大きく 1 以下の数')
        : 1;
      const [a, b] = parseEnds(value, where, (count) => count === 2, '2 つ') ?? [];
      if (a === undefined || b === undefined) continue;
      for (const id of [a, b]) {
        if (written.get(id) !== 'gear') report('not-a-gear', `${where}.parts`, `"${id}" は歯車ではありません。`);
      }
      const key = JSON.stringify(a < b ? [a, b] : [b, a]);
      if (meshed.has(key)) report('duplicate', `${where}.parts`, '同じ噛み合いが 2 つあります。');
      meshed.add(key);
      const [first, second] = [gears.get(a), gears.get(b)];
      if (first !== undefined && second !== undefined && first.module !== second.module) {
        report('module-mismatch', `${where}.parts`, `モジュールが違うので噛み合いません（${first.module} と ${second.module}）。`);
      }
      if (angle !== undefined && efficiency !== undefined) {
        connections.push({ type: 'mesh', parts: [a, b], angle, efficiency });
      }
    } else if (Object.hasOwn(value, 'type')) {
      report('unknown-type', `${where}.type`, '知らない接続の型です。');
    } else {
      report('missing-field', `${where}.type`, '項目がありません。');
    }
  }

  if (diagnostics.length > 0 || name === undefined || beatsPerHour === undefined || start === undefined) {
    return { ok: false, diagnostics };
  }
  const [hours = 0, minutes = 0, seconds = 0] = start.split(':').map(Number);
  const startSeconds = hours * 3600 + minutes * 60 + seconds;
  return { ok: true, definition: { name, beatsPerHour, startSeconds, parts, connections } };
}
