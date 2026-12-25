import {
  type Beat,
  type BeatEnergy,
  beatFrom,
  energyOf,
  type HistoryRecord,
  inspect,
  kickOf,
  measure,
  type Movement,
  type Phase,
  type Place,
  poseAt,
  secondsOf,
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
      /** レバーにはじかれて動き出したビートか。そうなら from は、はじかれた角度 */
      readonly kicked: boolean;
      readonly energy: BeatEnergy;
    }
  /** next は、ストップウォッチのレバーが押さえているときの、次の動き。ほかは null */
  | { readonly kind: 'stopped'; readonly reason: StopReason; readonly next: NextPress | null };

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
  /** 1 ビート終えた。secondHand は、秒針の進んだ角度（度）。秒針が無いか、進まなければ null */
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
  /** ストップウォッチの「スタート」。ゼンマイが切れていて動き出さなければ、launch は null */
  | {
      readonly kind: 'start';
      readonly launch: {
        /** はじいたときのテンプの角度と、最初の振り角（度） */
        readonly angle: number;
        readonly first: number;
        /** はじいたエネルギー（J） */
        readonly energy: number;
        /** 振れすぎないように、はじく強さを弱めたか */
        readonly weakened: boolean;
      } | null;
    }
  /** ストップウォッチの「ストップ」 */
  | {
      readonly kind: 'stop';
      /** 止めた段階。折り返しで止めたら null */
      readonly phase: Phase | null;
      /** 止めたテンプの角度（度） */
      readonly angle: number;
      /** 止めた動きのエネルギーと、ヒゲゼンマイに残ったエネルギー（J） */
      readonly moving: number;
      readonly kept: number;
      /** 計った時間（針の読み、秒） */
      readonly shown: number;
      /** 秒針が目盛りの間にあるか。衝撃の途中で 0 に戻した後は、輪列が止まっている段階で止めても、間にある */
      readonly between: boolean;
    }
  /** ストップウォッチの「0 に戻す」。秒針と分針の回った角度（度）。時計回りが正 */
  | { readonly kind: 'zero'; readonly turns: readonly [second: number, minute: number] }
  /** 途中の状態から始めた（共有 URL） */
  | { readonly kind: 'open'; readonly name: string; readonly beat: number };

const degrees = (radians: number): number => (Math.abs(radians) * 180) / Math.PI;

/** レバーが押さえているときの、次の動き。empty は、ゼンマイがほどけきっていて、「スタート」を押しても動き出さないところ */
export type NextPress = 'start' | 'empty' | 'zero';

/** いまの場面を求める。stage は、ビートの中の段階の番号。next は、レバーが押さえているときの、次の動き。 */
export function sceneOf(movement: Movement, beat: Beat | StopReason, stage: number, next: NextPress | null = null): Scene {
  if (typeof beat === 'string') return { kind: 'stopped', reason: beat, next: beat === 'held' ? next : null };
  const segment = beat.segments[stage];
  if (segment === undefined) throw new RangeError('段階がありません');
  const held = beat.start.stopwatch?.from ?? null;
  // テンプの角度が正の側から始まるビートでは、入りヅメが外れる（4.3）
  const entryFirst = beat.start.swing > 0;
  return {
    kind: 'stage',
    phase: segment.phase,
    seconds: segment.seconds,
    holding: entryFirst ? 'entry' : 'exit',
    catching: entryFirst ? 'exit' : 'entry',
    from: degrees(held?.angle ?? beat.start.swing),
    to: degrees(beat.next.swing),
    kicked: held !== null,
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

/** 「スタート」で、レバーがテンプをはじいて動き出したこと。state は、押した後の状態。 */
function launched(movement: Movement, state: State): Happening {
  const beat = beatFrom(movement, state);
  if (typeof beat === 'string') return { kind: 'start', launch: null };
  const angle = degrees(state.stopwatch?.from?.angle ?? state.swing);
  return { kind: 'start', launch: { angle, first: degrees(beat.next.swing), energy: energyOf(movement, beat).kick, weakened: kickOf(movement, beat)?.weakened ?? false } };
}

/** 画面に出す針の読み（`text/format.ts` の lap）と同じく、ミリ秒に丸める。目盛りの上かどうかは、この桁で比べる */
const shownMilliseconds = (seconds: number): number => Math.round(seconds * 1000);

/** 「ストップ」で、レバーがテンプを押さえたこと。before は押す前の状態、place は止めた位置。 */
function halted(movement: Movement, before: State, state: State, place: Place): Happening {
  const beat = beatFrom(movement, before);
  const { stiffness, omega0 } = movement.escapement;
  const angle = state.stopwatch?.from?.angle ?? state.swing;
  // もう止まっていたときと、折り返し（ビートの終わりか、初め）では、テンプは動いていない
  const seconds = typeof beat === 'string' ? 0 : secondsOf(beat, place);
  const turned = typeof beat === 'string' || state.beat > before.beat || (seconds === 0 && (before.stopwatch?.from ?? null) === null);
  const pose = turned ? null : poseAt(movement, beat, seconds);
  const speed = ((pose?.balanceVelocity ?? 0) * Math.PI) / 180;
  const { shown } = measure(movement, state, null, 0);
  const mark = 3600 / movement.beatsPerHour; // 秒針は、1 ビートに 1 目盛り進む
  return {
    kind: 'stop',
    phase: pose?.phase ?? null,
    angle: degrees(angle),
    moving: 0.5 * stiffness * (speed / omega0) ** 2,
    kept: 0.5 * stiffness * angle ** 2,
    shown,
    between: shownMilliseconds(shown) !== shownMilliseconds(Math.round(shown / mark) * mark),
  };
}

/**
 * 記録ができたわけを求める。previous は 1 つ前の記録で、残っていなければ null。opened は、共有 URL の状態から始めたか。
 * 説明することが無ければ null。「0 に戻す」で針が回る向きは、ハンマーとハートカムの形で決まるので、図の側（`model/story.ts`）で求める。
 */
export function happeningOf(movement: Movement, { cause, state }: HistoryRecord, previous: HistoryRecord | null, opened: boolean): Happening | null {
  if (cause.type === 'initial') return opened ? { kind: 'open', name: movement.name, beat: state.beat } : null;
  if (cause.type === 'hands') return { kind: 'hands', clock: cause.clock };
  if (cause.type === 'start') return launched(movement, state);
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
  if (cause.type === 'stop') return halted(movement, before, state, cause.place);
  const beat = beatFrom(movement, before);
  if (cause.type === 'zero' || typeof beat === 'string') return null;
  const second = movement.bodies.find(({ parts }) => parts.some((part) => part.type === 'hand' && part.kind === 'second'));
  // 衝撃の途中か、その後からはじかれたビートでは、秒針は残りだけ進む
  const left = (beat.start.stopwatch?.from ?? null) === null ? 1 : 1 - poseAt(movement, beat, 0).progress;
  const moved = second === undefined ? 0 : Math.abs(toNumber(second.rate)) * 360 * left;
  return { kind: 'beat', energy: energyOf(movement, beat), secondHand: moved === 0 ? null : moved };
}
