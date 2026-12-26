import { type ReactNode, useState } from 'react';
import type { Reading } from '../../engine';
import type { Text } from '../../text';
import type { PlayerHandle } from '../hooks/use-player';
import { type Figure, FIGURES, type Values, VALUES } from '../model/look';
import { Segments } from './Button';
import { CloseupFigure } from './CloseupFigure';
import { FigurePair } from './FigurePair';
import { type Balance, EnergyValues, MeterStrip, MeterValues } from './MetersPanel';
import { Panel } from './Panel';
import { PartValues } from './PartPanel';
import { ForceValues } from './PartsPanel';
import { FigureNote, OrbitControls, StanceChoice } from './OrbitControls';
import type { Selecting } from './Selectable';
import { StagePanel } from './StagePanel';
import { LayerChoices, type Look, ViewChoice } from './WatchPanel';
import { WatchView } from './WatchView';
import { WhirlNote } from './WhirlNote';

/** 力の道に力がかかっているか。クオーツの電池は、いつも力を出せる */
export const poweredBy = (reading: Reading): boolean => reading.kind === 'quartz' || reading.springTorque > 0;

/** 「学ぶ」の 2 つの配置に、同じものを渡す */
export interface LearnProps extends Selecting {
  readonly handle: PlayerHandle;
  readonly reading: Reading;
  readonly energy: Balance;
  readonly look: Look;
  readonly text: Text;
}

export interface FitProps {
  readonly figure: Figure;
  readonly onFigure: (figure: Figure) => void;
}

interface FitFrameProps extends Omit<LearnProps, 'energy'>, FitProps {
  /** 解説を低くするか（「試す」）。空けた高さを、右下の欄に回す */
  readonly low?: boolean;
  /** 右下の欄 */
  readonly children: ReactNode;
}

/**
 * 「1 画面」の枠（5.14）: 窓の高さに合わせ、解説・図・計測・値を、ページを送らずに見られるように置く。
 * 左に図、右に解説・計測・値を置く。横長の広い窓では、計測を図の下に移し、値の欄を広くする。スマートフォンの幅では、上から順に並べる。
 */
export function FitFrame({ handle, reading, look, text, figure, onFigure, selected, onSelect, low = false, children }: FitFrameProps) {
  const [open, setOpen] = useState(false);
  const { fit, watch } = text;
  const { player } = handle;
  const { movement, record } = player;
  // 拡大図だけのときは、出す層の欄が無い
  const choosing = open && figure !== 'escapement';
  const flat = look.view === 'dial';
  const shared = { movement, faults: record.state.faults, text, className: 'block size-full min-h-0 min-w-0', selected, onSelect };
  const watchFigure = <WatchView {...shared} view={look.view} layers={look.layers} turn={look.turn} powered={poweredBy(reading)} upright />;
  const closeup = <CloseupFigure {...shared} />;
  return (
    <main className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-2 md:flex-1 md:grid-cols-[minmax(0,1fr)_min(50%,31rem)] md:grid-rows-[auto_auto_1fr] wide:grid-rows-[auto_1fr_auto]">
      {/* スマートフォンの幅では、解説と図をひとまとまりにして、窓の高さに収める。図は、残りの高さに合わせて小さくなる */}
      <div className={`flex flex-col gap-2 md:contents ${figure === 'both' || choosing ? '' : 'max-md:max-h-[max(100svh,37rem)]'}`}>
        <div className="shrink-0 md:col-start-2 md:row-start-1">
          <StagePanel {...handle} text={text} compact low={low} />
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
                    <ViewChoice look={look} text={text} tight />
                    <StanceChoice turn={look.turn} flat={flat} text={text} />
                    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="rounded border border-line px-2.5 py-1 text-sm font-semibold text-ink hover:bg-raised">
                      {watch.layersLabel}
                    </button>
                  </>
                )}
              </div>
            }
          >
            <div className="flex min-h-0 flex-col md:h-full">
              {choosing ? (
                <div>
                  <LayerChoices movement={movement} look={look} text={text} />
                  {flat ? null : <OrbitControls turn={look.turn} text={text} />}
                  <FigureNote movement={movement} turn={look.turn} flat={flat} text={text} className="mb-2" />
                </div>
              ) : null}
              {/* 「図に出すもの」を開いて高さが足りないときは、図をつぶさずに、欄の中を送る */}
              <div className={`relative min-h-40 md:flex-1 ${choosing ? 'md:min-h-48' : 'md:min-h-0'} ${figure === 'both' ? 'max-md:h-[150vw]' : 'max-md:h-[85vw]'}`}>
                <div className="absolute inset-0">
                  {figure === 'both' ? <FigurePair watch={watchFigure} closeup={closeup} /> : figure === 'watch' ? watchFigure : closeup}
                  <WhirlNote player={player} text={text} className="pointer-events-none absolute bottom-0 left-0" />
                </div>
              </div>
            </div>
          </Panel>
        </div>
      </div>
      <div className="md:col-start-2 wide:col-start-1 wide:row-start-3">
        <MeterStrip player={player} reading={reading} text={text} />
      </div>
      <div className="grid md:col-start-2 wide:row-span-2 wide:row-start-2">{children}</div>
    </main>
  );
}

interface FitScreenProps extends LearnProps, FitProps {
  readonly values: Values;
  readonly onValues: (values: Values) => void;
}

/** 「学ぶ」の「1 画面」。右下に、部品・力・エネルギー・計測の値を、1 つずつ出す。 */
export function FitScreen({ values, onValues, ...frame }: FitScreenProps) {
  const { handle, reading, energy, text, selected, onSelect } = frame;
  const { player } = handle;
  const { fit } = text;
  return (
    <FitFrame {...frame}>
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
    </FitFrame>
  );
}
