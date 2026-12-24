import type { BeatEnergy, Reading } from '../../engine';
import { toNumber } from '../../engine';
import { aligned, clock, duration, fixed, orLess, power, signed } from '../../text/format';
import type { Player } from '../model/player';
import type { Text } from '../../text';
import { Panel } from './Panel';

interface MeterProps {
  readonly label: string;
  readonly value: string;
  readonly note?: string;
}

function Meter({ label, value, note }: MeterProps) {
  return (
    <div className="border-l-3 border-line pl-2.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="m-0 font-mono text-lg tabular-nums">{value}</dd>
      {note === undefined ? null : <dd className="m-0 text-xs text-muted">{note}</dd>}
    </div>
  );
}

/** 計測（UI-05）。時刻と経過は、いまのところまで。ほかは、いまの記録（ビートの初め）の値。 */
export function MetersPanel({ player, reading, text }: { readonly player: Player; readonly reading: Reading; readonly text: Text }) {
  const t = text.meters;
  const { movement } = player;
  return (
    <Panel title={t.title}>
      <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(min(10.5rem,45%),1fr))] gap-x-4 gap-y-3">
        <Meter
          label={t.time}
          value={clock(player.clock)}
          note={t.elapsed(duration(reading.elapsed + player.seconds))}
        />
        <Meter label={t.amplitude} value={`${fixed(reading.amplitude, 1)}°`} />
        <Meter label={t.rate} value={reading.dailyRate === null ? t.none : t.rateText(signed(reading.dailyRate, 2))} note={t.rateNote} />
        <Meter label={t.reserve} value={t.reserveText(orLess(toNumber(reading.remaining), 3, text.less), movement.spring.turns)} />
        <Meter label={t.beats} value={reading.beat.toLocaleString('en-US')} note={t.beatsNote(movement.beatsPerHour.toLocaleString('en-US'))} />
        {player.ahead === null ? null : <Meter label={t.ahead} value={t.aheadText(signed(player.ahead, 3))} note={t.aheadNote} />}
      </dl>
    </Panel>
  );
}

/** いまの 1 ビートでの、テンプのエネルギーの出入り（ESC-02）。 */
export function EnergyPanel({ energy, text }: { readonly energy: BeatEnergy | null; readonly text: Text }) {
  const t = text.energy;
  if (energy === null) {
    return (
      <Panel title={t.title}>
        <p className="text-sm text-muted">{t.stopped}</p>
      </Panel>
    );
  }
  const rows = [
    { key: 'impulse', label: t.impulse, sign: '+', value: energy.impulse },
    { key: 'unlock', label: t.unlock, sign: '−', value: energy.unlock },
    { key: 'friction', label: t.friction, sign: '−', value: energy.friction },
    { key: 'change', label: t.change, sign: energy.change < 0 ? '= −' : '= +', value: Math.abs(energy.change) },
  ];
  const texts = aligned(rows.map(({ value }) => value), 'J');
  const most = Math.max(...rows.map(({ value }) => value));
  return (
    <Panel title={t.title}>
      <table className="w-full border-collapse text-sm">
        <tbody>
          {rows.map(({ key, label, sign, value }, index) => (
            <tr key={key} className="last:border-t last:border-line">
              <th scope="row" className="py-1 pr-3 text-left font-normal text-muted">
                {label}
              </th>
              <td className="py-1 pr-3 text-right font-mono whitespace-nowrap tabular-nums">
                {sign} {texts[index]}
              </td>
              <td aria-hidden="true" className="w-2/5 py-1">
                <div className={`h-2 rounded-sm ${key === 'impulse' ? 'bg-ok' : key === 'change' ? 'bg-accent' : 'bg-changed'}`} style={{ width: `${(value / most) * 100}%` }} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted">{t.residual(power(Math.abs(energy.residual) / energy.impulse))}</p>
    </Panel>
  );
}
