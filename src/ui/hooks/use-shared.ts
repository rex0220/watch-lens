import { useCallback, useEffect } from 'react';
import type { SampleId } from '../../samples';
import type { Figure, Layout } from '../model/look';
import type { Player } from '../model/player';
import { fresh, type Opened, openShared, type SharedLook, shareText } from '../model/shared-look';

// 共有 URL と、アドレスの `#` の後ろ（docs/architecture.md 5.9・5.19）。

/** この窓の幅で、「1 画面」に初めに見せる図。狭い窓では、並べると小さすぎる */
const firstFigure = (): Figure => (matchMedia('(min-width: 48rem)').matches ? 'both' : 'watch');

/** アドレスの `#` の後ろを読む。何も書かれていなければ null。 */
function readAddress(): Opened | null {
  const text = location.hash.replace(/^#/, '');
  return text === '' ? null : openShared(text, firstFigure());
}

/** ページを開いたときと、開いた後に `#` の後ろが変わったときの、時計と見え方。何も書かれていなければ、初めの画面 */
export const firstOpened = (): Opened => readAddress() ?? fresh(firstFigure());

/** いまの状態と見え方の URL。作れなければ null。 */
export function addressOf(sample: SampleId, player: Player, look: SharedLook, layout: Layout): string | null {
  const text = shareText(sample, player, look, firstFigure(), layout);
  return text === null ? null : `${location.href.split('#')[0]}#${text}`;
}

/** ほかの見本を選んだら、前に開いた URL の値を、アドレスから消す。読み込み直したときに、前の状態へ戻らないようにする。 */
export function clearAddress(): void {
  if (location.hash !== '') history.replaceState(null, '', location.pathname + location.search);
}

/** 開いた後に `#` の後ろが変わったら、知らせる。無くなったとき（ブラウザーの「戻る」など）も。 */
export function useAddressChange(onChange: (opened: Opened) => void): void {
  const listen = useCallback((): void => {
    onChange(firstOpened());
  }, [onChange]);
  useEffect(() => {
    addEventListener('hashchange', listen);
    return () => removeEventListener('hashchange', listen);
  }, [listen]);
}
