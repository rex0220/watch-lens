import type { ReactNode, Ref } from 'react';

const TONES = {
  usual: 'border-line text-ink enabled:hover:bg-raised',
  run: 'border-ok text-ok enabled:hover:bg-ok/15',
  press: 'border-accent bg-accent/15 text-ink enabled:hover:bg-accent/30',
} as const;

interface ButtonProps {
  readonly ref?: Ref<HTMLButtonElement>;
  readonly onClick: () => void;
  readonly onBlur?: () => void;
  readonly disabled?: boolean;
  /** 押せない見た目にするが、フォーカスは受けるか。`disabled` にすると、フォーカスが外れて戻らない */
  readonly fixed?: boolean;
  /** 入り切りのボタンの、いまの状態。入っていれば、色と下線を付ける */
  readonly pressed?: boolean;
  /** 目立たせる操作。run は Run、press はストップウォッチのボタン */
  readonly tone?: keyof typeof TONES;
  /** 重ねると出す説明。名前だけでは働きが分かりにくいときに付ける */
  readonly note?: string;
  /** 押せないわけなどを書いてある要素の、HTML の ID */
  readonly describedBy?: string;
  readonly children: ReactNode;
}

/** 操作のボタン。形は Z80 Lens の ControlPanel にそろえる（UI-06）。 */
export function Button({ ref, onClick, onBlur, disabled = false, fixed = false, pressed, tone = 'usual', note, describedBy, children }: ButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={fixed ? undefined : onClick}
      onBlur={onBlur}
      disabled={disabled}
      aria-disabled={fixed || undefined}
      aria-pressed={pressed}
      title={note}
      aria-describedby={describedBy}
      className={`min-w-18 rounded border px-3 py-1.5 text-sm font-semibold disabled:cursor-not-allowed disabled:border-line disabled:text-faint ${fixed ? 'cursor-not-allowed border-line text-faint' : pressed === true ? 'border-here bg-here/20 text-here underline underline-offset-4' : TONES[tone]}`}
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
  /** 重ねると出す説明。選べないわけがあれば、そちらを出す */
  readonly hint?: string;
  /** 文字の言語。画面の言語と違うときに付ける */
  readonly lang?: string;
  readonly disabled?: boolean;
  /** 選べないわけ。あれば、押せない見た目にするが、フォーカスは受け、重ねるとわけを出す。押したときの扱いは onChoose に任せる */
  readonly barred?: string | undefined;
}

interface SegmentsProps<T> {
  /** 名前。null は、幅を取るだけの写し（Even） */
  readonly label: string | null;
  readonly choices: readonly Choice<T>[];
  /** いま当てはまるもの。押して動かすだけの列なら省く */
  readonly current?: T | null;
  /** 選んで切り替える列か。省くと、current は「いまいる段階」 */
  readonly toggle?: boolean;
  /** 広い窓で、行を低くするか。何段も重ねる欄で使う */
  readonly low?: boolean;
  /** スマートフォンの幅で、文字の左右を詰めるか。題の欄を、1 段でも低くする */
  readonly slim?: boolean;
  readonly disabled?: boolean;
  /** 選べない見た目にするが、フォーカスは受けるか。選んでも、onChoose は呼ばない */
  readonly fixed?: boolean;
  readonly onChoose: (key: T) => void;
}

/** 選ぶ欄 */
function Pick<T extends string>({ label, choices, current, disabled = false, fixed = false, onChoose, className = '' }: Omit<SegmentsProps<T>, 'toggle' | 'current'> & { readonly current: T; readonly className?: string }) {
  return (
    <select
      aria-label={label ?? undefined}
      title={label ?? undefined}
      value={current}
      disabled={disabled}
      aria-disabled={fixed || undefined}
      onChange={({ target }) => (fixed ? undefined : onChoose(target.value as T))}
      className={`rounded border border-line bg-raised px-1.5 py-1 text-sm font-semibold disabled:cursor-not-allowed disabled:text-faint ${fixed ? 'cursor-not-allowed text-faint' : 'text-ink'} ${className}`}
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
export function Segments<T extends string | number>({ label, choices, current, toggle = false, low = false, slim = false, disabled = false, fixed = false, onChoose }: SegmentsProps<T>) {
  return (
    <div role="group" aria-label={label ?? undefined} className="flex max-w-full flex-wrap overflow-hidden rounded border border-line">
      {choices.map(({ key, label: text, fullName, hint, lang, disabled: off = false, barred }) => (
        <button
          key={key}
          type="button"
          disabled={disabled || off}
          aria-disabled={fixed || barred !== undefined || undefined}
          title={barred ?? hint}
          lang={lang}
          aria-label={fullName}
          aria-pressed={toggle ? key === current : undefined}
          aria-current={toggle || current === undefined ? undefined : key === current ? 'step' : 'false'}
          onClick={fixed ? undefined : () => onChoose(key)}
          className={`border-line px-2.5 ${slim ? 'max-[26rem]:px-1.5' : ''} ${low ? 'py-1 md:py-0.5' : 'py-1'} text-sm font-semibold whitespace-nowrap not-first:border-l focus-visible:-outline-offset-2 disabled:cursor-not-allowed disabled:text-faint ${
            key === current ? `bg-here/20 underline underline-offset-4 ${fixed ? 'cursor-not-allowed text-faint' : 'text-here'}` : fixed || barred !== undefined ? 'cursor-not-allowed text-faint' : 'text-muted enabled:hover:bg-raised/60'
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

/** 機構の種類で幅の変わる欄を、広いほうにそろえる（AD-54）。spare は、もう片方の種類のもので、幅を取るだけの写し。見えず、読み上げにも操作にも出さない。本物の後ろに置き、本物の場所を変えない */
export function Even({ spare, children }: { readonly spare: ReactNode; readonly children: ReactNode }) {
  return (
    <div className="grid *:col-start-1 *:row-start-1 *:flex">
      <div>{children}</div>
      <div aria-hidden inert className="invisible">
        {spare}
      </div>
    </div>
  );
}
