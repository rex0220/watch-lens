import { DIAL_SECONDS, dialSeconds, type HandKind, type Movement } from '../../engine';
import { DIAL_MARKS, extentOf, type Point, SCALE } from './geometry';

// 文字盤と針（docs/architecture.md 5.6）。位置は、機構の軸の位置から決める。

/** 秒針の軸と、文字盤の中心が同じとみなす距離（mm）。機構の検査（3.3）と同じ */
const SAME_PLACE = 0.01;

export interface DialHand {
  readonly kind: HandKind;
  readonly body: number;
  readonly center: Point;
  readonly length: number;
  readonly width: number;
}

/** 1 周の目盛りと数字。marks は目盛りの数で、long 本ごとに長く、middle 本ごとに中ほどの長さにする。数字は、1 周を等しく分けたところに置く */
export interface Scale {
  readonly marks: number;
  readonly long: number;
  readonly middle: number;
  /** 0 の向きから時計回りに。初めの 1 つが 12 時の位置 */
  readonly numbers: readonly number[];
}

export interface Dial {
  readonly radius: number;
  readonly scale: Scale;
  readonly hands: readonly DialHand[];
  /** 小さな文字盤。時計では秒針のもので、秒針の軸が中心にあるか、秒針が無ければ null。ストップウォッチでは 30 分計のもの */
  readonly small: { readonly center: Point; readonly radius: number; readonly scale: Scale } | null;
}

const HOURS: Scale = { marks: 60, long: 5, middle: 5, numbers: [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
const SECONDS: Scale = { marks: 60, long: 5, middle: 5, numbers: [60, 15, 30, 45] };

/** ストップウォッチの文字盤（5.16）。中心に秒の目盛り、小さな文字盤に分の目盛りを置く。目盛りは、針の 1 回転の時間から決める */
function stopwatchDial(movement: Movement): Dial | null {
  if (movement.kind === 'quartz' || movement.control === null) return null;
  const { control, bodies, beatsPerHour } = movement;
  const radius = extentOf(movement);
  const [second, minute] = control.hearts.map(({ body }) => bodies[body]?.position ?? { x: 0, y: 0 });
  if (second === undefined || minute === undefined) return null;
  const [centerOfSecond, centerOfMinute] = [second, minute].map(({ x, y }): Point => [x * SCALE, y * SCALE]) as [Point, Point];
  const around = Math.hypot(...centerOfMinute);
  /** 5 ごとの数字 */
  const fives = (whole: number): readonly number[] => Array.from({ length: Math.floor(whole / 5) }, (_, i) => (i === 0 ? whole : i * 5));
  // 秒針は、1 ビートに 1 目盛り進む
  const seconds = Math.round(dialSeconds(movement, 'second') ?? DIAL_SECONDS.second);
  const beats = Math.round(beatsPerHour / 3600);
  const minutes = Math.round((dialSeconds(movement, 'minute') ?? DIAL_SECONDS.minute) / 60);
  const small = { center: centerOfMinute, radius: Math.min(radius * 0.23, around * 0.73, radius * DIAL_MARKS - around), scale: { marks: minutes, long: 5, middle: 5, numbers: fives(minutes) } };
  return {
    radius,
    scale: { marks: seconds * beats, long: 5 * beats, middle: beats, numbers: fives(seconds) },
    hands: [
      { kind: 'minute', body: control.hearts[1].body, center: centerOfMinute, length: small.radius * 0.84, width: small.radius * 0.05 },
      { kind: 'second', body: control.hearts[0].body, center: centerOfSecond, length: radius * 0.9, width: radius * 0.009 },
    ],
    small,
  };
}

export function dialOf(movement: Movement): Dial {
  const stopwatch = stopwatchDial(movement);
  if (stopwatch !== null) return stopwatch;
  const radius = extentOf(movement);
  const second = movement.bodies.find(({ parts }) => parts.some((part) => part.type === 'hand' && part.kind === 'second'));
  const away = second?.position ? Math.hypot(second.position.x, second.position.y) : 0;
  const reach = away * SCALE;
  const small =
    second?.position && away > SAME_PLACE
      ? { center: [second.position.x * SCALE, second.position.y * SCALE] as const, radius: Math.min(radius * 0.23, reach * 0.47, radius * 0.97 - reach), scale: SECONDS }
      : null;
  const sizes: Readonly<Record<HandKind, readonly [length: number, width: number]>> = {
    hour: [radius * 0.56, radius * 0.034],
    minute: [radius * 0.86, radius * 0.026],
    second: small === null ? [radius * 0.9, radius * 0.009] : [small.radius * 0.84, small.radius * 0.035],
  };
  const hands = (['hour', 'minute', 'second'] as const).flatMap((kind) =>
    movement.bodies.flatMap(({ index, position, parts }): DialHand[] => {
      if (position === null || !parts.some((part) => part.type === 'hand' && part.kind === kind)) return [];
      const [length, width] = sizes[kind];
      return [{ kind, body: index, center: [position.x * SCALE, position.y * SCALE], length, width }];
    }),
  );
  return { radius, scale: HOURS, hands, small };
}

/** 針の角度（度、12 時が 0°）。turned は、いまの軸の角度。軸の回転に、初めの時刻と、針だけを進めた時間 hands（ミリ秒）を足す（5.3）。 */
export function handAngle({ startSeconds }: Pick<Movement, 'startSeconds'>, kind: HandKind, hands: number, turned: number): number {
  const around = DIAL_SECONDS[kind] * 1000;
  return (((startSeconds * 1000 + hands) % around) / around) * 360 + turned;
}

/** 目盛りの線。細かい目盛り（300 本など）は、細くする。 */
export const ticksOf = (radius: number, { marks, long, middle }: Omit<Scale, 'numbers'>): readonly { readonly angle: number; readonly from: number; readonly to: number; readonly width: number }[] =>
  Array.from({ length: marks }, (_, i) => {
    const [from, width] = i % long === 0 ? [DIAL_MARKS, marks > 60 ? 0.011 : 0.017] : i % middle === 0 ? [0.945, 0.006] : [marks > 60 ? 0.972 : 0.96, marks > 60 ? 0.0035 : 0.006];
    return { angle: (i * 360) / marks, from: radius * from, to: radius, width: radius * width };
  });

/** 針の輪郭。先が細く、軸の後ろに少し出る。12 時を向く。 */
export function handPath({ kind, length, width }: DialHand): string {
  const tail = length * (kind === 'second' ? 0.25 : 0.13);
  const n = (value: number): string => value.toFixed(2);
  return `M${n(-width * 0.7)} ${n(tail)}L${n(-width)} ${n(-length * 0.45)}L0 ${n(-length)}L${n(width)} ${n(-length * 0.45)}L${n(width * 0.7)} ${n(tail)}Z`;
}
