import { degrees } from './angle';
import { type Beat, beatFrom, heldProgress, type StopReason } from './beat';
import type { Movement } from './movement/compile';
import type { HandKind } from './movement/types';
import { add, fractionOfTurn, multiply, type Ratio, ratio, toNumber, ZERO } from './ratio';
import { remainingTurns, springTorque as torqueOfSpring, type State } from './state';
import { bodyTurns, PARTS, partsTurned, turnedAt } from './train';
import { worksOf } from './works';

/** 軸の、いまの値。順番は `movement.bodies` と同じ。 */
export interface BodyReading {
  /** 動き始めからの回転（時計回りが正） */
  readonly turns: Ratio;
  /** turns を、0° 以上 360° 未満に直したもの */
  readonly angle: number;
  /** 平均の速さ（回転/秒）。止まっていれば 0。アンクルを外して輪列が自由に回っていれば、いまの速さ */
  readonly turnsPerSecond: number;
  /** トルク（N·m）。ゼンマイが切れていれば 0、力の道の外では null */
  readonly torque: number | null;
}

export interface HandReading {
  readonly kind: HandKind;
  readonly body: number;
  /** 文字盤の上の角度。12 時が 0°、時計回り */
  readonly angle: number;
}

export interface Reading {
  readonly beat: number;
  /** 輪列の進んだ時間（秒）。輪列の位置から誤差なく求める。歯が飛んだぶんは入れない */
  readonly shown: Ratio;
  /** 実際に経過した時間（秒） */
  readonly elapsed: number;
  /** テンプの振り角（度） */
  readonly amplitude: number;
  /**
   * 次の 1 ビートの長さから求めた日差（秒/日）。進みが正。止まっているか、途中から始まるか、衝撃が無ければ null（ESC-03）。
   * 片振りがあれば、長いビートと短いビートが交互に来るので、続く 2 ビートの平均の長さから求める。2 ビート続かなければ null（5.17）
   */
  readonly dailyRate: number | null;
  readonly stopped: StopReason | null;
  /** ゼンマイの残りの巻き数 */
  readonly remaining: Ratio;
  readonly springTorque: number;
  readonly bodies: readonly BodyReading[];
  readonly hands: readonly HandReading[];
  /** 故障を当てた、脱進機の値。故障が無ければ、機構に書かれた値と同じ */
  readonly escapement: {
    /** テンプの Q 値 */
    readonly quality: number;
    /** ヒゲゼンマイの強さ（N·m/rad） */
    readonly stiffness: number;
    /** ガンギ車が衝撃でした仕事のうち、テンプに届く割合 */
    readonly efficiency: number;
  };
}

/** 時計の針が 1 周する秒数 */
export const DIAL_SECONDS: Readonly<Record<HandKind, number>> = { hour: 43_200, minute: 3_600, second: 60 };

/** この機構の針が 1 周する秒数。ストップウォッチの分針は、歯車の比で決まる（5.16）。 */
export function dialSeconds({ control, bodies, beatsPerHour }: Movement, kind: HandKind): number {
  const body = control?.hearts.find((heart) => heart.kind === kind)?.body;
  const rate = body === undefined ? undefined : bodies[body]?.rate;
  return rate === undefined ? DIAL_SECONDS[kind] : Math.abs(toNumber(multiply(ratio(rate.den, rate.num), ratio(3600, beatsPerHour)))); // 逆に回る針でも、時間は正
}

/** 次の 1 ビートの長さ（秒）。片振りがあれば、その次との平均。その次が動かなければ null。 */
function beatLength(movement: Movement, state: State, next: Beat): number | null {
  if ((state.faults?.beatError ?? 0) === 0) return next.seconds;
  const second = beatFrom(movement, next.next);
  return typeof second === 'string' ? null : (next.seconds + second.seconds) / 2;
}

/** 状態から、画面と解説に出す値を求める。 */
export function inspect(movement: Movement, state: State): Reading {
  const { stopwatch } = state;
  // 途中で押さえていれば、ガンギ車も途中にいる
  const held = stopwatch?.from ?? null;
  const turned = held === null ? turnedAt(state) : partsTurned(state.beat, heldProgress(movement, state.swing, held));
  const turnsOf = bodyTurns(movement, state, turned, stopwatch === undefined ? 0n : partsTurned(stopwatch.zero.beat, stopwatch.zero.progress)).map(({ num, den }) => ratio(num, den));
  const next = beatFrom(movement, state);
  const stopped = typeof next === 'string' ? next : null;
  /** 軸の回る速さ（回転/秒）。輪列が自由に回っていれば、ガンギ車の速さを、1 秒に進むビート数に直して求める */
  const speedOf = (rate: Ratio): number => {
    if (stopped !== null) return 0;
    return state.train === undefined ? (toNumber(rate) * movement.beatsPerHour) / 3600 : toNumber(rate) * ((state.train.speed * movement.escapement.wheel.teeth) / Math.PI);
  };
  const length = typeof next === 'string' || held !== null || next.spin !== null ? null : beatLength(movement, state, next);
  const springTorque = torqueOfSpring(movement, state);
  const { torqueRatios, escapement: now } = worksOf(movement, state.faults);
  const { balance, fork, damping, impulseRatio } = movement.escapement;

  const bodies = movement.bodies.map((body): BodyReading => {
    const turns = turnsOf[body.index] ?? ZERO;
    const torqueRatio = torqueRatios[body.index] ?? null;
    return {
      turns,
      angle: fractionOfTurn(turns) * 360,
      turnsPerSecond: speedOf(body.rate),
      torque: torqueRatio === null ? null : springTorque * torqueRatio,
    };
  });
  const hands = movement.bodies.flatMap((body) =>
    body.parts.flatMap((part): HandReading[] => {
      if (part.type !== 'hand') return [];
      const start = stopwatch === undefined ? ratio(movement.startSeconds * 1000 + state.hands, DIAL_SECONDS[part.kind] * 1000) : ZERO;
      const angle = fractionOfTurn(add(start, turnsOf[body.index] ?? ZERO)) * 360;
      return [{ kind: part.kind, body: body.index, angle }];
    }),
  );
  return {
    beat: state.beat,
    shown: ratio(turned * 3600n, PARTS * BigInt(movement.beatsPerHour)),
    elapsed: state.elapsed,
    amplitude: degrees(Math.abs(state.swing)),
    dailyRate: length === null ? null : (3600 / movement.beatsPerHour / length - 1) * 86_400,
    stopped,
    remaining: remainingTurns(movement, state),
    springTorque,
    bodies,
    hands,
    escapement: {
      quality: now.damping === damping && now.stiffness === movement.escapement.stiffness ? balance.quality : (balance.inertia * now.omega0) / now.damping,
      stiffness: now.stiffness,
      efficiency: now.impulseRatio === impulseRatio ? fork.efficiency : fork.efficiency * (now.impulseRatio / impulseRatio),
    },
  };
}
