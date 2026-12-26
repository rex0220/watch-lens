import type { BeatEnergy, Consumption, MechanicalReading, QuartzReading, Reading } from '../../engine';
import { clockGained, gearDrift, toNumber } from '../../engine';
import { aligned, clock, digits, duration, fixed, lap, orLess, power, signed, withUnit } from '../../text/format';
import { faultNames } from '../model/lab';
import { lostAt } from '../model/pulses';
import { trialNames } from '../model/trial';
import type { MechanicalPlayer, Player, QuartzPlayer } from '../model/player';
import { lostTexts, type Text } from '../../text';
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

interface MetersProps<P = Player, R = Reading> {
  readonly player: P;
  readonly reading: R;
  readonly text: Text;
}

/** 時刻の代わりに出す、計った時間と、テンプの動いていた時間と、その差（SWT-04）。時計なら空 */
function timesOf({ player: { measured }, text: { meters: t } }: Pick<MetersProps, 'player' | 'text'>): readonly MeterProps[] {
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
  if (player.kind === 'quartz') return reading.kind === 'quartz' ? quartzMeters({ player, reading, text }) : [];
  return reading.kind === 'mechanical' ? mechanicalMeters({ player, reading, text }) : [];
}

/** 分針が 1 時間に 1 回転しない機構の、歯車の比だけで決まるずれ（BLD-09）。日差とは分けて出す */
function gearsOf({ movement }: Player, t: Text['meters']): readonly MeterProps[] {
  const drift = gearDrift(movement);
  return drift === null ? [] : [{ label: t.gears, value: drift.daily === null ? t.gearsTimes(digits(drift.times, 4)) : t.rateText(signed(drift.daily, 1)), note: t.gearsNote }];
}

const aheadOf = ({ ahead }: Player, t: Text['meters']): readonly MeterProps[] => (ahead === null ? [] : [{ label: t.ahead, value: t.aheadText(signed(ahead, 3)), note: t.aheadNote }]);

/** クオーツの計測（5.21） */
function quartzMeters({ player, reading, text }: MetersProps<QuartzPlayer, QuartzReading>): readonly MeterProps[] {
  const t = text.meters;
  const { current, years } = reading.consumption;
  const trial = trialNames(player, text);
  const lost = lostAt(player);
  return [
    { label: t.time, value: clock(player.clock), note: t.elapsed(duration(reading.elapsed + player.seconds)) },
    { label: t.rate, value: t.rateText(signed(reading.dailyRate, 2)), note: t.rateMonth(signed(reading.dailyRate * 30, 1), String(reading.temperature)) },
    ...gearsOf(player, t),
    { label: t.voltage, value: `${digits(reading.voltage)} V` },
    { label: t.average, value: withUnit(current, 'A'), note: t.averageNote },
    { label: t.life, value: years === null ? t.none : t.lifeText(digits(years, 2)), note: t.lifeNote },
    { label: t.beats, value: reading.beat.toLocaleString('en-US'), note: t.beatsNote('') },
    ...(trial.length === 0 ? [] : [{ label: t.trial, value: t.faultsText(trial.length), note: trial.join(text.part.and) }]),
    ...(lost === 0 ? [] : [{ label: t.lost, value: t.lostText(...lostTexts(lost, clockGained(player.movement, 1))), note: t.lostNote }]),
    ...aheadOf(player, t),
  ];
}

function mechanicalMeters({ player, reading, text }: MetersProps<MechanicalPlayer, MechanicalReading>): readonly MeterProps[] {
  const t = text.meters;
  const { movement } = player;
  const faults = faultNames(movement, player.record.state.faults, text);
  return [
    ...(player.measured === null ? [{ label: t.time, value: clock(player.clock), note: t.elapsed(duration(reading.elapsed + player.seconds)) }] : timesOf({ player, text })),
    { label: t.amplitude, value: `${fixed(reading.amplitude, 1)}°` },
    { label: t.rate, value: reading.dailyRate === null ? t.none : t.rateText(signed(reading.dailyRate, 2)), note: player.record.state.faults?.beatError ? t.ratePairNote : t.rateNote },
    ...gearsOf(player, t),
    { label: t.reserve, value: t.reserveText(orLess(toNumber(reading.remaining), 3, text.less), movement.spring.turns) },
    { label: t.beats, value: reading.beat.toLocaleString('en-US'), note: t.beatsNote(movement.beatsPerHour.toLocaleString('en-US')) },
    ...(faults.length === 0 ? [] : [{ label: t.faults, value: t.faultsText(faults.length), note: faults.join(text.part.and) }]),
    ...aheadOf(player, t),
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
  const meters = metersOf(props);
  // クオーツの実験で針が遅れると、8 つになる。1 段に並べると、広い窓でも余りが無く、少し狭いとはみ出す
  const crowded = props.player.kind === 'quartz' && meters.length > 7;
  return (
    <section aria-label={props.text.meters.title} className="rounded-lg border border-line bg-panel px-3 py-2">
      <dl
        className={`m-0 grid grid-cols-[repeat(auto-fit,minmax(min(8rem,45%),1fr))] gap-x-2 gap-y-1.5 ${
          crowded ? 'wide:min-[90rem]:auto-cols-auto wide:min-[90rem]:grid-flow-col wide:min-[90rem]:grid-cols-none' : 'wide:gap-x-3 wide:auto-cols-auto wide:grid-flow-col wide:grid-cols-none'
        }`}
      >
        {meters.map(({ label, value, note }) => (
          <div key={label} title={note} className="border-l-3 border-line pl-2">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className={`m-0 font-mono text-sm leading-6 tabular-nums md:whitespace-nowrap ${crowded ? '' : 'wide:text-base'}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** いまの 1 ビートの収支。機械式ではテンプのエネルギー、クオーツでは電気の使い道。止まっていれば null */
export type Balance = BeatEnergy | Consumption | null;

interface EnergyValuesProps {
  readonly energy: Balance;
  readonly text: Text;
}

/** 収支の 1 行 */
interface EnergyRow {
  readonly key: string;
  readonly label: string;
  readonly sign: string;
  readonly value: number;
  /** 棒の色 */
  readonly bar: string;
}

/** 収支の表。値は、同じ単位と桁にそろえる。parted の行は、線で区切る */
function EnergyTable({ rows, parted, note }: { readonly rows: readonly EnergyRow[]; readonly parted: 'first' | 'last'; readonly note: string }) {
  const texts = aligned(rows.map(({ value }) => value), 'J');
  const most = Math.max(...rows.map(({ value }) => value));
  return (
    <>
      <table className="w-full border-collapse text-sm">
        <tbody>
          {rows.map(({ key, label, sign, value, bar }, index) => (
            <tr key={key} className={parted === 'last' ? 'last:border-t last:border-line' : 'first:border-b first:border-line'}>
              <th scope="row" className="py-1 pr-3 text-left font-normal text-muted">
                {label}
              </th>
              <td className="py-1 pr-3 text-right font-mono whitespace-nowrap tabular-nums">
                {sign} {texts[index]}
              </td>
              <td aria-hidden="true" className="w-2/5 py-1">
                <div className={`h-2 rounded-sm ${bar}`} style={{ width: `${(value / most) * 100}%` }} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted">{note}</p>
    </>
  );
}

/** いまの 1 ビートでの、エネルギーの出入り（ESC-02・QTZ-04）。 */
export function EnergyValues({ energy, text }: EnergyValuesProps) {
  const t = text.energy;
  if (energy === null) return <p className="text-sm text-muted">{t.stopped}</p>;
  if ('battery' in energy) {
    const { battery, left } = energy;
    const uses = (['copper', 'load', 'drag', 'circuit'] as const).map((key) => ({ key, label: t[key], sign: '−', value: energy[key], bar: key === 'load' ? 'bg-ok' : 'bg-changed' }));
    return <EnergyTable parted="first" rows={[{ key: 'battery', label: t.battery, sign: '+', value: battery, bar: 'bg-accent' }, ...uses]} note={t.remainder(power(Math.abs(left) / battery))} />;
  }
  const given = energy.kick + energy.impulse;
  const rows = [
    ...(energy.kick === 0 ? [] : [{ key: 'kick', label: t.kick, sign: '+', value: energy.kick, bar: 'bg-ok' }]),
    { key: 'impulse', label: t.impulse, sign: '+', value: energy.impulse, bar: 'bg-ok' },
    { key: 'unlock', label: t.unlock, sign: '−', value: energy.unlock, bar: 'bg-changed' },
    { key: 'friction', label: t.friction, sign: '−', value: energy.friction, bar: 'bg-changed' },
    { key: 'change', label: t.change, sign: energy.change < 0 ? '= −' : '= +', value: Math.abs(energy.change), bar: 'bg-accent' },
  ];
  return <EnergyTable parted="last" rows={rows} note={t.residual(given === 0 ? null : power(Math.abs(energy.residual) / given), energy.kick > 0)} />;
}

export function EnergyPanel(props: EnergyValuesProps) {
  return (
    <Panel title={props.text.energy.title}>
      <EnergyValues {...props} />
    </Panel>
  );
}
