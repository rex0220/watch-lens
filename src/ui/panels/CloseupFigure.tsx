import type { Faults, Movement } from '../../engine';
import type { Text } from '../../text';
import { EscapementFigure } from './EscapementFigure';
import { MotorFigure } from './MotorFigure';
import type { Selecting } from './Selectable';

interface CloseupFigureProps extends Selecting {
  readonly movement: Movement;
  readonly faults: Faults | undefined;
  /** 「眺める」か */
  readonly plain?: boolean;
  readonly text: Text;
  readonly className: string;
}

/** 拡大図。機械式では脱進機とテンプ、クオーツでは回路とモーター。 */
export function CloseupFigure({ movement, faults, plain = false, ...shared }: CloseupFigureProps) {
  return movement.kind === 'quartz' ? <MotorFigure movement={movement} plain={plain} {...shared} /> : <EscapementFigure movement={movement} faults={faults} {...shared} />;
}
