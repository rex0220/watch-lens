import { degrees } from './angle';
import { beatFrom, heldProgress, PARTS, partsTurned, type StopReason } from './beat';
import type { Movement } from './movement/compile';
import type { HandKind } from './movement/types';
import { add, fractionOfTurn, multiply, type Ratio, ratio, subtract, toNumber, ZERO } from './ratio';
import { remainingTurns, springTorque as torqueOfSpring, type State } from './state';

/** 軸の、いまの値。順番は `movement.bodies` と同じ。 */
export interface BodyReading {
  /** 動き始めからの回転（時計回りが正） */
  readonly turns: Ratio;
  /** turns を、0° 以上 360° 未満に直したもの */
  readonly angle: number;
  /** 平均の速さ（回転/秒）。止まっていれば 0 */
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
  /** 輪列の進んだ時間（秒）。ビート数から誤差なく求める */
  readonly shown: Ratio;
  /** 実際に経過した時間（秒） */
  readonly elapsed: number;
  /** テンプの振り角（度） */
  readonly amplitude: number;
  /** 次の 1 ビートの長さから求めた日差（秒/日）。進みが正。止まっているか、途中から始まるビートなら null（ESC-03） */
  readonly dailyRate: number | null;
  readonly stopped: StopReason | null;
  /** ゼンマイの残りの巻き数 */
  readonly remaining: Ratio;
  readonly springTorque: number;
  readonly bodies: readonly BodyReading[];
  readonly hands: readonly HandReading[];
}

/** 時計の針が 1 周する秒数 */
export const DIAL_SECONDS: Readonly<Record<HandKind, number>> = { hour: 43_200, minute: 3_600, second: 60 };

/** この機構の針が 1 周する秒数。ストップウォッチの分針は、歯車の比で決まる（5.16）。 */
export function dialSeconds({ control, bodies, beatsPerHour }: Movement, kind: HandKind): number {
  const body = control?.hearts.find((heart) => heart.kind === kind)?.body;
  const rate = body === undefined ? undefined : bodies[body]?.rate;
  return rate === undefined ? DIAL_SECONDS[kind] : Math.abs(toNumber(multiply(ratio(rate.den, rate.num), ratio(3600, beatsPerHour)))); // 逆に回る針でも、時間は正
}

/** 状態から、画面と解説に出す値を求める。 */
export function inspect(movement: Movement, state: State): Reading {
  const { stopwatch } = state;
  // 途中で押さえていれば、ガンギ車も途中にいる
  const held = stopwatch?.from ?? null;
  const beats = held === null ? ratio(state.beat) : ratio(partsTurned(state.beat, heldProgress(movement, state.swing, held)), PARTS);
  /** 摩擦ではまっている針の軸が、0 を指していた位置から進んだビート数 */
  const sinceZero = stopwatch === undefined ? beats : subtract(beats, ratio(partsTurned(stopwatch.zero.beat, stopwatch.zero.progress), PARTS));
  const next = beatFrom(movement, state);
  const stopped = typeof next === 'string' ? next : null;
  const springTorque = torqueOfSpring(movement, state);

  const bodies = movement.bodies.map((body): BodyReading => {
    const turns = multiply(body.rate, body.slipsOn === null ? beats : sinceZero);
    return {
      turns,
      angle: fractionOfTurn(turns) * 360,
      turnsPerSecond: stopped === null ? (toNumber(body.rate) * movement.beatsPerHour) / 3600 : 0,
      torque: body.torqueRatio === null ? null : springTorque * body.torqueRatio,
    };
  });
  const hands = movement.bodies.flatMap((body) =>
    body.parts.flatMap((part): HandReading[] => {
      if (part.type !== 'hand') return [];
      const start = stopwatch === undefined ? ratio(movement.startSeconds * 1000 + state.hands, DIAL_SECONDS[part.kind] * 1000) : ZERO;
      const angle = fractionOfTurn(add(start, multiply(body.rate, stopwatch === undefined ? beats : sinceZero))) * 360;
      return [{ kind: part.kind, body: body.index, angle }];
    }),
  );
  return {
    beat: state.beat,
    shown: multiply(beats, ratio(3600, movement.beatsPerHour)),
    elapsed: state.elapsed,
    amplitude: degrees(Math.abs(state.swing)),
    dailyRate: typeof next === 'string' || held !== null ? null : (3600 / movement.beatsPerHour / next.seconds - 1) * 86_400,
    stopped,
    remaining: remainingTurns(movement, state),
    springTorque,
    bodies,
    hands,
  };
}
