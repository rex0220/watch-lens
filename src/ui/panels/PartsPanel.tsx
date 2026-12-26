import type { Reading } from '../../engine';
import { type PartRow, type PartState, partRows } from '../model/part-rows';
import { isStopwatch } from '../model/look';
import { outsideBodies, type PartKey } from '../model/parts';
import type { Player } from '../model/player';
import type { Text } from '../../text';
import { Panel } from './Panel';

const STATE_CLASS: Readonly<Record<PartState, string>> = {
  turning: 'bg-here/20 text-here',
  pushing: 'text-ink',
  still: 'text-muted',
  removed: 'bg-changed/15 text-changed',
};

interface ForceValuesProps {
  readonly player: Player;
  readonly reading: Reading;
  readonly selected: PartKey | null;
  readonly text: Text;
  /** 列の間を詰めるか */
  readonly tight?: boolean;
}

/** 力の通り道の表: 部品ごとの、いまの様子・トルク・角度・速さ（UI-05）。 */
export function ForceValues({ player, reading, selected, text, tight = false }: ForceValuesProps) {
  const t = text.parts;
  const gap = tight ? 'pr-1.5 last:pr-0' : 'pr-4';
  const cell = `py-1 ${gap} text-right font-mono whitespace-nowrap tabular-nums`;
  const rows = partRows(player, reading, text);
  const { branch } = outsideBodies(player.movement);
  const free = player.beat?.kind === 'mechanical' && player.beat.spin !== null;
  /** 力の道の外の軸の、呼び方と注。ストップウォッチでは、日の裏の代わりに 30 分計がある */
  const outside = isStopwatch(player.movement) ? { heading: t.counter, note: text.part.notes.counter } : { heading: t.outside, note: text.part.notes.outside };
  const row = ({ key, name, state, torque, angle, speed }: PartRow) => (
    <tr key={key} aria-current={key === selected ? 'true' : undefined} className={`border-t border-line ${key === selected ? 'bg-here/10' : ''}`}>
      <th scope="row" className={`py-1 ${gap} text-left font-semibold whitespace-nowrap ${key === selected ? 'text-here underline underline-offset-4' : ''}`}>
        {name}
      </th>
      <td className={`py-1 ${gap} ${tight ? '' : 'whitespace-nowrap'}`}>
        <span className={`rounded px-1.5 py-0.5 ${STATE_CLASS[state]}`}>{t.states[state]}</span>
      </td>
      <td className={cell}>{torque}</td>
      <td className={cell}>{angle}</td>
      <td className={cell}>{speed}</td>
    </tr>
  );
  return (
    <>
      <div className="scroll-pane overflow-x-auto">
        <table className={`w-full border-collapse ${tight ? 'text-[0.8rem]' : 'text-sm'}`}>
          <thead className="text-xs text-muted">
            <tr>
              <th scope="col" className={`py-1 ${gap} text-left font-normal`}>
                {t.columns.name}
              </th>
              <th scope="col" className={`py-1 ${gap} text-left font-normal`}>
                {t.columns.state}
              </th>
              {[t.columns.torque, t.columns.angle, t.columns.speed].map((label) => (
                <th key={label} scope="col" className={`py-1 ${gap} text-right font-normal`}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{rows.filter(({ outside }) => !outside).map(row)}</tbody>
          {branch === null ? null : (
            <tbody>
              <tr className="border-t border-line">
                <th scope="rowgroup" colSpan={5} className="pt-2.5 pb-1 text-left text-xs font-normal text-muted">
                  {outside.heading(text.name(player.movement.bodies[branch]?.name ?? ''))}
                </th>
              </tr>
              {rows.filter(({ outside }) => outside).map(row)}
            </tbody>
          )}
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">{[free ? t.speedNowNote : t.speedNote, outside.note].join(text.lang === 'ja' ? '' : ' ')}</p>
    </>
  );
}

export function PartsPanel(props: ForceValuesProps) {
  const t = props.text.parts;
  return (
    <Panel title={t.title} aside={<span className="text-xs text-muted">{t.note}</span>}>
      <ForceValues {...props} />
    </Panel>
  );
}
