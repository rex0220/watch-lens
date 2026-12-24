import { useCallback, useEffect, useState } from 'react';
import { createTicker } from '../sound/ticker';
import { recall, remember } from './settings';
import type { Watch } from './use-player';

/**
 * チクタクの音（UI-11）。「眺める」の間だけ鳴らす。初めは切っておき、選んだら覚える。
 * 戻り値は、入っているかと、切り替える関数。
 */
export function useTicker(enjoying: boolean, watch: Watch): readonly [on: boolean, toggle: () => void] {
  const [on, setOn] = useState(() => recall('sound') === 'on');
  const [ticker] = useState(createTicker);
  const active = enjoying && on;

  useEffect(() => {
    if (!active) return;
    // ブラウザーは、利用者が何か押すまで音を出させない。前に入れていた人にも、次に押したときから鳴らす
    const unlock = (): void => ticker.unlock();
    unlock();
    const hide = (): void => {
      if (document.hidden) ticker.cancel();
    };
    document.addEventListener('click', unlock);
    document.addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', hide);
    const leave = watch((_, player, operated) => {
      if (!document.hidden) ticker.follow(player, operated);
    });
    return () => {
      document.removeEventListener('click', unlock);
      document.removeEventListener('keydown', unlock);
      document.removeEventListener('visibilitychange', hide);
      leave();
      ticker.cancel();
    };
  }, [active, ticker, watch]);

  // 「眺める」から離れたら、音の部品も閉じる。次に入ったときに作り直す
  useEffect(() => () => ticker.close(), [ticker]);

  const toggle = useCallback((): void => {
    if (!on) ticker.unlock();
    remember('sound', on ? 'off' : 'on');
    setOn(!on);
  }, [on, ticker]);
  return [on, toggle];
}
