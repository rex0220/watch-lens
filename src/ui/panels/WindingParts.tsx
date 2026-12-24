import { memo, useMemo } from 'react';
import { type Movement, ratchetAngle } from '../../engine';
import { clickLift, clickShape, ratchetPath } from '../model/geometry';
import { Moving } from './Moving';
import { Selectable, type Selecting } from './Selectable';

/** 角穴車とコハゼ（MOV-12）。香箱の中心が原点。巻くときだけ動く。 */
export const WindingParts = memo(function WindingParts({ movement, selected, onSelect }: Selecting & { readonly movement: Movement }) {
  const { winding } = movement;
  const wheel = useMemo(() => ratchetPath(winding), [winding]);
  const { pivot, path, size } = useMemo(() => clickShape(winding), [winding]);
  const look = (key: 'ratchet' | 'click') => (selected === key ? { stroke: 'var(--color-ink)', strokeWidth: 1 } : { stroke: 'var(--color-winding)', strokeWidth: 0.35 });
  return (
    <g transform={`rotate(${winding.direction})`} fill="var(--color-winding)">
      <Moving place={(_, { woundShown }) => `rotate(${ratchetAngle(movement, woundShown)})`}>
        <Selectable part="ratchet" onSelect={onSelect}>
          <path d={wheel} fillOpacity={0.35} fillRule="evenodd" {...look('ratchet')} />
        </Selectable>
      </Moving>
      <Moving place={(_, { woundShown }) => `translate(${pivot[0]} ${pivot[1]}) rotate(${clickLift(winding, woundShown)})`}>
        <Selectable part="click" onSelect={onSelect}>
          <path d={path} {...look('click')} />
          <circle r={size * 1.25} {...look('click')} />
          <circle r={size * 0.5} fill="var(--color-panel)" />
        </Selectable>
      </Moving>
    </g>
  );
});
