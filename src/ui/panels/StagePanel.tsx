import type { PlayerHandle } from '../hooks/use-player';
import { type Text, tellHappening, tellScene } from '../../text';
import { digits } from '../../text/format';
import { type Player, stretchOf } from '../model/player';
import { storyOf } from '../model/story';
import { Segments } from './Button';
import { Panel } from './Panel';

const MOVE = 'rounded border border-line px-3 py-1 text-sm font-semibold text-ink enabled:hover:bg-raised disabled:cursor-not-allowed disabled:text-faint';

/** 「ほぼ実際の速さ」と書く、実際との比の限り。延ばしても、縮めても */
const NEARLY = 1.2;

/** クオーツの、いまの段階を、実際の何倍に延ばして見せているか（QTZ-07）。Step と Step Back では、実際より速い段階もある。止まっている間は、いまの速さで動かすときのもの */
function stretchText({ kind, beat, stage, tempo, speed }: Player, t: Text['stage']): string | null {
  if (kind !== 'quartz' || beat?.kind !== 'quartz') return null;
  const times = tempo > 0 ? 1 / tempo : speed === 'stretch' ? stretchOf(beat, stage) : 1;
  if (times === 1) return t.real;
  if (times > NEARLY) return t.stretched(digits(times, 2));
  return times < 1 / NEARLY ? t.hurried(digits(1 / times, 2)) : t.nearlyReal;
}

/** 解説: いまの段階と、いまの状態になったわけ（UI-04）。段階ごとの移動（STP-06）。compact は「1 画面」、low はその「試す」で、文の欄を低くする。 */
export function StagePanel({ player, act, text, compact = false, low = false }: PlayerHandle & { readonly text: Text; readonly compact?: boolean; readonly low?: boolean }) {
  const t = text.stage;
  const { beat, stopped, record, latest, stage, behind, reachable, paused, takesBack } = player;
  /** 計算では動きを出せない止まり方か。レバーが押さえているのは、そこで本当に止まっている */
  const failed = stopped !== null && stopped !== 'held';
  const { scene, happening } = storyOf(player);
  const why = happening === null ? '' : tellHappening(happening, text).join(text.lang === 'ja' ? '' : ' ');
  /** 何が変わったかを、いまの段階より先に書くもの */
  const leads = happening?.kind === 'fault' || happening?.kind === 'restore' || happening?.kind === 'trial';
  const stretch = stretchText(player, t);
  const previous = (
    <button type="button" className={MOVE} disabled={behind || !player.canGoBack} onClick={() => act((p) => p.previousStage())}>
      {t.previous}
    </button>
  );
  const next = (
    <button type="button" className={MOVE} disabled={behind || (beat === null && record.position === latest)} onClick={() => act((p) => p.nextStage())}>
      {t.next}
    </button>
  );
  const stages = (
    <Segments
      label={t.choose}
      disabled={behind || beat === null}
      current={beat === null ? null : stage}
      choices={(beat?.segments.map(({ phase }) => phase) ?? (['rest', 'unlock', 'impulse', 'drop', 'hold'] as const))
        .map((phase, key) => ({ key, label: t.names[phase], fullName: t.fullNames[phase], disabled: beat !== null && !reachable[key] }))
        // クオーツの、このビートに無い段階（押し直す）は、出さない（5.21）
        .filter(({ key }) => beat?.kind !== 'quartz' || beat.segments[key]?.seconds !== 0)}
      onChoose={(key) => act((p) => p.goToStage(key))}
    />
  );
  return (
    <Panel
      title={t.title}
      aside={
        compact && player.kind === 'quartz' ? (
          // 「押し直す」が出たり消えたりしても、下が動かないように、段階はいつも 2 行目に並べる
          <>
            <div className="flex gap-2">
              {previous}
              {next}
            </div>
            <div className="flex w-full">{stages}</div>
          </>
        ) : (
          <div className={`flex-wrap items-center gap-2 ${compact ? 'contents md:flex' : 'flex'}`}>
            {previous}
            {stages}
            {next}
          </div>
        )
      }
    >
      {/* 動かしている間は、読み上げを続けない。高さを決めておき、文の長さで下の図が動かないようにする。「1 画面」では、あふれたら中を送る */}
      <div aria-live={player.motion === 'idle' ? 'polite' : 'off'} className={`text-[0.95rem] leading-6 ${compact ? `scroll-pane -my-1 h-[clamp(8rem,22svh,14rem)] overflow-y-auto ${low ? 'md:h-[clamp(4.75rem,22svh-7.5rem,12rem)]' : ''}` : 'min-h-24'}`}>
        {/* 止まったわけと、故障を変えたか戻したことは、先に書く。低い欄（「試す」）でも、送らずに読める */}
        {takesBack ? <p className="mb-1 font-semibold">{t.takesBack}</p> : null}
        {leads ? <p className="mb-1">{why}</p> : null}
        {stretch === null || beat === null ? null : (
          <p className="text-sm text-muted">
            <span className="font-semibold text-here">{t.names[player.pose.phase]}</span> {stretch}
          </p>
        )}
        <p className={failed ? 'font-semibold text-changed' : ''}>{tellScene(scene, text)}</p>
        {/* 部品を外して止まったときは、テンプがおさまるまで計算している */}
        {failed && stopped !== 'run-down' ? <p className="text-sm text-muted">{text.scene.stoppedNote}</p> : null}
        {happening === null || leads ? null : <p className="mt-1 text-sm text-muted">{why}</p>}
        {paused ? <p className="mt-1 text-sm text-muted">{text.controls.timing.paused}</p> : null}
      </div>
    </Panel>
  );
}
