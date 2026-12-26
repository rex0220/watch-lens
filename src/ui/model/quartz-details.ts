import type { QuartzReading } from '../../engine';
import type { Text } from '../../text';
import { digits, fixed, signed, withUnit } from '../../text/format';
import { STAGES } from './motor';
import { bodyKey, isPowerKey, type PartKey } from './parts';
import type { QuartzPlayer } from './player';

// クオーツだけの部品の値（docs/architecture.md 5.21）。値には、資料・見積もり・仮の別を書く（GEN-04）。分け方は付録 C.27。

type Labels = keyof Text['part']['labels'];
/** 項目の名前と値、注。項目は、書いた順に出す */
export interface QuartzDetails {
  readonly values: Readonly<Partial<Record<Labels, string>>>;
  readonly note: string;
}

/** 電気の部品か、ローター。ほかの軸なら null */
export function quartzDetails({ movement, pose, beat }: QuartzPlayer, reading: QuartzReading, key: PartKey, text: Text): QuartzDetails | null {
  const { part: t, meters } = text;
  const { data, estimate, assumed } = t.source;
  const { battery, crystal, circuit, coil, stator, rotor } = movement.motor;
  const { current, years } = reading.consumption;
  const join = (note: string): string => [note, t.notes.sources].join(text.lang === 'ja' ? '' : ' ');
  const size = (value: number): string => `${digits(value)} mm`;
  const { voltage, load, width } = beat.push;
  /** 実験で変えていれば、いまのビートの値も出す。出どころは、ふつうの値のもの */
  const tried = (now: number, usual: number, show: (value: number) => string, source: (value: string) => string): string => (now === usual ? source(show(usual)) : t.changed(show(now), source(show(usual))));
  const pulse = (count: number): string => t.pulseWidth(digits((count / crystal.frequency) * 1000, 2), count.toLocaleString('en-US'));
  if (key === bodyKey(movement.rotorBody)) {
    return {
      values: {
        turned: `${fixed(pose.moved, 1)}°`,
        diameter: data(size(rotor.diameter)),
        inertia: estimate(`${digits(rotor.inertia * 1e10)} mg·cm²`),
        rotorDrag: assumed(withUnit(rotor.drag, 'N·m·s/rad')),
        rotorLoad: tried(load, rotor.load, (value) => withUnit(value, 'N·m'), assumed),
      },
      note: join(t.notes.rotor),
    };
  }
  if (!isPowerKey(key)) return null;
  switch (key) {
    case 'battery':
      return {
        values: {
          voltage: tried(voltage, battery.voltage, (value) => `${digits(value)} V`, data),
          capacity: data(`${digits(battery.capacity)} mAh`),
          diameter: data(size(battery.diameter)),
          average: withUnit(current, 'A'),
          life: years === null ? meters.none : meters.lifeText(digits(years, 2)),
        },
        note: join(t.notes.battery),
      };
    case 'crystal':
      return {
        values: {
          vibration: `${crystal.frequency.toLocaleString('en-US')} Hz`,
          turnover: data(`${digits(crystal.turnover)}°C`),
          coefficient: data(`${digits(crystal.coefficient)} ppm/°C²`),
          daily: t.dailyAt(meters.rateText(signed(reading.dailyRate, 2)), String(reading.temperature)),
        },
        note: join(t.notes.crystal(crystal.coefficient === 0 ? null : digits(crystal.turnover))),
      };
    case 'circuit':
      return {
        values: {
          stages: String(STAGES),
          pulse: tried(width, circuit.pulse, pulse, data),
          idle: assumed(withUnit(circuit.current, 'A')),
        },
        note: join(t.notes.circuit),
      };
    case 'coil':
      return {
        values: {
          currentNow: withUnit(pose.current, 'A'),
          windings: data(coil.turns.toLocaleString('en-US')),
          resistance: data(`${digits(coil.resistance / 1000)} kΩ`),
          inductance: data(`${digits(coil.inductance)} H`),
          coupling: assumed(withUnit(coil.coupling, 'N·m/A')),
        },
        note: join(t.notes.coil),
      };
    case 'stator':
      return { values: { rest: assumed(t.restAngle(digits(stator.rest))), detent: assumed(withUnit(stator.detent, 'N·m')) }, note: join(t.notes.stator) };
  }
}
