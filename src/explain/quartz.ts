import { consumptionOf, type HistoryRecord, type QuartzBeat, quartzBeat, type QuartzMovement, type QuartzPhase, type State, toNumber, ZERO } from '../engine';

// クオーツで起きたことを、解説に使う値にする（docs/architecture.md 5.21）。文は、言語ごとの辞書（src/text/）が持つ。

/** いまの段階の場面 */
export interface QuartzScene {
  readonly kind: 'quartz';
  readonly phase: QuartzPhase;
  /** 段階の長さ（秒） */
  readonly seconds: number;
  /** 1 秒の振動の数と、数える段階の初めから、次のパルスまでの数 */
  readonly frequency: number;
  readonly count: number;
  /** パルスの幅と、90° の山を越えるまで（秒）。越えなければ null */
  readonly width: number;
  readonly over: number | null;
  /** いちばん先まで回った角度と、秒針の進む角度（度） */
  readonly farthest: number;
  readonly secondHand: number;
}

/** 終えたビートと、まとめて進めたこと */
export type QuartzHappening =
  /** 1 ビート終えた。電池から出たぶんと、そのうちコイルの熱になったぶんと、輪列を回したぶん（J） */
  | { readonly kind: 'pulse'; readonly battery: number; readonly copper: number; readonly load: number; readonly secondHand: number }
  /** まとめて進めた。used は、新しい電池の容量のうち、使った割合 */
  | { readonly kind: 'pulses'; readonly beats: number; readonly battery: number; readonly used: number };

/** 1 ビートで、秒針の進む角度（度）。秒針が無ければ 0 */
function secondHandOf(movement: QuartzMovement, { pulse }: QuartzBeat): number {
  const second = movement.bodies.find(({ parts }) => parts.some((part) => part.type === 'hand' && part.kind === 'second'));
  return Math.abs(toNumber(second?.rate ?? ZERO)) * 360 * pulse.step;
}

export function quartzScene(movement: QuartzMovement, beat: QuartzBeat, stage: number): QuartzScene {
  const { crystal, circuit } = movement.motor;
  const segment = beat.segments[stage];
  if (segment === undefined) throw new RangeError('段階がありません');
  return {
    kind: 'quartz',
    phase: segment.phase,
    seconds: segment.seconds,
    frequency: crystal.frequency,
    count: Math.round((beat.segments[0]?.seconds ?? 0) * crystal.frequency),
    width: circuit.pulse / crystal.frequency,
    over: beat.pulse.overAt,
    farthest: beat.pulse.farthest,
    secondHand: secondHandOf(movement, beat),
  };
}

/** before から 1 ビート終えたこと */
export function pulsed(movement: QuartzMovement, { state: before }: HistoryRecord): QuartzHappening {
  const beat = quartzBeat(movement, before);
  const { battery, copper, load } = consumptionOf(movement, beat);
  return { kind: 'pulse', battery, copper, load, secondHand: secondHandOf(movement, beat) };
}

/** まとめて進めたこと。v1.7.0 では、どのビートも、電気の使い方が同じ */
export function pulsedMany(movement: QuartzMovement, from: State, to: State): QuartzHappening {
  const beats = to.beat - from.beat;
  const { battery, current } = consumptionOf(movement, quartzBeat(movement, from));
  return { kind: 'pulses', beats, battery: battery * beats, used: (current * beats) / (movement.motor.battery.capacity * 3.6) };
}
