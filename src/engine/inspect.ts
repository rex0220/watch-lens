import type { Movement } from './movement/compile';
import type { HandKind } from './movement/types';
import { add, fractionOfTurn, multiply, type Ratio, ratio, toNumber } from './ratio';
import { remainingTurns, type State, type StopReason, stopReason } from './state';

/** 軸の、いまの値。順番は `movement.bodies` と同じ。 */
export interface BodyReading {
  /** 動き始めからの回転（時計回りが正） */
  readonly turns: Ratio;
  /** turns を、0° 以上 360° 未満に直したもの */
  readonly angle: number;
  /** 平均の速さ（回転/秒）。止まっていれば 0 */
  readonly turnsPerSecond: number;
  /** トルク（N·m）。止まっていれば 0、力の道の外では null */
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
  /** 動き始めからの時間（秒）。ビート数から誤差なく求める（ENG-05） */
  readonly elapsed: Ratio;
  readonly stopped: StopReason | null;
  /** ゼンマイの残りの巻き数 */
  readonly remaining: Ratio;
  readonly springTorque: number;
  readonly bodies: readonly BodyReading[];
  readonly hands: readonly HandReading[];
}

/** 針が 1 周する秒数 */
const DIAL_SECONDS: Record<HandKind, number> = { hour: 43_200, minute: 3_600, second: 60 };

/** 状態から、画面と解説に出す値を求める。 */
export function inspect(movement: Movement, state: State): Reading {
  const { spring } = movement;
  const beats = ratio(state.beat);
  const stopped = stopReason(movement, state);
  const remaining = remainingTurns(movement, state);
  const full = toNumber(remaining) / spring.turns;
  const springTorque = stopped === null ? spring.torqueEmpty + (spring.torqueFull - spring.torqueEmpty) * full : 0;

  const bodies = movement.bodies.map((body): BodyReading => {
    const turns = multiply(body.rate, beats);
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
      const start = ratio(movement.startSeconds, DIAL_SECONDS[part.kind]);
      const angle = fractionOfTurn(add(start, multiply(body.rate, beats))) * 360;
      return [{ kind: part.kind, body: body.index, angle }];
    }),
  );
  return {
    beat: state.beat,
    elapsed: multiply(beats, ratio(3600, movement.beatsPerHour)),
    stopped,
    remaining,
    springTorque,
    bodies,
    hands,
  };
}
