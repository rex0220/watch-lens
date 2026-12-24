import { memo } from 'react';
import type { Movement } from '../../engine';
import { BALANCE_RADIUS, escapementShape } from '../model/geometry';
import type { Text } from '../model/text';
import { EscapementParts, senseOf } from './EscapementParts';
import { Panel } from './Panel';

/** 図の文字。まわりを地の色で縁取り、線の上でも読めるようにする。 */
const LABEL = { fontSize: 10.5, stroke: 'var(--color-panel)', strokeWidth: 3, paintOrder: 'stroke' } as const;

/** 脱進機とテンプの拡大図（UI-03）。 */
export const EscapementView = memo(function EscapementView({ movement, text }: { readonly movement: Movement; readonly text: Text }) {
  const t = text.escapement;
  const { forkY, balanceY, pallets } = escapementShape(movement.escapement);
  const sense = senseOf(movement);
  const top = balanceY - BALANCE_RADIUS - 14;
  return (
    <Panel title={t.title}>
      <svg role="img" aria-label={t.label} viewBox={`-125 ${top} 250 ${-26 - top}`} className="block h-auto w-full">
        <EscapementParts movement={movement} detail />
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
        {pallets.map(({ hold: [x, y] }, index) => (
          <text key={text.stage.pallets[index]} x={sense * (x + Math.sign(x) * 16)} y={y + forkY + 14} textAnchor={sense * x > 0 ? 'start' : 'end'} fill="var(--color-jewel)" {...LABEL}>
            {text.stage.pallets[index]}
          </text>
        ))}
      </svg>
    </Panel>
  );
});
