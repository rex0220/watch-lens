import { useEffect, useRef, useState } from 'react';
import type { Words } from '../model/places';
import { Button } from './Button';

// 利用者が自分の AI に渡す説明と、コピーのボタン（BLD-15、docs/architecture.md 5.22・P59）。ここからは、どこにも送らない。

/** 「コピーしました」を出しておく時間（ミリ秒） */
const NOTICE = 5000;

interface AskPanelProps {
  /** 渡す説明（model/ask.ts） */
  readonly text: string;
  /** 返ってきた JSON を貼るところを開く */
  readonly onPaste: () => void;
  readonly words: Words;
}

export function AskPanel({ text, onPaste, words: { t: { ask: t } } }: AskPanelProps) {
  /** コピーした結果。中身が変わったら、前の知らせは出さない */
  const [last, setLast] = useState<{ readonly text: string; readonly ok: boolean } | null>(null);
  const outcome = last?.text === text ? last : null;
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (outcome?.ok !== true) return;
    const timer = setTimeout(() => setLast(null), NOTICE);
    return () => clearTimeout(timer);
  }, [outcome]);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setLast({ text, ok: true });
    } catch {
      setLast({ text, ok: false });
      field.current?.focus({ preventScroll: true });
      field.current?.select();
    }
  };
  return (
    <div className="flex h-full min-h-60 flex-col gap-2">
      <p className="m-0 text-sm text-ink">{t.note}</p>
      <ol className="m-0 flex list-decimal flex-col gap-0.5 pl-5 text-sm text-muted">
        {t.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void copy()}>{t.copy}</Button>
        <Button onClick={onPaste}>{t.paste}</Button>
        <span role="status" className="text-sm text-changed">
          {outcome === null ? '' : outcome.ok ? t.copied : t.manual}
        </span>
      </div>
      <textarea ref={field} readOnly aria-label={t.label} value={text} spellCheck={false} className="scroll-pane min-h-40 flex-1 resize-none rounded border border-line bg-canvas p-2 font-mono text-xs leading-5 text-ink" />
    </div>
  );
}
