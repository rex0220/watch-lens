import { isSampleId, type SampleId } from '../../samples';

// 作りかけの機構と、その履歴（BLD-07、docs/architecture.md 5.22・AD-50）。動いている機構とは別に持つ。

/** 「元に戻す」で戻れる数 */
export const KEPT = 200;

export interface Draft {
  /** 機構 JSON の文字。読めないものも、そのまま持つ */
  readonly text: string;
  /** 値を並べて比べるモデル。共有された機構を写したときは null */
  readonly against: SampleId | null;
}

export interface Drafts {
  /** 前のもの。古い順。打っている間だけは、打ち始める前に戻ったときのために、KEPT より 1 つ多く持つことがある */
  readonly past: readonly Draft[];
  readonly now: Draft;
  /** 戻したもの。近い順 */
  readonly future: readonly Draft[];
  /** 続けて打っている欄。欄を離れるまでの変更を、1 回とする。打っていなければ null */
  readonly typing: string | null;
}

/** 貼り付けなど、それだけで 1 回と数える変更（`InputEvent` の inputType） */
const WHOLE_CHANGES: readonly string[] = ['insertFromPaste', 'insertFromDrop', 'insertReplacementText', 'deleteByCut', 'deleteByDrag'];
export const isWholeChange = (inputType: string): boolean => WHOLE_CHANGES.includes(inputType);

export const beginDrafts = (now: Draft): Drafts => ({ past: [], now, future: [], typing: null });
const kept = (past: readonly Draft[]): readonly Draft[] => past.slice(-KEPT);
const same = (a: Draft | undefined, b: Draft): boolean => a?.text === b.text && a.against === b.against;

/** 変える。typing は、打っている欄の名前。貼り付け・写す・ファイル・ボタンなど、それだけで 1 回のものは省く */
export function changeDraft(drafts: Drafts, next: Draft, typing: string | null = null): Drafts {
  const { past, now } = drafts;
  if (same(now, next)) return typing === null ? leaveField(drafts) : drafts;
  if (typing === null || typing !== drafts.typing) return { past: typing === null ? kept([...past, now]) : [...kept(past), now], now: next, future: [], typing };
  // 打ち始める前と同じになったら、変えなかったことにする
  return same(past.at(-1), next) ? { past: past.slice(0, -1), now: next, future: [], typing: null } : { past, now: next, future: [], typing };
}

/** 欄を離れた。この後に打つものは、別の 1 回になる */
export const leaveField = (drafts: Drafts): Drafts => (drafts.typing === null ? drafts : { ...drafts, past: kept(drafts.past), typing: null });

export function undoDraft({ past, now, future }: Drafts): Drafts {
  const before = past.at(-1);
  return before === undefined ? { past, now, future, typing: null } : { past: kept(past).slice(0, -1), now: before, future: [now, ...future], typing: null };
}

export function redoDraft(drafts: Drafts): Drafts {
  const { past, now, future } = drafts;
  const [next, ...rest] = future;
  return next === undefined ? leaveField(drafts) : { past: [...past, now], now: next, future: rest, typing: null };
}

/** ブラウザーに覚える形の版 */
const SAVED = 1;
export interface Saved {
  readonly draft: Draft;
  /** 書いた順の番号。どのタブも、保存してあるものより 1 つ大きい番号で書く */
  readonly turn: number;
}
export const savedText = ({ draft: { text, against }, turn }: Saved): string => JSON.stringify({ v: SAVED, turn, against, text });
/** 覚えた作りかけを読む。読めないか、知らない版なら null。中の機構 JSON は、読めないものも、そのまま返す */
export function readSaved(written: string): Saved | null {
  let saved: unknown;
  try {
    saved = JSON.parse(written);
  } catch {
    return null;
  }
  if (typeof saved !== 'object' || saved === null) return null;
  const { v, turn, against, text } = saved as Readonly<Record<string, unknown>>;
  if (v !== SAVED || typeof text !== 'string') return null;
  return { draft: { text, against: typeof against === 'string' && isSampleId(against) ? against : null }, turn: typeof turn === 'number' && Number.isSafeInteger(turn) && turn > 0 ? turn : 0 };
}
