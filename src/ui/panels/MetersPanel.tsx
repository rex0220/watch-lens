import type { BeatEnergy, Reading } from '../../engine';
import { toNumber } from '../../engine';
import { aligned, clock, duration, fixed, lap, orLess, power, signed } from '../../text/format';
import { faultNames } from '../model/lab';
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

interface MetersProps {
  readonly player: Player;
  readonly reading: Reading;
  readonly text: Text;
}

/** 時刻の代わりに出す、計った時間と、テンプの動いていた時間と、その差（SWT-04）。時計なら空 */
function timesOf({ player: { measured }, text: { meters: t } }: MetersProps): readonly MeterProps[] {
  if (measured === null) return [];
  const { shown, ran, difference, ticking, rate } = measured;
  const three = (value: number): string => signed(value, 3);
  return [
    { label: t.measured, value: lap(shown), note: t.measuredNote },
    { label: t.ran, value: lap(ran), note: t.ranNote },
    { label: t.difference, value: t.differenceText(three(difference)), note: t.differenceNote(three(ticking), three(rate)) },
  ];
}

/** 計測（UI-05）の値。時刻と経過は、いまのところまで。ほかは、いまの記録（ビートの初め）の値。 */
function metersOf({ player, reading, text }: MetersProps): readonly MeterProps[] {
  const t = text.meters;
  const { movement } = player;
  const faults = faultNames(movement, player.record.state.faults, text);
  return [
    ...(player.measured === null ? [{ label: t.time, value: clock(player.clock), note: t.elapsed(duration(reading.elapsed + player.seconds)) }] : timesOf({ player, reading, text })),
    { label: t.amplitude, value: `${fixed(reading.amplitude, 1)}°` },
    { label: t.rate, value: reading.dailyRate === null ? t.none : t.rateText(signed(reading.dailyRate, 2)), note: player.record.state.faults?.beatError ? t.ratePairNote : t.rateNote },
    { label: t.reserve, value: t.reserveText(orLess(toNumber(reading.remaining), 3, text.less), movement.spring.turns) },
    { label: t.beats, value: reading.beat.toLocaleString('en-US'), note: t.beatsNote(movement.beatsPerHour.toLocaleString('en-US')) },
    ...(faults.length === 0 ? [] : [{ label: t.faults, value: t.faultsText(faults.length), note: faults.join(text.part.and) }]),
    ...(player.ahead === null ? [] : [{ label: t.ahead, value: t.aheadText(signed(player.ahead, 3)), note: t.aheadNote }]),
  ];
}

export function MeterValues(props: MetersProps) {
  return (
    <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(min(10.5rem,45%),1fr))] gap-x-4 gap-y-3">
      {metersOf(props).map((meter) => (
        <Meter key={meter.label} {...meter} />
      ))}
    </dl>
  );
}

export function MetersPanel(props: MetersProps) {
  return (
    <Panel title={props.text.meters.title}>
      <MeterValues {...props} />
    </Panel>
  );
}

/** 計測の、補足を省いた小さな帯（「1 画面」）。補足は、重ねると出すほか、値の欄の「計測」にもある。 */
export function MeterStrip(props: MetersProps) {
  return (
    <section aria-label={props.text.meters.title} className="rounded-lg border border-line bg-panel px-3 py-2">
      <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(min(8rem,45%),1fr))] gap-x-2 gap-y-1.5 wide:gap-x-3 wide:auto-cols-auto wide:grid-flow-col wide:grid-cols-none">
        {metersOf(props).map(({ label, value, note }) => (
          <div key={label} title={note} className="border-l-3 border-line pl-2">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="m-0 font-mono text-sm leading-6 tabular-nums md:whitespace-nowrap wide:text-base">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

interface EnergyValuesProps {
  readonly energy: BeatEnergy | null;
  readonly text: Text;
}

/** いまの 1 ビートでの、テンプのエネルギーの出入り（ESC-02）。 */
export function EnergyValues({ energy, text }: EnergyValuesProps) {
  const t = text.energy;
  if (energy === null) return <p className="text-sm text-muted">{t.stopped}</p>;
  const given = energy.kick + energy.impulse;
  const rows = [
    ...(energy.kick === 0 ? [] : [{ key: 'kick', label: t.kick, sign: '+', value: energy.kick }]),
    { key: 'impulse', label: t.impulse, sign: '+', value: energy.impulse },
    { key: 'unlock', label: t.unlock, sign: '−', value: energy.unlock },
    { key: 'friction', label: t.friction, sign: '−', value: energy.friction },
    { key: 'change', label: t.change, sign: energy.change < 0 ? '= −' : '= +', value: Math.abs(energy.change) },
  ];
  const texts = aligned(rows.map(({ value }) => value), 'J');
  const most = Math.max(...rows.map(({ value }) => value));
  return (
    <>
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
                <div className={`h-2 rounded-sm ${key === 'impulse' || key === 'kick' ? 'bg-ok' : key === 'change' ? 'bg-accent' : 'bg-changed'}`} style={{ width: `${(value / most) * 100}%` }} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted">{t.residual(given === 0 ? null : power(Math.abs(energy.residual) / given), energy.kick > 0)}</p>
    </>
  );
}

export function EnergyPanel(props: EnergyValuesProps) {
  return (
    <Panel title={props.text.energy.title}>
      <EnergyValues {...props} />
    </Panel>
  );
}
