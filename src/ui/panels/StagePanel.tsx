import type { PlayerHandle } from '../hooks/use-player';
import { type Text, tellHappening, tellScene } from '../../text';
import { storyOf } from '../model/story';
import { Segments } from './Button';
import { Panel } from './Panel';

const MOVE = 'rounded border border-line px-3 py-1 text-sm font-semibold text-ink enabled:hover:bg-raised disabled:cursor-not-allowed disabled:text-faint';

/** 解説: いまの段階と、いまの状態になったわけ（UI-04）。段階ごとの移動（STP-06）。 */
export function StagePanel({ player, act, text, compact = false }: PlayerHandle & { readonly text: Text; readonly compact?: boolean }) {
  const t = text.stage;
  const { beat, stopped, record, oldest, latest, seconds, stage, behind, reachable, motion, action } = player;
  /** 計算では動きを出せない止まり方か。レバーが押さえているのは、そこで本当に止まっている */
  const failed = stopped !== null && stopped !== 'held';
  const paused = action === 'stop' && motion === 'idle' && record.position === latest && beat !== null;
  const { scene, happening } = storyOf(player);
  return (
    <Panel
      title={t.title}
      aside={
        <div className={`flex-wrap items-center gap-2 ${compact ? 'contents md:flex' : 'flex'}`}>
          <button type="button" className={MOVE} disabled={behind || (record.position === oldest && seconds === 0)} onClick={() => act((p) => p.previousStage())}>
            {t.previous}
          </button>
          <Segments
            label={t.choose}
            disabled={behind || beat === null}
            current={beat === null ? null : stage}
            choices={(beat?.segments.map(({ phase }) => phase) ?? (['rest', 'unlock', 'impulse', 'drop', 'hold'] as const)).map((phase, key) => ({ key, label: t.names[phase], fullName: t.fullNames[phase], disabled: beat !== null && !reachable[key] }))}
            onChoose={(key) => act((p) => p.goToStage(key))}
          />
          <button type="button" className={MOVE} disabled={behind || (beat === null && record.position === latest)} onClick={() => act((p) => p.nextStage())}>
            {t.next}
          </button>
        </div>
      }
    >
      {/* 動かしている間は、読み上げを続けない。高さを決めておき、文の長さで下の図が動かないようにする。「1 画面」では、あふれたら中を送る */}
      <div aria-live={player.motion === 'idle' ? 'polite' : 'off'} className={`text-[0.95rem] leading-6 ${compact ? 'scroll-pane -my-1 h-[clamp(8rem,22svh,14rem)] overflow-y-auto' : 'min-h-24'}`}>
        <p className={failed ? 'font-semibold text-changed' : ''}>{tellScene(scene, text)}</p>
        {failed ? <p className="text-sm text-muted">{text.scene.stoppedNote}</p> : null}
        {happening === null ? null : <p className="mt-1 text-sm text-muted">{tellHappening(happening, text).join(text.lang === 'ja' ? '' : ' ')}</p>}
        {paused ? <p className="mt-1 text-sm text-muted">{text.controls.timing.paused}</p> : null}
      </div>
    </Panel>
  );
}
