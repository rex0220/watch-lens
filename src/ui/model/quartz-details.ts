import { driftAt, type QuartzReading } from '../../engine';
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
export function quartzDetails({ movement, pose }: QuartzPlayer, reading: QuartzReading, key: PartKey, text: Text): QuartzDetails | null {
  const { part: t, meters } = text;
  const { data, estimate, assumed } = t.source;
  const { battery, crystal, circuit, coil, stator, rotor } = movement.motor;
  const { current, years } = reading.consumption;
  const join = (note: string): string => [note, t.notes.sources].join(text.lang === 'ja' ? '' : ' ');
  const size = (value: number): string => `${digits(value)} mm`;
  if (key === bodyKey(movement.rotorBody)) {
    return {
      values: {
        turned: `${fixed(pose.moved, 1)}°`,
        diameter: data(size(rotor.diameter)),
        inertia: estimate(`${digits(rotor.inertia * 1e10)} mg·cm²`),
        rotorDrag: assumed(withUnit(rotor.drag, 'N·m·s/rad')),
        rotorLoad: assumed(withUnit(rotor.load, 'N·m')),
      },
      note: join(t.notes.rotor),
    };
  }
  if (!isPowerKey(key)) return null;
  switch (key) {
    case 'battery':
      return {
        values: {
          voltage: data(`${digits(battery.voltage)} V`),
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
          daily: meters.rateText(signed(driftAt(movement, reading.temperature) * 0.0864, 2)),
        },
        note: join(t.notes.crystal),
      };
    case 'circuit':
      return {
        values: {
          stages: String(STAGES),
          pulse: data(t.pulseWidth(digits((circuit.pulse / crystal.frequency) * 1000, 2), circuit.pulse.toLocaleString('en-US'))),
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
