import { energyOf, inspect } from '../engine';
import { PoseContext, usePlayer } from './hooks/use-player';
import { SMALL_SECOND } from './model/sample';
import { ja } from './model/text';
import { ControlPanel } from './panels/ControlPanel';
import { EscapementView } from './panels/EscapementView';
import { EnergyPanel, MetersPanel } from './panels/MetersPanel';
import { PartsPanel } from './panels/PartsPanel';
import { StagePanel } from './panels/StagePanel';
import { TrainView } from './panels/TrainView';

/** 画面の全体（docs/architecture.md 4.7）。上から、操作、いまの段階、図、計測と収支、力の通り道。 */
export function App() {
  const movement = SMALL_SECOND;
  const text = ja;
  const handle = usePlayer(movement);
  const { player, watch } = handle;
  const reading = inspect(movement, player.record.state);
  const energy = player.beat === null ? null : energyOf(movement, player.beat);

  return (
    <PoseContext value={watch}>
      <div className="mx-auto max-w-[87.5rem] p-3">
        <header className="flex flex-wrap items-baseline gap-x-3 rounded-t-lg border border-line bg-panel px-4 py-3">
          <h1 className="m-0 text-xl font-bold">Watch Lens</h1>
          <p className="m-0 text-sm text-muted">{text.tagline}</p>
        </header>
        <ControlPanel {...handle} text={text} />
        <main className="mt-3 grid gap-3">
          <StagePanel {...handle} energy={energy} text={text} />
          <div className="grid items-start gap-3 lg:grid-cols-2">
            <TrainView movement={movement} powered={reading.springTorque > 0} text={text} />
            <EscapementView movement={movement} text={text} />
          </div>
          <div className="grid items-start gap-3 lg:grid-cols-2">
            <MetersPanel player={player} reading={reading} text={text} />
            <EnergyPanel energy={energy} text={text} />
          </div>
          <PartsPanel player={player} reading={reading} text={text} />
        </main>
        <footer className="mt-3 text-sm text-muted">{text.footer}</footer>
      </div>
    </PoseContext>
  );
}
