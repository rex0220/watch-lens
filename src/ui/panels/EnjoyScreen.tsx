import { useEffect, useState } from 'react';
import type { Text } from '../../text';
import type { PlayerHandle } from '../hooks/use-player';
import { useTicker } from '../hooks/use-ticker';
import { ENJOY_LAYERS, ENJOY_VIEWS, type EnjoyView } from '../model/look';
import { type Voice, VOICES } from '../sound/voices';
import { Button, Segments } from './Button';
import { EscapementFigure } from './EscapementFigure';
import { FigurePair } from './FigurePair';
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
  const sound = useTicker(true, watch);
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
  const shared = { movement, text, className: 'block size-full min-h-0 min-w-0', selected: null, onSelect: null } as const;
  return (
    <>
      <section aria-label={t.title} className="flex flex-wrap items-center gap-2 border border-t-0 border-line bg-panel px-4 py-2">
        <Button primary disabled={busy || (stopped !== null && player.record.position === player.latest)} onClick={() => act((p) => p.run())}>
          {t.run}
        </Button>
        <Button disabled={!busy} onClick={() => act((p) => p.pause())}>
          {t.pause}
        </Button>
        <Button disabled={behind} note={t.syncNote} onClick={sync}>
          {t.sync}
        </Button>
        <Button disabled={behind} onClick={wind}>
          {t.wind}
        </Button>
        <SpeedSelect player={player} act={act} text={text} />
        <Segments toggle label={text.watch.view} current={view} choices={ENJOY_VIEWS.map((key) => ({ key, label: text.watch.views[key] }))} onChoose={onView} />
        <button
          type="button"
          aria-pressed={sound.on}
          title={enjoy.soundNote}
          onClick={sound.toggle}
          className={`rounded border px-3 py-1.5 text-sm font-semibold ${sound.on ? 'border-here bg-here/20 text-here underline underline-offset-4' : 'border-line text-ink hover:bg-raised'}`}
        >
          {enjoy.sound}
        </button>
        <select
          aria-label={enjoy.voice}
          title={enjoy.voice}
          value={sound.voice}
          onChange={({ target }) => sound.choose(target.value as Voice)}
          className="rounded border border-line bg-raised px-2 py-1.5 text-sm text-ink"
        >
          {VOICES.map((voice) => (
            <option key={voice} value={voice}>
              {enjoy.voices[voice]}
            </option>
          ))}
        </select>
        {document.fullscreenEnabled ? (
          <Button onClick={switchFullscreen}>{full ? enjoy.leaveFullscreen : enjoy.fullscreen}</Button>
        ) : null}
        <span role="status" className="text-sm text-changed">
          {notice}
        </span>
        {sound.on ? <span className="text-xs text-muted">{enjoy.soundNote}</span> : null}
      </section>
      <main aria-label={enjoy.label} className="min-h-0 flex-1 py-2">
        {view === 'both' ? (
          <FigurePair watch={<WatchFigure {...shared} view="dial" layers={ENJOY_LAYERS} powered={false} />} escapement={<EscapementFigure {...shared} />} />
        ) : view === 'escapement' ? (
          <EscapementFigure {...shared} />
        ) : (
          <WatchFigure {...shared} view={view} layers={ENJOY_LAYERS} powered={false} />
        )}
      </main>
    </>
  );
}
