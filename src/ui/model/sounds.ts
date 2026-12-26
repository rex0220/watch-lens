import type { Beat, Phase } from '../../engine';

// 1 ビートの間に鳴る音（docs/architecture.md 5.8・5.17・5.21）。音の予約（sound/schedule.ts）とタイムグラファーが、同じものを使う。

/** 1 回の「チク」の 3 つの音: 解放の始まり、衝撃の始まり、落下の終わり */
export const STRIKES = ['unlock', 'impulse', 'hold'] as const satisfies readonly Phase[];
export type StrikeKind = (typeof STRIKES)[number];

export interface Sound {
  readonly kind: StrikeKind;
  /** ビートの初めからの時刻（秒） */
  readonly at: number;
}

/**
 * 実際に鳴る音を、時刻の順に並べる。アンクルかコハゼを外した、衝撃の無い 1 件では、歯がツメに当たらないので、音がしない。
 * クオーツでは、ローターが 170° に初めて届くときに 1 回だけ鳴る。空振りでは鳴らない（5.21）。
 */
export function soundsIn(beat: Beat): readonly Sound[] {
  if (beat.kind === 'quartz') {
    const { strikeAt } = beat.pulse;
    const from = beat.segments.find(({ phase }) => phase === 'drive')?.from ?? 0;
    return strikeAt === null ? [] : [{ kind: 'hold', at: from + strikeAt }];
  }
  const { start, segments, spin } = beat;
  if (spin !== null) return [];
  const skipped = start.stopwatch?.from?.stage ?? -1; // 途中から始まるビートでは、この段階までの初めの音は、もう過ぎている
  return segments.flatMap(({ phase, from }, stage) => {
    const kind = STRIKES.find((each) => each === phase);
    return kind === undefined || stage <= skipped ? [] : [{ kind, at: from }];
  });
}
