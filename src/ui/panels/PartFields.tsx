import { type ReactNode, useEffect, useRef, useState } from 'react';
import { accepts, alongAxis, type Field, LINK_FIELDS, MAX_NAME, PART_FIELDS, type Path, VERSION } from '../../engine';
import { usePending } from '../hooks/use-pending';
import { beatsRule, type Build, type BuildLink, type BuildPart, chosenOf, type Chosen, type Group, groupOf, groupWith, isJson, isWritable, keyOf, linksOf, moduleEdits, modulePaths, numberText } from '../model/build';
import { isWholeChange } from '../model/draft';
import type { Made } from '../model/examine';
import { type JsonEdit, type JsonNode, nodeAt, valueAt } from '../model/json-text';
import { partColor } from '../model/parts';
import { fieldId, groupName, idText, linkTitle, partLabel, partTitle, type Words } from '../model/places';
import { Button } from './Button';

// 「作る」の、部品の一覧と、選んだ部品の欄（BLD-03・BLD-12、docs/architecture.md 5.22）。

const INPUT = 'rounded border bg-raised px-2 py-0.5 text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:text-faint';
const edge = (wrong: boolean): string => (wrong ? 'border-error' : 'border-line');

interface FieldRowProps {
  readonly path: Path;
  readonly label: string;
  /** 入れられる範囲 */
  readonly range: string;
  /** 範囲の後に続ける文 */
  readonly note?: string | undefined;
  readonly children: ReactNode;
}
/** 欄の 1 行。名前、入力、範囲 */
function FieldRow({ path, label, range, note, children }: FieldRowProps) {
  const id = fieldId(path);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
      <label htmlFor={id} className="min-w-24 flex-1 text-muted">
        {label}
      </label>
      <div className="flex items-center gap-1">{children}</div>
      <p id={`${id}-range`} className="m-0 w-full text-xs text-muted">
        {range}
        {note === undefined ? null : <span className="block">{note}</span>}
      </p>
    </div>
  );
}

/** 欄に打った文字を、JSON に書く文字にする関数。まだ書けない途中のものなら null */
type Reading = (typed: string) => string | null;
interface TypedInputProps {
  readonly path: Path;
  /** いま JSON に書いてある文字 */
  readonly written: string;
  /** JSON の文字を、欄に見せる文字にする。省けば、そのまま */
  readonly show?: (written: string) => string;
  readonly read: Reading;
  readonly wrong: boolean;
  readonly disabled?: boolean;
  readonly wide?: boolean;
  readonly numeric?: 'numeric' | 'decimal' | undefined;
  /** whole は、貼り付けのように、それだけで 1 回の変更か */
  readonly onWrite: (written: string, whole: boolean) => void;
  /** 打ちかけで、まだ書けない文字があるか。描くたびに変わらない関数にする */
  readonly onPending: (pending: boolean) => void;
  readonly onLeave: () => void;
}
/** 打つ欄。書けるようになった文字だけを JSON に書き、途中のもの（空、`-`、`0.`、日本語の変換中）は、欄にだけ残す。離れたら、JSON の値に戻す。 */
function TypedInput({ path, written, show = (each) => each, read, wrong, disabled = false, wide = false, numeric, onWrite, onPending, onLeave }: TypedInputProps) {
  /** 打っている文字と、そのとき JSON に書いてあった文字と、まだ書けない途中のものか。「元に戻す」などで JSON のほうが変わったら、打った文字は捨てる */
  const [typed, setTyped] = useState<{ readonly text: string; readonly over: string; readonly state: 'written' | 'composing' | 'unread' } | null>(null);
  const id = fieldId(path);
  const current = typed !== null && typed.over === written ? typed : null;
  const marked = wrong || current?.state === 'unread';
  usePending(current !== null && current.state !== 'written', onPending);
  const take = (text: string, composing: boolean, whole: boolean): void => {
    const value = composing ? null : read(text);
    setTyped({ text, over: value ?? written, state: composing ? 'composing' : value === null ? 'unread' : 'written' });
    // 同じ値でも書く。モジュールは、噛み合う歯車が違う値かもしれない。何も変わらなければ、履歴は増えない（model/draft.ts）
    if (value !== null) onWrite(value, whole);
  };
  return (
    <input
      id={id}
      type="text"
      inputMode={numeric}
      autoComplete="off"
      spellCheck={false}
      value={current === null ? show(written) : current.text}
      disabled={disabled}
      aria-invalid={marked}
      aria-describedby={`${id}-range`}
      onChange={({ target, nativeEvent }) => {
        const { isComposing, inputType } = nativeEvent as InputEvent;
        take(target.value, isComposing, isWholeChange(inputType));
      }}
      onCompositionEnd={({ currentTarget }) => take(currentTarget.value, false, false)}
      onBlur={() => {
        setTyped(null);
        onLeave();
      }}
      className={`${INPUT} ${edge(marked)} ${wide ? 'w-56 max-w-full' : 'w-28 text-right font-mono'}`}
    />
  );
}

/** 欄の書き換えに要るもの */
export interface Editing {
  readonly build: Build;
  readonly text: string;
  readonly json: unknown;
  readonly root: JsonNode;
  /** 検査で、その場所に誤りがあるか */
  readonly isWrong: (path: Path) => boolean;
  /** いくつかの値を、1 回で変える。typing は、続けて打っている欄 */
  readonly onEdit: (edits: readonly JsonEdit[], typing: Path | null) => void;
  readonly onPending: (pending: boolean) => void;
  readonly onLeave: () => void;
  readonly words: Words;
}

const writtenAt = (text: string, root: JsonNode, path: Path): string => {
  const node = nodeAt(root, path);
  return node === null ? '' : text.slice(node.from, node.to);
};

interface NumberFieldProps {
  readonly editing: Editing;
  readonly path: Path;
  readonly label: string;
  readonly field: Field;
  readonly note?: string | undefined;
  /** 1 枚ずつ増やす・減らすボタンの名前に入れる、部品の名前。歯数の欄だけ */
  readonly teethOf?: string;
  /** 一緒に変える場所。省けば、この 1 つ */
  readonly edits?: (written: string) => readonly JsonEdit[] | null;
  /** 書いていないときの値（噛み合いの効率） */
  readonly usual?: string;
}
/** 数の欄 */
function NumberField({ editing, path, label, field: { rule, unit }, note, teethOf, edits, usual = '' }: NumberFieldProps) {
  const { build, text, json, root, isWrong, onEdit, onPending, onLeave, words: { t: { fields: t } } } = editing;
  const value = valueAt(json, path);
  const write = edits ?? ((written: string): readonly JsonEdit[] => [{ path, written }]);
  const writable = isWritable(build, root, path, rule);
  const put = (written: string, typing: Path | null): void => {
    const made = write(written);
    if (made !== null) onEdit(made, typing);
  };
  const step = (by: number) => {
    const next = typeof value === 'number' ? value + by : Number.NaN;
    return (
      <button
        type="button"
        aria-label={(by > 0 ? t.more : t.fewer)(teethOf ?? '')}
        disabled={!writable || !accepts(rule, next)}
        onClick={() => put(String(next), null)}
        className="size-7 rounded border border-line text-sm font-semibold text-ink enabled:hover:bg-raised disabled:cursor-not-allowed disabled:text-faint"
      >
        {by > 0 ? '+' : '−'}
      </button>
    );
  };
  return (
    <FieldRow path={path} label={unit === null ? label : t.withUnit(label, unit)} range={writable || rule.kind === 'only' ? t.range(rule) : t.unwritable} note={note}>
      {teethOf === undefined ? null : step(-1)}
      <TypedInput
        path={path}
        written={writtenAt(text, root, path)}
        show={(written) => (written === '' ? usual : written)}
        read={numberText}
        wrong={isWrong(path) || (value !== undefined && !accepts(rule, value))}
        disabled={!writable}
        numeric={rule.kind === 'integer' ? 'numeric' : 'decimal'}
        onWrite={(written, whole) => put(written, whole ? null : path)}
        onPending={onPending}
        onLeave={onLeave}
      />
      {teethOf === undefined ? null : step(1)}
    </FieldRow>
  );
}

const FRAME = 'm-0 min-w-0 rounded border border-line px-3 pb-2 focus-visible:outline-offset-0';
const GRID = 'grid items-start gap-2 min-[90rem]:grid-cols-2';

/** 図の上の場所の、横と縦 */
const AXES = ['x', 'y'] as const;

/** 1 つの部品の欄 */
function PartFieldset({ part, group, editing }: { readonly part: BuildPart; readonly group: Group; readonly editing: Editing }) {
  const { build, words } = editing;
  const { check, t } = words;
  const known: Readonly<Record<string, Field>> = Object.hasOwn(PART_FIELDS, part.type) ? PART_FIELDS[part.type as keyof typeof PART_FIELDS] : {};
  const names: Readonly<Record<string, string>> = Object.hasOwn(check.fields, part.type) ? check.fields[part.type as keyof typeof check.fields] : {};
  const fields = Object.entries(known).filter(([, { rule }]) => rule.kind !== 'hand');
  const path = (name: string, ...rest: Path): Path => ['parts', part.index, name, ...rest];
  const label = partLabel(build, part, words);
  return (
    <fieldset id={fieldId(['parts', part.index])} tabIndex={-1} className={FRAME}>
      <legend className="max-w-full px-1 text-sm font-semibold text-ink">
        {label} <span className="font-mono text-xs font-normal wrap-anywhere text-muted">{idText(build, part, words)}</span>
      </legend>
      <div className="flex flex-col gap-1.5">
        {fields.length === 0 ? <p className="m-0 text-sm text-muted">{t.parts.nothing}</p> : null}
        {fields.flatMap(([name, field]) => {
          const { rule } = field;
          if (rule.kind === 'spot') return AXES.map((axis, at) => <NumberField key={axis} editing={editing} path={path(name, at)} label={t.fields[axis]} field={{ ...field, rule: alongAxis(rule) }} />);
          const shared = { editing, path: path(name), label: names[name] ?? name, field };
          if (name !== 'module') return [<NumberField key={name} {...shared} {...(name === 'teeth' ? { teethOf: group.parts.length > 1 ? partTitle(build, part.index, words) : label } : {})} />];
          const count = modulePaths(build, part.index).length;
          return [<NumberField key={name} {...shared} note={count === 1 ? undefined : t.fields.together(count)} edits={(written) => moduleEdits(build, editing.root, part.index, written)} />];
        })}
      </div>
    </fieldset>
  );
}

/** 1 つの接続の欄。向きと、噛み合いの効率 */
function LinkFieldset({ link, editing }: { readonly link: BuildLink; readonly editing: Editing }) {
  const { build, words } = editing;
  const { t } = words;
  const mesh = link.type === 'mesh';
  const path = (name: string): Path => ['connections', link.index, name];
  const [one, two] = link.ends.map((end) => {
    const group = end === null ? null : groupWith(build, end);
    return group === null ? '?' : groupName(build, group, words);
  });
  return (
    <fieldset id={fieldId(['connections', link.index])} tabIndex={-1} className={FRAME}>
      <legend className="max-w-full px-1 text-sm font-semibold text-ink">{linkTitle(build, link, words)}</legend>
      <div className="flex flex-col gap-1.5">
        <NumberField editing={editing} path={path('angle')} label={t.fields.angle} field={LINK_FIELDS.angle} note={mesh ? t.fields.angleNote.mesh(one ?? '?', two ?? '?') : t.fields.angleNote.other} />
        {mesh ? <NumberField editing={editing} path={path('efficiency')} label={t.fields.efficiency} field={LINK_FIELDS.efficiency} usual="1" /> : null}
      </div>
    </fieldset>
  );
}

const TIME = /^\d{2}:\d{2}:\d{2}$/;
/** JSON の文字列の、中の文字。文字列でなければ、書いてあるまま */
function unquoted(written: string): string {
  try {
    const value: unknown = JSON.parse(written);
    return typeof value === 'string' ? value : written;
  } catch {
    return written;
  }
}

/** 「時計ぜんたい」の欄。名前・振動数・初めの時刻と、決まった値の、形式の版 */
function WholeFields({ editing }: { readonly editing: Editing }) {
  const { text, json, root, isWrong, onEdit, onPending, onLeave, build, words: { t } } = editing;
  const words = (name: 'name' | 'start', range: string, read: Reading) => {
    const path: Path = [name];
    return (
      <FieldRow path={path} label={t.fields[name]} range={range}>
        <TypedInput
          path={path}
          written={writtenAt(text, root, path)}
          show={unquoted}
          read={read}
          wrong={isWrong(path)}
          disabled={root.kind !== 'object'}
          wide={name === 'name'}
          onWrite={(written, whole) => onEdit([{ path, written }], whole ? null : path)}
          onPending={onPending}
          onLeave={onLeave}
        />
      </FieldRow>
    );
  };
  return (
    <fieldset id={fieldId([])} tabIndex={-1} className={FRAME}>
      <legend className="px-1 text-sm font-semibold text-ink">{t.parts.whole}</legend>
      <div className="flex max-w-md flex-col gap-1.5">
        {words('name', t.fields.nameRange(MAX_NAME), (typed) => JSON.stringify(typed))}
        {/* クオーツの 1 時間のビート数は、決まっている */}
        <NumberField editing={editing} path={['beatsPerHour']} label={t.fields.beatsPerHour} field={{ rule: beatsRule(build), unit: null }} />
        {words('start', t.fields.startRange, (typed) => {
          const time = typed.normalize('NFKC').trim();
          return TIME.test(time) ? JSON.stringify(time) : null;
        })}
        <div className="flex flex-wrap gap-x-2 text-sm text-muted">
          <span className="min-w-40 flex-1">{t.fields.version}</span>
          <span className="font-mono text-ink">{isJson(json) && typeof json.version === 'number' ? json.version : VERSION}</span>
          <span className="w-full text-xs">{t.fields.fixed}</span>
        </div>
      </div>
    </fieldset>
  );
}

interface PartFieldsProps {
  /** 書き換えられる作りかけ。JSON を読めなければ null */
  readonly editing: Editing | null;
  readonly chosen: Chosen | null;
  readonly onChoose: (chosen: Chosen | null) => void;
  /** 図に出している機構。一覧の色を、図とそろえる */
  readonly made: Made | null;
  readonly onJson: () => void;
  readonly words: Words;
}

/** 部品の一覧と、選んだ部品の欄。JSON から作るので、検査を通らない機構でも、力の届かない部品でも出る。 */
export function PartFields({ editing, chosen, onChoose, made, onJson, words }: PartFieldsProps) {
  const { t } = words;
  const list = useRef<HTMLDivElement>(null);
  const holding = useRef(false);
  const build = editing?.build ?? null;
  // JSON の書き換えで、フォーカスのあった欄が消えたら、部品の一覧へ移す
  useEffect(() => {
    if (!holding.current || document.activeElement !== document.body) return;
    holding.current = false;
    list.current?.focus();
  }, [build]);
  if (editing === null || build === null) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="m-0 text-sm text-changed">{t.fields.broken}</p>
        <Button onClick={onJson}>{t.fields.openJson}</Button>
      </div>
    );
  }
  const group = groupOf(build, chosen);
  const choice = (key: string, name: string, pressed: boolean, color: string | null, choose: Chosen | null) => (
    <button
      key={key}
      type="button"
      aria-pressed={pressed}
      onClick={() => onChoose(choose)}
      className={`flex max-w-full items-center gap-1.5 rounded border px-2 py-0.5 text-left text-sm font-semibold ${pressed ? 'border-here bg-here/20 text-here underline underline-offset-4' : 'border-line text-ink hover:bg-raised'}`}
    >
      {color === null ? null : <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />}
      <span className="min-w-0 break-words">{name}</span>
    </button>
  );
  const colorOf = ({ parts }: Group): string => {
    const key = made === null ? null : parts.map(({ id }) => keyOf(made.movement, made.definition.parts, id)).find((each) => each !== null);
    return made === null || key == null ? 'var(--color-faint)' : partColor(made.movement, key);
  };
  return (
    <div
      onFocusCapture={() => {
        holding.current = true;
      }}
      onBlurCapture={() => {
        holding.current = false;
      }}
    >
      <div ref={list} role="group" aria-label={t.parts.choose} tabIndex={-1} className="mb-3 flex flex-wrap gap-1.5">
        {choice('whole', t.parts.whole, group === null, null, null)}
        {build.groups.map((each) => choice(String(each.parts[0]?.index), groupName(build, each, words), each === group, colorOf(each), chosenOf(each)))}
      </div>
      {group === null ? (
        <WholeFields editing={editing} />
      ) : (
        // 組を替えたら、欄も作り直す。打ちかけの文字を、ほかの部品の欄に残さない
        <div key={String(group.parts[0]?.index)} className={GRID}>
          {group.parts.map((part) => (
            <PartFieldset key={part.index} part={part} group={group} editing={editing} />
          ))}
          {linksOf(build, group).map((link) => (
            <LinkFieldset key={link.index} link={link} editing={editing} />
          ))}
        </div>
      )}
    </div>
  );
}
