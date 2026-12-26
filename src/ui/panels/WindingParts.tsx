import { memo, useMemo } from 'react';
import { type MechanicalMovement, ratchetAngle } from '../../engine';
import { clickLift, clickShape, ratchetPath, ratchetRadius } from '../model/geometry';
import { Moving } from './Moving';
import { Selectable, type Selecting } from './Selectable';
import { Ring, Whirling } from './Whirling';

/** 外したコハゼのあったところ。形を点線でなぞる。 */
export const ClickGhost = ({ path, width }: { readonly path: string; readonly width: number }) => (
  <path data-removed="click" pointerEvents="all" d={path} fill="none" stroke="var(--color-winding)" strokeWidth={width} strokeDasharray={`${width * 3.5} ${width * 2.5}`} opacity={0.75} />
);

/** 一気にほどけている間の、角穴車。速すぎて歯を描けないので、輪にする */
export const RatchetRing = ({ movement: { winding } }: { readonly movement: MechanicalMovement }) => <Ring inner={ratchetRadius(winding) * 0.89} outer={ratchetRadius(winding)} color="var(--color-winding)" />;

interface WindingPartsProps extends Selecting {
  readonly movement: MechanicalMovement;
  /** コハゼを外したか */
  readonly removed: boolean;
}

/** 角穴車とコハゼ（MOV-12）。香箱の中心が原点。巻くときと、コハゼを外したときだけ動く。 */
export const WindingParts = memo(function WindingParts({ movement, removed, selected, onSelect }: WindingPartsProps) {
  const { winding } = movement;
  const wheel = useMemo(() => ratchetPath(winding), [winding]);
  const { pivot, path, head } = useMemo(() => clickShape(winding), [winding]);
  const look = (key: 'ratchet' | 'click') => (selected === key ? { stroke: 'var(--color-ink)', strokeWidth: 1 } : { stroke: 'var(--color-winding)', strokeWidth: 0.35 });
  return (
    <g transform={`rotate(${winding.direction})`} fill="var(--color-winding)">
      <Moving place={(_, { woundShown }) => `rotate(${ratchetAngle(movement, woundShown)})`}>
        <Selectable part="ratchet" onSelect={onSelect}>
          <Whirling blurred={(_, { unwinding }) => unwinding} instead={<RatchetRing movement={movement} />}>
            <path d={wheel} fillOpacity={0.35} fillRule="evenodd" {...look('ratchet')} />
          </Whirling>
        </Selectable>
      </Moving>
      {removed ? (
        <g transform={`translate(${pivot[0]} ${pivot[1]})`}>
          <Selectable part="click" onSelect={onSelect}>
            <ClickGhost path={path} width={selected === 'click' ? 1 : 0.6} />
          </Selectable>
        </g>
      ) : (
        <Moving place={(_, { woundShown }) => `translate(${pivot[0]} ${pivot[1]}) rotate(${clickLift(winding, woundShown)})`}>
          <Selectable part="click" onSelect={onSelect}>
            <path d={path} {...look('click')} />
            <circle r={head} {...look('click')} />
            <circle r={head * 0.4} fill="var(--color-panel)" />
          </Selectable>
        </Moving>
      )}
    </g>
  );
});
