import { useState } from 'react';
import type { BeatEnergy, Reading } from '../../engine';
import type { Text } from '../../text';
import type { PlayerHandle } from '../hooks/use-player';
import { type Figure, FIGURES, type Layers, type Values, VALUES, type View, VIEWS } from '../model/look';
import { Segments } from './Button';
import { EscapementFigure } from './EscapementFigure';
import { FigurePair } from './FigurePair';
import { EnergyValues, MeterStrip, MeterValues } from './MetersPanel';
import { Panel } from './Panel';
import { PartValues } from './PartPanel';
import { ForceValues } from './PartsPanel';
import type { Selecting } from './Selectable';
import { StagePanel } from './StagePanel';
import { WatchFigure } from './WatchFigure';
import { LayerChoices } from './WatchPanel';

/** 「学ぶ」の 2 つの配置に、同じものを渡す */
export interface LearnProps extends Selecting {
  readonly handle: PlayerHandle;
  readonly reading: Reading;
  readonly energy: BeatEnergy | null;
  readonly look: {
    readonly view: View;
    readonly onView: (view: View) => void;
    readonly layers: Layers;
    readonly onLayers: (layers: Layers) => void;
  };
  readonly text: Text;
}

interface FitScreenProps extends LearnProps {
  readonly figure: Figure;
  readonly onFigure: (figure: Figure) => void;
  readonly values: Values;
  readonly onValues: (values: Values) => void;
}

/**
 * 「学ぶ」の「1 画面」（5.14）: 窓の高さに合わせ、解説・図・計測・値を、ページを送らずに見られるように置く。
 * 左に図、右に解説・計測・値を置く。横長の広い窓では、計測を図の下に移し、値の欄を広くする。スマートフォンの幅では、上から順に並べる。
 */
export function FitScreen({ handle, reading, energy, look, text, figure, onFigure, values, onValues, selected, onSelect }: FitScreenProps) {
  const [open, setOpen] = useState(false);
  const { fit, watch } = text;
  const { player } = handle;
  const { movement } = player;
  const shared = { movement, text, className: 'block size-full min-h-0 min-w-0', selected, onSelect };
  const watchFigure = <WatchFigure {...shared} view={look.view} layers={look.layers} powered={reading.springTorque > 0} />;
  const escapementFigure = <EscapementFigure {...shared} />;
  return (
    <main className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-2 md:flex-1 md:grid-cols-[minmax(0,1fr)_min(50%,31rem)] md:grid-rows-[auto_auto_1fr] wide:grid-rows-[auto_1fr_auto]">
      {/* スマートフォンの幅では、解説と図をひとまとまりにして、窓の高さに収める。図は、残りの高さに合わせて小さくなる */}
      <div className={`flex flex-col gap-2 md:contents ${figure === 'both' || open ? '' : 'max-md:max-h-[max(100svh,37rem)]'}`}>
        <div className="shrink-0 md:col-start-2 md:row-start-1">
          <StagePanel {...handle} text={text} compact />
        </div>
        <div className="flex min-h-0 flex-col md:grid md:col-start-1 md:row-span-3 md:row-start-1 wide:row-span-2 wide:row-start-1">
          <Panel
            fill="md:min-h-72"
            title={fit.figures}
            aside={
              <div className="contents flex-wrap items-center gap-2 md:flex">
                <Segments toggle label={fit.figure} current={figure} choices={FIGURES.map((key) => ({ key, label: fit.figureNames[key] }))} onChoose={onFigure} />
                {figure === 'escapement' ? null : (
                  <>
                    <Segments toggle label={watch.view} current={look.view} choices={VIEWS.map((key) => ({ key, label: watch.views[key] }))} onChoose={look.onView} />
                    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="rounded border border-line px-2.5 py-1 text-sm font-semibold text-ink hover:bg-raised">
                      {watch.layersLabel}
                    </button>
                  </>
                )}
              </div>
            }
          >
            <div className="flex min-h-0 flex-col md:h-full">
              {open && figure !== 'escapement' ? (
                <div>
                  <LayerChoices {...look} text={text} />
                  <p className="mb-2 text-xs text-muted">{watch.side}</p>
                </div>
              ) : null}
              <div className={`relative min-h-40 md:min-h-0 md:flex-1 ${figure === 'both' ? 'max-md:h-[150vw]' : 'max-md:h-[85vw]'}`}>
                <div className="absolute inset-0">
                  {figure === 'both' ? <FigurePair watch={watchFigure} escapement={escapementFigure} /> : figure === 'watch' ? watchFigure : escapementFigure}
                </div>
              </div>
            </div>
          </Panel>
        </div>
      </div>
      <div className="md:col-start-2 wide:col-start-1 wide:row-start-3">
        <MeterStrip player={player} reading={reading} text={text} />
      </div>
      <div className="grid md:col-start-2 wide:row-span-2 wide:row-start-2">
        <Panel
          fill="md:min-h-34"
          title={fit.values}
          aside={<Segments toggle label={fit.value} current={values} choices={VALUES.map((key) => ({ key, label: fit.valueNames[key] }))} onChoose={onValues} />}
        >
          {values === 'part' ? (
            <PartValues player={player} reading={reading} text={text} selected={selected} onSelect={onSelect} tight />
          ) : values === 'force' ? (
            <>
              <p className="mb-1 text-xs text-muted">{text.parts.note}</p>
              <ForceValues player={player} reading={reading} selected={selected} text={text} tight />
            </>
          ) : values === 'energy' ? (
            <>
              <h3 className="mb-1 text-sm text-muted">{text.energy.title}</h3>
              <EnergyValues energy={energy} text={text} />
            </>
          ) : (
            <MeterValues player={player} reading={reading} text={text} />
          )}
        </Panel>
      </div>
    </main>
  );
}
