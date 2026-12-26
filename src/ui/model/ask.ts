import { BEATS_PER_HOUR, type Diagnostic, type Field, FORMAT, LINK_FIELDS, MAX_NAME, MOST, PART_FIELDS, type Path, SAME_CENTER, SURE_AMPLITUDE, VERSION } from '../../engine';
import { sampleJson, sampleMovement } from '../../samples';
import { ASK_TEXTS, ASKED, type AskFacts, tellProblem } from '../../text';
import type { Build } from './build';
import type { Examined } from './examine';
import { laidOut, lineAt, MAX_BYTES } from './json-text';
import { spotOf, type Words } from './places';
import { kilobytes } from './spec';
import { troubleText } from './trouble';

// 利用者が、自分の AI に渡す説明を組み立てる（BLD-15、docs/architecture.md 5.22・P59）。文は src/text/ask-ai-*.ts。
// 機構と検査の結果には、ファイルや URL から来た文が入りうるので、決まりの後に、データとして分けて置く。

/** 検査の知らせを書く数。画面の一覧と同じ */
const LISTED = 50;
const FACTS: AskFacts = {
  format: FORMAT,
  version: VERSION,
  most: { name: MAX_NAME, ...MOST, bytes: kilobytes(MAX_BYTES) },
  beats: BEATS_PER_HOUR,
  efficiency: LINK_FIELDS.efficiency.rule,
  angle: LINK_FIELDS.angle.rule,
  gap: SAME_CENTER,
  amplitude: SURE_AMPLITUDE,
};

const row = (cells: readonly string[]): string => `| ${cells.join(' | ')} |`;
const table = (columns: readonly string[], rows: readonly (readonly string[])[]): string => [row(columns), row(columns.map(() => '---')), ...rows.map(row)].join('\n');
const list = (lines: readonly string[]): string => lines.map((line) => `- ${line}`).join('\n');
/** 囲みの中に、囲みを閉じる行が現れないこと。機構 JSON は、値の途中で改行しないので、``` で始まる行は無い */
const fenced = (kind: string, text: string): string => `\`\`\`${kind}\n${text.trimEnd()}\n\`\`\``;
/** `parts[3].teeth` の形 */
const pathText = (path: Path): string => path.map((step) => (typeof step === 'number' ? `[${step}]` : `.${step}`)).join('').replace(/^\./, '');

/** AI に渡す説明。words は、画面の言語の文 */
export function askText({ text, trouble, read }: Examined, build: Build | null, found: readonly Diagnostic[], words: Words): string {
  const { check, t: { check: own } } = words;
  const t = ASK_TEXTS[words.language];
  const { range } = t.parts;
  const fields = (type: (typeof ASKED)['both'][number]): readonly (readonly string[])[] => {
    const entries = Object.entries<Field>(PART_FIELDS[type]);
    const name = t.parts.named(type, check.types[type]);
    const meaning: Readonly<Record<string, string>> = check.fields[type];
    return entries.length === 0 ? [[name, t.parts.none, '', '', '']] : entries.map(([key, { rule, unit }]) => [name, `\`${key}\``, meaning[key] ?? '', unit ?? '', range(rule)]);
  };
  const movement = read !== null ? fenced('json', laidOut(read.value)) : trouble?.why === 'large' ? t.data.large : [t.data.unread, '', fenced('json', JSON.stringify(text))].join('\n');
  /** 1 行に収める。名前の中の改行などは、文にするときに直してある（format.ts の shown） */
  const told = (each: Diagnostic): string => {
    const [path] = each.where;
    return t.data.line(own.severity[each.severity], build === null ? '' : spotOf(build, path, words).name, path.length === 0 ? t.data.whole : JSON.stringify(pathText(path)), tellProblem(each, words.language));
  };
  const results =
    trouble !== null
      ? [`${own.severity[trouble.why === 'large' ? 'unsupported' : 'error']}: ${'at' in trouble ? `${own.at(...position(text, trouble.at))}: ` : ''}${troubleText(trouble, words)}`]
      : found.length === 0
        ? [t.data.clean]
        : [...found.slice(0, LISTED).map(told), ...(found.length > LISTED ? [t.data.more(found.length - LISTED)] : [])];
  const example = (id: 'small-second-1' | 'quartz-1'): string => [`### ${t.examples.named(words.text.name(sampleMovement(id).name))}`, '', fenced('json', laidOut(sampleJson(id)))].join('\n');
  return `${[
    `# ${t.title}`,
    `${t.request}\n${t.blank}`,
    `## ${t.answer.title}`,
    list(t.answer.lines),
    `## ${t.form.title}`,
    t.form.intro,
    table(t.form.columns, t.form.rows(FACTS, range)),
    list(t.form.lines(FACTS)),
    `## ${t.parts.title}`,
    t.parts.intro,
    ...(['both', 'mechanical', 'quartz'] as const).flatMap((group) => [t.parts.groups[group], table(t.parts.columns, ASKED[group].flatMap(fields))]),
    list(t.parts.lines),
    `## ${t.links.title}`,
    table(t.links.columns, t.links.rows(FACTS, range)),
    list(t.links.lines(FACTS, range)),
    `## ${t.rules.title}`,
    ...t.rules.sections(FACTS).flatMap(({ title, lines }) => [`### ${title}`, list(lines)]),
    `## ${t.examples.title}`,
    t.examples.intro,
    example('small-second-1'),
    example('quartz-1'),
    '---',
    t.data.warning,
    `## ${t.data.movement}`,
    movement,
    `## ${t.data.checks}`,
    fenced('text', results.map((line) => `- ${line}`).join('\n')),
  ].join('\n\n')}\n`;
}
const position = (text: string, at: number): readonly [line: number, column: number] => {
  const { line, column } = lineAt(text, at);
  return [line, column];
};
