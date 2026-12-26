import { type Push, type Pulse, pulseOf, REACH, RESEND, turnAt } from './motor';
import type { QuartzMovement } from './movement/compile';
import { isPaced, paceOf } from './hands';
import { fractionOfTurn, multiply, ratio, subtract } from './ratio';
import { clockAfter, DAY, frozenState, isHands, type Quartz, quartzOf, type State } from './state';
import { bodyTurns, partsTurned } from './train';
import { changedTrial, isSameTrial, isTrial, NO_TRIAL, spentTrial, type Trial, type TrialChange, trialEffect } from './trial';

// クオーツの 1 ビート・姿・値（QTZ-03〜05・08、docs/architecture.md 5.21、AD-38・40・43）。
// 1 ビートは、水晶が 32,768 回振れる間。その中の位置は、振動の数で数えた秒で、温度による進み遅れを含まない。

/** 1 ビートの中の段階。押し直す段階は、長さ 0 でも番号を持つ */
export const QUARTZ_PHASES = ['count', 'drive', 'settle', 'redrive', 'rest'] as const;
export type QuartzPhase = (typeof QUARTZ_PHASES)[number];

export interface QuartzStage {
  readonly phase: QuartzPhase;
  /** ビートの初めからの時刻（秒） */
  readonly from: number;
  readonly seconds: number;
}

export interface QuartzBeat {
  readonly kind: 'quartz';
  readonly start: State;
  /** 段階の順に 5 つ */
  readonly segments: readonly QuartzStage[];
  readonly seconds: number;
  /** この時計の 1 秒の、実際の長さ（秒）。ビートの中の時刻に掛けると、実際に経過する時間になる */
  readonly second: number;
  readonly next: State;
  /** このビートの実験の設定。変えていなければ、すべて初めの値 */
  readonly trial: Trial;
  /** このビートのパルスの条件と結果 */
  readonly push: Push;
  readonly pulse: Pulse;
}

/** パルスの始まる位置と、秒針の止まっている位置からの差（1000 分の 1 秒） */
const PULSE_AT = 875;
const LEAD = 1000 - PULSE_AT;
/** パルスの始まりから数えた、押し直す段階の終わりの振動の数。収まる段階は、送り直すパルスの始まり（RESEND）で終わる */
const RESETTLED = RESEND * 2;
/** 電池の容量の資料が使っている、終わりの電圧（V）。これより低ければ、持ちを出さない */
const LEAST_VOLTAGE = 1.2;
const YEAR = 365.25 * DAY;

/**
 * パルスの始まりから count 回めの振動が終わる、ビートの中の時刻（秒）。始まる前の振動は、負の回数で表す。
 * 途中から数え始めたビートでは、2 進で割り切れない。小数を足し合わせず、整数どうしを最後に 1 度だけ割るので、いつもいちばん近い値になる（5.21）。
 */
const timeOf = ({ from }: Quartz, frequency: number, count: number): number => ((PULSE_AT - from) * frequency + 1000 * count) / (1000 * frequency);
/** パルスの始まりの、ビートの中の時刻（秒） */
const pulseStart = ({ from }: Quartz): number => (PULSE_AT - from) / 1000;
/** ビートの終わりの、ビートの中の時刻（秒） */
const beatEnd = ({ from }: Quartz): number => (1000 - from) / 1000;

/** ビートの中の時刻までに、パルスの始まりから数えた振動の数。始まる前は負。過ぎた時間から割り戻すと 1 少なくなることがあるので、振動の終わる時刻と比べる。 */
function vibrationsAt(quartz: Quartz, frequency: number, time: number): number {
  const near = Math.round((time - pulseStart(quartz)) * frequency);
  return time < timeOf(quartz, frequency, near) ? near - 1 : near;
}

/** 温度による、振動数のずれ（ppm） */
export const driftAt = ({ motor: { crystal } }: QuartzMovement, celsius: number): number => crystal.coefficient * (celsius - crystal.turnover) ** 2 + 0;
/** この時計の 1 秒の、実際の長さ（秒） */
export const secondAt = (movement: QuartzMovement, celsius: number): number => 1 / (1 + driftAt(movement, celsius) * 1e-6);

/** いまのビートの、実験の設定 */
export const trialOf = ({ trial }: Quartz): Trial => trial ?? NO_TRIAL;
/** 変えた後の設定。パルスの後に変えていれば、次のビートからの設定 */
export const shownTrial = (quartz: Quartz): Trial => quartz.next ?? trialOf(quartz);
/**
 * いま設定を変えたら、次のビートから効くか（AD-44）。パルスが始まった後と、前に変えた設定が次のビートを待っている間。
 * 待っている間は、数えるところへ戻っても、いまのビートの設定を変えない。待っている設定まで、一緒に早く効いてしまうため。seconds は、いまのビートの中の時刻
 */
export const isLate = (quartz: Quartz, seconds: number): boolean => seconds >= pulseStart(quartz) || quartz.next !== undefined;
/** これから効く設定。つまみには、これを出す。いまのビートで使った引っかかりは、もう無い */
export const comingTrial = (quartz: Quartz, seconds: number): Trial => (isLate(quartz, seconds) ? (quartz.next ?? spentTrial(trialOf(quartz))) : trialOf(quartz));

/** 同じ状態の書き方を 1 通りにする。すべて初めの値の設定と、次のビートで何も変えない設定は、持たない（5.21） */
function withTrial({ steps, polarity, from, lost }: Quartz, trial: Trial, next: Trial | undefined): Quartz {
  return {
    steps,
    polarity,
    from,
    lost,
    ...(isSameTrial(trial, NO_TRIAL) ? {} : { trial }),
    ...(next === undefined || isSameTrial(next, spentTrial(trial)) ? {} : { next }),
  };
}

/** 次のパルスの条件。設定を電圧・重さ・幅に直す。向きは、ローターの止まっている向き（回った数の偶奇）と比べる */
export function pushOf({ motor: { battery, circuit, rotor } }: QuartzMovement, quartz: Quartz): Push {
  const trial = trialOf(quartz);
  const { drop, added } = trialEffect(trial);
  return {
    voltage: battery.voltage - drop,
    load: rotor.load + added,
    aligned: quartz.polarity === (quartz.steps % 2 === 0 ? 1 : -1),
    width: trial.drive === 'wide' ? circuit.pulse : circuit.pulse / 2, // 細いパルスは、機構に書いた幅の半分
    resend: trial.drive === 'checked' ? circuit.pulse : null,
  };
}

/** この状態から始まるパルスを、先に計算しておく。決まった刻みでは計算できない条件なら、ここで例外になる。結果は使い回すので、ビートを求めるときには計算しない */
export const preparePulse = (movement: QuartzMovement, state: State): void => void pulseOf(movement, pushOf(movement, quartzOf(state)));

/** 比べるための、ふつうのときのパルスの条件（5.21）。同じパルスの出し方で、電圧も重さも変えず、向きが合う */
export const usualPush = ({ motor: { battery, rotor } }: QuartzMovement, { width, resend }: Push): Push => ({ voltage: battery.voltage, load: rotor.load, aligned: true, width, resend });

/** 状態から 1 ビート進める。クオーツは、空振りしても数え続けるので、止まることは無い。 */
export function quartzBeat(movement: QuartzMovement, state: State): QuartzBeat {
  const quartz = quartzOf(state);
  const trial = trialOf(quartz);
  const push = pushOf(movement, quartz);
  const pulse = pulseOf(movement, push);
  const seconds = beatEnd(quartz);
  const second = secondAt(movement, trial.temperature);
  const { frequency } = movement.motor.crystal;
  const at = (count: number): number => timeOf(quartz, frequency, count);
  // 押し直さないビートでは、押し直す段階の長さが 0 になる
  const edges = [0, pulseStart(quartz), at(push.width), at(RESEND), at(pulse.resent ? RESETTLED : RESEND), seconds];
  const beat = state.beat + 1;
  if (!Number.isSafeInteger(beat)) throw new RangeError('数えられるビート数を超えました');
  const { steps, polarity, lost } = quartz;
  const after: Quartz = { steps: steps + pulse.step, polarity: trial.alternate ? (polarity === 1 ? -1 : 1) : polarity, from: 0, lost: lost + 1 - pulse.step };
  return {
    kind: 'quartz',
    start: state,
    segments: QUARTZ_PHASES.map((phase, stage) => ({ phase, from: edges[stage] ?? 0, seconds: (edges[stage + 1] ?? 0) - (edges[stage] ?? 0) })),
    seconds,
    second,
    next: frozenState({ ...state, beat, elapsed: state.elapsed + seconds * second, quartz: withTrial(after, quartz.next ?? spentTrial(trial), undefined) }),
    trial,
    push,
    pulse,
  };
}

/**
 * 実験の設定を変える（QTZ-11・AD-44）。seconds は、いまのビートの中の時刻で、その外なら例外。変わらなければ、同じ状態を返す。
 * パルスの前なら、いまのビートの設定を変える。後と、待っている設定があるときは、いまのビートはそのままにし、次のビートからの設定に書く。
 */
export function changeTrial(state: State, seconds: number, change: TrialChange): State {
  const quartz = quartzOf(state);
  if (!(seconds >= 0 && seconds <= beatEnd(quartz))) throw new RangeError('設定を変える位置は、いまのビートの中の時刻（秒）にしてください');
  const now = comingTrial(quartz, seconds);
  const next = changedTrial(now, change);
  if (isSameTrial(next, now)) return state;
  return frozenState({ ...state, quartz: isLate(quartz, seconds) ? withTrial(quartz, trialOf(quartz), next) : withTrial(quartz, next, undefined) });
}

/** ビートの中の 1 点の姿。図に使うので、角度は度で表す。 */
export interface QuartzPose {
  readonly kind: 'quartz';
  readonly phase: QuartzPhase;
  /** ローターの N 極の向き（0° 以上 360° 未満）。コイルの磁力の向きから、回る向きに測る */
  readonly rotor: number;
  /** このビートで、ローターの回った角度。逆へ押されれば負 */
  readonly moved: number;
  /** コイルの電流（A）。初めのパルスの向きが正 */
  readonly current: number;
  /** コイルにかけている電圧の向き。かけていなければ 0 */
  readonly driving: 1 | -1 | 0;
  /** 回路の数えた振動の数（0 以上 32,768 未満）。0 に戻るときに、パルスを出す */
  readonly count: number;
  /** ローターの、1 歩ぶんのどこまで回ったか。行き過ぎれば 1 を超え、逆へ押されれば負 */
  readonly progress: number;
  /** 輪列の位置（PARTS を単位とする整数。train.ts）。1 歩を 1 とする */
  readonly turned: bigint;
  /** 自由に回っている歯車の速さ。クオーツには無いので、いつも 0 */
  readonly spinning: 0;
  /** 軸の角度（0° 以上 360° 未満、時計回り）。順番は `movement.bodies` と同じ */
  readonly bodies: readonly number[];
}

/** ビートの初めから seconds 秒の姿。区間の境目では、後の区間とする。範囲の外は、端に合わせる。 */
export function quartzPose(movement: QuartzMovement, beat: QuartzBeat, seconds: number): QuartzPose {
  const { start, segments, push } = beat;
  const quartz = quartzOf(start);
  const time = Math.min(Math.max(seconds, 0), beat.seconds);
  const phase = segments.filter(({ from }) => from <= time).at(-1)?.phase ?? 'count';
  const pulsed = pulseStart(quartz);
  const { moved, current } = turnAt(movement, push, time === beat.seconds ? REACH : time - pulsed); // 終わりでは、次のビートの初めと同じ姿にする
  const { stator, crystal } = movement.motor;
  const progress = moved / 180;
  const turned = partsTurned(quartz.steps, progress);
  const vibrations = vibrationsAt(quartz, crystal.frequency, time);
  const pushed = phase === 'drive' || (phase === 'redrive' && vibrations < RESEND + (push.resend ?? 0));
  return {
    kind: 'quartz',
    phase,
    rotor: (stator.rest + (quartz.steps % 2) * 180 + moved + 360) % 360,
    moved,
    current: current * quartz.polarity + 0,
    driving: pushed ? quartz.polarity : 0,
    count: vibrations < 0 ? crystal.frequency + vibrations : vibrations, // 0 に戻るところが、パルスの始まり
    progress,
    turned,
    spinning: 0,
    bodies: bodyTurns(movement, start, turned).map((turns) => fractionOfTurn(turns) * 360),
  };
}

/** 動き始めてから、時計の動いた時間（秒）。seconds は、状態から始まるビートの中の時刻。パルスの始まりで 1 歩動いたとみなすので、図の秒針より少し早い（5.21）。時計の時刻は、この pace 倍だけ進む */
export function quartzRun(movement: QuartzMovement, state: State, seconds: number): number {
  const quartz = quartzOf(state);
  const since = seconds - pulseStart(quartz);
  return quartz.steps + (since < 0 ? 1 + since : pulseOf(movement, pushOf(movement, quartz)).step + since);
}

/** 時計の時刻（0 時からの秒数、0 以上 86,400 未満）。seconds は、quartzRun と同じ */
export function quartzClock(movement: QuartzMovement, state: State, seconds: number): number {
  const quartz = quartzOf(state);
  // 空振りしたビートでは、パルスの始まりで、1 歩ぶん戻る
  const within = seconds < pulseStart(quartz) ? seconds : seconds + pulseOf(movement, pushOf(movement, quartz)).step - 1;
  return clockAfter(movement, state, quartzRun(movement, state, seconds), within);
}

/** 針を合わせて、いまの時刻が now（0 時からのミリ秒）になるような、針を進める時間（ミリ秒の整数）。steps は回った数、inside は、秒の中のミリ秒 */
function handsFor(movement: QuartzMovement, steps: number, inside: number, now: number): number {
  const day = DAY * 1000;
  if (isPaced(movement)) {
    const hands = (now - inside - (movement.startSeconds + steps) * 1000) % day;
    return hands < 0 ? hands + day : hands;
  }
  // 歩いた数にも、数え始めの半端にも、分針の速さの倍率が掛かる。大きな比でも桁が残るように、分数のまま 1 日の余りをとる
  const away = subtract(ratio(now - movement.startSeconds * 1000), multiply(paceOf(movement), ratio(BigInt(steps) * 1000n + BigInt(inside))));
  return Math.round(fractionOfTurn(multiply(away, ratio(1, day))) * day) % day;
}

/**
 * 回路に数え直させて、いまの時刻に合わせる（QTZ-08・AD-43）。seconds は、いまのビートの中の時刻で、その外なら例外。now は、0 時からのミリ秒。
 * もう押したパルスの結果は残すので、ローターは戻らない。次のパルスは、now の次の秒の変わり目に始まる。
 */
export function restartCount(movement: QuartzMovement, state: State, seconds: number, now: number): State {
  if (!isHands(now)) throw new RangeError('時刻は、0 以上 1 日未満の整数（ミリ秒）にしてください');
  const quartz = quartzOf(state);
  if (!(seconds >= 0 && seconds <= beatEnd(quartz))) throw new RangeError('合わせる位置は、いまのビートの中の時刻（秒）にしてください');
  const base = seconds < pulseStart(quartz) ? state : quartzBeat(movement, state).next;
  const { steps } = quartzOf(base);
  const inside = now % 1000;
  return frozenState({
    ...base,
    hands: handsFor(movement, steps, inside, now),
    elapsed: state.elapsed + seconds * secondAt(movement, trialOf(quartz).temperature),
    quartz: { ...quartzOf(base), from: inside - LEAD, lost: 0 }, // 針を合わせたので、遅れは 0 に戻る（P52）
  });
}

/** 1 ビート（1 秒）の、電気の使い道（J）と、そこから求める電流と電池の持ち（QTZ-04）。 */
export interface Consumption {
  /** 電池から出たぶん。次の 5 つの合計 */
  readonly battery: number;
  readonly copper: number;
  readonly drag: number;
  readonly load: number;
  readonly circuit: number;
  /** ローターを止まる向きにそろえるときに捨てるぶんと、計算の誤差 */
  readonly left: number;
  /** 平均の電流（A） */
  readonly current: number;
  /** この電流が続いた場合の、新しい電池での持ち（年）。電圧が低くて、資料の容量を使えなければ null */
  readonly years: number | null;
}

export function consumptionOf({ motor: { battery, circuit } }: QuartzMovement, { push: { voltage }, pulse: { energy } }: QuartzBeat): Consumption {
  const always = voltage * circuit.current;
  const total = energy.battery + always;
  const current = total / voltage;
  return { battery: total, copper: energy.copper, drag: energy.drag, load: energy.load, circuit: always, left: energy.left, current, years: voltage < LEAST_VOLTAGE ? null : (battery.capacity * 3.6) / current / YEAR };
}

/** その温度での、1 日の進み（秒/日）。進みが正 */
export const quartzRate = (movement: QuartzMovement, celsius: number): number => driftAt(movement, celsius) * 1e-6 * DAY;

/** クオーツで共有できる、経過した時間の上限（秒） */
export const MAX_SHARED_SECONDS = 2_000_000_000;

/** 外から来た値を検査する（SHR-02）。合わなければ、合わない項目の名前を返す。「実時間」を何度も押せるので、経過時間とビート数の食い違いは調べない。 */
export function restoreQuartz(movement: QuartzMovement, state: State, most: number): State | keyof State {
  const { beat, wound, hands, swing, elapsed, stopwatch, faults, train, quartz } = state;
  if (!Number.isInteger(beat) || beat < 0 || beat > most) return 'beat';
  if (wound !== 0) return 'wound';
  if (swing !== 0) return 'swing';
  if (stopwatch !== undefined) return 'stopwatch';
  if (faults !== undefined) return 'faults';
  if (train !== undefined) return 'train';
  if (!isHands(hands) || (isPaced(movement) && hands % 1000 !== 0)) return 'hands';
  if (!(elapsed >= 0 && elapsed <= MAX_SHARED_SECONDS)) return 'elapsed';
  if (quartz === undefined) return 'quartz';
  const { steps, polarity, from, lost, trial, next } = quartz;
  if (!Number.isInteger(steps) || steps < 0 || steps > beat) return 'quartz';
  if (!Number.isInteger(lost) || lost < 0 || lost > beat - steps) return 'quartz';
  // 向きを入れ替えない設定で動かした後なら、どちらの向きもありうる。初めの向きだけは、決まっている
  if ((polarity !== 1 && polarity !== -1) || (beat === 0 && polarity !== 1)) return 'quartz';
  if (!Number.isInteger(from) || from < -LEAD || from >= PULSE_AT) return 'quartz';
  // 同じ状態の書き方は 1 通りなので、何も変えない設定は断る
  if (trial !== undefined && (!isTrial(trial) || isSameTrial(trial, NO_TRIAL))) return 'quartz';
  return next === undefined || (isTrial(next) && !isSameTrial(next, spentTrial(trialOf(quartz)))) ? state : 'quartz';
}
