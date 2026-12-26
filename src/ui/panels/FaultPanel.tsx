import { useState } from 'react';
import { breakable, type FaultChange, KNOBS, type Lost, MAX_LEVEL } from '../../engine';
import type { Text } from '../../text';
import type { MechanicalHandle } from '../hooks/use-player';
import { brokenGear, comparison, effectOf, gearToBreak } from '../model/lab';
import type { PartKey } from '../model/parts';
import { Panel } from './Panel';

interface FaultPanelProps extends Pick<MechanicalHandle, 'player' | 'act'> {
  readonly selected: PartKey | null;
  readonly text: Text;
  /** 「故障の無い時計を開く」 */
  readonly onRenew: () => void;
}

const SHAPE = 'rounded border px-2.5 py-0.5 text-sm font-semibold enabled:hover:bg-raised disabled:cursor-not-allowed disabled:text-faint';
const BUTTON = `${SHAPE} border-line text-ink`;

interface LossButtonProps {
  /** 替わりうる名前。いちばん長いものに、幅を合わせる */
  readonly names: readonly string[];
  readonly name: string;
  /** 「戻す」か */
  readonly out: boolean;
  readonly disabled: boolean;
  readonly onClick: () => void;
}

/** 「外す」と「戻す」が、押すたびに替わるボタン（LAB-03）。幅を決めてあるので、替わっても、隣のボタンが動かない。 */
function LossButton({ names, name, out, disabled, onClick }: LossButtonProps) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={out ? `${SHAPE} border-changed text-changed` : BUTTON}>
      <span className="grid justify-items-center">
        {names.map((each) => (
          <span key={each} aria-hidden="true" className="invisible col-start-1 row-start-1">
            {each}
          </span>
        ))}
        <span className="col-start-1 row-start-1">{name}</span>
      </span>
    </button>
  );
}

/** 故障の操作（LAB-02〜04・LAB-11）。追い付いている間は、どれも動かせない（5.4）。 */
export function FaultPanel({ player, act, selected, text, onRenew }: FaultPanelProps) {
  const t = text.lab;
  const { movement, record, healthy, behind } = player;
  const { faults } = record.state;
  /** 欄で選んだ歯車。図で部品を選び直したら、そちらに合わせる */
  const [picked, pick] = useState<{ readonly mesh: number; readonly selected: PartKey | null } | null>(null);
  const gears = breakable(movement);
  const mesh = picked?.selected === selected && gears.some((gear) => gear.mesh === picked.mesh) ? picked.mesh : gearToBreak(movement, selected);
  const broken = brokenGear(movement, faults, text);
  const change = (next: FaultChange): void => act((p) => p.setFault(next));
  /** 故障の前の時計が、分からないか。それを書いていない URL から開いたとき */
  const lost = faults !== undefined && healthy === null;
  const restorable = (part: Lost): boolean => record.losses.some((loss) => loss.part === part);
  /** 欠けた歯の噛み合い。戻せるなら、歯車の欄に出したまま、選べなくする */
  const missing = faults?.tooth?.mesh;
  return (
    <Panel
      title={t.faults}
      aside={
        lost ? (
          <button type="button" disabled={behind} title={t.renewNote} onClick={onRenew} className={BUTTON}>
            {t.renew}
          </button>
        ) : (
          <button type="button" disabled={behind || healthy === null} onClick={() => act((p) => p.restore('all'))} className={BUTTON}>
            {t.leave}
          </button>
        )
      }
    >
      {/* 効き目の欄は、幅を決めておく。文の長さでつまみの列の幅が変わると、動かしている間につまみがずれる。スマートフォンの幅では、下の行に移す */}
      <div className="grid grid-cols-[auto_minmax(4rem,1fr)_1.25rem] items-center gap-x-2.5 gap-y-0.5 text-sm sm:grid-cols-[auto_minmax(4rem,1fr)_1.25rem_6.75rem]">
        {KNOBS.map((knob) => {
          const level = faults?.[knob] ?? 0;
          const effect = effectOf(movement, faults, knob, text);
          return (
            <div key={knob} className="contents">
              <label htmlFor={`fault-${knob}`} className={`whitespace-nowrap ${level === 0 ? 'text-muted' : 'text-ink'}`}>
                {t.knobs[knob]}
              </label>
              <input
                id={`fault-${knob}`}
                type="range"
                min={0}
                max={MAX_LEVEL}
                value={level}
                disabled={behind}
                aria-valuetext={t.valueText(level, effect)}
                onChange={({ target }) => change({ type: 'knob', knob, level: Number(target.value) })}
                className={`w-full min-w-0 disabled:cursor-not-allowed disabled:opacity-50 ${level === 0 ? 'accent-accent' : 'accent-changed'}`}
              />
              <span aria-hidden="true" className="text-right font-mono tabular-nums">
                {level}
              </span>
              <span aria-hidden="true" className={`text-xs whitespace-nowrap max-sm:col-span-2 max-sm:col-start-2 max-sm:mb-1 ${level === 0 ? 'text-muted' : 'text-changed'}`}>
                {effect}
              </span>
            </div>
          );
        })}
      </div>
      <div role="group" aria-label={t.parts} className="mt-2 flex flex-wrap items-center gap-1.5">
        {(['fork', 'click'] as const).map((part) => {
          const gone = faults?.[part] === true;
          const out = gone && restorable(part);
          return (
            <LossButton
              key={part}
              names={[t.remove[part], t.restore[part]]}
              name={out ? t.restore[part] : gone ? t.removed[part] : t.remove[part]}
              out={out}
              disabled={behind || (gone && !out)}
              onClick={() => (out ? act((p) => p.restore(part)) : change({ type: 'remove', part }))}
            />
          );
        })}
        {broken === null || restorable('tooth') ? (
          <>
            <select
              aria-label={t.gear}
              title={t.gear}
              value={missing ?? mesh}
              disabled={behind || missing !== undefined}
              onChange={({ target }) => pick({ mesh: Number(target.value), selected })}
              className="rounded border border-line bg-raised px-1.5 py-0.5 text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:text-faint"
            >
              {gears.map((gear) => (
                <option key={gear.mesh} value={gear.mesh}>
                  {text.name(movement.bodies[gear.body]?.name ?? '')}
                </option>
              ))}
            </select>
            <LossButton
              names={[t.breakTooth, t.restore.tooth]}
              name={missing === undefined ? t.breakTooth : t.restore.tooth}
              out={missing !== undefined}
              disabled={behind}
              onClick={() => (missing === undefined ? change({ type: 'tooth', mesh }) : act((p) => p.restore('tooth')))}
            />
          </>
        ) : (
          <button type="button" disabled className={BUTTON}>
            {t.broken(broken)}
          </button>
        )}
      </div>
      {faults === undefined ? null : (
        <p className="mt-1.5 text-xs text-ink">
          {comparison(player, text)}
          {player.beat !== null && player.beat.spin === null ? t.settling : ''}
        </p>
      )}
      <p className="mt-1.5 text-xs text-muted">{[t.provisional, ...(lost ? [t.renewNote] : [])].join(text.lang === 'ja' ? '' : ' ')}</p>
    </Panel>
  );
}
