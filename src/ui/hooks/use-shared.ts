import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_URL, type OwnRefusal } from '../../share';
import { type Asked, askedDemo, withoutDemo } from '../model/demo';
import type { Figure, Layout } from '../model/look';
import { pack } from '../model/pack';
import type { Player } from '../model/player';
import { type Arrival, arrivalOf, arrive, fresh, ownText, type SharedLook, shareText } from '../model/shared-look';
import { compactOf, type Machine } from '../model/source';

// 共有 URL と、アドレスの `#` の後ろ（docs/architecture.md 5.9・5.19・5.22）。

/** この窓の幅で、「1 画面」に初めに見せる図。狭い窓では、並べると小さすぎる */
const firstFigure = (): Figure => (matchMedia('(min-width: 48rem)').matches ? 'both' : 'watch');
/** 何も書かれていないアドレスの、初めの画面 */
const plain = (): Arrival => arrivalOf(fresh(firstFigure()));

/** ページを開いたときと、開いた後に `#` の後ろが変わったときの、機構と、時計と見え方。機構の入った URL なら、展開した後に届く */
export function readAddress(): Arrival | Promise<Arrival> {
  const text = location.hash.replace(/^#/, '');
  return text === '' ? plain() : arrive(text, firstFigure());
}
/**
 * ページを開いたとき。機構の入った URL だけは、展開し終えてから始める。待つ間に `#` の後ろが変わったら、そちらを読む（まだ、下の useAddressChange が聞いていない）。
 * start には、読んだときの `#` から後ろも渡す。demo は、`?demo` で頼まれたこと。`#` の後ろに何かあれば共有 URL なので、null。初めのアドレスで 1 度だけ決め、待つ間に `#` の後ろが消えても、決め直さない（DEM-10）。
 */
export function openAddress(start: (arrival: Arrival, demo: Asked | null, hash: string) => void): void {
  const demo = location.hash === '' ? askedDemo(location.search) : null;
  const open = (): void => {
    const { hash } = location;
    const read = readAddress();
    if (!(read instanceof Promise)) return start(read, demo, hash);
    void read.then((arrival) => (location.hash === hash ? start(arrival, demo, hash) : open()));
  };
  open();
}
/** すぐに読めるもの。機構の入った URL は、main.tsx が、読み終えてから App に渡す */
export function firstArrival(): Arrival {
  const read = readAddress();
  return read instanceof Promise ? plain() : read;
}

/** URL を作れないわけ。preparing: 機構を縮めているところ、cannot-pack: 縮められないブラウザー */
export type AddressRefusal = OwnRefusal | 'preparing' | 'cannot-pack';
/** いまの状態と見え方の URL。packed は、縮めた機構（usePacked）。モデルなら使わない。作れなければ、そのわけ */
export function addressOf({ source }: Machine, packed: Packed, player: Player, look: SharedLook, layout: Layout): { readonly address: string } | AddressRefusal {
  const figure = firstFigure();
  const [page = ''] = location.href.split('#');
  const query = page.includes('?') ? page.indexOf('?') : page.length;
  const address = (text: string): { readonly address: string } => ({ address: `${page.slice(0, query)}${withoutDemo(page.slice(query))}#${text}` });
  if (source.kind === 'model') {
    const text = shareText(source.id, player, look, figure, layout);
    return text === null ? 'too-far' : address(text);
  }
  if (packed.state !== 'ready') return packed.state;
  const made = ownText(packed.text, player, look, figure, layout);
  if (typeof made === 'string') return made;
  const whole = address(made.text);
  return whole.address.length > MAX_URL ? 'too-large' : whole;
}

/** 縮めた機構。コピーは、押したその場で終えないと、断るブラウザーがあるので、動かし始めたときに縮めておく */
export type Packed = { readonly state: 'preparing' | 'cannot-pack' } | { readonly state: 'ready'; readonly text: string };
const PREPARING: Packed = { state: 'preparing' };
export function usePacked(machine: Machine): Packed {
  const [done, setDone] = useState<{ readonly machine: Machine; readonly packed: Packed } | null>(null);
  useEffect(() => {
    if (machine.source.kind === 'model' || machine.packed !== null) return;
    let wanted = true;
    void pack(compactOf(machine)).then((text) => {
      if (wanted) setDone({ machine, packed: text === null ? { state: 'cannot-pack' } : { state: 'ready', text } });
    });
    return () => {
      wanted = false;
    };
  }, [machine]);
  if (machine.packed !== null) return { state: 'ready', text: machine.packed };
  return done?.machine === machine ? done.packed : PREPARING;
}

/**
 * 開いた後に `#` の後ろが変わったら、知らせる。無くなったとき（ブラウザーの「戻る」など）も。opened は、初めの画面を作るために読んだ、アドレスの `#` から後ろ。onLeave は、読み始める前に呼ぶ。機構の入った URL は、展開し終えるまで届かないので、その間に画面が先へ進まないように。
 * 戻り値は、ほかの機構を選んだときに呼ぶ関数。前に開いた URL の値をアドレスから消し（読み込み直したときに、前の状態へ戻らないように）、まだ届いていない機構は待たない。
 */
export function useAddressChange(opened: string, onLeave: () => void, onChange: (arrival: Arrival) => void): () => void {
  /** 読み込みの番号。いちばん新しいものの結果だけを使う。アドレスの文字では、A → B → A と移ったときに見分けられない */
  const asked = useRef(0);
  /** いまの画面を作るために読んだ、アドレスの `#` から後ろ。同じものは、読み直さない。聞き始める前に変わっていても、知らせが遅れて届いても、1 つの移動では 1 度だけ読む */
  const seen = useRef(opened);
  const listen = useCallback((): void => {
    const { hash } = location;
    if (hash === seen.current) return;
    seen.current = hash;
    const turn = (asked.current += 1);
    onLeave();
    const read = readAddress();
    if (!(read instanceof Promise)) onChange(read);
    else
      void read.then((arrival) => {
        if (turn === asked.current) onChange(arrival);
      });
  }, [onLeave, onChange]);
  useEffect(() => {
    // 聞く前に変わっていたら、いま読む
    listen();
    addEventListener('hashchange', listen);
    return () => removeEventListener('hashchange', listen);
  }, [listen]);
  return useCallback((): void => {
    asked.current += 1;
    if (location.hash !== '') history.replaceState(null, '', location.pathname + location.search);
    seen.current = '';
  }, []);
}
