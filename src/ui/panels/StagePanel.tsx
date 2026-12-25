import type { PlayerHandle } from '../hooks/use-player';
import { type Text, tellHappening, tellScene } from '../../text';
import { storyOf } from '../model/story';
import { Segments } from './Button';
import { Panel } from './Panel';

const MOVE = 'rounded border border-line px-3 py-1 text-sm font-semibold text-ink enabled:hover:bg-raised disabled:cursor-not-allowed disabled:text-faint';

/** 解説: いまの段階と、いまの状態になったわけ（UI-04）。段階ごとの移動（STP-06）。compact は「1 画面」、low はその「試す」で、文の欄を低くする。 */
export function StagePanel({ player, act, text, compact = false, low = false }: PlayerHandle & { readonly text: Text; readonly compact?: boolean; readonly low?: boolean }) {
  const t = text.stage;
  const { beat, stopped, record, latest, stage, behind, reachable, paused, takesBack } = player;
  /** 計算では動きを出せない止まり方か。レバーが押さえているのは、そこで本当に止まっている */
  const failed = stopped !== null && stopped !== 'held';
  const { scene, happening } = storyOf(player);
  const why = happening === null ? '' : tellHappening(happening, text).join(text.lang === 'ja' ? '' : ' ');
  /** 何が変わったかを、いまの段階より先に書くもの */
  const leads = happening?.kind === 'fault' || happening?.kind === 'restore';
  return (
    <Panel
      title={t.title}
      aside={
        <div className={`flex-wrap items-center gap-2 ${compact ? 'contents md:flex' : 'flex'}`}>
          <button type="button" className={MOVE} disabled={behind || !player.canGoBack} onClick={() => act((p) => p.previousStage())}>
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
      <div aria-live={player.motion === 'idle' ? 'polite' : 'off'} className={`text-[0.95rem] leading-6 ${compact ? `scroll-pane -my-1 h-[clamp(8rem,22svh,14rem)] overflow-y-auto ${low ? 'md:h-[clamp(4.75rem,22svh-7.5rem,12rem)]' : ''}` : 'min-h-24'}`}>
        {/* 止まったわけと、故障を変えたか戻したことは、先に書く。低い欄（「試す」）でも、送らずに読める */}
        {takesBack ? <p className="mb-1 font-semibold">{t.takesBack}</p> : null}
        {leads ? <p className="mb-1">{why}</p> : null}
        <p className={failed ? 'font-semibold text-changed' : ''}>{tellScene(scene, text)}</p>
        {/* 部品を外して止まったときは、テンプがおさまるまで計算している */}
        {failed && stopped !== 'run-down' ? <p className="text-sm text-muted">{text.scene.stoppedNote}</p> : null}
        {happening === null || leads ? null : <p className="mt-1 text-sm text-muted">{why}</p>}
        {paused ? <p className="mt-1 text-sm text-muted">{text.controls.timing.paused}</p> : null}
      </div>
    </Panel>
  );
}
