import type { Movement } from '../../engine';
import type { Text } from '../../text';
import { type Layer, LAYERS, type Layers, type View, VIEWS } from '../model/look';
import { Segments } from './Button';
import { Panel } from './Panel';
import type { Selecting } from './Selectable';
import { WatchFigure } from './WatchFigure';

interface WatchPanelProps extends Selecting {
  readonly movement: Movement;
  readonly view: View;
  readonly onView: (view: View) => void;
  readonly layers: Layers;
  readonly onLayers: (layers: Layers) => void;
  readonly powered: boolean;
  readonly text: Text;
}

interface LayerChoicesProps {
  readonly view: View;
  readonly layers: Layers;
  readonly onLayers: (layers: Layers) => void;
  readonly text: Text;
}

/** 図に出す層を選ぶ欄。文字盤だけのときは、選べない。 */
export function LayerChoices({ view, layers, onLayers, text: { watch: t } }: LayerChoicesProps) {
  const toggle = (key: Layer) => (
    <label key={key} className="flex items-center gap-1.5 text-sm text-muted">
      <input
        type="checkbox"
        checked={layers[key]}
        disabled={view === 'dial'}
        onChange={({ target }) => onLayers({ ...layers, [key]: target.checked })}
        className="accent-accent"
      />
      {t.layers[key]}
    </label>
  );
  return (
    <div role="group" aria-label={t.layersLabel} className={`mb-2 flex flex-wrap gap-x-3 gap-y-1 ${view === 'dial' ? 'opacity-50' : ''}`}>
      {LAYERS.map(toggle)}
    </div>
  );
}

/** 時計の図と、見え方の切り替え（UI-03・UI-09）。 */
export function WatchPanel({ movement, view, onView, layers, onLayers, powered, text, ...selecting }: WatchPanelProps) {
  const t = text.watch;
  return (
    <Panel
      title={t.heading(text.name(movement.name))}
      aside={<Segments toggle label={t.view} current={view} choices={VIEWS.map((key) => ({ key, label: t.views[key] }))} onChoose={onView} />}
    >
      <LayerChoices view={view} layers={layers} onLayers={onLayers} text={text} />
      <WatchFigure movement={movement} view={view} layers={layers} powered={powered} text={text} className="mx-auto block h-auto w-full max-w-2xl" {...selecting} />
      <p className="mt-2 text-xs text-muted">{t.side}</p>
    </Panel>
  );
}
