import type { ReactNode } from 'react';
import { SAMPLE_IDS, type SampleId, sampleMovement } from '../../samples';
import { type Language, LANGUAGES, type Text } from '../../text';
import { Segments } from './Button';

export type Mode = 'learn' | 'enjoy';
const MODES: readonly Mode[] = ['learn', 'enjoy'];
const LANGUAGE_CHOICES = (Object.keys(LANGUAGES) as Language[]).map((key) => ({ key, label: LANGUAGES[key] }));

interface HeaderProps {
  readonly text: Text;
  readonly language: Language;
  readonly onLanguage: (language: Language) => void;
  readonly mode: Mode;
  readonly onMode: (mode: Mode) => void;
  readonly sample: SampleId;
  readonly onSample: (sample: SampleId) => void;
  /** 見本を替えられないか（実時間に追い付いている間） */
  readonly locked: boolean;
  /** 切り替えの後に置く操作 */
  readonly children: ReactNode;
}

/** 題名と、画面全体の切り替え（5.10）。 */
export function Header({ text, language, onLanguage, mode, onMode, sample, onSample, locked, children }: HeaderProps) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-t-lg border border-line bg-panel px-4 py-3">
      <h1 className="m-0 text-xl font-bold max-lg:mr-auto">Watch Lens</h1>
      <p className="m-0 mr-auto text-sm text-muted max-lg:hidden">{text.tagline}</p>
      {children}
      <label className="flex items-center gap-2 text-sm text-muted">
        <span className="max-sm:sr-only">{text.sample}</span>
        <select
          value={sample}
          disabled={locked}
          onChange={({ target }) => onSample(target.value as SampleId)}
          className="rounded border border-line bg-raised px-2 py-1 text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:text-faint"
        >
          {/* 共有 URL で開いた、一覧に出していない古い版も、選ばれているものとして出す */}
          {(SAMPLE_IDS.includes(sample) ? SAMPLE_IDS : [sample, ...SAMPLE_IDS]).map((id) => (
            <option key={id} value={id}>
              {text.name(sampleMovement(id).name)}
            </option>
          ))}
        </select>
      </label>
      <Segments toggle label={text.mode} current={mode} choices={MODES.map((key) => ({ key, label: text.modes[key] }))} onChoose={onMode} />
      <Segments toggle label={text.language} current={language} choices={LANGUAGE_CHOICES} onChoose={onLanguage} />
    </header>
  );
}
