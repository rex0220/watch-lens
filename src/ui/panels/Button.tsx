import type { ReactNode } from 'react';

interface ButtonProps {
  readonly onClick: () => void;
  readonly disabled?: boolean;
  /** 主な操作（Run）を目立たせる。 */
  readonly primary?: boolean;
  /** 重ねると出す説明。名前だけでは働きが分かりにくいときに付ける */
  readonly note?: string;
  readonly children: ReactNode;
}

/** 操作のボタン。形は Z80 Lens の ControlPanel にそろえる（UI-06）。 */
export function Button({ onClick, disabled = false, primary = false, note, children }: ButtonProps) {
  const tone = primary ? 'border-ok text-ok enabled:hover:bg-ok/15' : 'border-line text-ink enabled:hover:bg-raised';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={note}
      className={`min-w-18 rounded border px-3 py-1.5 text-sm font-semibold disabled:cursor-not-allowed disabled:border-line disabled:text-faint ${tone}`}
    >
      {children}
    </button>
  );
}

interface Choice<T> {
  readonly key: T;
  readonly label: string;
  /** 読み上げの名前。見える文字だけでは区別できないときに付ける */
  readonly fullName?: string;
}

interface SegmentsProps<T> {
  readonly label: string;
  readonly choices: readonly Choice<T>[];
  /** いま当てはまるもの。押して動かすだけの列なら省く */
  readonly current?: T | null;
  /** 選んで切り替える列か。省くと、current は「いまいる段階」 */
  readonly toggle?: boolean;
  readonly disabled?: boolean;
  readonly onChoose: (key: T) => void;
}

/** 選ぶ欄 */
function Pick<T extends string>({ label, choices, current, disabled = false, onChoose, className = '' }: Omit<SegmentsProps<T>, 'toggle' | 'current'> & { readonly current: T; readonly className?: string }) {
  return (
    <select
      aria-label={label}
      title={label}
      value={current}
      disabled={disabled}
      onChange={({ target }) => onChoose(target.value as T)}
      className={`rounded border border-line bg-raised px-1.5 py-1 text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:text-faint ${className}`}
    >
      {choices.map(({ key, label: text }) => (
        <option key={key} value={key}>
          {text}
        </option>
      ))}
    </select>
  );
}

/** 区切り線でつないだ、1 列のボタン。 */
export function Segments<T extends string | number>({ label, choices, current, toggle = false, disabled = false, onChoose }: SegmentsProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex max-w-full flex-wrap overflow-hidden rounded border border-line">
      {choices.map(({ key, label: text, fullName }) => (
        <button
          key={key}
          type="button"
          disabled={disabled}
          aria-label={fullName}
          aria-pressed={toggle ? key === current : undefined}
          aria-current={toggle || current === undefined ? undefined : key === current ? 'step' : 'false'}
          onClick={() => onChoose(key)}
          className={`border-line px-2.5 py-1 text-sm font-semibold whitespace-nowrap not-first:border-l focus-visible:-outline-offset-2 disabled:cursor-not-allowed disabled:text-faint ${
            key === current ? 'bg-here/20 text-here underline underline-offset-4' : 'text-muted enabled:hover:bg-raised/60'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** 選んで切り替える列。スマートフォンの幅では、選ぶ欄にする。tight なら、広い窓でだけボタンを並べる（「1 画面」。見出しが 2 段になると、図が小さくなる） */
export function Choices<T extends string>({ tight = false, ...shared }: Omit<SegmentsProps<T>, 'toggle' | 'current'> & { readonly current: T; readonly tight?: boolean }) {
  return (
    <>
      <div className={`contents ${tight ? 'max-[90rem]:hidden' : 'max-md:hidden'}`}>
        <Segments toggle {...shared} />
      </div>
      <Pick {...shared} className={tight ? 'min-[90rem]:hidden' : 'md:hidden'} />
    </>
  );
}
