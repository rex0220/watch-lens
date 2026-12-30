import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useReducer, useState } from 'react';
import type { Movement, Pose } from '../../engine';
import type { Drawn } from '../model/demo';
import { createPace, type Pace } from '../model/pace';
import { createPlayer, type MechanicalPlayer, type Opening, type Player, type QuartzPlayer } from '../model/player';

// ブラウザーの描画の時刻と、再生の状態（model/player.ts）をつなぐ。
// 動く部品は、描画のたびに React を通さず書き換える（AD-14）。文字と表は、Run の間は毎秒 10 回まで描き直す。
// 現在時刻を読むのは、このファイルだけ（ENG-02・5.4）。
// 時計を進める描画の輪は、再生の状態ごとに 1 つの値（runner）に持つ（AD-52）。画面につないでいるのは、ふだんは 1 つだけで、デモでモデルが替わる間だけ、前の時計も続けて動かす。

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
  /** 針をいまの現地の時刻に合わせ、実時間で動かす（UI-10）。ストップウォッチでは、何もしない */
  readonly sync: () => void;
  readonly watch: Watch;
  /** 再生の状態を作り直す。前の描画の予約は捨てる。速さは、機構の種類が同じなら保ち、違えば、替えた先の初めの値にする（5.21）。timed（「眺める」か）は、省けば保つ。live なら、針を合わせて動かす（5.5） */
  readonly open: (movement: Movement, options?: { readonly opening?: Opening | undefined; readonly live?: boolean; readonly timed?: boolean | undefined }) => void;
}

/** 機械式だけの欄（「試す」の、故障とタイムグラファー）に渡すもの */
export interface MechanicalHandle extends PlayerHandle {
  readonly player: MechanicalPlayer;
}
/** クオーツだけの欄（「試す」の、実験とパルスの記録）に渡すもの */
export interface QuartzHandle extends PlayerHandle {
  readonly player: QuartzPlayer;
}

/** 現地の 0 時からのミリ秒。now は `Date.now()` */
const timeOfDay = (now: number): number => {
  const date = new Date(now);
  return ((date.getHours() * 60 + date.getMinutes()) * 60 + date.getSeconds()) * 1000 + date.getMilliseconds();
};

/** 1 つの再生の状態と、それを進める描画の輪（AD-52） */
export interface Runner {
  readonly player: Player;
  readonly pace: Pace;
  readonly watch: Watch;
  readonly draw: (operated: boolean) => void;
  /** 動いていれば、輪を始める。もう回っているときと、画面につないでいないときは、何もしない */
  readonly start: () => void;
  /** 画面につなぎ、動いていれば輪を始める。refresh は、文字と表を描き直す関数。戻り値は、離す関数で、描画の予約も捨てる */
  readonly attach: (refresh: () => void) => () => void;
  /** 描画のたびに、時計を進めて描いた後に 1 度だけ知らせる。知らせる相手は 1 つ。戻り値は、やめる関数 */
  readonly follow: (tell: (drawn: Drawn) => void) => () => void;
}

function createRunner(player: Player, pace: Pace): Runner {
  const draws = new Set<Draw>();
  let frame = 0;
  let refresh: (() => void) | null = null;
  let tell: ((drawn: Drawn) => void) | null = null;

  const draw = (operated: boolean): void => {
    const { pose } = player;
    for (const each of draws) each(pose, player, operated);
  };
  const start = (): void => {
    if (frame !== 0 || refresh === null || !player.moving) return;
    let shown = performance.now();
    pace.start(shown);
    const next = (now: number): void => {
      const deadline = performance.now() + BUDGET;
      const { behind } = player;
      pace.draw(Date.now(), now, () => performance.now() < deadline);
      draw(false);
      const stopped = !player.moving;
      const { motion } = player;
      const often = motion === 'run' || motion === 'live' || motion === 'skip';
      if (!often || now - shown >= REFRESH_INTERVAL) {
        shown = now;
        refresh?.();
      }
      frame = stopped ? 0 : requestAnimationFrame(next);
      // 次の予約の後に知らせる。知らせを受けて、この輪が画面から離されることもある
      tell?.({ at: now, behind: behind || player.behind, stopped: player.stopped !== null });
    };
    frame = requestAnimationFrame(next);
  };

  return {
    player,
    pace,
    draw,
    start,
    watch: (each) => {
      draws.add(each);
      each(player.pose, player, true);
      return () => draws.delete(each);
    },
    attach: (given) => {
      refresh = given;
      start();
      return () => {
        refresh = null;
        cancelAnimationFrame(frame);
        frame = 0;
      };
    },
    follow: (given) => {
      tell = given;
      return () => {
        if (tell === given) tell = null;
      };
    },
  };
}

interface Start {
  readonly opening?: Opening | undefined;
  readonly live?: boolean | undefined;
  readonly timed?: boolean | undefined;
}
/** 再生の状態を作る。before は、前の時計。live なら、針を合わせて動かす */
function begin(movement: Movement, { opening, live = false, timed = false }: Start, before?: Player): Runner {
  const made = createPlayer(movement, { opening });
  if (made.kind === before?.kind) made.setSpeed(before.speed);
  made.setTimed(timed);
  const now = Date.now();
  if (live) made.sync(timeOfDay(now), false); // 合わせる動きは見せない
  return createRunner(made, createPace(made, now));
}

/** first は、初めの時計と、その開き方 */
export function usePlayer(first: () => Start & { readonly movement: Movement }): PlayerHandle & { readonly runner: Runner } {
  const [runner, setRunner] = useState((): Runner => {
    const { movement, ...start } = first();
    return begin(movement, start);
  });
  const { player, watch } = runner;
  const [, refresh] = useReducer((count: number) => count + 1, 0);

  const act = useCallback(
    (change: (player: Player) => void): void => {
      // 押したときまでの時間を進め切れなければ、Pause と「ストップ」のほかは効かない（5.4・5.16）
      const now = performance.now();
      runner.pace.operate(Date.now(), now, () => performance.now() < now + BUDGET);
      change(runner.player);
      runner.draw(true);
      refresh();
      runner.start();
    },
    [runner],
  );

  const sync = useCallback((): void => act((target) => target.sync(timeOfDay(runner.pace.reached))), [act, runner]);

  const open = useCallback<PlayerHandle['open']>(
    (movement, { opening, live, timed = player.timed } = {}) => setRunner(begin(movement, { opening, live, timed }, player)),
    [player],
  );

  // 画面が消えたとき、再生の状態を作り直したときは、前の描画の予約を捨てる
  useEffect(() => runner.attach(refresh), [runner]);

  // OS で「視差効果を減らす」を選んでいる人には、Step と巻く動きを省いて結果だけを出す
  useEffect(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    player.setAnimated(!calm.matches);
    // 途中で変えたら、動いているものを終えて、図とボタンも描き直す
    const apply = (): void => act((target) => target.setAnimated(!calm.matches));
    calm.addEventListener('change', apply);
    return () => calm.removeEventListener('change', apply);
  }, [player, act]);

  return { player, act, sync, watch, open, runner };
}
