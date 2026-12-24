import type { BeatEnergy } from '../../engine';
import type { PlayerHandle } from '../hooks/use-player';
import { describeStage } from '../model/stage-text';
import type { Text } from '../model/text';
import { Segments } from './Button';
import { Panel } from './Panel';

const MOVE = 'rounded border border-line px-3 py-1 text-sm font-semibold text-ink enabled:hover:bg-raised disabled:cursor-not-allowed disabled:text-faint';

/** いまの段階と、段階ごとの移動（STP-06）。 */
export function StagePanel({ player, act, energy, text }: PlayerHandle & { readonly energy: BeatEnergy | null; readonly text: Text }) {
  const t = text.stage;
  const { beat, stopped, record, oldest, latest, seconds, stage } = player;
  return (
    <Panel
      title={t.title}
      aside={
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={MOVE} disabled={record.position === oldest && seconds === 0} onClick={() => act((p) => p.previousStage())}>
            {t.previous}
          </button>
          <Segments
            label={t.choose}
            disabled={beat === null}
            current={beat === null ? null : stage}
            choices={(beat?.segments.map(({ phase }) => phase) ?? (['rest', 'unlock', 'impulse', 'drop', 'hold'] as const)).map((phase, key) => ({ key, label: t.names[phase], fullName: t.fullNames[phase] }))}
            onChoose={(key) => act((p) => p.goToStage(key))}
          />
          <button type="button" className={MOVE} disabled={beat === null && record.position === latest} onClick={() => act((p) => p.nextStage())}>
            {t.next}
          </button>
        </div>
      }
    >
      {/* 動かしている間は、読み上げを続けない。高さを決めておき、文の長さで下の図が動かないようにする */}
      <div aria-live={player.motion === 'idle' ? 'polite' : 'off'} className="min-h-12 text-[0.95rem] leading-6">
        <p className={stopped === null ? '' : 'font-semibold text-changed'}>{describeStage(player, energy, t)}</p>
        {stopped === null ? null : <p className="text-sm text-muted">{t.stoppedNote}</p>}
      </div>
    </Panel>
  );
}
