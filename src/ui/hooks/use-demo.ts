import { type RefObject, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Faults, Movement } from '../../engine';
import type { SampleId } from '../../samples';
import type { Text } from '../../text';
import { type Asked, createCounter, type Drawn, firstFacing, FIRST_INTERVAL, firstSpot, type Interval, intervalOf, nextSpot, SCENES, type Spot } from '../model/demo';
import type { EnjoyView } from '../model/look';
import { recall, remember } from './settings';
import { animated, createTurn, type Turn } from './use-orbit';
import type { Runner } from './use-player';

// 「眺める」のデモ（DEM-01〜11、docs/architecture.md 5.23）。次に何をするかは model/demo.ts が決め、ここでは、時計の輪・図・画面につなぐ。

/** 「眺める」の図 1 枚を描くのに要るもの */
export interface Picture {
  readonly runner: Runner;
  readonly movement: Movement;
  readonly faults: Faults | undefined;
  readonly view: EnjoyView;
  readonly turn: Turn;
  /** その機構の種類の文 */
  readonly text: Text;
}
/** 図の層。key が同じ間は、役目が替わっても、図を作り直さない */
export interface Layer {
  readonly key: string;
  readonly picture: Picture;
}

export interface Demo {
  readonly on: boolean;
  readonly interval: Interval;
  /** `?demo` の間隔の書き方が違うか。デモが止まるまで知らせる */
  readonly wrong: boolean;
  /** 間隔を選ぶ。覚える。デモは続け、いまの場面の初めから数え直す */
  readonly choose: (interval: Interval) => void;
  /** 始める。model は、いまの、公開しているモデル。ほかの機構なら null */
  readonly start: (model: SampleId | null) => void;
  /** 自動の切り替えをやめる。時計と音と、いまの図は、そのまま */
  readonly stop: () => void;
  /** いまの図の層 */
  readonly layer: Layer;
  /** 薄れていく、前の図の層。重ねていなければ null */
  readonly trail: Layer | null;
  /** いまの図と前の図の層の要素。濃さは、描画のたびに、React を通さず書き換える（AD-14） */
  readonly front: RefObject<HTMLDivElement | null>;
  readonly back: RefObject<HTMLDivElement | null>;
}

interface DemoOptions {
  /** いまの図 */
  readonly picture: Picture;
  /** 機構を見分ける文字。機構が替わったら、図の中で覚えているものを、初めに戻す（5.22） */
  readonly machine: string;
  /** `?demo` で開いたページなら、頼まれたこと。初めから、一覧の初めのモデルの文字盤でデモが動いている */
  readonly asked: Asked | null;
  readonly onView: (view: EnjoyView) => void;
  /** モデルを、初めの状態から、いまの時刻に合わせて開く */
  readonly onModel: (model: SampleId) => void;
}

/** 2 枚の図の色を足して重ねられるブラウザーで、動きを減らす設定でなく、画面が見えているか。どれかが違えば、すぐに替える */
const overlaps = (): boolean => animated() && CSS.supports('mix-blend-mode', 'plus-lighter') && !document.hidden;
const nothing = (): void => {};

export function useDemo({ picture, machine, asked, onView, onModel }: DemoOptions): Demo {
  const [on, setOn] = useState(asked !== null);
  const [wrong, setWrong] = useState(asked?.wrong === true);
  // URL で決めた間隔は、覚えない
  const [interval, setChosen] = useState<Interval>(() => asked?.interval ?? intervalOf(recall('demo')) ?? FIRST_INTERVAL);
  const [trail, setTrail] = useState<Layer | null>(null);
  /** 図の層の番号。場面が替わるごとに進める */
  const [serial, renew] = useReducer((count: number) => count + 1, 0);
  const [counter] = useState(createCounter);
  const spot = useRef<Spot | null>(asked === null ? null : firstSpot(null));
  const front = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const layer: Layer = { key: `${machine}/${serial}`, picture };
  const latest = useRef({ layer, interval, onView, onModel });
  useLayoutEffect(() => {
    latest.current = { layer, interval, onView, onModel };
  });

  /** 場所 to へ替える。いまの図は残像にして、次の図を「いま」にする（AD-51）。fresh なら、同じモデルでも開き直す */
  const go = useCallback(
    (to: Spot, fresh: boolean): void => {
      const { layer: now, onView: show, onModel: open } = latest.current;
      const { view, stance } = SCENES[to.scene]!;
      const { turn } = now.picture;
      const fading = overlaps();
      spot.current = to;
      counter.turn(fading);
      // 向き（React の外の値）と、図の層と、時計を、必ず同じ描画で替える。別々に描くと、前の図が、次の向きで 1 コマ見える
      flushSync(() => {
        // 行き先の姿でなく、いま見えている姿を写す。向きを変えている途中でも、図が飛ばない
        setTrail(fading ? { ...now, picture: { ...now.picture, turn: createTurn(turn.table.shown) } } : null);
        renew();
        turn.drop();
        turn.act((table) => table.face(firstFacing(stance)));
        show(view);
        if (fresh) open(to.model);
      });
    },
    [counter],
  );
  const clear = useCallback((): void => {
    counter.settle();
    setTrail(null);
  }, [counter]);
  const start = useCallback(
    (model: SampleId | null): void => {
      counter.begin();
      setOn(true);
      go(firstSpot(model), true);
    },
    [counter, go],
  );
  const stop = useCallback((): void => {
    setOn(false);
    setWrong(false);
    clear();
  }, [clear]);
  const choose = useCallback(
    (next: Interval): void => {
      remember('demo', String(next));
      setChosen(next);
      counter.restart(performance.now());
    },
    [counter],
  );

  const { runner } = picture;
  useEffect(() => {
    if (!on) return;
    return runner.follow((drawn: Drawn) => {
      // 隠れている間に描いても、追い付いている途中と同じに、間隔には数えない
      const { share, next } = counter.draw(document.hidden ? { ...drawn, behind: true } : drawn, latest.current.interval);
      // 戻した知らせより先に描画が届いても、隠していた時間を数えない
      if (document.hidden) counter.pause();
      if (share !== null) {
        front.current?.style.setProperty('opacity', String(share));
        back.current?.style.setProperty('opacity', String(1 - share));
        if (share === 1) setTrail(null);
      }
      if (next === null || spot.current === null) return;
      const to = nextSpot(spot.current, next === 'model');
      go(to, to.scene === 0);
    });
  }, [on, runner, counter, go]);

  // モデルが替わったときの、前の時計。残像の中で、薄れて消えるまで動かす。同じ時計なら、もう動いている
  const leaving = trail === null || trail.picture.runner === runner ? null : trail.picture.runner;
  useEffect(() => leaving?.attach(nothing), [leaving]);

  // 画面を隠したときと、「動きを減らす」設定に変わったときは、残像をその場で捨てる。隠していた時間は、戻した時にも切り離す
  useEffect(() => {
    if (!on) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const settle = (): void => {
      if (calm.matches) clear();
    };
    const see = (): void => {
      counter.pause();
      if (document.hidden) clear();
    };
    calm.addEventListener('change', settle);
    document.addEventListener('visibilitychange', see);
    return () => {
      calm.removeEventListener('change', settle);
      document.removeEventListener('visibilitychange', see);
    };
  }, [on, counter, clear]);

  return { on, interval, wrong, choose, start, stop, layer, trail, front, back };
}
