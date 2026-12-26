import type { Path } from '../../engine';
import { BUILD_TEXTS, type BuildTexts, CHECK_TEXTS, type CheckTexts, type Language, type Text } from '../../text';
import { shown } from '../../text/format';
import { type Build, type BuildLink, type BuildPart, chosenOf, type Chosen, type Group, groupWith, partnersOf } from './build';

// 機構 JSON の場所（Path）を、「作る」の画面の部品と欄の名前と、移る先にする（BLD-05、docs/architecture.md 5.22）。
// 歯車の名前は機構 JSON に無いので、軸と、噛み合う相手で呼ぶ。

/** 「作る」で使う文。画面の辞書と、「作る」の文と、検査の文 */
export interface Words {
  readonly language: Language;
  readonly text: Text;
  readonly t: BuildTexts;
  readonly check: CheckTexts;
}
export const wordsFor = (language: Language, text: Text): Words => ({ language, text, t: BUILD_TEXTS[language], check: CHECK_TEXTS[language] });

/** 角穴車か。巻き上げの組の 2 つ目 */
const isRatchet = ({ links }: Build, index: number): boolean => links.some(({ type, ends }) => type === 'winding' && ends[1] === index);

/** 名前に添える ID。同じ ID の部品がほかにもあれば、何番目の部品かも書く。ID が無ければ、何番目かだけ */
export function idText({ parts }: Build, { id, index }: BuildPart, { t: { parts: t } }: Words): string {
  if (id === '') return t.nth(index + 1);
  return parts.some((each) => each.id === id && each.index !== index) ? t.sameId(shown(id), index + 1) : shown(id);
}

/** 部品の種類の名前。針なら、どの針か */
function kindName({ type, json, index }: BuildPart, words: Words): string {
  const { check: { types }, t: { parts: t } } = words;
  if (type === 'hand' && typeof json.kind === 'string' && Object.hasOwn(t.hands, json.kind)) return t.hands[json.kind as keyof typeof t.hands];
  return Object.hasOwn(types, type) ? types[type as keyof typeof types] : t.nth(index + 1);
}

/** 部品の組（軸）の名前。名前を書いていなければ、初めの部品で呼ぶ */
export function groupName(build: Build, { name, parts: [first] }: Group, words: Words): string {
  if (name !== null) return words.text.name(shown(name));
  if (first === undefined) return '';
  const { parts: t } = words.t;
  if (first.type !== 'gear') {
    const kind = kindName(first, words);
    // 機械式にも、クオーツにも、1 つずつしか要らない部品なので、2 つ以上あるときだけ ID を添える
    return build.parts.some((each) => each.index !== first.index && kindName(each, words) === kind) ? t.withId(kind, idText(build, first, words)) : kind;
  }
  return isRatchet(build, first.index) ? t.ratchet : first.id === '' ? t.nth(first.index + 1) : t.withId(t.gear, idText(build, first, words));
}

/** 欄の見出しに書く、部品の名前。ID は別に添える */
export function partLabel(build: Build, part: BuildPart, words: Words): string {
  if (part.type !== 'gear') return kindName(part, words);
  const { parts: t } = words.t;
  if (isRatchet(build, part.index)) return t.ratchet;
  const names = partnersOf(build, part.index).flatMap((index) => {
    const group = groupWith(build, index);
    return group === null ? [] : [groupName(build, group, words)];
  });
  return names.length === 0 ? t.gear : t.meshing([...new Set(names)].slice(0, 3).join(t.and));
}

/** 画面のほかの場所で、その部品だけを指す名前。どの軸の歯車かと、ID を添える */
export function partTitle(build: Build, index: number, words: Words): string {
  const { parts: t } = words.t;
  const part = build.parts.find((each) => each.index === index);
  if (part === undefined) return t.nth(index + 1);
  const group = groupWith(build, index);
  const label = partLabel(build, part, words);
  const placed = part.type === 'gear' && group !== null && group.name !== null ? t.onAxis(label, groupName(build, group, words)) : label;
  return t.withId(placed, idText(build, part, words));
}

/** 接続の名前 */
export function linkTitle(build: Build, { type, ends, index }: BuildLink, words: Words): string {
  const { parts: t } = words.t;
  if (type !== 'mesh') return Object.hasOwn(t.connections, type) ? t.connections[type]! : t.link(index + 1);
  const [one, two] = ends.map((end) => {
    const group = end === null ? null : groupWith(build, end);
    return group === null ? '?' : groupName(build, group, words);
  });
  return t.mesh(one ?? '?', two ?? '?');
}

/** 「時計ぜんたい」に欄のある項目 */
export const WHOLE = ['name', 'beatsPerHour', 'start'] as const;
export type WholeField = (typeof WHOLE)[number];
/** 部品の欄に出す項目か */
const knowsField = ({ type }: BuildPart, name: string, { check: { fields } }: Words): boolean => Object.hasOwn(fields, type) && Object.hasOwn(fields[type as keyof typeof fields], name);
/** 項目の名前。知らない項目なら、書いてあるまま */
function fieldName(part: BuildPart | undefined, name: string, words: Words): string {
  const { fields } = words.check;
  const known: Readonly<Record<string, string>> = part !== undefined && Object.hasOwn(fields, part.type) ? fields[part.type as keyof typeof fields] : {};
  return Object.hasOwn(known, name) ? known[name]! : `"${shown(name)}"`;
}

/** 欄と、その組の枠の、HTML の ID */
export const fieldId = (path: Path): string => ['build', ...path].join('-');

/** 移る先。部品の欄か、JSON のその行。all なら、JSON を全部選ぶ（貼ると、入れ替わる） */
export type Target = { readonly tab: 'parts'; readonly chosen: Chosen | null; readonly path: Path } | { readonly tab: 'json'; readonly path: Path; readonly all?: true };
export interface Spot {
  readonly name: string;
  readonly target: Target;
}

/** その接続の欄を出す組の、部品の順番（`build.ts` の linksOf と同じ） */
const HOLDER: Readonly<Record<string, number>> = { mesh: 0, escapement: 1, winding: 2, motor: 3 };

/** 検査の知らせの場所を、画面の名前と、移る先にする。部品の欄に出せない所は、JSON のその行へ移る。 */
export function spotOf(build: Build, path: Path, words: Words): Spot {
  const { parts: t, fields } = words.t;
  const inJson: Target = { tab: 'json', path };
  const [root, index, field] = path;
  if (root === undefined) return { name: t.movement, target: inJson };
  if (typeof index !== 'number') {
    if (root === 'parts') return { name: t.all, target: inJson };
    if (root === 'connections') return { name: t.links, target: inJson };
    const whole = WHOLE.find((each) => each === root);
    return whole === undefined
      ? { name: root === 'version' ? fields.version : `"${shown(String(root))}"`, target: inJson }
      : { name: t.field(t.whole, fields[whole]), target: { tab: 'parts', chosen: null, path } };
  }
  if (root === 'parts') {
    const part = build.parts.find((each) => each.index === index);
    const group = groupWith(build, index);
    const name = partTitle(build, index, words);
    if (field === undefined) return { name, target: group === null ? inJson : { tab: 'parts', chosen: chosenOf(group), path } };
    const known = part !== undefined && typeof field === 'string' && field !== 'kind' && knowsField(part, field, words);
    const axis = known && field === 'position' ? [fields.x, fields.y][Number(path[3])] : undefined;
    return { name: t.field(name, axis ?? fieldName(part, String(field), words)), target: known && group !== null ? { tab: 'parts', chosen: chosenOf(group), path } : inJson };
  }
  const link = build.links.find((each) => each.index === index);
  if (link === undefined) return { name: t.link(index + 1), target: inJson };
  const end = Object.hasOwn(HOLDER, link.type) ? link.ends[HOLDER[link.type]!] : null;
  const group = end == null ? null : groupWith(build, end);
  const name = linkTitle(build, link, words);
  const known = field === 'angle' || (field === 'efficiency' && link.type === 'mesh');
  return {
    name: field === undefined ? name : t.field(name, known ? fields[field] : `"${shown(String(field))}"`),
    target: group !== null && (field === undefined || known) ? { tab: 'parts', chosen: chosenOf(group), path } : inJson,
  };
}
