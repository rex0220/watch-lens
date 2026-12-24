import { useEffect, useState } from 'react';
import type { Text } from '../../text';
import type { PlayerHandle } from '../hooks/use-player';
import { useTicker } from '../hooks/use-ticker';
import { ENJOY_LAYERS, ENJOY_VIEWS, type EnjoyView } from '../model/look';
import { Button, Segments } from './Button';
import { EscapementFigure } from './EscapementFigure';
import { SpeedSelect } from './SpeedSelect';
import { WatchFigure } from './WatchFigure';

interface EnjoyScreenProps extends PlayerHandle {
  readonly view: EnjoyView;
  readonly onView: (view: EnjoyView) => void;
  readonly text: Text;
}

/** 全画面かどうか。Esc で抜けたときも合わせる。 */
function useFullscreen(): boolean {
  const [full, setFull] = useState(document.fullscreenElement !== null);
  useEffect(() => {
    const change = (): void => setFull(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', change);
    return () => {
      document.removeEventListener('fullscreenchange', change);
      // 「学ぶ」へ戻ったら、全画面から抜ける
      if (document.fullscreenElement !== null) document.exitFullscreen().catch(() => {});
    };
  }, []);
  return full;
}

/** 「眺める」（UI-11）: 解説と数値を隠し、時計を画面いっぱいに出す。 */
export function EnjoyScreen({ player, act, sync, watch, view, onView, text }: EnjoyScreenProps) {
  const [sound, toggleSound] = useTicker(true, watch);
  const full = useFullscreen();
  const { controls: t, enjoy } = text;
  const { movement, motion, behind, stopped } = player;
  const busy = motion === 'run' || motion === 'live' || motion === 'skip';
  const notice = behind ? t.catching : player.windRefused ? t.windRefused : stopped === null ? '' : text.scene.stopped[stopped];
  // 止まっていた時計は、巻いたら、合わせ直して動かす（5.4）
  const wind = (): void => {
    let revived = false;
    act((p) => {
      // 描いた後に切れていることもあるので、巻く直前に確かめる
      const still = p.stopped !== null;
      p.wind();
      revived = still && p.stopped === null;
    });
    if (revived) sync();
  };
  // ブラウザーが断ったら、そのままの大きさで続ける
  const switchFullscreen = (): void => {
    (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  };
  const figure = 'block size-full min-h-0 min-w-0';
  const selecting = { selected: null, onSelect: null } as const;
  return (
    <>
      <section aria-label={t.title} className="flex flex-wrap items-center gap-2 border border-t-0 border-line bg-panel px-4 py-2">
        <Button primary disabled={busy || (stopped !== null && player.record.position === player.latest)} onClick={() => act((p) => p.run())}>
          {t.run}
        </Button>
        <Button disabled={!busy} onClick={() => act((p) => p.pause())}>
          {t.pause}
        </Button>
        <Button disabled={behind} onClick={sync}>
          {t.sync}
        </Button>
        <Button disabled={behind} onClick={wind}>
          {t.wind}
        </Button>
        <SpeedSelect player={player} act={act} text={text} />
        <Segments toggle label={text.watch.view} current={view} choices={ENJOY_VIEWS.map((key) => ({ key, label: text.watch.views[key] }))} onChoose={onView} />
        <button
          type="button"
          aria-pressed={sound}
          title={enjoy.soundNote}
          onClick={toggleSound}
          className={`rounded border px-3 py-1.5 text-sm font-semibold ${sound ? 'border-here bg-here/20 text-here underline underline-offset-4' : 'border-line text-ink hover:bg-raised'}`}
        >
          {enjoy.sound}
        </button>
        {document.fullscreenEnabled ? (
          <Button onClick={switchFullscreen}>{full ? enjoy.leaveFullscreen : enjoy.fullscreen}</Button>
        ) : null}
        <span role="status" className="text-sm text-changed">
          {notice}
        </span>
        {sound ? <span className="text-xs text-muted">{enjoy.soundNote}</span> : null}
      </section>
      <main aria-label={enjoy.label} className={`grid min-h-0 flex-1 gap-2 py-2 ${view === 'both' ? 'landscape:grid-cols-2 portrait:grid-rows-2' : ''}`}>
        {view === 'escapement' ? null : (
          <WatchFigure movement={movement} view={view === 'both' ? 'dial' : view} layers={ENJOY_LAYERS} powered={false} text={text} className={figure} {...selecting} />
        )}
        {view === 'escapement' || view === 'both' ? <EscapementFigure movement={movement} text={text} className={figure} {...selecting} /> : null}
      </main>
    </>
  );
}
