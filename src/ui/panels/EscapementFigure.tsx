import { memo } from 'react';
import type { Faults, MechanicalMovement } from '../../engine';
import type { Text } from '../../text';
import { controlShape } from '../model/control';
import { BALANCE_RADIUS, bodyCenter, escapementScale, escapementShape, type Point, senseOf } from '../model/geometry';
import { ControlPart } from './ControlParts';
import { EscapementParts } from './EscapementParts';
import type { Selecting } from './Selectable';

/** 図の文字。まわりを地の色で縁取り、線の上でも読めるようにする。 */
export const FIGURE_LABEL = { fontSize: 10.5, stroke: 'var(--color-panel)', strokeWidth: 3, paintOrder: 'stroke', pointerEvents: 'none' } as const;

interface EscapementFigureProps extends Selecting {
  readonly movement: MechanicalMovement;
  readonly faults: Faults | undefined;
  readonly text: Text;
  readonly className: string;
}

/** ストップウォッチの、テンプの縁を押さえるレバー。時計の図の座標で描いてあるので、拡大図の座標に直す（5.16）。 */
function Lever({ movement, text, selected, onSelect }: Omit<EscapementFigureProps, 'className' | 'faults'>) {
  const { escapement, escapeBody } = movement;
  const shape = controlShape(movement);
  const center = bodyCenter(movement, escapeBody);
  if (shape === null || center === null) return null;
  const scale = 1 / escapementScale(escapement);
  const turn = (-escapement.direction * Math.PI) / 180;
  const [x, y] = [shape.lever.tip[0] - center[0], shape.lever.tip[1] - center[1]];
  const tip: Point = [(x * Math.cos(turn) - y * Math.sin(turn)) * scale, (x * Math.sin(turn) + y * Math.cos(turn)) * scale];
  return (
    <>
      <g transform={`scale(${scale}) rotate(${-escapement.direction}) translate(${-center[0]} ${-center[1]})`}>
        <ControlPart movement={movement} part="lever" layer="flat" chosen={selected === 'lever'} onSelect={onSelect} />
      </g>
      {/* 先の下に、図の端にそろえて置く。離れたレバーの先にも重ならない */}
      <text x={Math.sign(tip[0]) * 120} y={tip[1] + 24} textAnchor={tip[0] > 0 ? 'end' : 'start'} fill="var(--color-lever)" {...FIGURE_LABEL}>
        {text.button.lever}
      </text>
    </>
  );
}

/** 脱進機とテンプの拡大図（UI-03）。 */
export const EscapementFigure = memo(function EscapementFigure({ movement, faults, text, className, ...selecting }: EscapementFigureProps) {
  const t = text.escapement;
  const { forkY, balanceY, pallets } = escapementShape(movement.escapement);
  const sense = senseOf(movement);
  const removed = faults?.fork === true;
  const top = balanceY - BALANCE_RADIUS - 14;
  return (
    <svg role="img" aria-label={t.label} viewBox={`-125 ${top} 250 ${-26 - top}`} className={className}>
      <EscapementParts movement={movement} detail removed={removed} {...selecting} />
      <Lever movement={movement} text={text} {...selecting} />
      <text x={-120} y={top + 12} fill="var(--color-balance)" {...FIGURE_LABEL}>
        {t.balance}
      </text>
      {/* ストップウォッチでは、右の端をレバーが通る */}
      <text x={movement.control === null ? 120 : 102} y={top + 12} textAnchor="end" fill="var(--color-center)" {...FIGURE_LABEL}>
        {t.hairspring}
      </text>
      <text x={-120} y={forkY - 6} fill="var(--color-fork)" {...FIGURE_LABEL}>
        {removed ? text.lab.withoutPart(t.fork) : t.fork}
      </text>
      <text y={-40} textAnchor="middle" fill="var(--color-escape)" {...FIGURE_LABEL}>
        {t.wheel}
      </text>
      {(removed ? [] : (['entry', 'exit'] as const)).map((side, index) => {
        const [x, y] = pallets[index]?.hold ?? [0, 0];
        return (
          <text key={side} x={sense * (x + Math.sign(x) * 16)} y={y + forkY + 14} textAnchor={sense * x > 0 ? 'start' : 'end'} fill="var(--color-jewel)" {...FIGURE_LABEL}>
            {t.pallets[side]}
          </text>
        );
      })}
    </svg>
  );
});
