import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { Movement, Pose } from '../../engine';
import { createPlayer, type Player } from '../model/player';

// ブラウザーの描画の時刻と、再生の状態（model/player.ts）をつなぐ。
// 動く部品は、描画のたびに React を通さず書き換える（AD-14）。文字と表は、Run の間は毎秒 10 回まで描き直す。

/** 1 回の描画で進める時間の上限（秒）。ほかのタブから戻ったときに、一気に進めない */
const MAX_FRAME = 0.1;
/** Run の間に、文字と表を描き直す間隔（ミリ秒） */
const REFRESH_INTERVAL = 100;
/** まとめて進めるとき、1 回の描画で計算に使う時間（ミリ秒） */
const SKIP_BUDGET = 12;

type Draw = (pose: Pose) => void;
/** 姿が変わるたびに呼ぶ関数を登録する。登録したときにも 1 回呼ぶ。戻り値は、登録をやめる関数 */
type Watch = (draw: Draw) => () => void;

export const PoseContext = createContext<Watch>(() => () => {});

/** 姿が変わるたびに draw を呼ぶ。 */
export function usePose(draw: Draw): void {
  const watch = useContext(PoseContext);
  useLayoutEffect(() => watch(draw), [watch, draw]);
}

export interface PlayerHandle {
  readonly player: Player;
  /** 操作する。動きが始まれば、描画のたびに進める */
  readonly act: (change: (player: Player) => void) => void;
  readonly watch: Watch;
}

export function usePlayer(movement: Movement): PlayerHandle {
  const [player] = useState(() => createPlayer(movement));
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const draws = useRef(new Set<Draw>());
  const frame = useRef(0);

  const draw = useCallback((): void => {
    const { pose } = player;
    for (const each of draws.current) each(pose);
  }, [player]);

  const start = useCallback((): void => {
    if (frame.current !== 0 || player.motion === 'idle') return;
    let before = performance.now();
    let shown = before;
    const next = (now: number): void => {
      const elapsed = Math.min(Math.max(now - before, 0) / 1000, MAX_FRAME);
      before = now;
      const deadline = performance.now() + SKIP_BUDGET;
      player.advance(elapsed, () => performance.now() < deadline);
      draw();
      const stopped = player.motion === 'idle';
      const slow = player.motion === 'run' || player.motion === 'skip';
      if (!slow || now - shown >= REFRESH_INTERVAL) {
        shown = now;
        refresh();
      }
      frame.current = stopped ? 0 : requestAnimationFrame(next);
    };
    frame.current = requestAnimationFrame(next);
  }, [player, draw]);

  const act = useCallback(
    (change: (player: Player) => void): void => {
      change(player);
      draw();
      refresh();
      start();
    },
    [player, draw, start],
  );

  const watch = useCallback<Watch>(
    (each) => {
      draws.current.add(each);
      each(player.pose);
      return () => draws.current.delete(each);
    },
    [player],
  );

  // 画面が消えたら、描画をやめる
  useEffect(() => {
    start();
    return () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [start]);

  // OS で「視差効果を減らす」を選んでいる人には、Step の動きを省いて結果だけを出す
  useEffect(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const apply = (): void => player.setAnimated(!calm.matches);
    apply();
    calm.addEventListener('change', apply);
    return () => calm.removeEventListener('change', apply);
  }, [player]);

  return { player, act, watch };
}
