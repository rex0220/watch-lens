import type { ReactNode, Ref } from 'react';
import { MECHANICAL_IDS, QUARTZ_IDS, SAMPLE_IDS, type SampleId, sampleMovement } from '../../samples';
import { HELP_TEXTS, type Language, LANGUAGES, type Text } from '../../text';
import { type Mode, MODES } from '../model/look';
import { type Machine, sourceKey } from '../model/source';
import { Segments } from './Button';

const LANGUAGE_CHOICES = (Object.keys(LANGUAGES) as Language[]).map((key) => ({ key, label: key.toUpperCase(), hint: LANGUAGES[key], lang: key }));

/** モデルの一覧の分け方（QTZ-10） */
const GROUPS: readonly { readonly kind: 'mechanical' | 'quartz'; readonly ids: readonly SampleId[] }[] = [
  { kind: 'mechanical', ids: MECHANICAL_IDS },
  { kind: 'quartz', ids: QUARTZ_IDS },
];

interface HeaderProps {
  readonly text: Text;
  readonly language: Language;
  readonly onLanguage: (language: Language) => void;
  readonly mode: Mode;
  readonly onMode: (mode: Mode) => void;
  /** 「試す」を選べないか（ストップウォッチ。LAB-12）。押されたら、onMode に任せる */
  readonly barred: boolean;
  /** いまの機構と、一覧に加える、自分の機構と共有された機構（BLD-08・BLD-14） */
  readonly machine: Machine;
  readonly others: readonly Machine[];
  /** 選んだ機構の、出どころを見分ける文字（sourceKey） */
  readonly onMachine: (key: string) => void;
  /** モデルを替えられないか（実時間に追い付いている間） */
  readonly locked: boolean;
  /** 使い方の案内を開く（HLP-01）。閉じたら、`?` にフォーカスを戻すので、ボタンを指せるようにする */
  readonly onHelp: () => void;
  readonly helpButton?: Ref<HTMLButtonElement>;
  /** 切り替えの後に置く操作 */
  readonly children: ReactNode;
}

/** 題名と、画面全体の切り替え（5.10）。 */
export function Header({ text, language, onLanguage, mode, onMode, barred, machine, others, onMachine, locked, onHelp, helpButton, children }: HeaderProps) {
  const { open: help } = HELP_TEXTS[language];
  const { source } = machine;
  const sample = source.kind === 'model' ? source.id : null;
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 max-[26rem]:gap-x-2 rounded-t-lg border border-line bg-panel px-4 py-3">
      {/* 狭い窓で 2 段に折り返すと、その下の欄が低くなるので、なくても困らない文字から消す */}
      <h1 className="m-0 text-xl font-bold max-[75rem]:mr-auto">Watch Lens</h1>
      <p className="m-0 mr-auto text-sm text-muted max-[75rem]:hidden">{text.tagline}</p>
      {children}
      {/* 「作る」では、動いている時計でなく、作りかけを変える。モデルは「写す」で選ぶ */}
      <label className={`flex min-w-0 items-center gap-2 text-sm text-muted ${mode === 'build' ? 'hidden' : ''}`}>
        <span className="max-lg:sr-only">{text.sample}</span>
        <select
          value={sourceKey(source)}
          disabled={locked}
          onChange={({ target }) => onMachine(target.value)}
          className="max-w-60 min-w-0 rounded border border-line bg-raised px-2 py-1 text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:text-faint"
        >
          {/* 共有 URL で開いた、一覧に出していない古い版も、選ばれているものとして出す */}
          {GROUPS.map(({ kind, ids }) => (
            <optgroup key={kind} label={text.sampleKinds[kind]}>
              {(sample === null || SAMPLE_IDS.includes(sample) || sampleMovement(sample).kind !== kind ? ids : [sample, ...ids]).map((id) => (
                <option key={id} value={id}>
                  {text.name(sampleMovement(id).name)}
                </option>
              ))}
            </optgroup>
          ))}
          {others.map(({ source: { kind }, movement }) =>
            kind === 'model' ? null : (
              <optgroup key={kind} label={text.sampleKinds[kind]}>
                <option value={kind}>{text.machine[kind](text.name(movement.name))}</option>
              </optgroup>
            ),
          )}
        </select>
      </label>
      <Segments toggle slim label={text.mode} current={mode} choices={MODES.map((key) => ({ key, label: text.modes[key], barred: barred && key === 'lab' ? text.lab.barred : undefined }))} onChoose={onMode} />
      {/* 狭い幅で折り返しても、`?` だけを次の段に残さない */}
      <div className="flex items-center gap-3 max-[26rem]:gap-2">
        <Segments toggle slim label={text.language} current={language} choices={LANGUAGE_CHOICES} onChoose={onLanguage} />
        <button ref={helpButton} type="button" aria-label={help} title={help} aria-haspopup="dialog" onClick={onHelp} className="size-7.5 rounded border border-line text-sm font-semibold hover:bg-raised">
          ?
        </button>
      </div>
    </header>
  );
}
