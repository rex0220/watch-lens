import { useEffect, useState } from 'react';
import type { SampleId } from '../../samples';
import type { Chosen } from '../model/build';
import { beginDrafts, changeDraft, type Draft, type Drafts, leaveField, readSaved, redoDraft, savedText, undoDraft } from '../model/draft';
import type { Made } from '../model/examine';
import { type LayerSets, SPREAD_LAYERS, type View } from '../model/look';
import { jsonOf, type Machine, modelMachine, startingModel } from '../model/source';
import { onWritten, recall, remember } from './settings';

// 作りかけの機構（model/draft.ts）を、画面と、ブラウザーの保存につなぐ（BLD-07・BLD-13、docs/architecture.md 5.22）。
// 表示を替えても残るように、App が 1 つだけ持つ。

const KEY = 'draft';

/** 保存のようす。failed: 書けなかった、unreadable: 前に保存したものを読めない、elsewhere: ほかのタブが書いたので、保存を止めている */
export type Stored = 'ok' | 'failed' | 'unreadable' | 'elsewhere';
/** 「機構の中身」の、いま開いている欄 */
export const TABS = ['parts', 'json', 'ask'] as const;
export type BuildTab = (typeof TABS)[number];

export interface Bench {
  readonly drafts: Drafts;
  readonly stored: Stored;
  readonly tab: BuildTab;
  /** 選んだ部品。null なら「時計ぜんたい」 */
  readonly chosen: Chosen | null;
  readonly view: View;
  readonly layers: LayerSets;
}
export interface DraftBox {
  readonly read: () => Bench;
  readonly subscribe: (listener: () => void) => () => void;
  /** 検査を通った、最後の機構。図に出す */
  readonly last: () => Made | null;
  /** 検査を通った機構を覚える */
  readonly passed: (made: Made) => void;
  /** 「作る」に入る。作りかけが無ければ、保存してあるものか、いまのモデルを写したものから始める */
  readonly enter: (machine: Machine) => void;
  /** 作りかけを変える。typing は、続けて打っている欄（model/draft.ts） */
  readonly change: (next: Draft, typing?: string | null) => void;
  readonly leave: () => void;
  readonly undo: () => void;
  readonly redo: () => void;
  /** 作りかけの機構を、動かした。写しただけのものも、作りかけとして残す */
  readonly settle: () => void;
  /** ファイルを選んだ。戻り値は、その後に、ほかのファイルを選んでいないか。読み終わる順は、選んだ順とは限らない */
  readonly pick: () => () => boolean;
  /** ほかのタブが保存した作りかけを読み込む。「元に戻す」で戻せる */
  readonly adopt: () => void;
  /** このタブの作りかけで、保存したものを置き換える */
  readonly keep: () => void;
  readonly show: (shown: Partial<Pick<Bench, 'tab' | 'chosen' | 'view' | 'layers'>>) => void;
  /** ほかのタブが書いたことを聞く。戻り値は、やめる関数 */
  readonly listen: () => () => void;
}

/** モデルを写した作りかけ */
export const copyOf = (id: SampleId): Draft => ({ text: jsonOf(modelMachine(id)), against: id });

export function createDraftBox(): DraftBox {
  const listeners = new Set<() => void>();
  let last: Made | null = null;
  /** 作りかけがあるか。モデルを写しただけで、まだ何も変えていないものは数えない */
  let begun = false;
  // 作る図では、どの歯車も選べるように、日の裏の層も初めから出す
  let bench: Bench = { drafts: beginDrafts({ text: '', against: null }), stored: 'ok', tab: 'parts', chosen: null, view: 'skeleton', layers: { usual: SPREAD_LAYERS, spread: SPREAD_LAYERS } };
  const put = (next: Partial<Bench>): void => {
    bench = { ...bench, ...next };
    for (const listener of listeners) listener();
  };
  /** このタブが最後に読んだか書いた、保存の中身。これと違うものが保存されていれば、ほかのタブが書いている */
  let known: string | null = null;
  /** 知らせで届いた、ほかのタブの書いたもの。このタブが上書きした後に届くこともあるので、値も持つ */
  let told: string | null = null;
  /** このタブが取り込んだか、承知で置き換えた、ほかのタブの書いたものの番号。これまでの番号の知らせは、遅れて届いただけのもの */
  let taken = 0;
  /** 選んだファイルの数 */
  let picks = 0;
  const turnOf = (text: string | null): number => (text === null ? 0 : (readSaved(text)?.turn ?? 0));
  const newest = (): number => Math.max(...[known, told, recall(KEY)].map(turnOf));
  /** 保存してある、ほかのタブの書いたもの。無ければ null */
  const others = (): string | null => {
    const now = recall(KEY);
    return now === known ? null : now;
  };
  /** 保存してあるものを取り込んだ */
  const take = (text: string | null): void => {
    [known, told, taken] = [text, null, turnOf(text)];
  };
  const write = (draft: Draft): Stored => {
    const text = savedText({ draft, turn: newest() + 1 });
    if (!remember(KEY, text)) return 'failed';
    [known, told] = [text, null];
    return 'ok';
  };
  /** ほかのタブが書いたものを、承知で置き換える */
  const replace = (draft: Draft): Stored => {
    taken = Math.max(taken, turnOf(told), turnOf(others()));
    return write(draft);
  };
  /** 保存する。ほかのタブの知らせがまだ届いていないこともあるので、書く直前に、保存の中身を確かめる */
  const save = (now: Draft): Stored => (others() === null ? write(now) : 'elsewhere');
  /** 履歴を動かす。中身が変わったら、保存する。ほかのタブが書いた後は、どちらを残すか選ぶまで、保存しない */
  const move = (drafts: Drafts): void => {
    if (drafts === bench.drafts) return;
    const changed = drafts.now !== bench.drafts.now;
    if (changed) begun = true;
    put({ drafts, stored: !changed || bench.stored === 'elsewhere' ? bench.stored : save(drafts.now) });
  };
  return {
    read: () => bench,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    last: () => last,
    passed(made) {
      last = made;
    },
    enter(machine) {
      if (begun) return;
      const written = recall(KEY);
      take(written);
      const saved = written === null ? null : readSaved(written);
      begun = saved !== null;
      put({ drafts: beginDrafts(saved?.draft ?? copyOf(startingModel(machine))), stored: written !== null && saved === null ? 'unreadable' : 'ok' });
    },
    change: (next, typing = null) => move(changeDraft(bench.drafts, next, typing)),
    leave: () => move(leaveField(bench.drafts)),
    undo: () => move(undoDraft(bench.drafts)),
    redo: () => move(redoDraft(bench.drafts)),
    settle() {
      begun = true;
    },
    pick() {
      const turn = (picks += 1);
      return () => turn === picks;
    },
    adopt() {
      // 保存してあるものが、いちばん新しい。このタブが上書きしてしまった後なら、知らせで届いたもの
      const theirs = others();
      const saved = readSaved(theirs ?? told ?? '');
      if (saved === null) {
        take(recall(KEY)); // 次に変えたら、読めないものを置き換える
        return put({ stored: 'unreadable' });
      }
      begun = true;
      const drafts = changeDraft(bench.drafts, saved.draft);
      if (theirs === null) return put({ drafts, stored: replace(saved.draft) });
      take(theirs); // もう保存してあるので、書かない。書くと、ほかのタブに知らせが行く
      put({ drafts, stored: 'ok' });
    },
    keep: () => put({ stored: replace(bench.drafts.now) }),
    show: put,
    listen: () =>
      onWritten(KEY, (value) => {
        if (others() === null && turnOf(value) <= taken) return;
        told = value;
        put({ stored: 'elsewhere' });
      }),
  };
}

/** 画面で 1 つだけ使う、作りかけの入れ物 */
export function useDraft(): DraftBox {
  const [box] = useState(createDraftBox);
  useEffect(() => box.listen(), [box]);
  return box;
}
