import type { Path } from '../../engine';

// 機構 JSON の文字の読み書き（docs/architecture.md 5.22）。値は、いつも JSON.parse で読む。
// ここで求めるのは、項目ごとの位置と、読めないときの場所だけ。位置に誤りがあっても、違う機構が動くことは無い。

/** 打つ・貼る・ファイル・URL・保存で同じ、大きさの上限（UTF-8 のバイト数） */
export const MAX_BYTES = 64 * 1024;
/** これより深く入れ子になったものは読まない。モデルは 4 段 */
export const MAX_DEPTH = 32;

/** 文字の中の、値の範囲。from 以上 to 未満 */
interface Range {
  readonly from: number;
  readonly to: number;
}
export type JsonNode = Range & ({ readonly kind: 'object'; readonly members: ReadonlyMap<string, JsonNode> } | { readonly kind: 'array'; readonly items: readonly JsonNode[] } | { readonly kind: 'value' });

/** 読めないわけ。at は、文字の先頭からの位置 */
export type JsonTrouble =
  | { readonly why: 'large'; readonly bytes: number }
  | { readonly why: 'empty' }
  /** end: 終わりが足りない、syntax: 書き方が違う、deep: 入れ子が深すぎる */
  | { readonly why: 'end' | 'syntax' | 'deep'; readonly at: number }
  /** 同じ名前の項目が 2 つある。`JSON.parse` は後ろを使うので、見た目と違う値で動くことがある */
  | { readonly why: 'duplicate'; readonly at: number; readonly name: string };
export type ReadJson = { readonly ok: true; readonly value: unknown; readonly root: JsonNode } | { readonly ok: false; readonly trouble: JsonTrouble };

export const bytesOf = (text: string): number => new TextEncoder().encode(text).length;

/** BOM と、AI の答えによくある ``` の囲みを外した、JSON の範囲 */
function bodyOf(text: string): Range {
  const from = text.startsWith('\uFEFF') ? 1 : 0;
  const fenced = /^\s*```[^\r\n`]*(?:\r\n|\r|\n)/.exec(text.slice(from));
  if (fenced === null) return { from, to: text.length };
  const start = from + fenced[0].length;
  const closing = /```\s*$/.exec(text.slice(start));
  return { from: start, to: closing === null ? text.length : start + closing.index };
}

/** 位置を求める読み取り。読めなければ、JsonTrouble を投げる */
function scan(text: string, { from, to }: Range): JsonNode {
  let at = from;
  const fail = (why: 'syntax' | 'deep', where = at): never => {
    throw { why: where >= to && why === 'syntax' ? 'end' : why, at: Math.min(where, to) } satisfies JsonTrouble;
  };
  const skip = (): void => {
    while (at < to && ' \t\n\r'.includes(text[at] ?? '')) at += 1;
  };
  /** いまの位置から、pattern（sticky）に合うところまで進む */
  const take = (pattern: RegExp): string | null => {
    pattern.lastIndex = at;
    const [found] = pattern.exec(text) ?? [];
    if (found === undefined || at + found.length > to) return null;
    at += found.length;
    return found;
  };
  const string = (): string => {
    const start = at;
    at += 1;
    for (;;) {
      // 空白より前の文字（改行など）は、文字列の中に、そのまま書けない
      take(/[ !#-[\]-\uffff]*/y);
      if (at >= to) fail('syntax', to);
      if (text[at] === '"') {
        at += 1;
        return JSON.parse(text.slice(start, at)) as string;
      }
      if (take(/\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})/y) === null) fail('syntax');
    }
  };
  const value = (depth: number): JsonNode => {
    if (depth > MAX_DEPTH) fail('deep');
    const start = at;
    const range = (): Range => ({ from: start, to: at });
    switch (text[at]) {
      case '{': {
        const members = new Map<string, JsonNode>();
        at += 1;
        skip();
        if (text[at] === '}' && at < to) at += 1;
        else
          for (;;) {
            if (text[at] !== '"' || at >= to) fail('syntax');
            const begin = at;
            const name = string();
            if (members.has(name)) throw { why: 'duplicate', at: begin, name } satisfies JsonTrouble;
            skip();
            if (text[at] !== ':' || at >= to) fail('syntax');
            at += 1;
            skip();
            members.set(name, value(depth + 1));
            skip();
            if (at >= to || !',}'.includes(text[at] ?? '')) fail('syntax');
            at += 1;
            if (text[at - 1] === '}') break;
            skip();
          }
        return { kind: 'object', members, ...range() };
      }
      case '[': {
        const items: JsonNode[] = [];
        at += 1;
        skip();
        if (text[at] === ']' && at < to) at += 1;
        else
          for (;;) {
            items.push(value(depth + 1));
            skip();
            if (at >= to || !',]'.includes(text[at] ?? '')) fail('syntax');
            at += 1;
            if (text[at - 1] === ']') break;
            skip();
          }
        return { kind: 'array', items, ...range() };
      }
      case '"':
        string();
        return { kind: 'value', ...range() };
      default:
        if (at >= to || take(/-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y) === null) fail('syntax');
        return { kind: 'value', ...range() };
    }
  };
  skip();
  const root = value(1);
  skip();
  if (at < to) fail('syntax');
  return root;
}

/** 文字を読む。値は JSON.parse のもので、位置は、元の文字で数える。例外は出さない。 */
export function readJson(text: string): ReadJson {
  // UTF-8 では、1 文字が 3 バイトまで。数えなくても分かるときは、数えない
  const bytes = text.length * 3 <= MAX_BYTES ? 0 : bytesOf(text);
  if (bytes > MAX_BYTES) return { ok: false, trouble: { why: 'large', bytes } };
  const body = bodyOf(text);
  if (text.slice(body.from, body.to).trim() === '') return { ok: false, trouble: { why: 'empty' } };
  let root: JsonNode;
  try {
    root = scan(text, body);
  } catch (trouble) {
    if (trouble instanceof Error) throw trouble;
    return { ok: false, trouble: trouble as JsonTrouble };
  }
  try {
    return { ok: true, value: JSON.parse(text.slice(body.from, body.to)) as unknown, root };
  } catch {
    return { ok: false, trouble: { why: 'syntax', at: body.from } }; // 2 つの合否が食い違わないことは、テストが確かめる
  }
}

/** 位置の、行と桁（1 から）。CRLF も 1 つの改行と数える。桁は、文字の数 */
export function lineAt(text: string, at: number): { readonly line: number; readonly column: number } {
  const lines = text.slice(0, at).split(/\r\n|\r|\n/);
  return { line: lines.length, column: [...(lines.at(-1) ?? '')].length + 1 };
}

const inside = (node: JsonNode, step: string | number): JsonNode | undefined => (node.kind === 'object' ? (typeof step === 'string' ? node.members.get(step) : undefined) : node.kind === 'array' && typeof step === 'number' ? node.items[step] : undefined);
/** 道の先の値の位置。無ければ null */
export const nodeAt = (root: JsonNode, path: Path): JsonNode | null => path.reduce<JsonNode | null>((node, step) => (node === null ? null : (inside(node, step) ?? null)), root);
/** 道をたどれるところまでたどった、いちばん奥の値。欠けている項目なら、それを書く部品になる */
export function nearestNode(root: JsonNode, path: Path): JsonNode {
  let node = root;
  for (const step of path) {
    const next = inside(node, step);
    if (next === undefined) break;
    node = next;
  }
  return node;
}

/** JSON の中の値。無ければ undefined */
export function valueAt(json: unknown, path: Path): unknown {
  let value = json;
  for (const step of path) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, step)) return undefined;
    value = (value as Readonly<Record<string | number, unknown>>)[step];
  }
  return value;
}

/** 変える 1 つの値。written は、JSON に書く文字 */
export interface JsonEdit {
  readonly path: Path;
  readonly written: string;
}
/** その値のところだけを書き換える。ほかの文字（順番・空白・数の書き方）は変えない。項目が無ければ、その部品の終わりに足す。書けないものが 1 つでもあれば、null */
export function rewritten(text: string, root: JsonNode, edits: readonly JsonEdit[]): string | null {
  const places: { readonly from: number; readonly to: number; readonly written: string }[] = [];
  for (const { path, written } of edits) {
    const node = nodeAt(root, path);
    if (node !== null) {
      places.push({ from: node.from, to: node.to, written });
      continue;
    }
    const [holder, name] = [nodeAt(root, path.slice(0, -1)), path.at(-1)];
    if (holder?.kind !== 'object' || typeof name !== 'string') return null;
    const last = [...holder.members.values()].at(-1);
    const at = last?.to ?? holder.from + 1;
    places.push({ from: at, to: at, written: `${last === undefined ? ' ' : ', '}${JSON.stringify(name)}: ${written}${last === undefined ? ' ' : ''}` });
  }
  // 後ろから書き換えれば、前の位置は変わらない
  return places.sort((a, b) => b.from - a.from).reduce((done, { from, to, written }) => done.slice(0, from) + written + done.slice(to), text);
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** 1 行で書く。`{ "id": "spring", "turns": 7 }` */
function inline(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(inline).join(', ')}]`;
  // 大きすぎて Infinity と読んだ数は、null にせず、また同じに読める数で書く
  if (typeof value === 'number' && !Number.isFinite(value)) return value < 0 ? '-1e999' : '1e999';
  if (!isRecord(value)) return JSON.stringify(value);
  const members = Object.entries(value).map(([name, each]) => `${JSON.stringify(name)}: ${inline(each)}`);
  return members.length === 0 ? '{}' : `{ ${members.join(', ')} }`;
}
/** 1 つの部品と 1 つの接続を、1 行に書いた機構 JSON。モデルのファイルと同じ形 */
export function laidOut(json: unknown): string {
  if (!isRecord(json)) return `${inline(json)}\n`;
  const lines = Object.entries(json).map(([name, value]) => {
    const list = Array.isArray(value) && value.length > 0 && value.every(isRecord);
    return `  ${JSON.stringify(name)}: ${list ? `[\n${value.map((each) => `    ${inline(each)}`).join(',\n')}\n  ]` : inline(value)}`;
  });
  return lines.length === 0 ? '{}\n' : `{\n${lines.join(',\n')}\n}\n`;
}

/** 2 つの文字の、違うところの終わり。「元に戻す」で、変わったところへ目を移すのに使う */
export function changedAt(before: string, after: string): number {
  let from = 0;
  while (from < before.length && from < after.length && before[from] === after[from]) from += 1;
  let kept = 0;
  while (kept < before.length - from && kept < after.length - from && before[before.length - 1 - kept] === after[after.length - 1 - kept]) kept += 1;
  return after.length - kept;
}
