import { type ReactNode, useCallback, useRef } from 'react';
import type { Pose } from '../../engine';
import { usePose } from '../hooks/use-player';
import { SCALE } from '../model/geometry';
import type { Player } from '../model/player';

// 速く回りすぎて、歯や針を描けないときの見せ方（docs/architecture.md 5.17、model/whirl.ts）。

interface WhirlingProps {
  /** 描けないほど速いか。描画のたびに呼ばれる */
  readonly blurred: (pose: Pose, player: Player) => boolean;
  /** 代わりに描くもの */
  readonly instead: ReactNode;
  readonly children: ReactNode;
}

/** 速く回っている間だけ、中身を別の形に替える。替えるのは表示だけで、描き直さない（AD-14）。 */
export function Whirling({ blurred, instead, children }: WhirlingProps) {
  const usual = useRef<SVGGElement>(null);
  const fast = useRef<SVGGElement>(null);
  usePose(
    useCallback(
      (pose, player) => {
        const is = blurred(pose, player);
        usual.current?.setAttribute('display', is ? 'none' : 'inline');
        fast.current?.setAttribute('display', is ? 'inline' : 'none');
      },
      [blurred],
    ),
  );
  return (
    <>
      <g ref={usual}>{children}</g>
      <g ref={fast} data-blurred="" display="none">
        {instead}
      </g>
    </>
  );
}

/** 歯の代わりの輪。歯のあるところを、薄い帯にする。 */
export function Ring({ inner, outer, color }: { readonly inner: number; readonly outer: number; readonly color: string }) {
  return (
    <>
      <circle r={inner} fill={color} fillOpacity={0.22} />
      <circle r={(inner + outer) / 2} fill="none" stroke={color} strokeWidth={outer - inner} strokeOpacity={0.5} />
    </>
  );
}

/** 歯車の、歯の谷と歯先の半径 */
export const ringOf = ({ teeth, module }: { readonly teeth: number; readonly module: number }): { readonly inner: number; readonly outer: number } => ({
  inner: (teeth / 2 - 1.2) * module * SCALE,
  outer: (teeth / 2 + 1) * module * SCALE,
});
