import {
  type Beat,
  beatFrom,
  type Before,
  type ButtonAction,
  carryPlace,
  type Cause,
  clockGained,
  clockRun,
  clockTime,
  createSession,
  DAY,
  type FaultChange,
  type FaultResult,
  type HistoryRecord,
  type Measured,
  measure,
  type MechanicalBeat,
  type MechanicalMovement,
  type MechanicalPhase,
  type MechanicalPose,
  type Movement,
  nextAction,
  type Place,
  placeOf,
  type Pose,
  poseAt,
  type QuartzBeat,
  type QuartzMovement,
  type QuartzPhase,
  type QuartzPose,
  quartzClock,
  quartzRun,
  ratchetTeeth,
  restingPose,
  type Restored,
  secondsOf,
  type State,
  type StopReason,
  type TrialChange,
  Uncomputable,
  type UncomputableReason,
} from '../../engine';
import { controlShape, PRESS_SECONDS, type Touch, touchesOf, zeroing } from './control';

// 再生の状態と、ビートの中の位置（docs/architecture.md 4.7・5.3〜5.5）。経過した秒数を受け取って進める。DOM も時計も使わない。

/** 1 ビートを見せるときの、時間の割り当て。実際の長さのままでは速すぎて見えない段階を、引き伸ばす。 */
const SHARES: Readonly<Record<MechanicalPhase, number>> = { rest: 0.2, unlock: 0.16, impulse: 0.3, drop: 0.12, hold: 0.22 };
/** クオーツの割り当て（5.21）。「引き伸ばす」で動かすときに見せる秒数。数える段階は、途中から始まれば、長さに比例させる */
const QUARTZ_SHARES: Readonly<Record<QuartzPhase, number>> = { count: 0.8, drive: 1.36, settle: 1.04, redrive: 1.2, rest: 0.4 };
const WHOLE_COUNT = 0.875;
/** Step と Step Back で、割り当ての 1 を見せる秒数。機械式の割り当ては、合わせて 1 */
const STEP_SECONDS = { mechanical: 2.4, quartz: 2.4 / 4 } as const;
const BACK_SECONDS = { mechanical: 1.6, quartz: 1.6 / 4 } as const;
/** 角穴車を 1 巻き回して見せる秒数と、コハゼを外してほどけ切るまでを見せる秒数 */
const WIND_SECONDS = 0.8;
const UNWIND_SECONDS = 1.6;
/** 針を合わせるとき、分針を 1 周回して見せる秒数と、いちばん短い秒数（5.20） */
const SET_SECONDS = 0.6;
const SHORTEST_SET = 0.8;
/** 時針と分針が、元の姿に戻る時間（ミリ秒） */
const HALF_DAY_MS = DAY * 500;
/** 巻く動きと針を合わせる動きの、進み具合（0〜1）。初めと終わりは、ゆっくり */
const eased = (share: number): number => share * share * (3 - 2 * share);
/** 描画のたびに割合を足すときの、丸めの誤差。決めた長さちょうどで終わらせる */
const SHARE_ERROR = 1e-9;
/** 次の描画に残す、描画の間隔（秒）の範囲。毎秒 60 回より多い画面でも、歯の描き方は変えない。上限は、ほかのタブから戻った後に、長く残さないため */
const [SHORTEST_DRAW, LONGEST_DRAW] = [1 / 60, 0.1];
/** まとめて進めるときと追い付くときに、続けてよいかを確かめる間隔（記録の数） */
const CHUNK = 64;

/**
 * 段階ごとの、見せる幅。until（秒）は再生できる終わりで、記録にある「ストップ」で途中までのときに、ビートの長さより短い。
 * 飛ばした段階（長さ 0）と、終わりより後の段階には、幅を配らない（5.16）。
 */
const widthsOf = (beat: Beat, until: number): readonly number[] =>
  beat.kind === 'quartz'
    ? beat.segments.map(({ phase, seconds }) => (seconds > 0 ? QUARTZ_SHARES[phase] * (phase === 'count' ? seconds / WHOLE_COUNT : 1) : 0))
    : beat.segments.map(({ phase, from, seconds }) => (seconds > 0 && from < until ? SHARES[phase] * Math.min(1, (until - from) / seconds) : 0));
const total = (widths: readonly number[]): number => widths.reduce((sum, width) => sum + width, 0);

/** ビートの中の時刻（秒）を、引き伸ばした位置（0〜1）に直す。 */
export function shareAt(beat: Beat, seconds: number, until = beat.seconds): number {
  if (seconds >= until) return 1; // 段階ごとに足すと、丸めで 1 に届かないことがある
  const widths = widthsOf(beat, until);
  let share = 0;
  for (const [index, segment] of beat.segments.entries()) {
    const width = widths[index] ?? 0;
    const inside = seconds - segment.from;
    if (inside < segment.seconds) return (share + width * Math.max(0, inside / Math.min(segment.seconds, until - segment.from))) / total(widths);
    share += width;
  }
  return 1;
}

/** 引き伸ばした位置（0〜1）を、ビートの中の時刻（秒）に直す。 */
export function secondsAt(beat: Beat, share: number, until = beat.seconds): number {
  if (share >= 1) return until;
  const widths = widthsOf(beat, until);
  let left = share * total(widths);
  for (const [index, segment] of beat.segments.entries()) {
    const width = widths[index] ?? 0;
    if (left < width) return segment.from + Math.min(segment.seconds, until - segment.from) * Math.max(0, left / width);
    left -= width;
  }
  return until;
}

/** 速さの選択肢。1 が実際の速さ */
export const SPEEDS = [1, 0.1, 0.02] as const;
/** クオーツの速さの選択肢（QTZ-07）。stretch は、段階ごとに違う倍率で引き伸ばす */
export const QUARTZ_SPEEDS = [1, 'stretch'] as const;
export type Speed = (typeof SPEEDS)[number] | (typeof QUARTZ_SPEEDS)[number];
/** その機構で選べる速さ */
export const speedsOf = ({ kind }: Pick<Movement, 'kind'>): readonly Speed[] => (kind === 'quartz' ? QUARTZ_SPEEDS : SPEEDS);

/** 「引き伸ばす」で、その段階を、実際の何倍の長さで見せるか */
export function stretchOf(beat: QuartzBeat, stage: number): number {
  const seconds = beat.segments[stage]?.seconds ?? 0;
  return seconds === 0 ? 1 : (widthsOf(beat, beat.seconds)[stage] ?? 0) / seconds;
}
/** この時計の 1 秒の、実際の長さ（秒）。クオーツのビートの中の時刻は、振動の数で数えた秒なので、温度で変わる（5.21） */
const secondOf = (beat: Beat): number => (beat.kind === 'quartz' ? beat.second : 1);
/** ビートの初めから、その時刻までを見せる秒数 */
export const screenSeconds = (beat: Beat, seconds: number, speed: Speed): number =>
  speed === 'stretch' ? shareAt(beat, seconds) * total(widthsOf(beat, beat.seconds)) : (seconds * secondOf(beat)) / speed;

type Motion =
  | { readonly kind: 'idle' | 'run' | 'live' }
  | { readonly kind: 'step' | 'back'; readonly share: number }
  | { readonly kind: 'skip'; readonly left: number; readonly total: number };

/** 時間を進めない操作の記録か。動かしている間は、続けて通り過ぎる。`stop` は、途中で終わるビートなので、入らない（5.16） */
const isOperation = ({ type }: Cause): boolean => type !== 'beat' && type !== 'stop';
/** 前の記録から、時間の進んだ記録か。クオーツの針合わせは、ビートの途中まで進んでから数え直している（5.21） */
const advances = (cause: Cause): boolean => !isOperation(cause) || (cause.type === 'hands' && cause.place !== undefined && (cause.place.stage > 0 || cause.place.part > 0));

const IDLE: Motion = { kind: 'idle' };
const DAY_MS = DAY * 1000;

/** これから鳴らす・進めるビート 1 つ。until（秒）まで再生する */
export interface Stretch {
  readonly beat: Beat;
  readonly until: number;
}

/** 始まりの状態と位置。共有 URL で開いたときに渡す（先に検査したもの） */
export interface Opening {
  readonly state: State;
  readonly place: Place;
  /** 故障があるとき、それを入れる直前の時計。分からなければ省く */
  readonly clean?: Before | undefined;
}

export interface PlayerOptions {
  /** 残す記録の数 */
  readonly limit?: number | undefined;
  readonly opening?: Opening | undefined;
}

/** 動いている間に、故障か実験の設定を変えたか、前の時計に戻したこと。previous と healthy は、変えたときのもの */
export interface Meddled {
  readonly record: HistoryRecord;
  readonly previous: HistoryRecord | null;
  readonly healthy: Before | null;
}

/** 再生の状態。機構の種類（kind）が決まれば、ビートと姿の型も決まる */
export type Player = MechanicalPlayer | QuartzPlayer;
export interface MechanicalPlayer extends CommonPlayer {
  readonly kind: 'mechanical';
  readonly movement: MechanicalMovement;
  /** いまの記録から始まるビート。止まっていれば null */
  readonly beat: MechanicalBeat | null;
  readonly pose: MechanicalPose;
}
export interface QuartzPlayer extends CommonPlayer {
  readonly kind: 'quartz';
  readonly movement: QuartzMovement;
  /** いまの記録から始まるビート。クオーツは、止まることが無い */
  readonly beat: QuartzBeat;
  readonly pose: QuartzPose;
}

interface CommonPlayer {
  /** 渡された状態（共有 URL）から始めたか */
  readonly opened: boolean;
  /** いまの位置の記録と、残っている範囲 */
  readonly record: HistoryRecord;
  /** 1 つ前の記録。残っていなければ null */
  readonly previous: HistoryRecord | null;
  readonly oldest: number;
  readonly latest: number;
  readonly stopped: StopReason | null;
  /** ビートの中の時刻（秒） */
  readonly seconds: number;
  /** いまのビートを再生できる終わり（秒）。ビートの長さか、記録にある「ストップ」の位置。止まっていれば 0 */
  readonly until: number;
  /** ビートの中の位置（引き伸ばした 0〜1） */
  readonly share: number;
  /** いまの段階の番号（0〜4） */
  readonly stage: number;
  /** その段階へ移れるか。飛ばした段階と、記録にある「ストップ」より後の段階へは、移れない（5.16） */
  readonly reachable: readonly boolean[];
  /** 前の段階へ戻れるか。時間を進めない記録しか前に無ければ、戻るところが無い */
  readonly canGoBack: boolean;
  /** ビートの中の位置（段階と、その中の割合）。止まっていれば、初めの位置 */
  readonly place: Place;
  /** 時計の時刻（0 時からの秒数）。いまのビートの中で過ぎたぶんも入れる（5.3） */
  readonly clock: number;
  readonly speed: Speed;
  /** live は、実時間に合わせて動いている（5.4） */
  readonly motion: Motion['kind'];
  /** 計っている途中で、画面の時間だけが止まっているか（SWT-06）。過去の記録へ移っただけなら、false */
  readonly paused: boolean;
  /** 描画のたびに進めるものがあるか */
  readonly moving: boolean;
  /** 実時間に追い付いている途中か。この間は、pause のほかの操作をしない */
  readonly behind: boolean;
  /** 実時間に合わせたときの時刻（0 時からの秒数）。実時間で動いていなければ null */
  readonly syncedAt: number | null;
  /** 実時間に合わせてからの、時計の進み（秒）。遅れは負。実時間で動いていなければ null */
  readonly ahead: number | null;
  /** 図に出す、巻いた歯の数。巻く動きの途中では、整数でない */
  readonly woundShown: number;
  /** 図に出す、針だけを進めた時間（ミリ秒）。時針・分針と日の裏が使う。合わせる動きの途中では、状態の hands へ近づくところ */
  readonly handsShown: number;
  /** 合わせる動きの速さ（見せている 1 秒で、handsShown が進むミリ秒）。前の描画からの平均で、動きの終わった次の描画で 0 になる */
  readonly settingSpeed: number;
  /** 針を合わせる動きを見せているところか */
  readonly setting: boolean;
  /** まとめて進めた直後なら、進める前の状態と、途中で通った操作の記録（過去から進めたときに、残っているもの）の後の状態 */
  readonly skippedThrough: readonly State[] | null;
  /** まとめて進めている割合（0〜1）。進めていなければ null */
  readonly progress: number | null;
  /** 巻けなかった直後か。満巻きか、コハゼが無い */
  readonly windRefused: boolean;
  /** 計算できないので、設定を変えなかったか、そこで止めたわけ。次の操作をするまで出す（5.22）。無ければ null */
  readonly refused: UncomputableReason | null;
  /** 見せている 1 秒で、ビートの中を何秒進めているか。動いていなければ 0。まとめて進めている間も、途中の姿は見せないので 0 */
  readonly tempo: number;
  /** コハゼを外したので、角穴車がほどける向きに回っているところか */
  readonly unwinding: boolean;
  /** いま続いている故障が入る直前の時計。故障が無いか、開いた URL に書かれていなければ null */
  readonly healthy: Before | null;
  /** ストップウォッチのボタンを、次に押したときの動き。時計なら null */
  readonly action: ButtonAction | null;
  /** 追い付いてから止めるところか。「ストップ」を、追い付いている間に押した（5.16） */
  readonly stopping: boolean;
  /** 計った時間（SWT-04）。時計なら null */
  readonly measured: Measured | null;
  /** 「スタート」を押してから、止まるか、次に操作するまでの、スタートの記録。解説に出しておく */
  readonly started: HistoryRecord | null;
  /** 動いている時計の故障を変えてから、止まるか、次に操作するまでの、その変更。解説に出しておく（LAB-11） */
  readonly meddled: Meddled | null;
  /** 解説で比べる、故障の入る直前の時計。healthy と違い、故障をすべて 0 に戻した記録でも求める。分からなければ null */
  readonly reference: Before | null;
  /** 止まっていて、次の記録が「前の時計に戻した」ことか。過去の位置から動かすと、その手前で止まる（5.19） */
  readonly takesBack: boolean;
  /** 1 回の描画で、画面の時間が何秒進んでいるか。描画が遅れたら長くなる。速く回る歯車を描けるかを決める（5.17） */
  readonly interval: number;
  /** ボタンを押したときの、図の動きの進み具合（0〜1）。動いていなければ 1 */
  readonly pressShown: number;
  /** 速さが 1 のとき、外の時計の差で進めるか（「眺める」。5.16） */
  readonly timed: boolean;

  run(): void;
  /** 動いているものを、いまのところで止める */
  pause(): void;
  step(): void;
  stepBack(): void;
  reset(): void;
  /** 記録へ移る。残っていない位置なら、いちばん近い記録へ移る */
  seek(position: number): void;
  /** ビートの中の位置（引き伸ばした 0〜1）へ移る */
  moveTo(share: number): void;
  goToStage(stage: number): void;
  nextStage(): void;
  previousStage(): void;
  setSpeed(speed: Speed): void;
  /** Step と Step Back の動きを見せるか。見せないなら、すぐ結果を出す */
  setAnimated(on: boolean): void;
  /** 角穴車を 1 回転ぶん巻く */
  wind(): void;
  /** 故障を変える（LAB-02・03）。同じつまみを、時計を動かさずに続けて動かしたら、履歴の 1 件にまとめる（LAB-09） */
  setFault(change: FaultChange): void;
  /** クオーツの実験の設定を変える（QTZ-11）。始まっているパルスには効かない（AD-44）。同じつまみを、時計を動かさずに続けて動かしたら、履歴の 1 件にまとめる（QTZ-15） */
  setTrial(change: TrialChange): void;
  /** 外した部品か、欠けた歯を、外す前の時計に戻す。all は「故障の前へ戻る」（AD-34）。戻る先が分からなければ、何もしない */
  restore(what: Restored): void;
  /** いまの位置までの、seconds 秒ぶんの記録。古い順で、最後がいまの記録。位置は動かない */
  recent(seconds: number): readonly HistoryRecord[];
  /** 同じく、beats ビートぶんの記録。操作だけの記録は、いくつあっても、ビートに数えない */
  recentBeats(beats: number): readonly HistoryRecord[];
  /** 針をいまの時刻に合わせ、実時間で動かす。now は、現地の 0 時からのミリ秒（UI-10）。shown が偽なら、合わせる動きを見せない */
  sync(now: number, shown?: boolean): void;
  /** 時計の中の時間で seconds 秒ぶん、まとめて進める */
  skip(seconds: number): void;
  /**
   * ストップウォッチのボタンを押す（SWT-01）。expected は、押した人に見えていた動き。
   * その間に記録の「ストップ」まで進むなどして、いまの動きと違っていれば、何もしない
   */
  press(expected: ButtonAction): void;
  /** 「眺める」か。ストップウォッチは、速さを 1 にし、動いていれば、外の時計の差で計る動きに替える（SWT-06） */
  setTimed(on: boolean): void;
  /** いまの位置から先に続くビートを、記録にあるものから順に返す。「ストップ」の記録か、時計を戻した記録か、止まるところで終わる。音の予約に使う */
  coming(): Iterable<Stretch>;
  /** 前の呼び出しから seconds 秒たった。まとめて進めるときと追い付くときは、keepGoing が false を返すまで計算する */
  advance(seconds: number, keepGoing: () => boolean): void;
}

export function createPlayer(movement: MechanicalMovement, options?: PlayerOptions): MechanicalPlayer;
export function createPlayer(movement: QuartzMovement, options?: PlayerOptions): QuartzPlayer;
export function createPlayer(movement: Movement, options?: PlayerOptions): Player;
export function createPlayer(movement: Movement, { limit, opening }: PlayerOptions = {}): Player {
  const session = createSession(movement, { limit, start: opening?.state, clean: opening?.clean });
  const control = movement.kind === 'quartz' ? null : controlShape(movement);
  let beat: Beat | null = null;
  let stopped: StopReason | null = null;
  let seconds = 0;
  /** いまのビートを再生できる終わり（秒）。このビートを「ストップ」で終えた記録があれば、止めた位置 */
  let until = 0;
  let speed: Speed = movement.kind === 'quartz' ? 'stretch' : 0.1;
  let motion: Motion = IDLE;
  /** Pause で止めたままか。次の操作をするまで */
  let paused = false;
  let windRefused = false;
  let refused: UncomputableReason | null = null;
  let animated = true;
  /** 渡されたが、まだ進めていない時間（秒）。1 回で計算しきれなければ、次に回す */
  let pending = 0;
  /** 実時間に合わせたときの、時計の動いた時間（runNow）と、それから進めた時間（秒）。この 2 つから、時計の進みを求める（5.4） */
  let synced = { run: 0, given: 0, at: 0 };
  /** 巻く動きと、コハゼを外してほどける動き。from と to は巻いた歯の数、share は動きの進み具合（0〜1） */
  let turning: { readonly from: number; readonly to: number; readonly share: number } | null = null;
  /** 針を合わせる動き。from と to は、針だけを進めた時間（ミリ秒）で、to はいまの状態の hands と同じか、12 時間の倍数だけ違う */
  let setting: { readonly from: number; readonly to: number; readonly seconds: number; readonly share: number } | null = null;
  /** 前の描画から、図の針を進めた速さ（ミリ秒/秒）。緩急があるので、いまの速さに描画の間隔を掛けると、減速しているときに足りない */
  let settingSpeed = 0;
  /** 時計を進めずに続けて行った操作の、行う前の位置（秒）。Step Back で、ここへ戻す（5.3） */
  let places: number[] = [];
  let skippedThrough: State[] | null = null;
  let timed = false;
  let stopping = false;
  let started: HistoryRecord | null = null;
  let meddled: Meddled | null = null;
  /** この描画の間隔と、次の描画に残す間隔（秒） */
  let interval = SHORTEST_DRAW;
  let held = SHORTEST_DRAW;
  /** ボタンを押したときの、図の動き。touches は、0 に戻すときに、ハンマーがハートに触れるところ */
  let pressing: { readonly share: number; readonly touches: readonly Touch[] | null } | null = null;

  /** 記録 position のできたわけ。まだ無い記録なら null */
  const causeAt = (position: number): Cause | null => (position <= session.latest ? session.record(position).cause : null);
  /** 次の記録のできたわけ。最新なら null */
  const nextCause = (): Cause | null => causeAt(session.current.position + 1);
  /** 時間を進めない操作を飛ばした先の、時間を進める記録のできたわけ。いまのビートが、どう終わるか */
  const endCause = (): Cause | null => {
    for (let at = session.current.position + 1; ; at += 1) {
      const cause = causeAt(at);
      if (cause === null || !isOperation(cause)) return cause;
    }
  };
  /** 「どこまで再生できるか」（5.16）。cause は、ビートの終わりの記録のできたわけ。間で巻いて段階の長さが変わっていても、同じ場面で終える */
  const endOf = (played: Beat, cause: Cause | null): number => (cause?.type === 'stop' ? secondsOf(played, cause.place) : played.seconds);
  /** 記録を移った後に、そこから始まるビートを求める。ビートの中の位置は at にする。 */
  const load = (at: number): void => {
    const found = beatFrom(movement, session.current.state);
    [beat, stopped] = typeof found === 'string' ? [null, found] : [found, null];
    until = beat === null ? 0 : endOf(beat, endCause());
    seconds = Math.min(at, until);
  };
  const open = (): void => {
    load(0);
    if (beat !== null && opening !== undefined) seconds = secondsOf(beat, opening.place);
  };
  open();

  /** 動いているものを、いまのところで止める。まだ進めていない時間は捨てる。 */
  const halt = (): void => {
    if (motion.kind !== 'skip') skippedThrough = null;
    motion = IDLE;
    paused = false;
    pending = 0;
    windRefused = false;
    refused = null;
    stopping = false;
    started = null;
    meddled = null;
  };
  /** 針を合わせる動きをやめ、合わせた先の姿にする。 */
  const settle = (): void => {
    setting = null;
    settingSpeed = 0;
  };
  /** 再生を始める。針を合わせる動きは、合わせた先が変わらないので続ける（5.20）。操作を取り消すための位置は、もう使えない。 */
  const resume = (): void => {
    halt();
    skippedThrough = null;
    turning = null;
    pressing = null;
    places = [];
  };
  /** 位置を変える操作を始める。 */
  const begin = (): void => {
    resume();
    settle();
  };
  /** 移った記録のビートで、前のビート before の at 秒と同じ場面に合わせる。 */
  const carry = (before: Beat | null, at: number): void => {
    load(0);
    if (beat === null || before === null) return;
    const { cause } = session.current;
    if (cause.type === 'hands' && cause.place !== undefined) return; // 回路が数え直すので、数え始めたところから
    seconds = Math.min(secondsOf(beat, carryPlace(before, placeOf(before, at), beat)), until);
  };
  /** 操作の記録へ移る。ビートの中の位置は保つ。 */
  const keepingPlace = (move: () => void): void => {
    const [before, at] = [beat, seconds];
    move();
    carry(before, at);
  };
  const operationAhead = (): boolean => {
    const cause = nextCause();
    return cause !== null && isOperation(cause);
  };
  const stopAhead = (): boolean => nextCause()?.type === 'stop';
  const restoreAhead = (): boolean => nextCause()?.type === 'restore';
  /** 前の時計に戻した記録に移ったら、戻った先の、ビートの中の位置に合わせる。 */
  const land = (): void => {
    const { cause } = session.current;
    if (cause.type !== 'restore') return;
    load(0);
    if (beat !== null) seconds = Math.min(secondsOf(beat, cause.place), until);
  };
  /** 操作の記録へ、1 つ移る。 */
  const passOne = (): void => {
    keepingPlace(() => session.step());
    land();
  };
  /** 時間を進めない操作の記録を、通り過ぎる。時計の時間が戻る記録は、越えずに、その手前で止まる（5.19） */
  const passUntilRestore = (): void => {
    if (operationAhead() && !restoreAhead()) keepingPlace(() => { while (operationAhead() && !restoreAhead()) session.step(); });
  };
  /**
   * 動かし始めるときに、時間を進めない操作の記録を通り過ぎる。時計の時間が戻る記録は、押したときに次にあれば（わけが出ていれば）越える。
   * その先にまたあれば、わけを出せるように、手前で止まる。動かし始めてよければ true
   */
  const passOperations = (): boolean => {
    if (restoreAhead()) passOne();
    passUntilRestore();
    return !restoreAhead();
  };
  const stageAt = (at: number): number => (beat === null ? 0 : placeOf(beat, at).stage);
  const startOf = (stage: number): number => beat?.segments[stage]?.from ?? 0;
  const reachable = (): readonly boolean[] => beat?.segments.map(({ from, seconds: long }) => long > 0 && from <= until) ?? [];
  /** いまの記録より前に、時間を進めた記録が残っているか */
  const beatBehind = (): boolean => {
    for (let at = session.current.position; at > session.oldest; at -= 1) if (advances(session.record(at).cause)) return true;
    return false;
  };
  /** 止まっているとき、記録にある「ストップ」の先へは移れる */
  const crossStop = (): void => {
    if (stopAhead()) finishBeat();
  };

  /** いまのビートを、再生できる終わりまで終え、次の記録へ移る。 */
  const finishBeat = (): void => {
    session.step();
    load(0);
  };
  /** まだ進めていない時間のぶん、進める。keepGoing が false を返したら、残りは次に回す。止まったら捨てる。 */
  const consume = (keepGoing: () => boolean): void => {
    passUntilRestore();
    for (let count = 1; ; count += 1) {
      if (beat === null) {
        crossStop();
        halt();
        return;
      }
      if (pending === 0) return; // 時間がたたなければ、ビートの終わりにいても、次へ移らない
      // 引き伸ばしていれば、画面の秒で数える
      const width = speed === 'stretch' ? total(widthsOf(beat, until)) : 0;
      const shown = width === 0 ? 0 : shareAt(beat, seconds, until);
      const second = secondOf(beat);
      const left = width === 0 ? Math.max(0, until - seconds) * second : (1 - shown) * width;
      const used = Math.min(pending, left);
      synced.given += used;
      pending -= used;
      if (used < left) {
        seconds = width === 0 ? Math.min(seconds + used / second, until) : secondsAt(beat, shown + used / width, until);
        return;
      }
      const cut = stopAhead();
      finishBeat();
      if (!cut) passUntilRestore();
      if (cut || restoreAhead()) {
        // 計ったときも、「ストップ」で画面の時間が止まっていた。前の時計に戻した記録は、動いている間に時計の時間が戻らないように、越えない
        halt();
        return;
      }
      if (beat !== null && count % CHUNK === 0 && !keepGoing()) return;
    }
  };

  const isBehind = (): boolean => motion.kind === 'live' && pending > 0;
  /** 計算できないビートに当たったら、最後の記録で止めて、わけを残す。設定を変える前に調べているので、起きないはず（5.22） */
  const safely = (work: () => void): void => {
    try {
      work();
    } catch (error) {
      if (!(error instanceof Uncomputable)) throw error;
      halt();
      load(0);
      refused = error.why;
    }
  };
  /** 故障か設定を変える。変えた後を計算できなければ、何も変えずに、わけを残す */
  const attempt = (change: () => FaultResult): FaultResult => {
    try {
      const result = change();
      refused = null;
      return result;
    } catch (error) {
      if (!(error instanceof Uncomputable)) throw error;
      refused = error.why;
      return 'unchanged';
    }
  };
  /** 追い付いている途中では、何もしない操作にする（5.4） */
  const guarded =
    <Args extends unknown[]>(operate: (...args: Args) => void) =>
    (...args: Args): void => {
      if (!isBehind()) safely(() => operate(...args));
    };
  /** 動かし始める。「眺める」のストップウォッチは、実際の速さなら、外の時計の差で進める（SWT-06） */
  const play = (): void => {
    motion = { kind: timed && control !== null && speed === 1 ? 'live' : 'run' };
  };
  const actionOf = ({ stopwatch }: State): ButtonAction | null => (stopwatch === undefined ? null : nextAction(stopwatch));
  /** ボタンを、いまの位置で押す。 */
  const push = (action: ButtonAction): void => {
    const at = seconds;
    const { bodies } = player.pose;
    halt();
    skippedThrough = null;
    session.press(at);
    load(0);
    places.push(at);
    pressing = animated ? { share: 0, touches: action === 'zero' && control !== null ? touchesOf(control, bodies) : null } : null;
    if (action !== 'start' || beat === null) return;
    if (timed) speed = 1;
    play();
    started = session.current;
  };
  /** いまのビートの、過ぎた時間の割合（0〜1） */
  const passed = (): number => (beat === null ? 0 : seconds / beat.seconds);
  const poseNow = (): Pose => (beat === null ? restingPose(movement, session.current.state) : poseAt(movement, beat, seconds));
  /** 動き始めてから、時計の動いた時間（秒）。歯の飛んだぶんも入れる（5.17）。時計の時刻は、この pace 倍だけ進む（5.22） */
  const runNow = (): number => (movement.kind === 'quartz' ? quartzRun(movement, session.current.state, seconds) : clockRun(movement, session.current.state, passed(), poseNow().turned));
  /** Step と Step Back で、見せる位置（0〜1）の 1 秒に進む量。途中から始まるビートと、途中で止まるビートは、見せる幅のぶんだけ短い */
  const stride = (long: Readonly<Record<Movement['kind'], number>>): number => 1 / (long[movement.kind] * (beat === null ? 1 : Math.max(total(widthsOf(beat, until)), 0.01)));
  /** 見せている 1 秒で、ビートの中を進む秒数。クオーツでは、段階ごとに違う */
  const tempoOf = (long: Readonly<Record<Movement['kind'], number>>): number => (beat?.kind === 'quartz' ? 1 / (long.quartz * stretchOf(beat, stageAt(seconds))) : until * stride(long));

  // 機構の種類とビートと姿の組み合わせは、エンジンが決める。中では、どちらでもよい形で扱う
  const player: CommonPlayer & { readonly kind: Movement['kind']; readonly movement: Movement; readonly beat: Beat | null; readonly pose: Pose } = {
    kind: movement.kind,
    movement,
    opened: opening !== undefined,
    get record() {
      return session.current;
    },
    get previous() {
      const { position } = session.current;
      return position > session.oldest ? session.record(position - 1) : null;
    },
    get oldest() {
      return session.oldest;
    },
    get latest() {
      return session.latest;
    },
    get beat() {
      return beat;
    },
    get stopped() {
      return stopped;
    },
    get seconds() {
      return seconds;
    },
    get until() {
      return until;
    },
    get share() {
      return beat === null ? 0 : shareAt(beat, seconds, until);
    },
    get stage() {
      return stageAt(seconds);
    },
    get reachable() {
      return reachable();
    },
    get canGoBack() {
      return seconds > 0 || beatBehind();
    },
    get pose() {
      const pose = poseNow();
      if (control === null || pose.kind === 'quartz' || !pressing?.touches) return pose;
      const turned = zeroing(control, pressing.touches, pressing.share);
      return { ...pose, bodies: pose.bodies.map((angle, index) => turned.get(index) ?? angle) };
    },
    get place() {
      return beat === null ? { stage: 0, part: 0 } : placeOf(beat, seconds);
    },
    get clock() {
      const { state } = session.current;
      return movement.kind === 'quartz' ? quartzClock(movement, state, seconds) : clockTime(movement, state, passed(), poseNow().turned);
    },
    get speed() {
      return speed;
    },
    get motion() {
      return motion.kind;
    },
    get paused() {
      return player.action === 'stop' && motion === IDLE && beat !== null && (paused || session.current.position === session.latest);
    },
    get moving() {
      // 針を合わせる動きが終わっても、もう 1 回描いて、輪にした歯を元に戻す
      return motion !== IDLE || turning !== null || setting !== null || settingSpeed !== 0 || pressing !== null;
    },
    get behind() {
      return isBehind();
    },
    get syncedAt() {
      return motion.kind === 'live' && control === null ? synced.at : null;
    },
    get ahead() {
      if (motion.kind !== 'live' || control !== null) return null;
      return clockGained(movement, runNow() - synced.run) - synced.given;
    },
    get progress() {
      return motion.kind === 'skip' ? 1 - motion.left / motion.total : null;
    },
    get windRefused() {
      return windRefused;
    },
    get refused() {
      return refused;
    },
    get tempo() {
      if (motion.kind === 'run' || motion.kind === 'live') return speed === 'stretch' ? tempoOf({ mechanical: 1, quartz: 1 }) : speed;
      return motion.kind === 'step' || motion.kind === 'back' ? tempoOf(motion.kind === 'step' ? STEP_SECONDS : BACK_SECONDS) : 0;
    },
    get unwinding() {
      return turning !== null && turning.to < turning.from;
    },
    get healthy() {
      return session.current.clean;
    },
    get action() {
      return actionOf(session.current.state);
    },
    get stopping() {
      return stopping;
    },
    get measured() {
      return control === null || movement.kind === 'quartz' || beat?.kind === 'quartz' ? null : measure(movement, session.current.state, beat, seconds);
    },
    get started() {
      return started;
    },
    get meddled() {
      return meddled;
    },
    get reference() {
      const { clean, state, cause } = session.current;
      // 故障をすべて 0 に戻した記録は、それ自身が故障の無い記録なので、1 つ前の記録から求める
      return state.faults === undefined && cause.type === 'fault' ? (player.previous?.clean ?? null) : clean;
    },
    get takesBack() {
      return motion === IDLE && restoreAhead();
    },
    get interval() {
      return interval;
    },
    get pressShown() {
      return pressing?.share ?? 1;
    },
    get timed() {
      return timed;
    },
    get woundShown() {
      if (movement.kind === 'quartz') return 0;
      if (turning === null) return ratchetTeeth(movement, session.current.state);
      const { from, to, share } = turning;
      return from + (to - from) * eased(share);
    },
    get handsShown() {
      return setting === null ? session.current.state.hands : setting.from + (setting.to - setting.from) * eased(setting.share);
    },
    get settingSpeed() {
      return settingSpeed;
    },
    get setting() {
      return setting !== null;
    },
    get skippedThrough() {
      // 1 ビートも進まないうちにやめたときは、出すものが無い
      return motion.kind === 'idle' && skippedThrough?.[0]?.beat !== session.current.state.beat ? skippedThrough : null;
    },

    run: guarded(() => {
      resume();
      // 時間を進めない記録は、ここで通り過ぎる。初めの描画まで待つと、そのすぐ後の音の予約が間に合わず、ボタンの名前も古いままになる
      if (passOperations() && (stopped === null || nextCause() !== null)) play();
    }),
    pause() {
      const running = motion.kind === 'run' || motion.kind === 'live' || motion.kind === 'skip';
      halt();
      paused = running;
    },
    step: guarded(() => {
      if (motion.kind === 'step') {
        begin();
        finishBeat(); // もう一度押したら、すぐ終わりまで
        return;
      }
      if (operationAhead()) {
        halt();
        places.push(seconds);
        passOne();
        return;
      }
      begin();
      if (beat === null) crossStop();
      else if (animated) motion = { kind: 'step', share: shareAt(beat, seconds, until) };
      else finishBeat();
    }),
    stepBack: guarded(() => {
      if (motion.kind === 'back') {
        begin();
        seconds = 0;
        return;
      }
      const before = places.at(-1);
      if (before !== undefined) {
        // 操作の後、時計を進めていない。操作を取り消し、操作の前の位置へ戻す（STP-02）
        const rest = places.slice(0, -1);
        begin();
        places = rest;
        if (!session.stepBack()) return;
        load(0);
        seconds = Math.min(before, beat?.seconds ?? 0);
        return;
      }
      begin();
      if (seconds === 0) {
        const { cause } = session.current;
        if (!session.stepBack()) return;
        load(isOperation(cause) ? 0 : Infinity);
        if (isOperation(cause)) return;
      }
      if (animated && beat !== null) motion = { kind: 'back', share: shareAt(beat, seconds, until) };
      else seconds = 0;
    }),
    reset: guarded(() => {
      begin();
      session.reset();
      open();
    }),
    seek: guarded((at) => {
      begin();
      // まとめて進めている間は、画面の表示より先に、古い記録が消えていることがある
      session.seek(Math.min(Math.max(at, session.oldest), session.latest));
      load(0);
    }),
    moveTo: guarded((share) => {
      begin();
      if (beat !== null) seconds = secondsAt(beat, share, until);
    }),
    goToStage: guarded((stage) => {
      begin();
      if (reachable()[stage]) seconds = startOf(stage);
    }),
    nextStage: guarded(() => {
      begin();
      if (!passOperations()) return;
      if (beat === null) {
        crossStop();
        return;
      }
      const stage = stageAt(seconds);
      const next = reachable().findIndex((can, index) => can && index > stage);
      if (next < 0) finishBeat();
      else seconds = startOf(next);
    }),
    previousStage: guarded(() => {
      begin();
      const stage = stageAt(seconds);
      const start = startOf(stage);
      if (seconds > start) seconds = start;
      else if (seconds > 0) seconds = startOf(reachable().lastIndexOf(true, stage - 1));
      else if (beatBehind()) {
        // 時間を進めていない操作の記録を飛ばして、その前のビートまで戻る。ビートが無ければ、動かさない
        while (!advances(session.current.cause)) session.stepBack();
        const { cause } = session.current;
        session.stepBack();
        load(0);
        // 数え直しは、ビートの途中で起きた。そのときにいた段階へ戻る
        seconds = startOf(cause.type === 'hands' ? (cause.place?.stage ?? 0) : reachable().lastIndexOf(true));
      }
    }),
    setSpeed: guarded((next) => {
      if (!speedsOf(movement).includes(next)) return;
      speed = next;
      if (motion.kind === 'run' && control !== null) play();
      if (motion.kind === 'live' && speed !== 1) motion = { kind: 'run' }; // 実時間から離れる
    }),
    setAnimated(on) {
      animated = on;
      if (on) return;
      // 途中の動きは、すぐに終わりの姿にする。時計の動く Run と実時間は、続ける
      if (motion.kind === 'step') player.step();
      else if (motion.kind === 'back') player.stepBack();
      settle();
      turning = null;
      pressing = null;
    },
    wind: guarded(() => {
      if (movement.kind === 'quartz') return; // ゼンマイが無い
      const { kind } = motion;
      // 動いている時計は、巻いても動き続ける
      if (kind !== 'run' && kind !== 'live') halt();
      skippedThrough = null;
      started = null;
      meddled = null;
      const dead = stopped === 'mainspring-empty';
      const at = seconds;
      const from = player.woundShown; // 巻く動きの途中で、また巻いたら、いまの姿から続ける
      let teeth = 0;
      keepingPlace(() => {
        teeth = session.wind(movement.winding.ratchet.teeth);
      });
      windRefused = teeth === 0;
      if (teeth === 0) return;
      places.push(at);
      turning = animated ? { from, to: session.current.state.wound, share: 0 } : null;
      if (timed && control !== null && dead && beat !== null) {
        // 「眺める」で切れたら、巻いたときから、また実際の速さで計る
        speed = 1;
        play();
      }
    }),
    setFault: guarded((change) => {
      if (movement.kind === 'quartz') return; // 機械式の故障は、クオーツには無い
      const at = seconds;
      const before = beat;
      const from = player.woundShown;
      // places があるのは、前の操作の後で、時計を（ビートの中でも）動かしていないとき
      const result = attempt(() => session.setFault(change, places.length > 0, player.place));
      if (result === 'unchanged') return;
      const { kind } = motion;
      if (kind !== 'run' && kind !== 'live') halt(); // 動いている時計は、故障が入っても動き続ける
      skippedThrough = null;
      windRefused = false;
      const original = places.at(-1) ?? 0;
      if (result === 'added') {
        places.push(at);
        carry(before, at);
      } else if (result === 'replaced') {
        // 続けて動かしている間は、初めに動かす前の位置から求め直す。途中の目盛りで止まっても、位置を失わない
        const first = beatFrom(movement, session.record(session.current.position - 1).state);
        carry(typeof first === 'string' ? null : first, original);
      } else {
        places.pop();
        load(original);
      }
      // 動いている間も、何を変えたかを読めるようにする。止まっていれば、いまの記録から分かる
      // 元の値に戻って記録が無くなったら、書くことも無い
      meddled = result !== 'removed' && (motion.kind === 'run' || motion.kind === 'live') ? { record: session.current, previous: player.previous, healthy: player.reference } : null;
      if (change.type === 'remove' && change.part === 'click') turning = animated ? { from, to: ratchetTeeth(movement, session.current.state), share: 0 } : null;
    }),
    setTrial: guarded((change) => {
      if (movement.kind !== 'quartz') return;
      const at = seconds;
      const result = attempt(() => session.setTrial(change, places.length > 0, at));
      if (result === 'unchanged') return;
      const going = motion.kind === 'run' || motion.kind === 'live';
      if (!going) halt(); // 動いている時計は、設定を変えても動き続ける
      skippedThrough = null;
      // 始まっているパルスには効かないので、ビートの中の位置と、いまの姿は変わらない（AD-44）
      load(at);
      if (result === 'added') places.push(at);
      else if (result === 'removed') places.pop();
      meddled = result !== 'removed' && going ? { record: session.current, previous: player.previous, healthy: null } : null;
    }),
    restore: guarded((what) => {
      const at = seconds;
      if (!session.restore(what)) return;
      const going = motion.kind === 'run' || motion.kind === 'live';
      halt();
      skippedThrough = null;
      turning = null;
      settle();
      places.push(at);
      land();
      if (!going || beat === null) return;
      // 動いている時計は、戻しても動き続ける。時計が前の時刻に戻るので、実時間からは離れる
      motion = { kind: 'run' };
      meddled = { record: session.current, previous: player.previous, healthy: player.reference };
    }),
    recent(span) {
      const { position, state } = session.current;
      const since = state.elapsed + seconds - span;
      let at = position;
      for (;;) {
        const { cause, state: then } = session.record(at);
        // 前の時計に戻した記録より前は、時刻が前後するので、さかのぼらない
        if (at === session.oldest || then.elapsed <= since || cause.type === 'restore') break;
        at -= 1;
      }
      return Array.from({ length: position - at + 1 }, (_, i) => session.record(at + i));
    },
    recentBeats(beats) {
      const { position, state } = session.current;
      const since = state.beat - beats;
      let at = position;
      while (at > session.oldest && session.record(at).state.beat > since) at -= 1;
      return Array.from({ length: position - at + 1 }, (_, i) => session.record(at + i));
    },
    sync: guarded((now, shown = true) => {
      if (control !== null) return; // 時刻が無い
      halt();
      skippedThrough = null;
      const { hands } = session.current.state;
      const from = player.handsShown; // 合わせる動きの途中で、また合わせたら、いまの姿から続ける
      const fast = Math.round(player.clock * 1000 - now);
      const at = seconds;
      if (movement.kind === 'quartz') {
        // 回路にも数え直させる。次のパルスは、いまの秒の変わり目に始まる（AD-43）
        session.restart(at, now);
        load(0);
      } else {
        session.setHands((((hands - fast) % DAY_MS) + DAY_MS) % DAY_MS, now / 1000);
        load(at); // 針だけを動かすので、ビートの中の時刻は変わらない
      }
      const to = session.current.state.hands;
      // 時針・分針も日の裏の歯車も、12 時間で元の姿に戻る（5.20 の条件）。近いほうへ、多くても分針 6 周だけ回す
      const way = ((((to - from) % HALF_DAY_MS) + HALF_DAY_MS * 1.5) % HALF_DAY_MS) - HALF_DAY_MS / 2;
      if (animated && shown && way !== 0) setting = { from: to - way, to, seconds: Math.max(SHORTEST_SET, (SET_SECONDS * Math.abs(way)) / 3_600_000), share: 0 };
      else settle();
      places.push(at);
      synced = { run: runNow(), given: 0, at: now / 1000 };
      speed = 1;
      if (beat !== null) motion = { kind: 'live' };
    }),
    skip: guarded((amount) => {
      begin();
      const beats = Math.round((amount * movement.beatsPerHour) / 3600);
      if (beats === 0) return;
      if (!passOperations()) return; // Run と同じ
      skippedThrough = [session.current.state];
      motion = { kind: 'skip', left: beats, total: beats };
    }),
    press(expected) {
      if (player.action !== expected) return;
      if (!isBehind()) push(expected);
      else if (expected === 'stop') stopping = true; // 押した時刻まで追い付いてから止める
    },
    setTimed(on) {
      timed = on;
      if (!on || (control === null && movement.kind !== 'quartz')) return;
      speed = 1;
      if (control === null) return;
      if (motion.kind === 'run') play();
    },
    *coming() {
      let at = session.current.position;
      let { state } = session.current;
      for (;;) {
        const cause = causeAt(at + 1);
        if (cause?.type === 'restore') return; // 再生も、その手前で止まる
        if (cause !== null && isOperation(cause)) {
          at += 1;
          state = session.record(at).state;
          continue;
        }
        const next = beatFrom(movement, state);
        if (typeof next === 'string') return;
        yield { beat: next, until: endOf(next, cause) };
        if (cause?.type === 'stop') return;
        at += 1;
        state = at <= session.latest ? session.record(at).state : next.next;
      }
    },
    advance(elapsed, keepGoing) {
      // 描画が遅れたら、すぐに合わせる。戻るときは、歯を描くか描かないかがちらつかないように、少しずつ戻す
      held = Math.min(Math.max(elapsed, SHORTEST_DRAW, held + (elapsed - held) * 0.1), LONGEST_DRAW);
      interval = Math.max(elapsed, held);
      if (turning !== null) {
        const share = turning.share + elapsed / (turning.to < turning.from ? UNWIND_SECONDS : WIND_SECONDS);
        turning = share < 1 ? { ...turning, share } : null;
      }
      if (elapsed > 0) {
        const before = player.handsShown;
        if (setting !== null) {
          const share = setting.share + elapsed / setting.seconds;
          setting = share < 1 - SHARE_ERROR ? { ...setting, share } : null;
        }
        settingSpeed = (player.handsShown - before) / elapsed;
      }
      if (pressing !== null) {
        const share = pressing.share + elapsed / PRESS_SECONDS;
        pressing = share < 1 ? { ...pressing, share } : null;
      }
      if (motion.kind === 'idle') return;
      if (elapsed > 0) places = []; // 時計を進めたら、操作だけを取り消すことはできない
      safely(() => {
        if (motion.kind === 'step' || motion.kind === 'back') {
          const share: number = motion.share + elapsed * (motion.kind === 'step' ? stride(STEP_SECONDS) : -stride(BACK_SECONDS));
          if (motion.kind === 'step' && share >= 1) {
            motion = IDLE;
            finishBeat();
          } else {
            motion = motion.kind === 'back' && share <= 0 ? IDLE : { kind: motion.kind, share };
            if (beat !== null) seconds = secondsAt(beat, share, until);
          }
        } else if (motion.kind === 'skip') {
          const { total: whole } = motion;
          let { left } = motion;
          motion = IDLE;
          try {
            do {
              for (let i = 0; i < CHUNK && left > 0; i += 1) {
                const { beat: before } = session.current.state;
                if (restoreAhead() || session.step() !== null) left = 0; // 時計を戻した記録の手前か、止まったところで終わる
                else {
                  const { cause, state } = session.current;
                  left -= state.beat - before;
                  if (cause.type !== 'beat') skippedThrough?.push(state);
                }
              }
            } while (left > 0 && keepGoing());
          } finally {
            load(0); // 計算できないビートに当たって例外になっても、着いた記録に合わせて止まる
          }
          if (left > 0) motion = { kind: 'skip', left, total: whole };
        } else {
          const queued = stopping;
          if (!queued) pending += speed === 'stretch' ? elapsed : elapsed * speed;
          const from = session.current.state.elapsed + seconds;
          consume(motion.kind === 'live' ? keepGoing : () => true);
          // 追い付いている間は、過ぎた時間より多く進む
          if (speed !== 'stretch') interval = Math.max(interval, (session.current.state.elapsed + seconds - from) / speed);
          // 追い付いた。途中でゼンマイが切れていれば、切れた折り返しで止める
          if (queued && pending === 0 && player.action === 'stop') push('stop');
        }
      });
    },
  };
  return player as Player;
}
