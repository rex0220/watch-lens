import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Text } from '../../text';
import type { Demo } from '../hooks/use-demo';
import { type Turn, useShown } from '../hooks/use-orbit';
import type { PlayerHandle } from '../hooks/use-player';
import { useTicker } from '../hooks/use-ticker';
import { useWakeLock } from '../hooks/use-wake-lock';
import { INTERVALS, intervalOf } from '../model/demo';
import { faultNames } from '../model/lab';
import { trialNames } from '../model/trial';
import { ENJOY_VIEWS, type EnjoyView } from '../model/look';
import { type Voice, VOICES } from '../sound/voices';
import { Button, Choices, Even } from './Button';
import { EnjoyFigure } from './EnjoyFigure';
import { FigureNote, OrbitControls, StanceChoice } from './OrbitControls';
import { SpeedSelect } from './SpeedSelect';
import { StopwatchButton } from './StopwatchButton';
import { WhirlNote } from './WhirlNote';

interface EnjoyScreenProps extends PlayerHandle {
  readonly view: EnjoyView;
  readonly onView: (view: EnjoyView) => void;
  readonly turn: Turn;
  readonly text: Text;
  /** もう片方の種類（機械式かクオーツ）の時計の文。欄の幅をそろえるのに使う */
  readonly other: Text;
  readonly demo: Demo;
  /** 音を待たせているか */
  readonly quiet: RefObject<boolean>;
  /** デモを始める */
  readonly onDemo: () => void;
  /** 「試す」へ移る。故障か、実験の知らせを押したとき */
  readonly onLab: () => void;
}

const SELECT = 'rounded border border-line bg-raised px-2 py-1.5 text-sm text-ink';
/** 図の左下に重ねる知らせ。WhirlNote と同じ見た目 */
const NOTE = 'rounded bg-panel/85 px-1.5 text-xs text-changed';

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

interface WindButtonProps {
  /** 巻くゼンマイの無い、クオーツか */
  readonly absent: boolean;
  readonly disabled: boolean;
  readonly onClick: () => void;
  readonly children: string;
}

/** 「1 巻き巻く」。クオーツでは、同じ幅を空けて、並びを変えない（AD-54）。ここにフォーカスがあるままクオーツに替わったら、離れるまで、選べない見た目で残す（DEM-11）。 */
function WindButton({ absent, disabled, onClick, children }: WindButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  const [kept, setKept] = useState(!absent);
  useLayoutEffect(() => setKept(!absent || (button.current !== null && document.activeElement === button.current)), [absent]);
  if (absent && !kept) {
    return (
      <div aria-hidden inert className="invisible flex">
        <Button onClick={onClick}>{children}</Button>
      </div>
    );
  }
  return (
    <Button ref={button} disabled={disabled && !absent} fixed={absent} onClick={onClick} {...(absent ? { onBlur: () => setKept(false) } : {})}>
      {children}
    </Button>
  );
}

/** 「眺める」（UI-11）: 解説と数値を隠し、時計を画面いっぱいに出す。操作の欄は、機構の種類と見え方によらず、同じ並びにする（AD-54）。 */
export function EnjoyScreen({ player, act, sync, watch, view, onView, turn, text, other, demo, quiet, onDemo, onLab }: EnjoyScreenProps) {
  const sound = useTicker(true, watch, quiet);
  const dimming = useWakeLock(demo.on, demo.layer.key);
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
  const switchDemo = (): void => {
    if (demo.on) return demo.stop();
    setTurning(false);
    onDemo();
  };
  const views = (names: Text, label: string | null) => <Choices label={label} current={view} choices={ENJOY_VIEWS.map((key) => ({ key, label: names.watch.views[key] }))} onChoose={onView} />;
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
        <WindButton absent={player.kind === 'quartz'} disabled={behind} onClick={wind}>
          {t.wind}
        </WindButton>
        <SpeedSelect player={player} act={act} even text={text} />
        <Even spare={views(other, null)}>{views(text, text.watch.view)}</Even>
        <StanceChoice turn={turn} flat={flat} focusable text={text} />
        <button
          type="button"
          aria-disabled={!solid || undefined}
          aria-expanded={solid && turning}
          onClick={solid ? () => setTurning(!turning) : undefined}
          className={`rounded border border-line px-3 py-1.5 text-sm font-semibold ${solid ? 'text-ink hover:bg-raised' : 'cursor-not-allowed text-faint'}`}
        >
          {text.watch.orbit.open}
        </button>
        {/* 使っても、デモの切り替えを止めないもの（DEM-08） */}
        <div data-demo-keep className="contents">
          <button
            type="button"
            aria-pressed={sound.on}
            title={enjoy.soundNote}
            onClick={sound.toggle}
            className={`rounded border px-3 py-1.5 text-sm font-semibold ${sound.on ? 'border-here bg-here/20 text-here underline underline-offset-4' : 'border-line text-ink hover:bg-raised'}`}
          >
            {enjoy.sound}
          </button>
          <select aria-label={enjoy.voice} title={enjoy.voice} value={sound.voice} onChange={({ target }) => sound.choose(target.value as Voice)} className={SELECT}>
            {VOICES.map((voice) => (
              <option key={voice} value={voice}>
                {enjoy.voices[voice]}
              </option>
            ))}
          </select>
          {document.fullscreenEnabled ? <Button onClick={switchFullscreen}>{full ? enjoy.leaveFullscreen : enjoy.fullscreen}</Button> : null}
          <Button pressed={demo.on} fixed={behind && !demo.on} note={enjoy.demoNote} onClick={switchDemo}>
            {enjoy.demo}
          </Button>
          <select
            aria-label={enjoy.interval}
            title={enjoy.interval}
            value={demo.interval}
            onChange={({ target }) => {
              const next = intervalOf(target.value);
              if (next !== null) demo.choose(next);
            }}
            className={SELECT}
          >
            {INTERVALS.map((each) => (
              <option key={each} value={each}>
                {enjoy.intervals[each]}
              </option>
            ))}
          </select>
        </div>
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
      <main aria-label={enjoy.label} className={`relative flex-1 py-2 ${solid && turning ? 'min-h-52' : 'min-h-0'}`}>
        <EnjoyFigure demo={demo} />
        <div className="pointer-events-none absolute bottom-2 left-0 flex flex-col items-start gap-1">
          <div role="status" className="flex flex-col items-start gap-1">
            {demo.wrong ? <p className={NOTE}>{enjoy.wrongInterval}</p> : null}
            {dimming ? <p className={NOTE}>{enjoy.dimming}</p> : null}
          </div>
          <WhirlNote player={player} text={text} />
        </div>
      </main>
    </>
  );
}
