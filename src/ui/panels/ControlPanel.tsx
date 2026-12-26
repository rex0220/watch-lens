import { useState } from 'react';
import type { PlayerHandle } from '../hooks/use-player';
import { fixed } from '../../text/format';
import type { Text } from '../../text';
import { Button, Segments } from './Button';
import { SpeedSelect } from './SpeedSelect';
import { StopwatchButton } from './StopwatchButton';

/** まとめて進める長さ（秒）。ストップウォッチでは短くする（SWT-07） */
const SKIPS = { clock: [60, 3600, 21_600, 86_400], stopwatch: [10, 60, 600, 3600] } as const;
const SLIDER = 'min-w-0 w-full accent-accent disabled:cursor-not-allowed disabled:opacity-50';
const OUTPUT = 'font-mono text-sm whitespace-nowrap tabular-nums text-ink';

/**
 * 操作: 実行の行、履歴の行、1 ビートの中の行（UI-01・UI-02）。
 * compact（「1 画面」）では、広い窓で 2 つのスライダーを 1 行に並べ、狭い窓で主な操作のほかを畳む（5.14）。
 */
export function ControlPanel({ player, act, sync, text, compact = false }: PlayerHandle & { readonly text: Text; readonly compact?: boolean }) {
  const [more, setMore] = useState(false);
  const extra = compact && !more ? 'contents max-sm:hidden' : 'contents';
  const t = text.controls;
  const { motion, behind, record, oldest, latest, beat, seconds, progress, action } = player;
  const timing = action !== null;
  const busy = motion === 'run' || motion === 'live' || motion === 'skip';
  const past = record.position < latest;
  const canAdvance = past || beat !== null;
  const notice = progress !== null ? t.skipping(Math.floor(progress * 100)) : behind ? t.catching : player.windRefused ? (record.state.faults?.click === true ? t.windNoClick : t.windRefused) : player.refused !== null ? t.refused[player.refused] : '';
  const milliseconds = (value: number): string => fixed(value * 1000, 2);
  /** つまみの右端は、再生できる終わり。途中で止めた記録では、ビートの長さより短い */
  const withinText = t.withinText(milliseconds(seconds), milliseconds(player.until));

  return (
    <section aria-label={t.title} className="rounded-b-lg border border-t-0 border-line bg-panel lg:sticky lg:top-0 lg:z-10">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2">
        <StopwatchButton player={player} act={act} text={text} />
        <Button tone="run" disabled={busy || !canAdvance} onClick={() => act((p) => p.run())}>
          {t.run}
        </Button>
        <Button disabled={!busy} {...(timing ? { note: t.timing.pause } : {})} onClick={() => act((p) => p.pause())}>
          {t.pause}
        </Button>
        <Button disabled={behind || (record.position === oldest && seconds === 0)} onClick={() => act((p) => p.stepBack())}>
          {t.stepBack}
        </Button>
        <Button disabled={busy || !canAdvance} onClick={() => act((p) => p.step())}>
          {t.step}
        </Button>
        {compact ? (
          <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="rounded border border-line px-3 py-1.5 text-sm font-semibold text-ink hover:bg-raised sm:hidden">
            {t.more}
          </button>
        ) : null}
        <div className={extra}>
          <Button disabled={behind} {...(timing ? { note: t.timing.reset } : {})} onClick={() => act((p) => p.reset())}>
            {t.reset}
          </Button>
          <SpeedSelect player={player} act={act} text={text} />
          <div className="flex items-center gap-2 text-sm text-muted">
            <span aria-hidden="true">{t.skip}</span>
            <Segments
              label={t.skip}
              disabled={busy || !canAdvance}
              choices={SKIPS[timing ? 'stopwatch' : 'clock'].map((key) => ({ key, label: t.skips[key] }))}
              onChoose={(amount) => act((p) => p.skip(amount))}
            />
          </div>
          {/* クオーツには、ゼンマイが無い */}
          {player.kind === 'quartz' ? null : (
            <Button disabled={behind} onClick={() => act((p) => p.wind())}>
              {t.wind}
            </Button>
          )}
          {/* ストップウォッチには、時刻が無い */}
          {timing ? null : (
            <Button disabled={behind} note={t.syncNote} onClick={sync}>
              {t.sync}
            </Button>
          )}
        </div>
        {past ? <span className="rounded border border-changed px-2 py-1 text-sm font-semibold text-changed">{t.past}</span> : null}
        <span role="status" className="text-sm text-changed">
          {notice}
        </span>
      </div>

      {/* 数値の欄は幅を決めておく。文の長さでスライダーの幅が変わると、動かしている間につまみがずれる */}
      <div
        className={`grid grid-cols-[auto_minmax(6rem,1fr)] items-center gap-x-3 gap-y-1.5 px-4 pb-2 sm:grid-cols-[auto_minmax(8rem,1fr)_21.5rem] ${
          compact ? 'wide:grid-cols-[auto_minmax(8rem,1fr)_21.5rem_auto_minmax(8rem,1fr)_auto]' : ''
        }`}
      >
        <div className={extra}>
          <label htmlFor="history" className="text-sm text-muted">
            {t.history}
          </label>
          <input
            id="history"
            type="range"
            min={oldest}
            max={latest}
            value={record.position}
            disabled={behind || oldest === latest}
            aria-valuetext={t.historyText(record.position, oldest, latest)}
            onChange={({ target }) => act((p) => p.seek(Number(target.value)))}
            className={SLIDER}
          />
          <div className="flex items-center justify-between gap-2 max-sm:col-span-2">
            <span className={OUTPUT}>{t.historyText(record.position, oldest, latest)}</span>
            <button
              type="button"
              disabled={behind || !past}
              onClick={() => act((p) => p.seek(p.latest))}
              className="shrink-0 rounded border border-line px-3 py-0.5 text-sm font-semibold text-ink enabled:hover:bg-raised disabled:cursor-not-allowed disabled:text-faint"
            >
              {t.latest}
            </button>
          </div>
        </div>
        <label htmlFor="within" className="text-sm text-muted">
          {t.within}
        </label>
        <input
          id="within"
          type="range"
          min={0}
          max={1000}
          value={Math.round(player.share * 1000)}
          disabled={behind || beat === null}
          aria-valuetext={withinText}
          onChange={({ target }) => act((p) => p.moveTo(Number(target.value) / 1000))}
          className={SLIDER}
        />
        <span className={`${OUTPUT} max-sm:col-span-2`}>{withinText}</span>
      </div>
    </section>
  );
}
