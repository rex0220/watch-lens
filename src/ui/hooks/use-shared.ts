import { useCallback, useEffect } from 'react';
import { isSampleId, type SampleId, sampleMovement } from '../../samples';
import { decodeShare, encodeShare, type ShareResult } from '../../share';
import type { Player } from '../model/player';

// 共有 URL と、アドレスの `#` の後ろ（docs/architecture.md 5.9）。

/** アドレスの `#` の後ろを読む。何も書かれていなければ null。 */
export function readAddress(): ShareResult<SampleId> | null {
  const text = location.hash.replace(/^#/, '');
  return text === '' ? null : decodeShare(text, isSampleId, sampleMovement);
}

/** いまの状態の URL。作れなければ null。 */
export function addressOf(sample: SampleId, { record, place }: Player): string | null {
  const text = encodeShare({ sample, state: record.state, place });
  return text === null ? null : `${location.href.split('#')[0]}#${text}`;
}

/** ほかの見本を選んだら、前に開いた URL の値を、アドレスから消す。読み込み直したときに、前の状態へ戻らないようにする。 */
export function clearAddress(): void {
  if (location.hash !== '') history.replaceState(null, '', location.pathname + location.search);
}

/** 開いた後に `#` の後ろが変わったら、知らせる。 */
export function useAddressChange(onChange: (result: ShareResult<SampleId>) => void): void {
  const listen = useCallback((): void => {
    const result = readAddress();
    if (result !== null) onChange(result);
  }, [onChange]);
  useEffect(() => {
    addEventListener('hashchange', listen);
    return () => removeEventListener('hashchange', listen);
  }, [listen]);
}
