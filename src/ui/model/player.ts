import {
  type Beat,
  beatFrom,
  clockTime,
  createSession,
  DAY,
  type HistoryRecord,
  type Movement,
  type Phase,
  type Place,
  placeOf,
  type Pose,
  poseAt,
  restingPose,
  secondsOf,
  type State,
  type StopReason,
} from '../../engine';

// 再生の状態と、ビートの中の位置（docs/architecture.md 4.7・5.3〜5.5）。経過した秒数を受け取って進める。DOM も時計も使わない。

/** 1 ビートを見せるときの、時間の割り当て。実際の長さのままでは速すぎて見えない段階を、引き伸ばす。 */
const SHARES: Readonly<Record<Phase, number>> = { rest: 0.2, unlock: 0.16, impulse: 0.3, drop: 0.12, hold: 0.22 };
/** Step と Step Back で、1 ビートを見せる秒数 */
const STEP_SECONDS = 2.4;
const BACK_SECONDS = 1.6;
/** 角穴車を 1 巻き回して見せる秒数 */
const WIND_SECONDS = 0.8;
/** まとめて進めるときと追い付くときに、続けてよいかを確かめる間隔（記録の数） */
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
  | { readonly kind: 'idle' | 'run' | 'live' }
  | { readonly kind: 'step' | 'back'; readonly share: number }
  | { readonly kind: 'skip'; readonly left: number; readonly total: number };

const IDLE: Motion = { kind: 'idle' };
const DAY_MS = DAY * 1000;

/** 始まりの状態と位置。共有 URL で開いたときに渡す（先に検査したもの） */
export interface Opening {
  readonly state: State;
  readonly place: Place;
}

export interface PlayerOptions {
  /** 残す記録の数 */
  readonly limit?: number | undefined;
  readonly opening?: Opening | undefined;
}

export interface Player {
  readonly movement: Movement;
  /** 渡された状態（共有 URL）から始めたか */
  readonly opened: boolean;
  /** いまの位置の記録と、残っている範囲 */
  readonly record: HistoryRecord;
  /** 1 つ前の記録。残っていなければ null */
  readonly previous: HistoryRecord | null;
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
  /** ビートの中の位置（段階と、その中の割合）。止まっていれば、初めの位置 */
  readonly place: Place;
  /** 時計の時刻（0 時からの秒数）。いまのビートの中で過ぎたぶんも入れる（5.3） */
  readonly clock: number;
  readonly speed: Speed;
  /** live は、実時間に合わせて動いている（5.4） */
  readonly motion: Motion['kind'];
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
  /** まとめて進めた直後なら、進める前の状態 */
  readonly skippedFrom: State | null;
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
  /** 角穴車を 1 回転ぶん巻く */
  wind(): void;
  /** 針をいまの時刻に合わせ、実時間で動かす。now は、現地の 0 時からのミリ秒（UI-10） */
  sync(now: number): void;
  /** 時計の中の時間で seconds 秒ぶん、まとめて進める */
  skip(seconds: number): void;
  /** 前の呼び出しから seconds 秒たった。まとめて進めるときと追い付くときは、keepGoing が false を返すまで計算する */
  advance(seconds: number, keepGoing: () => boolean): void;
}

export function createPlayer(movement: Movement, { limit, opening }: PlayerOptions = {}): Player {
  const session = createSession(movement, { limit, start: opening?.state });
  const nominal = 3600 / movement.beatsPerHour;
  let beat: Beat | null = null;
  let stopped: StopReason | null = null;
  let seconds = 0;
  let speed: Speed = 0.1;
  let motion: Motion = IDLE;
  let windRefused = false;
  let animated = true;
  /** 渡されたが、まだ進めていない時間（秒）。1 回で計算しきれなければ、次に回す */
  let pending = 0;
  /** 実時間に合わせたときの時計の位置と、それから進めた時間（秒）。この 2 つから、時計の進みを求める（5.4） */
  let synced = { beat: 0, share: 0, given: 0, at: 0 };
  /** 巻く動き。from と to は巻いた歯の数、share は動きの進み具合（0〜1） */
  let turning: { readonly from: number; readonly to: number; readonly share: number } | null = null;
  /** 時計を進めずに続けて行った操作の、行う前の位置（秒）。Step Back で、ここへ戻す（5.3） */
  let places: number[] = [];
  let skippedFrom: State | null = null;

  /** 記録を移った後に、そこから始まるビートを求める。ビートの中の位置は at にする。 */
  const load = (at: number): void => {
    const found = beatFrom(movement, session.current.state);
    [beat, stopped] = typeof found === 'string' ? [null, found] : [found, null];
    seconds = Math.min(at, beat?.seconds ?? 0);
  };
  const open = (): void => {
    load(0);
    if (beat !== null && opening !== undefined) seconds = secondsOf(beat, opening.place);
  };
  open();

  /** 動いているものを、いまのところで止める。まだ進めていない時間は捨てる。 */
  const halt = (): void => {
    if (motion.kind !== 'skip') skippedFrom = null;
    motion = IDLE;
    pending = 0;
    windRefused = false;
  };
  /** 位置を変える操作を始める。操作を取り消すための位置は、もう使えない。 */
  const begin = (): void => {
    halt();
    skippedFrom = null;
    turning = null;
    places = [];
  };
  /**
   * 操作の記録へ移る。ビートの中の位置は保つ。
   * 巻くとトルクが変わり、段階の長さも変わるので、時刻でなく「どの段階の、どこまで進んだか」を保つ。
   */
  const keepingPlace = (move: () => void): void => {
    const place = beat === null ? null : placeOf(beat, seconds);
    move();
    load(0);
    if (beat !== null && place !== null) seconds = secondsOf(beat, place);
  };
  /** 次の記録が操作か。操作は時間を進めないので、動かしている間は続けて通り過ぎる */
  const operationAhead = (): boolean => {
    const { position } = session.current;
    return position < session.latest && session.record(position + 1).cause.type !== 'beat';
  };
  const passOperations = (): void => {
    if (operationAhead()) keepingPlace(() => { while (operationAhead()) session.step(); });
  };
  const stageAt = (at: number): number => (beat === null ? 0 : placeOf(beat, at).stage);
  const startOf = (stage: number): number => beat?.segments[stage]?.from ?? 0;

  /** いまのビートを終え、次の記録へ移る。 */
  const finishBeat = (): void => {
    session.step();
    load(0);
  };
  /** まだ進めていない時間のぶん、進める。keepGoing が false を返したら、残りは次に回す。止まったら捨てる。 */
  const consume = (keepGoing: () => boolean): void => {
    passOperations();
    for (let count = 1; ; count += 1) {
      if (beat === null) {
        halt();
        return;
      }
      if (pending === 0) return; // 時間がたたなければ、ビートの終わりにいても、次へ移らない
      const left = beat.seconds - seconds;
      const used = Math.min(pending, left);
      synced.given += used;
      pending -= used;
      if (used < left) {
        seconds = Math.min(seconds + used, beat.seconds);
        return;
      }
      finishBeat();
      passOperations();
      if (beat !== null && count % CHUNK === 0 && !keepGoing()) return;
    }
  };

  const isBehind = (): boolean => motion.kind === 'live' && pending > 0;
  /** 追い付いている途中では、何もしない操作にする（5.4） */
  const guarded =
    <Args extends unknown[]>(operate: (...args: Args) => void) =>
    (...args: Args): void => {
      if (!isBehind()) operate(...args);
    };
  /** いまのビートの、過ぎた時間の割合（0〜1） */
  const passed = (): number => (beat === null ? 0 : seconds / beat.seconds);

  const player: Player = {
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
    get share() {
      return beat === null ? 0 : shareAt(beat, seconds);
    },
    get stage() {
      return stageAt(seconds);
    },
    get pose() {
      return beat === null ? restingPose(movement, session.current.state) : poseAt(movement, beat, seconds);
    },
    get place() {
      return beat === null ? { stage: 0, part: 0 } : placeOf(beat, seconds);
    },
    get clock() {
      return clockTime(movement, session.current.state, passed());
    },
    get speed() {
      return speed;
    },
    get motion() {
      return motion.kind;
    },
    get moving() {
      return motion !== IDLE || turning !== null;
    },
    get behind() {
      return isBehind();
    },
    get syncedAt() {
      return motion.kind === 'live' ? synced.at : null;
    },
    get ahead() {
      if (motion.kind !== 'live') return null;
      return (session.current.state.beat - synced.beat + (passed() - synced.share)) * nominal - synced.given;
    },
    get progress() {
      return motion.kind === 'skip' ? 1 - motion.left / motion.total : null;
    },
    get windRefused() {
      return windRefused;
    },
    get woundShown() {
      if (turning === null) return session.current.state.wound;
      const { from, to, share } = turning;
      return from + (to - from) * share * share * (3 - 2 * share); // 初めと終わりは、ゆっくり
    },
    get skippedFrom() {
      // 1 ビートも進まないうちにやめたときは、出すものが無い
      return motion.kind === 'idle' && skippedFrom?.beat !== session.current.state.beat ? skippedFrom : null;
    },

    run: guarded(() => {
      begin();
      if (stopped === null || operationAhead()) motion = { kind: 'run' };
    }),
    pause: halt,
    step: guarded(() => {
      if (motion.kind === 'step') {
        begin();
        finishBeat(); // もう一度押したら、すぐ終わりまで
        return;
      }
      if (operationAhead()) {
        halt();
        places.push(seconds);
        keepingPlace(() => session.step());
        return;
      }
      begin();
      if (beat === null) return;
      if (animated) motion = { kind: 'step', share: shareAt(beat, seconds) };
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
        if (session.stepBack()) load(before);
        return;
      }
      begin();
      if (seconds === 0) {
        const { type } = session.current.cause;
        if (!session.stepBack()) return;
        load(type === 'beat' ? Infinity : 0);
        if (type !== 'beat') return;
      }
      if (animated && beat !== null) motion = { kind: 'back', share: shareAt(beat, seconds) };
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
      if (beat !== null) seconds = secondsAt(beat, share);
    }),
    goToStage: guarded((stage) => {
      begin();
      seconds = startOf(stage);
    }),
    nextStage: guarded(() => {
      begin();
      passOperations();
      const stage = stageAt(seconds);
      if (beat === null) return;
      if (stage < beat.segments.length - 1) seconds = startOf(stage + 1);
      else finishBeat();
    }),
    previousStage: guarded(() => {
      begin();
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
    }),
    setSpeed: guarded((next) => {
      speed = next;
      if (motion.kind === 'live' && speed !== 1) motion = { kind: 'run' }; // 実時間から離れる
    }),
    setAnimated(on) {
      animated = on;
    },
    wind: guarded(() => {
      const { kind } = motion;
      // 動いている時計は、巻いても動き続ける
      if (kind !== 'run' && kind !== 'live') halt();
      skippedFrom = null;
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
    }),
    sync: guarded((now) => {
      halt();
      skippedFrom = null;
      const { hands } = session.current.state;
      const fast = Math.round(player.clock * 1000 - now);
      const at = seconds;
      session.setHands((((hands - fast) % DAY_MS) + DAY_MS) % DAY_MS, now / 1000);
      load(at); // 針だけを動かすので、ビートの中の時刻は変わらない
      places.push(at);
      synced = { beat: session.current.state.beat, share: passed(), given: 0, at: now / 1000 };
      speed = 1;
      if (beat !== null) motion = { kind: 'live' };
    }),
    skip: guarded((amount) => {
      begin();
      const total = Math.round((amount * movement.beatsPerHour) / 3600);
      if (total === 0) return;
      skippedFrom = session.current.state;
      motion = { kind: 'skip', left: total, total };
    }),
    advance(elapsed, keepGoing) {
      if (turning !== null) {
        const share = turning.share + elapsed / WIND_SECONDS;
        turning = share < 1 ? { ...turning, share } : null;
      }
      if (motion.kind === 'idle') return;
      if (elapsed > 0) places = []; // 時計を進めたら、操作だけを取り消すことはできない
      if (motion.kind === 'step' || motion.kind === 'back') {
        const share: number = motion.share + (motion.kind === 'step' ? elapsed / STEP_SECONDS : -elapsed / BACK_SECONDS);
        if (motion.kind === 'step' && share >= 1) {
          motion = IDLE;
          finishBeat();
        } else {
          motion = motion.kind === 'back' && share <= 0 ? IDLE : { kind: motion.kind, share };
          if (beat !== null) seconds = secondsAt(beat, share);
        }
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
      } else {
        pending += elapsed * speed;
        consume(motion.kind === 'live' ? keepGoing : () => true);
      }
    },
  };
  return player;
}
