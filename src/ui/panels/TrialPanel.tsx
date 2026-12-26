import { type Dial, DIAL_RANGE, DIALS, DRIVES, isSameTrial, NO_TRIAL, type Snag, type TrialChange } from '../../engine';
import { drawText, type Text } from '../../text';
import type { QuartzHandle } from '../hooks/use-player';
import { dialEffect, drawsOf, trialShown } from '../model/trial';
import { Segments } from './Button';
import { Panel } from './Panel';

interface TrialPanelProps extends Pick<QuartzHandle, 'player' | 'act'> {
  readonly text: Text;
}

const LABEL = 'text-sm text-muted';

/** 実験の操作（QTZ-11・15）。追い付いている間は、どれも動かせない（5.4）。 */
export function TrialPanel({ player, act, text }: TrialPanelProps) {
  const t = text.trial;
  const { movement, behind } = player;
  const { trial, waiting } = trialShown(player);
  const change = (next: TrialChange): void => act((p) => p.setTrial(next));
  const draws = drawsOf(player);
  const dial = (key: Dial) => {
    const { least, most, step } = DIAL_RANGE[key];
    const value = trial[key];
    const usual = value === NO_TRIAL[key];
    const effect = dialEffect(movement, trial, key, text);
    return (
      <div key={key} className="contents">
        <label htmlFor={`trial-${key}`} className={`whitespace-nowrap ${usual ? 'text-muted' : 'text-ink'}`}>
          {t.dials[key]}
        </label>
        <input
          id={`trial-${key}`}
          type="range"
          min={least}
          max={most}
          step={step}
          value={value}
          disabled={behind}
          aria-valuetext={text.lab.valueText(value, effect)}
          onChange={({ target }) => change({ type: key, value: Number(target.value) })}
          className={`w-full min-w-0 disabled:cursor-not-allowed disabled:opacity-50 ${usual ? 'accent-accent' : 'accent-changed'}`}
        />
        <span aria-hidden="true" className="text-right font-mono tabular-nums">
          {value}
        </span>
        <span aria-hidden="true" className={`text-xs whitespace-nowrap max-sm:col-span-2 max-sm:col-start-2 max-sm:mb-1 ${usual ? 'text-muted' : 'text-changed'}`}>
          {effect}
        </span>
      </div>
    );
  };
  return (
    <Panel
      title={t.title}
      aside={
        <div className="flex items-center gap-3">
          {/* 見出しの行に出して、出たり消えたりしても、つまみとボタンが動かないようにする */}
          {waiting ? <p className="text-xs text-changed">{t.later}</p> : null}
          <button
            type="button"
            disabled={behind || isSameTrial(trial, NO_TRIAL)}
            onClick={() => change({ type: 'reset' })}
            className="rounded border border-line px-2.5 py-0.5 text-sm font-semibold text-ink enabled:hover:bg-raised disabled:cursor-not-allowed disabled:text-faint"
          >
            {t.reset}
          </button>
        </div>
      }
    >
      {/* 効き目の欄は、故障の欄と同じく、幅を決めておく（FaultPanel） */}
      <div className="grid grid-cols-[auto_minmax(4rem,1fr)_1.75rem] items-center gap-x-2.5 gap-y-0.5 text-sm sm:grid-cols-[auto_minmax(4rem,1fr)_1.75rem_6rem]">{DIALS.map(dial)}</div>
      <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2.5 gap-y-1 max-sm:grid-cols-1">
        <span aria-hidden="true" className={LABEL}>
          {t.drive}
        </span>
        <div className="flex">
          <Segments toggle low label={t.drive} current={trial.drive} disabled={behind} choices={DRIVES.map((key) => ({ key, label: t.drives[key] }))} onChoose={(value) => change({ type: 'drive', value })} />
        </div>
        <span aria-hidden="true" className={LABEL}>
          {t.alternate}
        </span>
        <div className="flex">
          <Segments
            toggle
            low
            label={t.alternate}
            current={trial.alternate ? 'on' : 'off'}
            disabled={behind}
            choices={(['on', 'off'] as const).map((key) => ({ key, label: t.alternates[key] }))}
            onChoose={(key) => change({ type: 'alternate', value: key === 'on' })}
          />
        </div>
        <span aria-hidden="true" className={LABEL}>
          {t.snag}
        </span>
        <div className="flex">
          {/* もう一度押したら、取りやめる */}
          <Segments<Snag>
            toggle
            low
            label={t.snag}
            current={trial.snag}
            disabled={behind}
            choices={(['light', 'strong'] as const).map((key) => ({ key, label: t.snags[key] }))}
            onChoose={(value) => change({ type: 'snag', value: value === trial.snag ? 'none' : value })}
          />
        </div>
      </div>
      {draws === null ? null : <p className="mt-1.5 text-xs text-ink">{t.compare(drawText(draws[0], text), drawText(draws[1], text))}</p>}
      <p className="mt-1.5 text-xs text-muted">{t.provisional}</p>
    </Panel>
  );
}
