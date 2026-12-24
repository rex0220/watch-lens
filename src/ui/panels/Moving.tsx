import { type ReactNode, useCallback, useRef } from 'react';
import type { Pose } from '../../engine';
import { usePose } from '../hooks/use-player';
import type { Player } from '../model/player';

interface MovingProps {
  /** 姿から `transform` を作る。描画のたびに呼ばれる */
  readonly place: (pose: Pose, player: Player) => string;
  readonly children: ReactNode;
}

/** 姿に合わせて動く部品。中身は描き直さず、`transform` だけを書き換える（AD-14）。 */
export function Moving({ place, children }: MovingProps) {
  const group = useRef<SVGGElement>(null);
  usePose(useCallback((pose, player) => group.current?.setAttribute('transform', place(pose, player)), [place]));
  return <g ref={group}>{children}</g>;
}
