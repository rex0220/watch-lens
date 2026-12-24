import type { PlayerHandle } from '../hooks/use-player';
import { fixed } from '../model/format';
import { SPEEDS, type Speed } from '../model/player';
import type { Text } from '../model/text';
import { Button, Segments } from './Button';

/** まとめて進める長さ（秒） */
const SKIPS = [60, 3600, 21_600, 86_400] as const;
const SLIDER = 'min-w-0 w-full accent-accent disabled:cursor-not-allowed disabled:opacity-50';
const OUTPUT = 'font-mono text-sm whitespace-nowrap tabular-nums text-ink';

/** 操作: 実行の行、履歴の行、1 ビートの中の行（UI-01・UI-02）。 */
export function ControlPanel({ player, act, text: { controls: t } }: PlayerHandle & { readonly text: Text }) {
  const { motion, record, oldest, latest, beat, seconds, progress } = player;
  const busy = motion === 'run' || motion === 'skip';
  const past = record.position < latest;
  const canAdvance = past || beat !== null;
  const notice = progress !== null ? t.skipping(Math.floor(progress * 100)) : player.windRefused ? t.windRefused : '';
  const milliseconds = (value: number): string => fixed(value * 1000, 2);

  return (
    <section aria-label={t.title} className="rounded-b-lg border border-t-0 border-line bg-panel lg:sticky lg:top-0 lg:z-10">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2">
        <Button primary disabled={busy || !canAdvance} onClick={() => act((p) => p.run())}>
          {t.run}
        </Button>
        <Button disabled={!busy} onClick={() => act((p) => p.pause())}>
          {t.pause}
        </Button>
        <Button disabled={record.position === oldest && seconds === 0} onClick={() => act((p) => p.stepBack())}>
          {t.stepBack}
        </Button>
        <Button disabled={busy || !canAdvance} onClick={() => act((p) => p.step())}>
          {t.step}
        </Button>
        <Button onClick={() => act((p) => p.reset())}>{t.reset}</Button>

        <label className="ml-2 flex items-center gap-2 text-sm text-muted">
          {t.speed}
          <select
            value={player.speed}
            onChange={({ target }) => act((p) => p.setSpeed(Number(target.value) as Speed))}
            className="rounded border border-line bg-raised px-2 py-1.5 font-mono text-sm text-ink"
          >
            {SPEEDS.map((speed) => (
              <option key={speed} value={speed}>
                {t.speeds[speed]}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-2 text-sm text-muted">
          <span aria-hidden="true">{t.skip}</span>
          <Segments
            label={t.skip}
            disabled={busy || !canAdvance}
            choices={SKIPS.map((key) => ({ key, label: t.skips[key] }))}
            onChoose={(amount) => act((p) => p.skip(amount))}
          />
        </div>
        <Button onClick={() => act((p) => p.wind())}>{t.wind}</Button>
        {past ? <span className="rounded border border-changed px-2 py-1 text-sm font-semibold text-changed">{t.past}</span> : null}
        <span role="status" className="text-sm text-changed">
          {notice}
        </span>
      </div>

      {/* 数値の欄は幅を決めておく。文の長さでスライダーの幅が変わると、動かしている間につまみがずれる */}
      <div className="grid grid-cols-[auto_minmax(6rem,1fr)] items-center gap-x-3 gap-y-1.5 px-4 pb-2 sm:grid-cols-[auto_minmax(8rem,1fr)_21.5rem]">
        <label htmlFor="history" className="text-sm text-muted">
          {t.history}
        </label>
        <input
          id="history"
          type="range"
          min={oldest}
          max={latest}
          value={record.position}
          disabled={oldest === latest}
          aria-valuetext={t.historyText(record.position, oldest, latest)}
          onChange={({ target }) => act((p) => p.seek(Number(target.value)))}
          className={SLIDER}
        />
        <div className="flex items-center justify-between gap-2 max-sm:col-span-2">
          <span className={OUTPUT}>{t.historyText(record.position, oldest, latest)}</span>
          <button
            type="button"
            disabled={!past}
            onClick={() => act((p) => p.seek(p.latest))}
            className="shrink-0 rounded border border-line px-3 py-0.5 text-sm font-semibold text-ink enabled:hover:bg-raised disabled:cursor-not-allowed disabled:text-faint"
          >
            {t.latest}
          </button>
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
          disabled={beat === null}
          aria-valuetext={t.withinText(milliseconds(seconds), milliseconds(beat?.seconds ?? 0))}
          onChange={({ target }) => act((p) => p.moveTo(Number(target.value) / 1000))}
          className={SLIDER}
        />
        <span className={`${OUTPUT} max-sm:col-span-2`}>{t.withinText(milliseconds(seconds), milliseconds(beat?.seconds ?? 0))}</span>
      </div>
    </section>
  );
}
