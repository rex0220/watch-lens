import { type Ref, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { changedAt, lineAt } from '../model/json-text';
import type { Words } from '../model/places';

// 機構 JSON を、文字のまま書き換える欄（BLD-12、docs/architecture.md 5.22）。

/** 行の高さ（ピクセル）。下の leading-5 と同じ */
const LINE = 20;
/** 貼り付けなど、それだけで 1 回と数える変更 */
const WHOLE_CHANGES: readonly string[] = ['insertFromPaste', 'insertFromDrop', 'insertReplacementText', 'deleteByCut', 'deleteByDrag'];

export interface JsonHandle {
  /** その範囲を選んで、見えるところまで送る */
  readonly reveal: (from: number, to: number) => void;
}
interface JsonFieldProps {
  readonly handle: Ref<JsonHandle>;
  readonly text: string;
  readonly wrong: boolean;
  /** whole は、貼り付けのように、それだけで 1 回の変更か */
  readonly onChange: (text: string, whole: boolean) => void;
  readonly onLeave: () => void;
  readonly words: Words;
}

export function JsonField({ handle, text, wrong, onChange, onLeave, words: { t: { json: t } } }: JsonFieldProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  /** 日本語の変換中の文字。決まるまで、作りかけには入れない */
  const [composing, setComposing] = useState<string | null>(null);
  const reveal = (from: number, to: number): void => {
    const element = field.current;
    if (element === null) return;
    element.setSelectionRange(from, to);
    element.scrollTop = (lineAt(element.value, from).line - 1) * LINE - element.clientHeight / 3;
  };
  useImperativeHandle(handle, () => ({
    reveal(from, to) {
      field.current?.focus({ preventScroll: true });
      field.current?.scrollIntoView({ block: 'nearest' });
      reveal(from, to);
    },
  }));
  /** この欄で打って、いま見えているはずの文字。「元に戻す」などで替わったら、カーソルが終わりへ飛ばないように、変わったところへ移す */
  const seen = useRef(text);
  useLayoutEffect(() => {
    const before = seen.current;
    seen.current = text;
    if (before === text || document.activeElement !== field.current) return;
    const at = changedAt(before, text);
    reveal(at, at);
  }, [text]);
  const change = (next: string, whole: boolean): void => {
    seen.current = next;
    onChange(next, whole);
  };
  return (
    <div className="flex h-full min-h-60 flex-col gap-1">
      <p id="build-json-note" className="m-0 text-xs text-muted">
        {t.note}
      </p>
      <textarea
        ref={field}
        aria-label={t.label}
        aria-describedby="build-json-note"
        aria-invalid={wrong}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        wrap="off"
        value={composing ?? text}
        onChange={({ target, nativeEvent }) => {
          const { isComposing, inputType } = nativeEvent as InputEvent;
          if (isComposing) return setComposing(target.value);
          setComposing(null);
          change(target.value, WHOLE_CHANGES.includes(inputType));
        }}
        onCompositionEnd={({ currentTarget }) => {
          setComposing(null);
          change(currentTarget.value, false);
        }}
        onBlur={onLeave}
        className={`scroll-pane min-h-0 flex-1 resize-none rounded border bg-canvas p-2 font-mono text-xs leading-5 text-ink ${wrong ? 'border-error' : 'border-line'}`}
      />
    </div>
  );
}
