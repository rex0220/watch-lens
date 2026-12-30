import { type KeyboardEvent, memo, type PointerEvent, useEffect, useId, useRef } from 'react';
import { HELP_TEXTS, type HelpRow, type HelpSection, type HelpTab, type HelpTexts, type Language } from '../../text';
import { HELP_TABS, type HelpModel, helpParts, README_URLS, screenRows, startSteps, tabAfterKey, topicOf } from '../model/help';
import type { Layout, Mode } from '../model/look';

// 使い方の案内のダイアログ（HLP-01〜05、docs/architecture.md 5.18）。
// ブラウザーの `<dialog>` を `showModal()` で開く（AD-31）。後ろの操作を止めることと、Esc で閉じることは、ブラウザーに任せる。

/** 印の付いた文 */
function Marked({ text }: { readonly text: string }) {
  return helpParts(text).map(({ kind, text: part }, index) => {
    switch (kind) {
      case 'text':
        return part;
      case 'name':
        return (
          <strong key={index} className="font-semibold text-accent">
            {part}
          </strong>
        );
      case 'code':
        return (
          <code key={index} className="rounded bg-raised px-1 py-px font-mono wrap-anywhere">
            {part}
          </code>
        );
      case 'key':
        return (
          <kbd key={index} className="rounded border border-b-2 border-line px-1 font-mono text-xs">
            {part}
          </kbd>
        );
    }
  });
}

/** 名前と説明の並び。狭い窓では、名前の下に説明を置く */
function Rows({ rows }: { readonly rows: readonly HelpRow[] }) {
  return (
    <dl className="m-0">
      {rows.map(([name, text, look]) => (
        <div key={name} className="grid gap-x-4 border-t border-raised py-1.5 sm:grid-cols-[13rem_minmax(0,1fr)]">
          <dt className="font-semibold">
            <Marked text={name} />
          </dt>
          <dd className="m-0">
            <Marked text={text} />
            {look === undefined ? null : (
              <p className="m-0 mt-0.5 text-muted">
                <Marked text={look} />
              </p>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const Sections = ({ sections }: { readonly sections: readonly HelpSection[] }) =>
  sections.map(({ heading, rows, note }) => (
    <section key={heading} className="mt-4 first:mt-0">
      <h3 className="m-0 mb-1.5 font-semibold text-muted">{heading}</h3>
      <Rows rows={rows} />
      {note === undefined ? null : (
        <p className="m-0 mt-2 text-muted">
          <Marked text={note} />
        </p>
      )}
    </section>
  ));

/** 「はじめに」: 番号の付いた手順と、補足 */
function Start({ start, mode, model }: { readonly start: HelpTexts['start']; readonly mode: Mode; readonly model: HelpModel }) {
  const topic = topicOf(mode, model);
  return (
    <>
      <p className="m-0 mb-3">
        <Marked text={start.intro[topic]} />
      </p>
      {topic === 'enjoy' ? null : (
        <p className="m-0 mb-3 text-muted">
          <Marked text={start.before[topic]} />
        </p>
      )}
      {/* 印の無い並びを、並びとして読み上げないブラウザーがあるので、role を書く。番号は、並びの順で伝わる */}
      <ol role="list" className="m-0 list-none p-0">
        {startSteps(start, mode, model).map(([action, result], index) => (
          <li key={action} className="flex gap-3 border-t border-raised py-1.5">
            <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-raised font-semibold">
              {index + 1}
            </span>
            <div className="min-w-0">
              <p className="m-0 font-semibold">
                <Marked text={action} />
              </p>
              <p className="m-0 text-muted">
                <Marked text={result} />
              </p>
            </div>
          </li>
        ))}
      </ol>
      <ul className="m-0 mt-3 list-disc border-t border-line pt-3 pl-5 text-muted">
        {start.notes.map((note) => (
          <li key={note}>
            <Marked text={note} />
          </li>
        ))}
      </ul>
    </>
  );
}

interface HelpDialogProps {
  readonly mode: Mode;
  /** モデルの種類 */
  readonly model: HelpModel;
  readonly layout: Layout;
  readonly language: Language;
  readonly tab: HelpTab;
  /** どの中身かを見分ける値（`helpPlace`）。変わったら、頭から見せる */
  readonly place: string;
  /** 開いたときに、中身を送っておく量（ピクセル） */
  readonly startTop: number;
  readonly onTab: (tab: HelpTab) => void;
  /** 閉じたら、すぐに 1 回だけ呼ぶ。top は、そのときに送っていた量 */
  readonly onClose: (place: string, top: number) => void;
}

function Content({ mode, model, layout, language, tab }: Pick<HelpDialogProps, 'mode' | 'model' | 'layout' | 'language' | 'tab'>) {
  const { start, screen, ...sections } = HELP_TEXTS[language];
  if (tab === 'start') return <Start start={start} mode={mode} model={model} />;
  if (tab !== 'screen') return <Sections sections={sections[tab]} />;
  const rows = screenRows(mode, model, layout).map((id): HelpRow => {
    const [name, text] = screen.rows[id];
    return [typeof name === 'string' ? name : name[layout], text];
  });
  return (
    <>
      <p className="m-0 mb-3">
        <Marked text={screen.intro} />
      </p>
      <Rows rows={rows} />
    </>
  );
}

/** ダイアログの四角の外（後ろの幕）か。指とペンでは、離した出来事が、押した所の要素に届くので、要素では見分けられない */
function isOutside({ currentTarget, clientX, clientY }: PointerEvent<HTMLDialogElement>): boolean {
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect();
  return clientX < left || clientX >= right || clientY < top || clientY >= bottom;
}

/**
 * 使い方の案内。描かれたら開き、閉じたら onClose を呼ぶので、親が外す。
 * 数値の表は毎秒 10 回まで描き直すので、`memo` で包む。渡すのは、文字・真偽値・数と、描くたびに変わらない関数だけにする。
 */
export const HelpDialog = memo(function HelpDialog({ mode, model, layout, language, tab, place, startTop, onTab, onClose }: HelpDialogProps) {
  const texts = HELP_TEXTS[language];
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const firstTop = useRef(startTop);
  /** 開いたことがあるか。閉じた後に中身が替わっても、また開かないようにする */
  const opened = useRef(false);
  /** 読んでいる所。閉じた後は 0 と読めるので、送るたびに覚える */
  const reading = useRef({ place, top: startTop });
  /** 押した所も離した所も、四角の外だったか */
  const outside = useRef(false);
  const finished = useRef(false);

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    if (reading.current.place !== place) reading.current = { place, top: 0 };
    // StrictMode は、この処理を 2 回行う。後始末では閉じない（閉じると close が来て、親が外す）
    const opening = !opened.current;
    opened.current = true;
    if (opening) {
      element.showModal();
      if (panel.current !== null) panel.current.scrollTop = firstTop.current;
    }
    // 開いたまま中身が替わって、フォーカスのあった所が無くなったときも、選んでいるタブに置く
    if (opening || !element.contains(document.activeElement)) element.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }, [place]);

  /** 閉じて、すぐに親に知らせる。close の出来事は後から届くので、待つと、その間に画面が替わって、また開くことがある */
  const finish = (): void => {
    if (finished.current) return;
    finished.current = true;
    // 送った直後は、scroll の出来事がまだ届いていないことがある。開いているうちに、いまの所を読む
    const top = dialog.current?.open === true && panel.current !== null ? panel.current.scrollTop : reading.current.top;
    dialog.current?.close();
    onClose(place, top);
  };
  const moveByKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = tabAfterKey(tab, event.key);
    if (next === null) return;
    event.preventDefault();
    onTab(next);
    event.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}title`}
      // 大きさは、中身によらない。余白と枠は付けず、中の箱が全体を覆う（この要素の四角の外が、後ろの幕になる）
      className="m-auto h-[min(44rem,calc(100dvh-2rem))] max-h-none w-[min(56rem,calc(100vw-2rem))] max-w-none bg-transparent p-0 text-ink backdrop:bg-canvas/80"
      // cancel は Esc。close は、ほかの道で閉じたときに、親の状態だけが開いたまま残らないようにするため
      onCancel={finish}
      onClose={finish}
      onPointerDown={(event) => {
        if (event.isPrimary) outside.current = isOutside(event);
      }}
      onPointerUp={(event) => {
        if (event.isPrimary) outside.current &&= isOutside(event);
      }}
      onClick={(event) => {
        // 中で押して外で離したクリック（文字を選んだときなど）も、この要素に届く
        if (event.target === event.currentTarget && outside.current) finish();
      }}
    >
      {/* ふだん送るのは中身だけ。窓がとても低いときは、箱ごと送る */}
      <div className="flex h-full flex-col overflow-x-hidden overflow-y-auto overscroll-contain rounded-lg border border-line bg-panel text-sm leading-relaxed">
        <div className="flex shrink-0 items-center justify-between gap-3 py-2 pr-3 pl-4">
          <h2 id={`${id}title`} className="m-0 text-base font-bold">
            {texts.titles[topicOf(mode, model)]}
          </h2>
          <button type="button" aria-label={texts.close} title={texts.close} onClick={finish} className="size-7.5 shrink-0 rounded text-lg leading-none text-muted hover:bg-raised hover:text-ink">
            ×
          </button>
        </div>
        <div role="tablist" aria-label={texts.tabList} className="flex shrink-0 flex-wrap gap-1 border-b border-line px-3 pb-2">
          {HELP_TABS.map((key) => {
            const selected = key === tab;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                id={`${id}${key}`}
                data-tab={key}
                aria-selected={selected}
                aria-controls={`${id}panel`}
                tabIndex={selected ? 0 : -1}
                onClick={({ currentTarget }) => {
                  onTab(key);
                  // クリックではボタンにフォーカスが移らないブラウザーでも、続けて ← → で替えられるようにする
                  currentTarget.focus();
                }}
                onKeyDown={moveByKey}
                className={`rounded px-2.5 py-1 font-semibold whitespace-nowrap ${selected ? 'bg-raised text-ink shadow-[inset_0_-2px_0_var(--color-accent)]' : 'text-muted hover:bg-raised hover:text-ink'}`}
              >
                {texts.tabs[key]}
              </button>
            );
          })}
        </div>
        {/* 中身が替わったら、箱から作り直して、頭に戻す。キーボードでも送れるように、フォーカスを受ける */}
        <div
          key={place}
          ref={panel}
          role="tabpanel"
          id={`${id}panel`}
          aria-labelledby={`${id}${tab}`}
          tabIndex={0}
          onScroll={({ currentTarget }) => {
            if (dialog.current?.open === true) reading.current = { place, top: currentTarget.scrollTop };
          }}
          className="relative min-h-32 flex-1 overflow-auto overscroll-contain px-4 py-3 focus-visible:-outline-offset-2"
        >
          <Content mode={mode} model={model} layout={layout} language={language} tab={tab} />
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line px-4 py-2">
          <a href={README_URLS[language]} target="_blank" rel="noopener noreferrer" className="text-accent underline">
            {texts.links.readme}
            <span className="sr-only">{` ${texts.links.newTab}`}</span>
          </a>
          <button type="button" onClick={finish} className="ml-auto rounded border border-line px-3 py-1 hover:bg-raised">
            {texts.close}
          </button>
        </div>
      </div>
    </dialog>
  );
});
