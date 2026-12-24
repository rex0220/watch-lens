import { type Turn, useShown } from '../hooks/use-orbit';
import type { Layers, View } from '../model/look';
import type { Movement } from '../../engine';
import type { Text } from '../../text';
import type { Selecting } from './Selectable';
import { SolidFigure } from './SolidFigure';
import { WatchFigure } from './WatchFigure';

/** 「分解」だけ、出す層を別に持つ（5.15） */
export interface LayerSets {
  readonly usual: Layers;
  readonly spread: Layers;
}

interface WatchViewProps extends Selecting {
  readonly movement: Movement;
  readonly view: View;
  readonly layers: LayerSets;
  readonly turn: Turn;
  readonly powered: boolean;
  /** タッチで上下に引いたとき、ページを送るか */
  readonly upright: boolean;
  readonly text: Text;
  readonly className: string;
}

/** 時計の図。「正面・立体・分解」のうち、選んであるもの。「文字盤」は、いつも正面。 */
export function WatchView({ view, layers, turn, upright, ...shared }: WatchViewProps) {
  const stance = useShown(turn, (shown) => shown.stance);
  if (stance === 'front' || view === 'dial') return <WatchFigure {...shared} view={view} layers={layers.usual} />;
  return <SolidFigure {...shared} view={view} layers={stance === 'spread' ? layers.spread : layers.usual} turn={turn} upright={upright} />;
}
