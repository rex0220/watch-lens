import { type Ref, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { usePending } from '../hooks/use-pending';
import { isWholeChange } from '../model/draft';
import { changedAt, lineAt } from '../model/json-text';
import type { Words } from '../model/places';

// 機構 JSON を、文字のまま書き換える欄（BLD-12、docs/architecture.md 5.22）。

/** 行の高さ（ピクセル）。下の leading-5 と同じ */
const LINE = 20;

export interface JsonHandle {
  /** text の中のその範囲を選んで、見えるところまで送る */
  readonly reveal: (from: number, to: number) => void;
}
/** 欄が持つ文字。ブラウザーは、どの改行も LF に直す */
const textInField = (text: string): string => text.replace(/\r\n?/g, '\n');

interface JsonFieldProps {
  readonly handle: Ref<JsonHandle>;
  readonly text: string;
  readonly wrong: boolean;
  /** whole は、貼り付けのように、それだけで 1 回の変更か */
  readonly onChange: (text: string, whole: boolean) => void;
  /** 日本語の変換中か。その間は、作りかけに入っていない文字がある。描くたびに変わらない関数にする */
  readonly onPending: (pending: boolean) => void;
  readonly onLeave: () => void;
  readonly words: Words;
}

export function JsonField({ handle, text, wrong, onChange, onPending, onLeave, words: { t: { json: t } } }: JsonFieldProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  // 欄の中では、改行はどれも LF になる。書いてある文字は、打つまで変えない
  const lines = textInField(text);
  /** 日本語の変換中の文字と、そのとき欄にあった文字。決まるまで、作りかけには入れない。作りかけのほうが替わったら、変換中の文字は捨てる */
  const [composed, setComposed] = useState<{ readonly text: string; readonly over: string } | null>(null);
  const composing = composed !== null && composed.over === lines ? composed.text : null;
  usePending(composing !== null, onPending);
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
      const placed = (at: number): number => textInField(text.slice(0, at)).length;
      reveal(placed(from), placed(to));
    },
  }));
  /** この欄で打って、いま見えているはずの文字。「元に戻す」などで替わったら、カーソルが終わりへ飛ばないように、変わったところへ移す */
  const seen = useRef(lines);
  useLayoutEffect(() => {
    const before = seen.current;
    seen.current = lines;
    if (before === lines || document.activeElement !== field.current) return;
    const at = changedAt(before, lines);
    reveal(at, at);
  }, [lines]);
  const change = (next: string, whole: boolean): void => {
    setComposed(null);
    if (next === lines) return; // 変換を取りやめた。書いてある改行も変えない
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
        value={composing ?? lines}
        onChange={({ target, nativeEvent }) => {
          const { isComposing, inputType } = nativeEvent as InputEvent;
          if (isComposing) return setComposed({ text: target.value, over: lines });
          change(target.value, isWholeChange(inputType));
        }}
        onCompositionEnd={({ currentTarget }) => change(currentTarget.value, false)}
        onBlur={() => {
          setComposed(null);
          onLeave();
        }}
        className={`scroll-pane min-h-0 flex-1 resize-none rounded border bg-canvas p-2 font-mono text-xs leading-5 text-ink ${wrong ? 'border-error' : 'border-line'}`}
      />
    </div>
  );
}
