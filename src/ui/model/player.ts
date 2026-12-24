import {
  type Beat,
  beatFrom,
  createSession,
  type HistoryRecord,
  type Movement,
  type Phase,
  type Pose,
  poseAt,
  ratio,
  restingPose,
  type StopReason,
} from '../../engine';

// 再生の状態と、ビートの中の位置（docs/architecture.md 4.7）。経過した秒数を受け取って進める。DOM も時計も使わない。

/** 1 ビートを見せるときの、時間の割り当て。実際の長さのままでは速すぎて見えない段階を、引き伸ばす。 */
const SHARES: Readonly<Record<Phase, number>> = { rest: 0.2, unlock: 0.16, impulse: 0.3, drop: 0.12, hold: 0.22 };
/** Step と Step Back で、1 ビートを見せる秒数 */
const STEP_SECONDS = 2.4;
const BACK_SECONDS = 1.6;
/** まとめて進めるときに、続けてよいかを確かめる間隔（記録の数） */
const CHUNK = 64;

/** ビートの中の時刻（秒）を、引き伸ばした位置（0〜1）に直す。 */
export function shareAt(beat: Beat, seconds: number): number {
  if (seconds >= beat.seconds) return 1; // 段階ごとに足すと、丸めで 1 に届かないことがある
  let share = 0;
  for (const segment of beat.segments) {
    const inside = seconds - segment.from;
    if (inside < segment.seconds) return share + SHARES[segment.phase] * Math.max(0, inside / segment.seconds);
    share += SHARES[segment.phase];
  }
  return 1;
}

/** 引き伸ばした位置（0〜1）を、ビートの中の時刻（秒）に直す。 */
export function secondsAt(beat: Beat, share: number): number {
  if (share >= 1) return beat.seconds;
  let left = share;
  for (const segment of beat.segments) {
    const width = SHARES[segment.phase];
    if (left < width) return segment.from + segment.seconds * Math.max(0, left / width);
    left -= width;
  }
  return beat.seconds;
}

/** 速度の選択肢。1 が実際の速さ */
export const SPEEDS = [1, 0.1, 0.02] as const;
export type Speed = (typeof SPEEDS)[number];

type Motion =
  | { readonly kind: 'idle' | 'run' }
  | { readonly kind: 'step' | 'back'; readonly share: number }
  | { readonly kind: 'skip'; readonly left: number; readonly total: number };

const IDLE: Motion = { kind: 'idle' };

export interface Player {
  readonly movement: Movement;
  /** いまの位置の記録と、残っている範囲 */
  readonly record: HistoryRecord;
  readonly oldest: number;
  readonly latest: number;
  /** いまの記録から始まるビート。止まっていれば null */
  readonly beat: Beat | null;
  readonly stopped: StopReason | null;
  /** ビートの中の時刻（秒） */
  readonly seconds: number;
  /** ビートの中の位置（引き伸ばした 0〜1） */
  readonly share: number;
  /** いまの段階の番号（0〜4） */
  readonly stage: number;
  readonly pose: Pose;
  readonly speed: Speed;
  readonly motion: Motion['kind'];
  /** まとめて進めている割合（0〜1）。進めていなければ null */
  readonly progress: number | null;
  /** 満巻きで、巻けなかった直後か */
  readonly windRefused: boolean;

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
  /** 1 巻き巻く */
  wind(): void;
  /** 時計の中の時間で seconds 秒ぶん、まとめて進める */
  skip(seconds: number): void;
  /** 前の呼び出しから seconds 秒たった。まとめて進めるときは、keepGoing が false を返すまで計算する */
  advance(seconds: number, keepGoing: () => boolean): void;
}

export function createPlayer(movement: Movement, options: { readonly limit?: number } = {}): Player {
  const session = createSession(movement, options);
  let beat: Beat | null = null;
  let stopped: StopReason | null = null;
  let seconds = 0;
  let speed: Speed = 0.1;
  let motion: Motion = IDLE;
  let windRefused = false;
  let animated = true;

  /** 記録を移った後に、そこから始まるビートを求める。ビートの中の位置は at にする。 */
  const load = (at: number): void => {
    const found = beatFrom(movement, session.current.state);
    [beat, stopped] = typeof found === 'string' ? [null, found] : [found, null];
    seconds = Math.min(at, beat?.seconds ?? 0);
  };
  load(0);

  const halt = (): void => {
    motion = IDLE;
    windRefused = false;
  };
  /**
   * 操作の記録へ移る。ビートの中の位置は保つ。
   * 巻くとトルクが変わり、段階の長さも変わるので、時刻でなく「どの段階の、どこまで進んだか」を保つ。
   */
  const keepingPlace = (move: () => void): void => {
    const stage = stageAt(seconds);
    const { from = 0, seconds: length = 1 } = beat?.segments[stage] ?? {};
    const part = (seconds - from) / length;
    const ended = beat !== null && seconds >= beat.seconds;
    move();
    load(0);
    const segment = beat?.segments[stage];
    if (beat === null || segment === undefined) return;
    // 終わりにいたら、終わりのまま。丸めで、手前に戻ったり越えたりしない
    seconds = ended ? beat.seconds : Math.min(segment.from + segment.seconds * part, beat.seconds);
  };
  /** 次の記録が操作か。操作は時間を進めないので、動かしている間は続けて通り過ぎる */
  const operationAhead = (): boolean => {
    const { position } = session.current;
    return position < session.latest && session.record(position + 1).cause.type !== 'beat';
  };
  const passOperations = (): void => {
    if (operationAhead()) keepingPlace(() => { while (operationAhead()) session.step(); });
  };
  const stageAt = (at: number): number => Math.max(0, (beat?.segments.filter(({ from }) => from <= at).length ?? 0) - 1);
  const startOf = (stage: number): number => beat?.segments[stage]?.from ?? 0;

  /** いまのビートを終え、次の記録へ移る。 */
  const finishBeat = (): void => {
    session.step();
    load(0);
  };

  const player: Player = {
    movement,
    get record() {
      return session.current;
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
    get share() {
      return beat === null ? 0 : shareAt(beat, seconds);
    },
    get stage() {
      return stageAt(seconds);
    },
    get pose() {
      return beat === null ? restingPose(movement, session.current.state) : poseAt(movement, beat, seconds);
    },
    get speed() {
      return speed;
    },
    get motion() {
      return motion.kind;
    },
    get progress() {
      return motion.kind === 'skip' ? 1 - motion.left / motion.total : null;
    },
    get windRefused() {
      return windRefused;
    },

    run() {
      halt();
      if (stopped === null || operationAhead()) motion = { kind: 'run' };
    },
    pause: halt,
    step() {
      if (motion.kind === 'step') {
        motion = IDLE;
        finishBeat(); // もう一度押したら、すぐ終わりまで
        return;
      }
      halt();
      if (operationAhead()) {
        keepingPlace(() => session.step());
      } else if (beat !== null) {
        if (animated) motion = { kind: 'step', share: shareAt(beat, seconds) };
        else finishBeat();
      }
    },
    stepBack() {
      if (motion.kind === 'back') {
        motion = IDLE;
        seconds = 0;
        return;
      }
      halt();
      if (seconds === 0) {
        const { type } = session.current.cause;
        if (!session.stepBack()) return;
        load(type === 'beat' ? Infinity : 0);
        if (type !== 'beat') return;
      }
      if (animated && beat !== null) motion = { kind: 'back', share: shareAt(beat, seconds) };
      else seconds = 0;
    },
    reset() {
      halt();
      session.reset();
      load(0);
    },
    seek(at) {
      halt();
      // まとめて進めている間は、画面の表示より先に、古い記録が消えていることがある
      session.seek(Math.min(Math.max(at, session.oldest), session.latest));
      load(0);
    },
    moveTo(share) {
      halt();
      if (beat !== null) seconds = secondsAt(beat, share);
    },
    goToStage(stage) {
      halt();
      seconds = startOf(stage);
    },
    nextStage() {
      halt();
      passOperations();
      const stage = stageAt(seconds);
      if (beat === null) return;
      if (stage < beat.segments.length - 1) seconds = startOf(stage + 1);
      else finishBeat();
    },
    previousStage() {
      halt();
      const from = session.current.position;
      const start = startOf(stageAt(seconds));
      if (seconds > start) seconds = start;
      else if (seconds > 0) seconds = startOf(stageAt(seconds) - 1);
      else {
        // 操作の記録は時間を進めていないので、その前のビートまで戻る。ビートが無ければ、動かさない
        let crossed = false;
        while (!crossed) {
          const { type } = session.current.cause;
          if (!session.stepBack()) break;
          crossed = type === 'beat';
        }
        if (!crossed) {
          session.seek(from);
          return;
        }
        load(0);
        seconds = startOf((beat?.segments.length ?? 1) - 1);
      }
    },
    setSpeed(next) {
      speed = next;
    },
    setAnimated(on) {
      animated = on;
    },
    wind() {
      const running = motion.kind === 'run';
      halt();
      keepingPlace(() => {
        windRefused = session.wind(ratio(1)).num === 0n;
      });
      if (running) motion = { kind: 'run' };
    },
    skip(amount) {
      halt();
      const total = Math.round((amount * movement.beatsPerHour) / 3600);
      if (total > 0) motion = { kind: 'skip', left: total, total };
    },
    advance(elapsed, keepGoing) {
      if (motion.kind === 'step' || motion.kind === 'back') {
        const share: number = motion.share + (motion.kind === 'step' ? elapsed / STEP_SECONDS : -elapsed / BACK_SECONDS);
        if (motion.kind === 'step' && share >= 1) {
          motion = IDLE;
          finishBeat();
        } else {
          motion = motion.kind === 'back' && share <= 0 ? IDLE : { kind: motion.kind, share };
          if (beat !== null) seconds = secondsAt(beat, share);
        }
      } else if (motion.kind === 'run') {
        passOperations();
        seconds += elapsed * speed;
        for (;;) {
          if (beat === null) {
            seconds = 0;
            break;
          }
          if (seconds < beat.seconds) return;
          const rest = seconds - beat.seconds;
          finishBeat();
          passOperations();
          seconds = rest;
        }
        motion = IDLE;
      } else if (motion.kind === 'skip') {
        const { total } = motion;
        let { left } = motion;
        do {
          for (let i = 0; i < CHUNK && left > 0; i += 1) {
            if (!operationAhead()) left -= 1;
            if (session.step() !== null) left = 0; // 止まった
          }
        } while (left > 0 && keepGoing());
        load(0);
        motion = left > 0 ? { kind: 'skip', left, total } : IDLE;
      }
    },
  };
  return player;
}
