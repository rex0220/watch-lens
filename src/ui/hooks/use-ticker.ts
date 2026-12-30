import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { createTicker } from '../sound/ticker';
import { isVoice, type Voice } from '../sound/voices';
import { recall, remember } from './settings';
import type { Watch } from './use-player';

interface Sound {
  readonly on: boolean;
  readonly voice: Voice;
  readonly toggle: () => void;
  /** 音の種類を選ぶ。切ってあれば、入れる */
  readonly choose: (voice: Voice) => void;
}

/**
 * 音を待たせているか（DEM-10）。`?demo` で開いたページ（waits）では、どこかで初めの click か keydown を受けるまで、音の部品を作らない。開いただけの音を許すブラウザーでも、鳴らさないため。
 * ページに 1 つだけ持つ。デモが止まっても、モデルが替わっても、終わらない。
 */
export function useQuiet(waits: boolean): RefObject<boolean> {
  const quiet = useRef(waits);
  useEffect(() => {
    // どのボタンの働きよりも、先に受ける
    const wake = (): void => {
      quiet.current = false;
      leave();
    };
    const leave = (): void => {
      document.removeEventListener('click', wake, true);
      document.removeEventListener('keydown', wake, true);
    };
    if (!quiet.current) return;
    document.addEventListener('click', wake, true);
    document.addEventListener('keydown', wake, true);
    return leave;
  }, []);
  return quiet;
}

/** チクタクの音（UI-11）。「眺める」の間だけ鳴らす。初めは切っておき、入り切りと種類は、選んだら覚える。quiet の間は、入れてあっても待つ */
export function useTicker(enjoying: boolean, watch: Watch, quiet: RefObject<boolean>): Sound {
  const [on, setOn] = useState(() => recall('sound') === 'on');
  const [voice, setVoice] = useState<Voice>(() => {
    const saved = recall('voice');
    return isVoice(saved) ? saved : 'wrist';
  });
  const [ticker] = useState(() => {
    const made = createTicker();
    made.choose(voice);
    return made;
  });
  const active = enjoying && on;

  useEffect(() => {
    if (!active) return;
    // ブラウザーは、利用者が何か押すまで音を出させない。前に入れていた人にも、次に押したときから鳴らす
    const unlock = (): void => ticker.unlock();
    if (!quiet.current) unlock();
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
  }, [active, ticker, watch, quiet]);

  // 「眺める」から離れたら、音の部品も閉じる。次に入ったときに作り直す
  useEffect(() => () => ticker.close(), [ticker]);

  const turn = useCallback(
    (next: boolean): void => {
      if (next) ticker.unlock();
      remember('sound', next ? 'on' : 'off');
      setOn(next);
    },
    [ticker],
  );
  const choose = useCallback(
    (next: Voice): void => {
      ticker.choose(next);
      remember('voice', next);
      setVoice(next);
      turn(true);
    },
    [ticker, turn],
  );
  return { on, voice, toggle: () => turn(!on), choose };
}
