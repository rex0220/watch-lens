import {
  type Beat,
  type BeatEnergy,
  beatFrom,
  energyOf,
  type HistoryRecord,
  inspect,
  type Movement,
  type Phase,
  springTorque,
  type State,
  type StopReason,
  toNumber,
} from '../engine';

// 起きたことを、解説に使う値にする（docs/architecture.md 5.7、AD-19）。文は持たず、言語ごとの辞書（src/text/）が文にする。

export type Pallet = 'entry' | 'exit';

/** いまの場面。1 ビートの中の段階か、止まっている理由。 */
export type Scene =
  | {
      readonly kind: 'stage';
      readonly phase: Phase;
      /** 段階の長さ（秒） */
      readonly seconds: number;
      /** 歯を止めていたツメと、次の歯を受けるツメ */
      readonly holding: Pallet;
      readonly catching: Pallet;
      /** ビートの初めと終わりの、折り返しの角度（度） */
      readonly from: number;
      readonly to: number;
      readonly energy: BeatEnergy;
    }
  | { readonly kind: 'stopped'; readonly reason: StopReason };

/** 時計の調子。まとめて進めた前と後を比べるのに使う。 */
export interface Condition {
  /** ゼンマイの残りの巻き数 */
  readonly remaining: number;
  /** 振り角（度） */
  readonly amplitude: number;
  /** 日差（秒/日）。止まっていれば null */
  readonly dailyRate: number | null;
  /** 次の 1 ビートで、衝撃から得る仕事（J）。止まっていれば null */
  readonly impulse: number | null;
}

/** いまの状態になったわけ。 */
export type Happening =
  /** 1 ビート終えた。secondHand は、秒針の進んだ角度（度）。秒針が無ければ null */
  | { readonly kind: 'beat'; readonly energy: BeatEnergy; readonly secondHand: number | null }
  /** まとめて進めた。weakened は、もらう仕事が減って、振り角も下がったか */
  | { readonly kind: 'skip'; readonly beats: number; readonly before: Condition; readonly after: Condition; readonly weakened: boolean }
  /** 巻いた。残りの巻き数と、ゼンマイのトルク（N·m）の、前と後 */
  | {
      readonly kind: 'wind';
      readonly teeth: number;
      readonly turns: number;
      readonly remaining: readonly [before: number, after: number];
      readonly torque: readonly [before: number, after: number];
    }
  /** 針を合わせた。clock は、合わせた時刻（0 時からの秒数） */
  | { readonly kind: 'hands'; readonly clock: number }
  /** 途中の状態から始めた（共有 URL） */
  | { readonly kind: 'open'; readonly name: string; readonly beat: number };

/** いまの場面を求める。stage は、ビートの中の段階の番号。 */
export function sceneOf(movement: Movement, beat: Beat | StopReason, stage: number): Scene {
  if (typeof beat === 'string') return { kind: 'stopped', reason: beat };
  const segment = beat.segments[stage];
  if (segment === undefined) throw new RangeError('段階がありません');
  const degrees = (swing: number): number => (Math.abs(swing) * 180) / Math.PI;
  // テンプの角度が正の側から始まるビートでは、入りヅメが外れる（4.3）
  const entryFirst = beat.start.swing > 0;
  return {
    kind: 'stage',
    phase: segment.phase,
    seconds: segment.seconds,
    holding: entryFirst ? 'entry' : 'exit',
    catching: entryFirst ? 'exit' : 'entry',
    from: degrees(beat.start.swing),
    to: degrees(beat.next.swing),
    energy: energyOf(movement, beat),
  };
}

function conditionOf(movement: Movement, state: State): Condition {
  const { remaining, amplitude, dailyRate } = inspect(movement, state);
  const next = beatFrom(movement, state);
  return { remaining: toNumber(remaining), amplitude, dailyRate, impulse: typeof next === 'string' ? null : energyOf(movement, next).impulse };
}

/** まとめて進めた前と後を比べる。 */
export function skipped(movement: Movement, from: State, to: State): Happening {
  const [before, after] = [conditionOf(movement, from), conditionOf(movement, to)];
  // 止まった後は、次のビートの仕事が無いので、結び付けない
  const weakened = before.impulse !== null && after.impulse !== null && after.impulse < before.impulse && after.amplitude < before.amplitude;
  return { kind: 'skip', beats: to.beat - from.beat, before, after, weakened };
}

/**
 * 記録ができたわけを求める。previous は 1 つ前の記録で、残っていなければ null。opened は、共有 URL の状態から始めたか。
 * 説明することが無ければ null。
 */
export function happeningOf(movement: Movement, { cause, state }: HistoryRecord, previous: HistoryRecord | null, opened: boolean): Happening | null {
  if (cause.type === 'initial') return opened ? { kind: 'open', name: movement.name, beat: state.beat } : null;
  if (cause.type === 'hands') return { kind: 'hands', clock: cause.clock };
  if (previous === null) return null;
  const before = previous.state;
  if (cause.type === 'wind') {
    const remaining = (each: State): number => toNumber(inspect(movement, each).remaining);
    return {
      kind: 'wind',
      teeth: cause.teeth,
      turns: cause.teeth / movement.winding.ratchet.teeth,
      remaining: [remaining(before), remaining(state)],
      torque: [springTorque(movement, before), springTorque(movement, state)],
    };
  }
  const beat = beatFrom(movement, before);
  if (typeof beat === 'string') return null;
  const second = movement.bodies.find(({ parts }) => parts.some((part) => part.type === 'hand' && part.kind === 'second'));
  return { kind: 'beat', energy: energyOf(movement, beat), secondHand: second === undefined ? null : Math.abs(toNumber(second.rate)) * 360 };
}
