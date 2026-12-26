import { useEffect, useReducer, useRef } from 'react';
import { type Forecast, forecast } from '../../engine';
import type { Made } from '../model/examine';
import type { Outlook } from '../model/spec';

// 満巻きから動かしたときの見通しを、画面を固めずに計算する（BLD-04、docs/architecture.md 5.22・P62）。

/** 一度に計算に使う時間（ミリ秒）。残りは、画面を描いてから続ける */
const SLICE = 8;
/** 覚えておく結果の数 */
const KEPT = 50;
/** 計算した結果。戻したり、名前だけを変えたりしたときに、計算し直さない */
const known = new Map<string, Forecast>();
/** いま画面に出している機構。この結果は、捨てない */
const shown: string[] = [];
const keyOf = ({ definition: { beatsPerHour, parts, connections } }: Made): string => JSON.stringify([beatsPerHour, parts, connections]);

/** 機械式の機構の見通し。wait ミリ秒たってから計算を始め、機構が替わったら捨てる。クオーツか、機構が無ければ null */
export function useForecast(made: Made | null, wait: number): Outlook | null {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const movement = made?.movement.kind === 'mechanical' ? made.movement : null;
  const key = made === null || movement === null ? null : keyOf(made);
  /** 途中の計算。同じ中身の機構を作り直しただけ（名前を変えたときなど）なら、続きから行う */
  const held = useRef<{ readonly key: string; readonly work: ReturnType<typeof forecast> } | null>(null);
  useEffect(() => {
    if (key === null) return;
    shown.push(key);
    return () => void shown.splice(shown.indexOf(key), 1);
  }, [key]);
  useEffect(() => {
    if (key === null || movement === null || known.has(key)) return;
    if (held.current?.key !== key) held.current = { key, work: forecast(movement) };
    const { work } = held.current;
    let timer = 0;
    const run = (): void => {
      if (known.has(key)) return refresh(); // 待つ間に、同じ機構の計算が、ほかで終わった
      const deadline = performance.now() + SLICE;
      do {
        const { done, value } = work.next();
        if (done !== true) continue;
        known.set(key, value);
        for (const old of [...known.keys()].slice(0, -KEPT)) if (!shown.includes(old)) known.delete(old);
        refresh();
        return;
      } while (performance.now() < deadline);
      timer = window.setTimeout(run, 0);
    };
    timer = window.setTimeout(run, wait);
    return () => clearTimeout(timer);
  }, [key, movement, wait]);
  return key === null ? null : (known.get(key) ?? 'working');
}
