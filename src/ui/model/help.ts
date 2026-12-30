import type { Movement } from '../../engine';
import type { HelpStep, HelpTab, HelpTexts, HelpTopic, Language, ScreenRow } from '../../text';
import { isStopwatch, type Layout, type Mode } from './look';

// 使い方の案内の、文によらない決まり（docs/architecture.md 5.18）。文は src/text/help-ja.ts・help-en.ts。

/** タブの順 */
export const HELP_TABS = ['start', 'screen', 'time', 'models', 'parts', 'words'] as const satisfies readonly HelpTab[];

/** 案内の中身を選ぶ、モデルの種類 */
export type HelpModel = 'clock' | 'stopwatch' | 'quartz';
export const helpModel = (movement: Movement): HelpModel => (movement.kind === 'quartz' ? 'quartz' : isStopwatch(movement) ? 'stopwatch' : 'clock');

/** 「はじめに」と題に、どの文を出すか。「作る」はモデルによらない。ほかは、ストップウォッチは表示によらず、クオーツは「試す」だけ別にする */
export const topicOf = (mode: Mode, model: HelpModel): HelpTopic => (mode === 'build' || model === 'clock' ? mode : model === 'quartz' && mode === 'lab' ? 'quartzLab' : model);

/** 「はじめに」の手順。「眺める」では、デモの手順も入れる（5.23）。「学ぶ」へ戻る終わりの手順があれば、その前に */
export function startSteps({ steps, demo }: HelpTexts['start'], mode: Mode, model: HelpModel): readonly HelpStep[] {
  const topic = topicOf(mode, model);
  const plain = steps[topic];
  if (mode !== 'enjoy') return plain;
  const at = plain.length - (topic === 'enjoy' ? 1 : 0);
  return [...plain.slice(0, at), demo, ...plain.slice(at)];
}

const DRAWING = ['views', 'stances', 'layers'] as const satisfies readonly ScreenRow[];

/** 「画面の見かた」に出す行。いまの表示と配置の画面にあるものだけを、並べる順で返す（5.18 の表） */
export function screenRows(mode: Mode, model: HelpModel, layout: Layout): readonly ScreenRow[] {
  const fit = layout === 'fit';
  if (mode === 'build') return ['run', 'undo', 'copy', 'draft', 'contents', 'json', 'ask', 'checks', 'figuresOf', 'files', 'saved'];
  if (model === 'quartz') {
    if (mode === 'enjoy') return ['motorViews', 'stances', 'sound', 'fullscreen', 'demo', 'trialNotice'];
    const shown: readonly ScreenRow[] = ['stage', 'stretch', ...(fit ? (['motorFigures'] as const) : []), 'motor', 'views', 'stances', 'motorLayers', 'clock', 'power'];
    if (mode === 'lab') return ['trial', 'pulses', ...shown, 'uses', 'part', ...(fit ? [] : (['motorForce'] as const)), 'layout'];
    return [...shown, 'part', 'motorForce', 'uses', 'layout'];
  }
  const timing = model === 'stopwatch';
  const button: readonly ScreenRow[] = timing ? ['button'] : [];
  if (mode === 'enjoy') return [...button, 'enjoyViews', 'stances', 'sound', 'fullscreen', 'demo', ...(timing ? [] : (['notice'] as const))];
  const drawings: readonly ScreenRow[] = ['stage', ...(fit ? (['figures'] as const) : []), ...DRAWING];
  if (mode === 'lab') return ['faults', 'timegrapher', 'jumps', ...drawings, 'clock', 'meters', 'energy', 'part', ...(fit ? [] : (['force'] as const)), 'layout'];
  return [...button, ...drawings, timing ? 'timing' : 'clock', 'meters', 'part', 'force', 'energy', 'layout'];
}

/** どの中身かを見分ける値。この 5 つがそろって同じときだけ、読んでいた位置に戻す。source は、機構の出どころ（sourceKey） */
export const helpPlace = (source: string, mode: Mode, layout: Layout, language: Language, tab: HelpTab): string => [source, mode, layout, language, tab].join(' ');

/** 案内の状態。ページを開いている間だけ覚える */
export interface HelpView {
  readonly open: boolean;
  readonly tab: HelpTab;
  /** 閉じたときに読んでいた中身と、そこで上から送っていた量（ピクセル） */
  readonly place: string;
  readonly top: number;
}
export const CLOSED_HELP: HelpView = { open: false, tab: 'start', place: '', top: 0 };

/** 開いたときに、中身を送っておく量。前に閉じたときと違う中身なら、頭から */
export const helpTop = (view: HelpView, place: string): number => (view.place === place ? view.top : 0);

/** タブの上でキーを押したときに、移るタブ。端では、反対の端へ回る。移らないキーなら null */
export function tabAfterKey(tab: HelpTab, key: string): HelpTab | null {
  const last = HELP_TABS.length - 1;
  const at = HELP_TABS.indexOf(tab);
  switch (key) {
    case 'ArrowRight':
      return HELP_TABS[at === last ? 0 : at + 1]!;
    case 'ArrowLeft':
      return HELP_TABS[at === 0 ? last : at - 1]!;
    case 'Home':
      return HELP_TABS[0];
    case 'End':
      return HELP_TABS[last]!;
    default:
      return null;
  }
}

/** 文の部品。name は画面にある名前、code は打つ文字、key はキー */
export interface HelpPart {
  readonly kind: 'text' | 'name' | 'code' | 'key';
  readonly text: string;
}

/** `` `文字` ``、`[名前]`、`{キー}`。`` `…` `` の中の `[` と `{` は、ただの文字 */
const MARK = /`([^`]+)`|\[([^[\]]+)\]|\{([^{}]+)\}/g;

/** 案内の文を、印で部品に分ける。閉じていない印は、ただの文字として残す。HTML としては読まない */
export function helpParts(text: string): readonly HelpPart[] {
  const parts: HelpPart[] = [];
  const push = (kind: HelpPart['kind'], part: string | undefined): void => {
    if (part !== undefined && part !== '') parts.push({ kind, text: part });
  };
  let end = 0;
  for (const { index, 0: whole, 1: code, 2: name, 3: key } of text.matchAll(MARK)) {
    push('text', text.slice(end, index));
    push('code', code);
    push('name', name);
    push('key', key);
    end = index + whole.length;
  }
  push('text', text.slice(end));
  return parts;
}

/** くわしい説明（画面の言語の README） */
export const README_URLS: Readonly<Record<Language, string>> = {
  ja: 'https://github.com/rex0220/watch-lens/blob/main/README.ja.md',
  en: 'https://github.com/rex0220/watch-lens/blob/main/README.md',
};
