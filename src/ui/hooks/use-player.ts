import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { Movement, Pose } from '../../engine';
import { createPlayer, type Opening, type Player } from '../model/player';

// ブラウザーの描画の時刻と、再生の状態（model/player.ts）をつなぐ。
// 動く部品は、描画のたびに React を通さず書き換える（AD-14）。文字と表は、Run の間は毎秒 10 回まで描き直す。
// 現在時刻を読むのは、このファイルだけ（ENG-02・5.4）。

/** 1 回の描画で進める時間の上限（秒）。ほかのタブから戻ったときに、一気に進めない。実時間では使わない */
const MAX_FRAME = 0.1;
/** Run の間に、文字と表を描き直す間隔（ミリ秒） */
const REFRESH_INTERVAL = 100;
/** まとめて進めるときと追い付くとき、1 回の描画で計算に使う時間（ミリ秒） */
const BUDGET = 12;

/** operated は、操作の直後の描画か。時間が進んだだけなら false */
type Draw = (pose: Pose, player: Player, operated: boolean) => void;
/** 姿が変わるたびに呼ぶ関数を登録する。登録したときにも 1 回呼ぶ。戻り値は、登録をやめる関数 */
export type Watch = (draw: Draw) => () => void;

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
  /** 針をいまの現地の時刻に合わせ、実時間で動かす（UI-10） */
  readonly sync: () => void;
  readonly watch: Watch;
  /** 再生の状態を作り直す。前の描画の予約は捨て、速さは保つ。実時間で動いていて keepLive なら、合わせ直して動かす（5.5） */
  readonly open: (movement: Movement, options?: { readonly opening?: Opening | undefined; readonly keepLive?: boolean }) => void;
}

/** 現地の 0 時からのミリ秒 */
const timeOfDay = (date: Date): number => ((date.getHours() * 60 + date.getMinutes()) * 60 + date.getSeconds()) * 1000 + date.getMilliseconds();

export function usePlayer(first: () => { readonly movement: Movement; readonly opening?: Opening | undefined }): PlayerHandle {
  const [player, setPlayer] = useState(() => {
    const { movement, opening } = first();
    return createPlayer(movement, { opening });
  });
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const draws = useRef(new Set<Draw>());
  const frame = useRef(0);
  /** 実時間で、ここまで進めた時刻（`Date.now()`） */
  const reached = useRef(0);

  const draw = useCallback(
    (operated: boolean): void => {
      const { pose } = player;
      for (const each of draws.current) each(pose, player, operated);
    },
    [player],
  );

  /** 実時間で動いているとき、前に進めてから過ぎた秒数。パソコンの時計が戻されたら 0（AD-17） */
  const passed = useCallback((): number => {
    const now = Date.now();
    const seconds = Math.max(0, now - reached.current) / 1000;
    reached.current = now;
    return seconds;
  }, []);

  const start = useCallback((): void => {
    if (frame.current !== 0 || !player.moving) return;
    let before = performance.now();
    let shown = before;
    const next = (now: number): void => {
      const elapsed = Math.min(Math.max(now - before, 0) / 1000, MAX_FRAME);
      before = now;
      const deadline = performance.now() + BUDGET;
      player.advance(player.motion === 'live' ? passed() : elapsed, () => performance.now() < deadline);
      draw(false);
      const stopped = !player.moving;
      const { motion } = player;
      const often = motion === 'run' || motion === 'live' || motion === 'skip';
      if (!often || now - shown >= REFRESH_INTERVAL) {
        shown = now;
        refresh();
      }
      frame.current = stopped ? 0 : requestAnimationFrame(next);
    };
    frame.current = requestAnimationFrame(next);
  }, [player, draw, passed]);

  const act = useCallback(
    (change: (player: Player) => void): void => {
      // 実時間で動いていれば、押したときまでの時間を進め切ってから操作する。進め切れなければ、Pause のほかは効かない（5.4）
      if (player.motion === 'live') {
        const deadline = performance.now() + BUDGET;
        player.advance(passed(), () => performance.now() < deadline);
      }
      change(player);
      draw(true);
      refresh();
      start();
    },
    [player, draw, start, passed],
  );

  const syncNow = useCallback((target: Player): void => {
    const date = new Date();
    reached.current = date.getTime();
    target.sync(timeOfDay(date));
  }, []);
  const sync = useCallback((): void => act(syncNow), [act, syncNow]);

  const open = useCallback<PlayerHandle['open']>(
    (movement, { opening, keepLive = false } = {}) => {
      const made = createPlayer(movement, { opening });
      made.setSpeed(player.speed);
      if (keepLive && player.motion === 'live') syncNow(made);
      setPlayer(made);
    },
    [player, syncNow],
  );

  const watch = useCallback<Watch>(
    (each) => {
      draws.current.add(each);
      each(player.pose, player, true);
      return () => draws.current.delete(each);
    },
    [player],
  );

  // 画面が消えたとき、再生の状態を作り直したときは、前の描画の予約を捨てる
  useEffect(() => {
    start();
    return () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [start]);

  // OS で「視差効果を減らす」を選んでいる人には、Step と巻く動きを省いて結果だけを出す
  useEffect(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const apply = (): void => player.setAnimated(!calm.matches);
    apply();
    calm.addEventListener('change', apply);
    return () => calm.removeEventListener('change', apply);
  }, [player]);

  return { player, act, sync, watch, open };
}
