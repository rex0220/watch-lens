import { BEATS_PER_HOUR, type Field, LINK_FIELDS, type Movement, type Part, PART_FIELDS, type Path, type Rule } from '../../engine';
import type { JsonEdit, JsonNode } from './json-text';
import { nodeAt } from './json-text';
import { bodyKey, isPowerKey, type PartKey } from './parts';

// 「作る」の、部品の一覧と欄（BLD-03・05、docs/architecture.md 5.22）。
// 検査を通らない機構でも出せるように、計算した機構でなく、読めた JSON から作る。形の違うところは飛ばす。

type Json = Readonly<Record<string, unknown>>;
export const isJson = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const listOf = (json: unknown, name: 'parts' | 'connections'): readonly unknown[] => (isJson(json) && Array.isArray(json[name]) ? json[name] : []);

export interface BuildPart {
  /** `parts` の番号 */
  readonly index: number;
  readonly id: string;
  /** 部品の型。知らない型も、書いてあるまま */
  readonly type: string;
  readonly json: Json;
}
/** 噛み合いと、部品を決まった順でつなぐ接続 */
export interface BuildLink {
  /** `connections` の番号 */
  readonly index: number;
  readonly type: string;
  /** つなぐ部品の番号。無い ID なら null */
  readonly ends: readonly (number | null)[];
  readonly json: Json;
}
/** 一緒に回る部品のまとまり（軸）。軸に付いていない部品は、1 つで 1 組 */
export interface Group {
  readonly parts: readonly BuildPart[];
  /** 軸の名前。書いていなければ null */
  readonly name: string | null;
}
export interface Build {
  readonly parts: readonly BuildPart[];
  readonly groups: readonly Group[];
  readonly links: readonly BuildLink[];
}

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** 読めた JSON を、部品の組と接続に分ける。書いた順に並べる */
export function buildOf(json: unknown): Build {
  const parts = listOf(json, 'parts').flatMap((part, index): BuildPart[] => (isJson(part) ? [{ index, id: textOf(part.id), type: textOf(part.type), json: part }] : []));
  const byId = new Map<string, number>();
  for (const { id, index } of parts) if (id !== '' && !byId.has(id)) byId.set(id, index);
  const links = listOf(json, 'connections').flatMap((link, index): BuildLink[] =>
    isJson(link) ? [{ index, type: textOf(link.type), ends: (Array.isArray(link.parts) ? link.parts : []).map((id) => byId.get(textOf(id)) ?? null), json: link }] : [],
  );
  /** 部品の番号から、その組の代表の番号 */
  const root = new Map(parts.map(({ index }) => [index, index]));
  const names = new Map<number, string>();
  const find = (index: number): number => {
    let at = index;
    while (root.get(at) !== at) at = root.get(at) ?? at;
    return at;
  };
  for (const { type, ends, json: link } of links) {
    if (type !== 'fixed') continue;
    const known = ends.flatMap((end) => (end === null ? [] : [find(end)]));
    const [first, ...rest] = known;
    if (first === undefined) continue;
    const name = [link.name, names.get(first), ...rest.map((at) => names.get(at))].find((each) => typeof each === 'string' && each !== '') as string | undefined;
    for (const at of rest) root.set(at, first);
    if (name !== undefined) names.set(first, name);
  }
  const groups = new Map<number, BuildPart[]>();
  for (const part of parts) {
    const at = find(part.index);
    groups.set(at, [...(groups.get(at) ?? []), part]);
  }
  return { parts, links, groups: [...groups].map(([at, members]) => ({ parts: members, name: names.get(at) ?? null })) };
}

/** 選んだ部品。ID で覚え、同じ ID が 2 つあるときだけ、番号で見分ける */
export interface Chosen {
  readonly id: string;
  readonly index: number;
}
/** 選んだ部品のある組。JSON から消えていれば null */
export function groupOf({ groups }: Build, chosen: Chosen | null): Group | null {
  if (chosen === null) return null;
  const having = groups.flatMap((group) => group.parts.filter(({ id }) => id === chosen.id).map(({ index }) => ({ index, group })));
  return (having.find(({ index }) => index === chosen.index) ?? having[0])?.group ?? null;
}
export const groupWith = ({ groups }: Build, index: number): Group | null => groups.find(({ parts }) => parts.some((part) => part.index === index)) ?? null;
export const chosenOf = ({ parts: [first] }: Group): Chosen => ({ id: first?.id ?? '', index: first?.index ?? -1 });

/** 検査の知らせの場所 where が、その欄か、欄を含む項目を指しているか。部品や接続の全体を指すものは含めない */
export const pointsAt = (where: Path, path: Path): boolean => where.length > (path.length === 1 ? 0 : 2) && where.length <= path.length && where.every((step, at) => step === path[at]);

/** 噛み合いの相手の歯車 */
export const partnersOf = ({ links }: Build, index: number): readonly number[] =>
  links.flatMap(({ type, ends: [one, two] }) => (type !== 'mesh' ? [] : one === index && two != null ? [two] : two === index && one != null ? [one] : []));

/** 向きの欄を、どの部品のところに出すか。決まった順でつなぐ接続の、置く向きを決めている部品の順番 */
const ANGLED: Readonly<Record<string, number>> = { escapement: 1, winding: 2, motor: 3 };
/** その組の欄に出す接続。噛み合いは、両方の組に出す */
export const linksOf = ({ links }: Build, { parts }: Group): readonly BuildLink[] => {
  const has = (end: number | null | undefined): boolean => parts.some(({ index }) => index === end);
  return links.filter(({ type, ends }) => (type === 'mesh' ? ends.some(has) : Object.hasOwn(ANGLED, type) && has(ends[ANGLED[type] ?? 0])));
};

/** その歯車と、噛み合いでつながる歯車すべての、モジュールの場所。噛み合うには、同じ値でなければならない */
export function modulePaths(build: Build, index: number): readonly Path[] {
  const reached = [index];
  for (const at of reached) for (const next of partnersOf(build, at)) if (!reached.includes(next)) reached.push(next);
  return reached.map((at): Path => ['parts', at, 'module']);
}
/** モジュールを、噛み合う歯車すべてで変える。読めない所が 1 つでもあれば null */
export function moduleEdits(build: Build, root: JsonNode, index: number, written: string): readonly JsonEdit[] | null {
  const paths = modulePaths(build, index);
  return paths.every((path) => nodeAt(root, path) !== null) ? paths.map((path) => ({ path, written })) : null;
}

/** 1 時間のビート数の範囲。クオーツでは、決まっている */
export const beatsRule = ({ links }: Build): Rule => (links.some(({ type }) => type === 'motor') ? { kind: 'only', value: 3600 } : BEATS_PER_HOUR);
/** その場所の値を、欄で書き換えられるか。決まった値、噛み合う歯車のどれかに無いモジュール、数 2 つの配列になっていない場所は、JSON で直す */
export function isWritable(build: Build, root: JsonNode, path: Path, rule: Rule): boolean {
  const [list, index, name] = path;
  if (rule.kind === 'only' || (list === 'parts' && name === 'module' && moduleEdits(build, root, index as number, '0') === null)) return false;
  const holder = nodeAt(root, path.slice(0, -1));
  // 横と縦の欄からは、配列の数を足したり消したりできない
  if (typeof path.at(-1) === 'number') return holder?.kind === 'array' && holder.items.length === 2;
  return nodeAt(root, path) !== null || holder?.kind === 'object';
}
/** 検査の知らせの場所を、欄で直せるか。部品や接続の全体を指すものは、その枠へ移れるので true */
export function canFix(build: Build, root: JsonNode, path: Path): boolean {
  const [list, index, name] = path;
  const own = (fields: Readonly<Record<string, Field>>, key: unknown): Rule | undefined => (typeof key === 'string' && Object.hasOwn(fields, key) ? fields[key]?.rule : undefined);
  const type = build.parts.find((part) => part.index === index)?.type ?? '';
  const rule = list === 'beatsPerHour' ? beatsRule(build) : list === 'connections' ? own(LINK_FIELDS, name) : list === 'parts' && Object.hasOwn(PART_FIELDS, type) ? own(PART_FIELDS[type as keyof typeof PART_FIELDS], name) : undefined;
  if (rule === undefined) return true;
  return isWritable(build, root, rule.kind === 'spot' && path.length === 3 ? [...path, 0] : path, rule);
}

/** 欄に打った文字を、JSON に書く数にする。全角の数字も受け付ける。数になっていなければ null */
export function numberText(typed: string): string | null {
  const text = typed.normalize('NFKC').replace(/−/g, '-').trim();
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text)) return Number.isFinite(Number(text)) ? text : null;
  // JSON には書けない書き方（.5、+1、007）は、書き直す。途中の文字（空、-、0.）は、まだ数でない
  return /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) && Number.isFinite(Number(text)) ? String(Number(text)) : null;
}

/** 図で選んだものの、部品の ID。図は、検査を通った機構から描いてある */
export function idsOf(movement: Movement, parts: readonly Part[], key: PartKey): readonly string[] {
  const having = (type: Part['type']): readonly string[] => parts.filter((part) => part.type === type).map(({ id }) => id);
  if (key === 'ratchet') return movement.kind === 'mechanical' ? [movement.winding.ratchet.id] : [];
  if (key === 'fork') return having('pallet_fork');
  if (key === 'balance' || key === 'click' || isPowerKey(key)) return having(key);
  return movement.bodies.find(({ index }) => bodyKey(index) === key)?.parts.map(({ id }) => id) ?? [];
}
/** 部品の ID から、図で選ぶもの。図に無ければ null */
export function keyOf(movement: Movement, parts: readonly Part[], id: string): PartKey | null {
  const body = movement.bodies.find((each) => each.parts.some((part) => part.id === id));
  if (body !== undefined) return bodyKey(body.index);
  if (movement.kind === 'mechanical' && movement.winding.ratchet.id === id) return 'ratchet';
  const type = parts.find((part) => part.id === id)?.type;
  if (type === 'pallet_fork') return 'fork';
  return type === 'balance' || type === 'click' || type === 'battery' || type === 'crystal' || type === 'circuit' || type === 'coil' || type === 'stator' ? type : null;
}
