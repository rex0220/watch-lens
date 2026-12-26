import {
  BALANCE_DRAG,
  type BeatEnergy,
  beatFrom,
  type Before,
  clockJumped,
  energyOf,
  type FaultChange,
  type Faults,
  handBody,
  type HistoryRecord,
  inspect,
  isUnwound,
  type Jumping,
  jumpingOf,
  jumpsAt,
  kickOf,
  KNOBS,
  MAGNET_STIFFNESS,
  measure,
  type MechanicalBeat,
  type MechanicalMovement,
  type MechanicalPhase,
  type Movement,
  NO_FAULTS,
  PALLET_LOSS,
  type Place,
  poseAt,
  type QuartzBeat,
  type Restored,
  secondsOf,
  settingOf,
  springTorque,
  type State,
  type StopReason,
  toNumber,
  TRAIN_LOSS,
  turnedAt,
  ZERO,
} from '../engine';
import { pulsed, type QuartzHappening, quartzScene, type QuartzScene, trialChanged } from './quartz';

export { type Draw, type Outlook, outlookOf, pulsedMany, type QuartzScene, turnoverOf, usualDraw, type Watched } from './quartz';

// 起きたことを、解説に使う値にする（docs/architecture.md 5.7、AD-19）。文は持たず、言語ごとの辞書（src/text/）が文にする。

export type Pallet = 'entry' | 'exit';

/** いまの場面。1 ビートの中の段階か、止まっている理由。 */
export type Scene =
  | {
      readonly kind: 'stage';
      readonly phase: MechanicalPhase;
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
  /** アンクルかコハゼを外した後の 1 件（LAB-05）。衝撃が無く、テンプは摩擦だけで、次の折り返しまで振れる */
  | {
      readonly kind: 'free';
      readonly train: FreeTrain;
      readonly seconds: number;
      /** ビートの初めと終わりの、折り返しの角度（度） */
      readonly from: number;
      readonly to: number;
      /** ビートの初めと終わりの、ガンギ車の速さ（回転/秒） */
      readonly spinning: readonly [from: number, to: number];
    }
  /** next は、ストップウォッチのレバーが押さえているときの、次の動き。ほかは null */
  | { readonly kind: 'stopped'; readonly reason: StopReason; readonly next: NextPress | null }
  /** クオーツの段階（5.21） */
  | QuartzScene;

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

/** 歯の欠けたところで飛んだ回数と、針の余分に進んだ時間（秒）。飛ぶ針が無ければ 0 */
export interface Jumps {
  readonly count: number;
  readonly seconds: number;
}

/** 目盛りの故障で、機構の値が何倍になっているか（LAB-02）。片振りだけは、アンクルの中心のずれ（度）。 */
export interface Effects {
  /** 輪列の油切れ: 噛み合い 1 つごとに伝わる力と、ガンギ車に届く力 */
  readonly mesh: number;
  readonly train: number;
  /** ツメの油切れ: 衝撃の効率と、解放の抵抗 */
  readonly impulse: number;
  readonly unlock: number;
  /** テンプの軸の油切れ: 摩擦 */
  readonly friction: number;
  /** 磁気帯び: ヒゲゼンマイの強さ */
  readonly stiffness: number;
  readonly offset: number;
}

/** 部品を外した後の輪列。止めるアンクルが無くて回っているのか、ほどけ切って止まったのか、コハゼが無くて力が無いのか */
export type FreeTrain = 'spinning' | 'empty' | 'no-click';

/** 時計の動き。beating: 衝撃をもらって、いつもどおり動く、free: アンクルかコハゼが無く、衝撃をもらえずに振れている、stopped: 止まっている */
export type Going = 'beating' | 'free' | 'stopped';

/** 針を合わせるときに、針と一緒に回る歯車。works: 筒カナと日の裏の歯車、cannon: 筒カナだけ、hands: 無し（針だけを合わせる。5.22） */
export type Turning = 'works' | 'cannon' | 'hands';

/** いまの状態になったわけ。 */
export type Happening =
  /** 1 ビート終えた。secondHand は、秒針の進んだ角度（度）で、逆に回れば負。秒針が無いか、進まなければ null。free は、アンクルかコハゼを外した後の 1 件か */
  | { readonly kind: 'beat'; readonly energy: BeatEnergy; readonly secondHand: number | null; readonly jumps: Jumps | null; readonly free: boolean }
  /** まとめて進めた。weakened は、もらう仕事が減って、振り角も下がったか */
  | { readonly kind: 'skip'; readonly beats: number; readonly before: Condition; readonly after: Condition; readonly weakened: boolean; readonly jumps: Jumps | null }
  /** 故障を変えた。before は、故障の入る直前の調子で、分からなければ null。after は、いまの調子（LAB-11） */
  | {
      readonly kind: 'fault';
      readonly change: FaultChange;
      readonly effects: Effects;
      /** 歯を欠いたときの、飛び方 */
      readonly jumping: (Jumping & { readonly name: string }) | null;
      readonly before: Condition | null;
      readonly after: Condition;
      /** 故障がすべて無くなったか */
      readonly sound: boolean;
      /** つまみの、変える前の目盛り。つまみでないか、前の記録が残っていなければ null */
      readonly was: number | null;
      /** いま、時計がどう動いているか。どこを見るとよいかは、これで変わる */
      readonly going: Going;
      /** 部品を外した後の輪列。外していなければ null */
      readonly train: FreeTrain | null;
      /** 変える前から、ゼンマイがほどけきっていたか */
      readonly empty: boolean;
    }
  /** 前の時計に戻した。before は、戻す前の調子で、前の記録が残っていなければ null。after は、いまの調子（5.19） */
  | {
      readonly kind: 'restore';
      readonly what: Restored;
      /** 戻した後も残っている故障。knobs は、つまみの故障がある、parts は、つまみは 0 で、部品（歯）だけ */
      readonly others: 'none' | 'knobs' | 'parts';
      readonly before: Condition | null;
      readonly after: Condition;
    }
  /** 巻いた。残りの巻き数と、ゼンマイのトルク（N·m）の、前と後 */
  | {
      readonly kind: 'wind';
      readonly teeth: number;
      readonly turns: number;
      readonly remaining: readonly [before: number, after: number];
      readonly torque: readonly [before: number, after: number];
    }
  /** 針を合わせた。clock は、合わせた時刻（0 時からの秒数）、second は、秒針があるか */
  | { readonly kind: 'hands'; readonly clock: number; readonly turning: Turning; readonly second: boolean }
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
      readonly phase: MechanicalPhase | null;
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
  | { readonly kind: 'open'; readonly name: string; readonly beat: number }
  | QuartzHappening;

const degrees = (radians: number): number => (Math.abs(radians) * 180) / Math.PI;

/** 針を clock（0 時からの秒数）に合わせたこと。 */
export function handsSet(movement: Movement, clock: number): Happening {
  const setting = settingOf(movement);
  return { kind: 'hands', clock, turning: setting === null || setting.gears.size === 0 ? 'hands' : setting.bodies.size === 0 ? 'cannon' : 'works', second: handBody(movement, 'second') >= 0 };
}

/** レバーが押さえているときの、次の動き。empty は、ゼンマイがほどけきっていて、「スタート」を押しても動き出さないところ */
export type NextPress = 'start' | 'empty' | 'zero';

/** いまの場面を求める。stage は、ビートの中の段階の番号。next は、レバーが押さえているときの、次の動き。seconds は、ビートの中の時刻で、クオーツの揺れが止まったかを見る。 */
export function sceneOf(movement: MechanicalMovement, beat: MechanicalBeat | StopReason, stage: number, next?: NextPress | null): Scene;
export function sceneOf(movement: Movement, beat: MechanicalBeat | QuartzBeat | StopReason, stage: number, next?: NextPress | null, seconds?: number): Scene;
export function sceneOf(movement: Movement, beat: MechanicalBeat | QuartzBeat | StopReason, stage: number, next: NextPress | null = null, seconds?: number): Scene {
  if (typeof beat === 'string') return { kind: 'stopped', reason: beat, next: beat === 'held' ? next : null };
  if (movement.kind === 'quartz') {
    if (beat.kind !== 'quartz') throw new Error('機構とビートの種類が違います');
    return quartzScene(movement, beat, stage, seconds);
  }
  if (beat.kind === 'quartz') throw new Error('機構とビートの種類が違います');
  if (beat.spin !== null) {
    const { from, to } = beat.spin;
    return {
      kind: 'free',
      train: freeTrain(beat.start, beat),
      seconds: beat.seconds,
      from: degrees(beat.start.swing),
      to: degrees(beat.next.swing),
      spinning: [from.speed / (2 * Math.PI), to.speed / (2 * Math.PI)],
    };
  }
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

/** 部品を外した後の輪列の様子。next は、その状態から始まる 1 件 */
const freeTrain = ({ faults }: State, next: MechanicalBeat | StopReason): FreeTrain => (faults?.click === true ? 'no-click' : typeof next === 'string' || next.spin === null || next.spin.stop === 0 ? 'empty' : 'spinning');

/** 目盛りの故障が、機構の値を何倍にしているか。 */
export const effectsOf = ({ path }: MechanicalMovement, { trainOil, palletOil, balanceOil, magnet, beatError }: Pick<Faults, 'trainOil' | 'palletOil' | 'balanceOil' | 'magnet' | 'beatError'>): Effects => ({
  mesh: 1 - TRAIN_LOSS * trainOil,
  train: (1 - TRAIN_LOSS * trainOil) ** (path.length - 1),
  impulse: 1 - PALLET_LOSS * palletOil,
  unlock: 1 / (1 - PALLET_LOSS * palletOil),
  friction: 1 + BALANCE_DRAG * balanceOil,
  stiffness: 1 + MAGNET_STIFFNESS * magnet,
  offset: beatError,
});

/** 状態 from から to までに、歯の欠けたところで飛んだ回数と量。飛んでいなければ null。 */
export function jumpsBetween(movement: MechanicalMovement, from: State, to: State): Jumps | null {
  if (to.faults?.tooth == null) return null;
  const at = (state: State): bigint => jumpsAt(movement, { ...state, faults: to.faults }, turnedAt(state));
  const count = Number(at(to) - at(from));
  return count === 0 ? null : { count, seconds: clockJumped(movement, to) - clockJumped(movement, { ...from, faults: to.faults }) };
}

/** 時計の、いまの調子。 */
export function conditionOf(movement: MechanicalMovement, state: State): Condition {
  const { remaining, amplitude, dailyRate } = inspect(movement, state);
  const next = beatFrom(movement, state);
  return { remaining: toNumber(remaining), amplitude, dailyRate, impulse: typeof next === 'string' ? null : energyOf(movement, next).impulse };
}

/** まとめて進めた前と後を比べる。 */
export function skipped(movement: MechanicalMovement, from: State, to: State): Happening {
  const [before, after] = [conditionOf(movement, from), conditionOf(movement, to)];
  // 止まった後は、次のビートの仕事が無いので、結び付けない
  const weakened = before.impulse !== null && after.impulse !== null && after.impulse < before.impulse && after.amplitude < before.amplitude;
  return { kind: 'skip', beats: to.beat - from.beat, before, after, weakened, jumps: jumpsBetween(movement, from, to) };
}

/** 「スタート」で、レバーがテンプをはじいて動き出したこと。state は、押した後の状態。 */
function launched(movement: MechanicalMovement, state: State): Happening {
  const beat = beatFrom(movement, state);
  if (typeof beat === 'string') return { kind: 'start', launch: null };
  const angle = degrees(state.stopwatch?.from?.angle ?? state.swing);
  return { kind: 'start', launch: { angle, first: degrees(beat.next.swing), energy: energyOf(movement, beat).kick, weakened: kickOf(movement, beat)?.weakened ?? false } };
}

/** 画面に出す針の読み（`text/format.ts` の lap）と同じく、ミリ秒に丸める。目盛りの上かどうかは、この桁で比べる */
const shownMilliseconds = (seconds: number): number => Math.round(seconds * 1000);

/** 「ストップ」で、レバーがテンプを押さえたこと。before は押す前の状態、place は止めた位置。 */
function halted(movement: MechanicalMovement, before: State, state: State, place: Place): Happening {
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
 * healthy は、故障の入る直前の時計で、分からなければ null。now は、いまの状態で、省けばこの記録のもの。
 * 説明することが無ければ null。「0 に戻す」で針が回る向きは、ハンマーとハートカムの形で決まるので、図の側（`model/story.ts`）で求める。
 */
export function happeningOf(movement: Movement, { cause, state }: HistoryRecord, previous: HistoryRecord | null, opened: boolean, healthy: Before | null = null, now: State = state): Happening | null {
  if (cause.type === 'initial') return opened ? { kind: 'open', name: movement.name, beat: state.beat } : null;
  if (cause.type === 'hands') return handsSet(movement, cause.clock);
  if (movement.kind === 'quartz') return cause.type === 'trial' ? trialChanged(movement, cause.change, state, cause.late) : previous === null || cause.type !== 'beat' ? null : pulsed(movement, previous);
  if (cause.type === 'start') return launched(movement, state);
  if (cause.type === 'fault') {
    const { change } = cause;
    const jumping = change.type === 'tooth' ? jumpingOf(movement, state) : null;
    const next = beatFrom(movement, now);
    return {
      kind: 'fault',
      change,
      effects: effectsOf(movement, state.faults ?? NO_FAULTS),
      jumping: jumping === null ? null : { ...jumping, name: movement.bodies[jumping.body]?.name ?? '' },
      before: healthy === null ? null : conditionOf(movement, healthy.state),
      after: conditionOf(movement, now),
      sound: state.faults === undefined,
      was: change.type === 'knob' && previous !== null ? (previous.state.faults ?? NO_FAULTS)[change.knob] : null,
      going: typeof next === 'string' ? 'stopped' : next.spin === null ? 'beating' : 'free',
      train: now.train === undefined ? null : freeTrain(now, next),
      empty: previous !== null && isUnwound(movement, previous.state),
    };
  }
  if (cause.type === 'restore') {
    const { faults } = state;
    return {
      kind: 'restore',
      what: cause.what,
      others: faults === undefined ? 'none' : KNOBS.some((knob) => faults[knob] !== 0) ? 'knobs' : 'parts',
      before: previous === null ? null : conditionOf(movement, previous.state),
      after: conditionOf(movement, now),
    };
  }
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
  const second = movement.bodies[handBody(movement, 'second')];
  // 衝撃の途中か、その後からはじかれたビートでは、秒針は残りだけ進む
  const left = (beat.start.stopwatch?.from ?? null) === null ? 1 : 1 - poseAt(movement, beat, 0).progress;
  const turnsOf = (each: State): number => toNumber(inspect(movement, each).bodies[second?.index ?? -1]?.turns ?? ZERO);
  // 故障があれば、歯の飛びや、自由に回る輪列のぶんも、軸の角度に入っている
  const turned = before.faults === undefined ? toNumber(second?.rate ?? ZERO) * left : turnsOf(state) - turnsOf(before);
  return {
    kind: 'beat',
    energy: energyOf(movement, beat),
    secondHand: second === undefined || turned === 0 ? null : turned * 360,
    jumps: jumpsBetween(movement, before, state),
    free: beat.spin !== null,
  };
}
