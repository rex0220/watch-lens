import type { ReactNode } from 'react';
import { CloseupFigure } from './CloseupFigure';
import { type LearnProps, poweredBy } from './FitScreen';
import { EnergyPanel, MetersPanel } from './MetersPanel';
import { Panel } from './Panel';
import { PartPanel } from './PartPanel';
import { PartsPanel } from './PartsPanel';
import { StagePanel } from './StagePanel';
import { WatchPanel } from './WatchPanel';
import { WhirlNote } from './WhirlNote';

/** 「全部並べる」（5.10）: 上から、解説、図と部品の値、計測と収支、力の通り道。children は、解説の次に置く欄（「試す」）。 */
export function AllScreen({ handle, reading, energy, look, text, selected, onSelect, children = null }: LearnProps & { readonly children?: ReactNode }) {
  const { player } = handle;
  const { movement, record } = player;
  const { faults } = record.state;
  return (
    <main className="mt-3 grid gap-3">
      <StagePanel {...handle} text={text} />
      {children}
      {/* 広い画面では 2 列。狭い画面では、列をほどいて、図、部品の値、脱進機、計測の順に並べる */}
      <div className="grid items-start gap-3 lg:grid-cols-2 *:max-lg:contents">
        <div className="grid gap-3">
          <div>
            <WatchPanel movement={movement} look={look} faults={faults} powered={poweredBy(reading)} text={text} selected={selected} onSelect={onSelect} />
            <WhirlNote player={player} text={text} className="mt-1" />
          </div>
          <div className="max-lg:order-1">
            <MetersPanel player={player} reading={reading} text={text} />
          </div>
          <div className="max-lg:order-1">
            <EnergyPanel energy={energy} text={text} />
          </div>
        </div>
        <div className="grid gap-3">
          <PartPanel player={player} reading={reading} text={text} selected={selected} onSelect={onSelect} />
          <Panel title={movement.kind === 'quartz' ? text.motor.title : text.escapement.title}>
            <CloseupFigure movement={movement} faults={faults} text={text} className="mx-auto block h-auto w-full max-w-xl" selected={selected} onSelect={onSelect} />
            {movement.kind === 'quartz' ? <p className="mt-2 text-xs text-muted">{text.motor.lampNote}</p> : null}
          </Panel>
        </div>
      </div>
      <PartsPanel player={player} reading={reading} selected={selected} text={text} />
    </main>
  );
}
