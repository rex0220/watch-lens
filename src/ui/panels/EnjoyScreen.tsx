import { useEffect, useState } from 'react';
import type { Text } from '../../text';
import { type Turn, useShown } from '../hooks/use-orbit';
import type { PlayerHandle } from '../hooks/use-player';
import { useTicker } from '../hooks/use-ticker';
import { faultNames } from '../model/lab';
import { trialNames } from '../model/trial';
import { ENJOY_LAYERS, ENJOY_SPREAD_LAYERS, ENJOY_VIEWS, type EnjoyView } from '../model/look';
import { type Voice, VOICES } from '../sound/voices';
import { Button, Choices } from './Button';
import { CloseupFigure } from './CloseupFigure';
import { FigurePair } from './FigurePair';
import { FigureNote, OrbitControls, StanceChoice } from './OrbitControls';
import { SpeedSelect } from './SpeedSelect';
import { StopwatchButton } from './StopwatchButton';
import { WatchFigure } from './WatchFigure';
import { WatchView } from './WatchView';
import { WhirlNote } from './WhirlNote';

interface EnjoyScreenProps extends PlayerHandle {
  readonly view: EnjoyView;
  readonly onView: (view: EnjoyView) => void;
  readonly turn: Turn;
  readonly text: Text;
  /** 図の `key`。機構が替わったら、図の中で覚えているものを、初めに戻す（5.22）。全画面のままにするので、画面の全体は作り直さない */
  readonly machine: string;
  /** 「試す」へ移る。故障か、実験の知らせを押したとき */
  readonly onLab: () => void;
}

const LAYER_SETS = { usual: ENJOY_LAYERS, spread: ENJOY_SPREAD_LAYERS } as const;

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
export function EnjoyScreen({ player, act, sync, watch, view, onView, turn, text, machine, onLab }: EnjoyScreenProps) {
  const sound = useTicker(true, watch);
  const full = useFullscreen();
  const [turning, setTurning] = useState(false);
  const stance = useShown(turn, (shown) => shown.stance);
  // 斜めから見られるのは、輪列の見える図だけ（5.15）
  const flat = view !== 'skeleton' && view !== 'train';
  const solid = !flat && stance !== 'front';
  const { controls: t, enjoy } = text;
  const { movement, motion, behind, stopped, action, record } = player;
  const { faults } = record.state;
  const [broken, trial] = [faultNames(movement, faults, text), trialNames(player, text)];
  /** 故障か、実験の知らせ。どちらも無ければ null */
  const tried = broken.length > 0 ? text.lab.notice(broken.join(text.part.and)) : trial.length > 0 ? text.trial.notice(trial.join(text.part.and)) : null;
  const busy = motion === 'run' || motion === 'live' || motion === 'skip';
  const timing = action !== null;
  // レバーが押さえて止まっているのは、ふだんのことなので、知らせない
  const notice = behind ? t.catching : player.windRefused ? (faults?.click === true ? t.windNoClick : t.windRefused) : player.refused !== null ? t.refused[player.refused] : stopped === null || stopped === 'held' ? '' : text.scene.stopped[stopped];
  /** 計っている間の Pause は、テンプを止めない。「ストップ」との違いを書く（SWT-06） */
  const paused = player.paused && notice === '';
  // 止まっていた時計は、巻いたら、合わせ直して動かす（5.4）。ストップウォッチは、計っていれば、巻いたときからまた計る（5.16）
  const wind = (): void => {
    let revived = false;
    act((p) => {
      // 描いた後に切れていることもあるので、巻く直前に確かめる
      const still = p.stopped !== null;
      p.wind();
      revived = still && p.stopped === null;
    });
    if (revived && !timing) sync();
  };
  // ブラウザーが断ったら、そのままの大きさで続ける
  const switchFullscreen = (): void => {
    (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  };
  const shared = { movement, faults, text, className: 'block size-full min-h-0 min-w-0', selected: null, onSelect: null } as const;
  return (
    <>
      <section aria-label={t.title} className="flex flex-wrap items-center gap-2 border border-t-0 border-line bg-panel px-4 py-2">
        <StopwatchButton player={player} act={act} text={text} />
        <Button tone="run" disabled={busy || (stopped !== null && player.record.position === player.latest)} onClick={() => act((p) => p.run())}>
          {t.run}
        </Button>
        <Button disabled={!busy} {...(timing ? { note: t.timing.pause } : {})} onClick={() => act((p) => p.pause())}>
          {t.pause}
        </Button>
        {timing ? null : (
          <Button disabled={behind} note={t.syncNote} onClick={sync}>
            {t.sync}
          </Button>
        )}
        {player.kind === 'quartz' ? null : (
          <Button disabled={behind} onClick={wind}>
            {t.wind}
          </Button>
        )}
        <SpeedSelect player={player} act={act} text={text} />
        <Choices label={text.watch.view} current={view} choices={ENJOY_VIEWS.map((key) => ({ key, label: text.watch.views[key] }))} onChoose={onView} />
        <StanceChoice turn={turn} flat={flat} text={text} />
        {solid ? (
          <button type="button" aria-expanded={turning} onClick={() => setTurning(!turning)} className="rounded border border-line px-3 py-1.5 text-sm font-semibold text-ink hover:bg-raised">
            {text.watch.orbit.open}
          </button>
        ) : null}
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
        {tried === null ? null : (
          <button type="button" title={text.lab.open} onClick={onLab} className="rounded border border-changed px-2 py-1 text-left text-sm font-semibold text-changed hover:bg-raised">
            {tried}
          </button>
        )}
        {paused ? <span className="text-xs text-muted">{t.timing.paused}</span> : null}
        {sound.on ? <span className="text-xs text-muted">{enjoy.soundNote}</span> : null}
      </section>
      {solid && turning ? (
        <section className="border border-t-0 border-line bg-panel px-4 py-2">
          <OrbitControls turn={turn} text={text} />
          <FigureNote movement={movement} turn={turn} flat={false} text={text} className="" />
        </section>
      ) : null}
      {/* つまみを開いて高さが足りなくなったら、図をつぶさずに、ページを送る */}
      <main key={machine} aria-label={enjoy.label} className={`relative flex-1 py-2 ${solid && turning ? 'min-h-52' : 'min-h-0'}`}>
        {view === 'both' ? (
          <FigurePair watch={<WatchFigure {...shared} view="dial" layers={ENJOY_LAYERS} powered={false} />} closeup={<CloseupFigure {...shared} plain />} />
        ) : view === 'escapement' ? (
          <CloseupFigure {...shared} plain />
        ) : (
          <WatchView {...shared} view={view} layers={LAYER_SETS} turn={turn} powered={false} upright={false} />
        )}
        <WhirlNote player={player} text={text} className="pointer-events-none absolute bottom-2 left-0" />
      </main>
    </>
  );
}
