import type { Movement } from '../../engine';
import type { Text } from '../../text';
import { type Turn, useShown } from '../hooks/use-orbit';
import { type Layer, LAYERS, type Layers, type View, VIEWS } from '../model/look';
import { Pick, Segments } from './Button';
import { FigureNote, OrbitControls, StanceChoice } from './OrbitControls';
import { Panel } from './Panel';
import type { Selecting } from './Selectable';
import { type LayerSets, WatchView } from './WatchView';

/** 時計の図の見え方。「学ぶ」の 2 つの配置で、同じものを使う */
export interface Look {
  readonly view: View;
  readonly onView: (view: View) => void;
  readonly layers: LayerSets;
  /** いまの見方（分解か、ほかか）の層を替える */
  readonly onLayers: (layers: Layers) => void;
  readonly turn: Turn;
}

interface WatchPanelProps extends Selecting {
  readonly movement: Movement;
  readonly look: Look;
  readonly powered: boolean;
  readonly text: Text;
}

interface LayerChoicesProps {
  readonly look: Look;
  readonly text: Text;
}

/** 図に出す層を選ぶ欄。文字盤だけのときは、選べない。 */
export function LayerChoices({ look: { view, layers: sets, onLayers, turn }, text: { watch: t } }: LayerChoicesProps) {
  const layers = sets[useShown(turn, ({ stance }) => stance) === 'spread' ? 'spread' : 'usual'];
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

/** 見え方（重ねる・輪列・文字盤）。スマートフォンの幅では、選ぶ欄にする。tight なら、広い窓でだけボタンを並べる（「1 画面」。見出しが 2 段になると、図が小さくなる） */
export function ViewChoice({ look: { view, onView }, text: { watch: t }, tight = false }: LayerChoicesProps & { readonly tight?: boolean }) {
  const shared = { label: t.view, current: view, choices: VIEWS.map((key) => ({ key, label: t.views[key] })), onChoose: onView };
  return (
    <>
      <div className={`contents ${tight ? 'max-[90rem]:hidden' : 'max-md:hidden'}`}>
        <Segments toggle {...shared} />
      </div>
      <Pick {...shared} className={tight ? 'min-[90rem]:hidden' : 'md:hidden'} />
    </>
  );
}

/** 時計の図と、見え方の切り替え（UI-03・UI-09・UI-12）。 */
export function WatchPanel({ movement, look, powered, text, ...selecting }: WatchPanelProps) {
  const { view, layers, turn } = look;
  const flat = view === 'dial';
  return (
    <Panel
      title={text.watch.heading(text.name(movement.name))}
      aside={
        <div className="flex flex-wrap items-center gap-2">
          <ViewChoice look={look} text={text} />
          <StanceChoice turn={turn} flat={flat} text={text} />
        </div>
      }
    >
      <LayerChoices look={look} text={text} />
      {flat ? null : <OrbitControls turn={turn} text={text} />}
      {/* 正方形の枠に入れ、向きを変えても、欄の高さが動かないようにする */}
      <div className="mx-auto aspect-square w-full max-w-2xl">
        <WatchView movement={movement} view={view} layers={layers} turn={turn} powered={powered} upright text={text} className="block size-full" {...selecting} />
      </div>
      <FigureNote turn={turn} flat={flat} text={text} className="mt-2" />
    </Panel>
  );
}
