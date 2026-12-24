import { memo } from 'react';
import type { Movement } from '../../engine';
import type { Text } from '../../text';
import { BALANCE_RADIUS, escapementShape, senseOf } from '../model/geometry';
import { EscapementParts } from './EscapementParts';
import type { Selecting } from './Selectable';

/** 図の文字。まわりを地の色で縁取り、線の上でも読めるようにする。 */
const LABEL = { fontSize: 10.5, stroke: 'var(--color-panel)', strokeWidth: 3, paintOrder: 'stroke', pointerEvents: 'none' } as const;

interface EscapementFigureProps extends Selecting {
  readonly movement: Movement;
  readonly text: Text;
  readonly className: string;
}

/** 脱進機とテンプの拡大図（UI-03）。 */
export const EscapementFigure = memo(function EscapementFigure({ movement, text, className, ...selecting }: EscapementFigureProps) {
  const t = text.escapement;
  const { forkY, balanceY, pallets } = escapementShape(movement.escapement);
  const sense = senseOf(movement);
  const top = balanceY - BALANCE_RADIUS - 14;
  return (
    <svg role="img" aria-label={t.label} viewBox={`-125 ${top} 250 ${-26 - top}`} className={className}>
      <EscapementParts movement={movement} detail {...selecting} />
      <text x={-120} y={top + 12} fill="var(--color-balance)" {...LABEL}>
        {t.balance}
      </text>
      <text x={120} y={top + 12} textAnchor="end" fill="var(--color-center)" {...LABEL}>
        {t.hairspring}
      </text>
      <text x={-120} y={forkY - 6} fill="var(--color-fork)" {...LABEL}>
        {t.fork}
      </text>
      <text y={-40} textAnchor="middle" fill="var(--color-escape)" {...LABEL}>
        {t.wheel}
      </text>
      {(['entry', 'exit'] as const).map((side, index) => {
        const [x, y] = pallets[index]?.hold ?? [0, 0];
        return (
          <text key={side} x={sense * (x + Math.sign(x) * 16)} y={y + forkY + 14} textAnchor={sense * x > 0 ? 'start' : 'end'} fill="var(--color-jewel)" {...LABEL}>
            {t.pallets[side]}
          </text>
        );
      })}
    </svg>
  );
});
