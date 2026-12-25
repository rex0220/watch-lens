import type { Reading } from '../../engine';
import type { Text } from '../../text';
import { partDetails } from '../model/part-details';
import { partColor, partKeys, shownName } from '../model/parts';
import type { Player } from '../model/player';
import { Panel } from './Panel';
import type { Selecting } from './Selectable';

interface PartValuesProps extends Selecting {
  readonly player: Player;
  readonly reading: Reading;
  readonly text: Text;
  /** 狭い欄に置くか（「1 画面」）。表の字と間を詰める。省くと、部品を選んでも下の図がなるべく動かないように、高さを決めておく */
  readonly tight?: boolean;
}

const CELL = 'py-1 text-right font-mono whitespace-nowrap tabular-nums';

/** 部品の一覧と、選んだ部品の値（UI-08）。 */
export function PartValues({ player, reading, text, tight = false, selected, onSelect }: PartValuesProps) {
  const t = text.part;
  const { movement } = player;
  const gap = tight ? 'pr-2 last:pr-0' : 'pr-3';
  const details = selected === null ? null : partDetails(player, reading, selected, text);
  return (
    <>
      <div role="group" aria-label={t.choose} className="flex flex-wrap gap-1.5">
        {partKeys(movement).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === selected}
            onClick={() => onSelect?.(key)}
            className={`flex items-center gap-1.5 rounded border px-2 py-0.5 text-sm font-semibold ${
              key === selected ? 'border-here bg-here/20 text-here underline underline-offset-4' : 'border-line text-ink hover:bg-raised'
            }`}
          >
            <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: partColor(movement, key) }} />
            {shownName(movement, key, text, player.record.state.faults)}
          </button>
        ))}
      </div>
      <div className={`mt-3 ${tight ? '' : 'lg:min-h-60'}`}>
        {details === null ? (
          <p className="text-sm text-muted">{t.hint}</p>
        ) : (
          <>
            <h3 className="font-semibold">{details.name}</h3>
            <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-sm">
              {details.facts.map(({ label, value }) => (
                <div key={label} className="contents">
                  <dt className="text-muted">{label}</dt>
                  <dd className="m-0 font-mono tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            {details.gears.length === 0 ? null : (
              <>
                <div className="scroll-pane mt-2 overflow-x-auto">
                  <table className={`w-full border-collapse ${tight ? 'text-[0.8rem]' : 'text-sm'}`}>
                    <thead className="text-xs text-muted">
                      <tr>
                        {[t.columns.teeth, t.columns.module, t.columns.diameter, t.columns.partner, t.columns.ratio, t.columns.distance].map((label) => (
                          <th key={label} scope="col" className={`py-1 ${gap} text-right align-bottom font-normal ${tight ? '' : 'whitespace-nowrap'}`}>
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {details.gears.map(({ key, teeth, module, diameter, partner }) => (
                        <tr key={key} className="border-t border-line">
                          {[teeth, module, diameter, partner?.name ?? '—', partner?.ratio ?? '—', partner?.distance ?? '—'].map((value, index) => (
                            <td key={t.columns.teeth + String(index)} className={`${CELL} ${gap}`}>
                              {value}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-1 text-xs text-muted">{t.gearNote}</p>
              </>
            )}
            {details.note === null ? null : <p className="mt-1 text-xs text-muted">{details.note}</p>}
          </>
        )}
      </div>
    </>
  );
}

export function PartPanel(props: PartValuesProps) {
  return (
    <Panel title={props.text.part.title}>
      <PartValues {...props} />
    </Panel>
  );
}
