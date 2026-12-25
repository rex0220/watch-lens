import type { Beat, Phase } from '../../engine';

// 1 ビートの間に鳴る音（docs/architecture.md 5.8・5.17）。音の予約（sound/schedule.ts）とタイムグラファーが、同じものを使う。

/** 1 回の「チク」の 3 つの音: 解放の始まり、衝撃の始まり、落下の終わり */
export const STRIKES = ['unlock', 'impulse', 'hold'] as const satisfies readonly Phase[];
export type StrikeKind = (typeof STRIKES)[number];

export interface Sound {
  readonly kind: StrikeKind;
  /** ビートの初めからの時刻（秒） */
  readonly at: number;
}

/** 実際に鳴る音を、時刻の順に並べる。アンクルかコハゼを外した、衝撃の無い 1 件では、歯がツメに当たらないので、音がしない。 */
export function soundsIn({ start, segments, spin }: Beat): readonly Sound[] {
  if (spin !== null) return [];
  const skipped = start.stopwatch?.from?.stage ?? -1; // 途中から始まるビートでは、この段階までの初めの音は、もう過ぎている
  return segments.flatMap(({ phase, from }, stage) => {
    const kind = STRIKES.find((each) => each === phase);
    return kind === undefined || stage <= skipped ? [] : [{ kind, at: from }];
  });
}
