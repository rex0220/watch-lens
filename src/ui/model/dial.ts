import { DIAL_SECONDS, type HandKind, type Movement, type State } from '../../engine';
import { extentOf, type Point, SCALE } from './geometry';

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

export interface Dial {
  readonly radius: number;
  readonly hands: readonly DialHand[];
  /** 小さな秒の目盛り。秒針の軸が中心にあるか、秒針が無ければ null */
  readonly small: { readonly center: Point; readonly radius: number } | null;
}

export function dialOf(movement: Movement): Dial {
  const radius = extentOf(movement);
  const second = movement.bodies.find(({ parts }) => parts.some((part) => part.type === 'hand' && part.kind === 'second'));
  const away = second?.position ? Math.hypot(second.position.x, second.position.y) : 0;
  const reach = away * SCALE;
  const small =
    second?.position && away > SAME_PLACE
      ? { center: [second.position.x * SCALE, second.position.y * SCALE] as const, radius: Math.min(radius * 0.23, reach * 0.47, radius * 0.97 - reach) }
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
  return { radius, hands, small };
}

/** 針の角度（度、12 時が 0°）。turned は、いまの軸の角度。軸の回転に、初めの時刻と、針だけを進めた時間を足す（5.3）。 */
export function handAngle({ startSeconds }: Movement, kind: HandKind, { hands }: State, turned: number): number {
  const around = DIAL_SECONDS[kind] * 1000;
  return (((startSeconds * 1000 + hands) % around) / around) * 360 + turned;
}

/** 目盛りの線。60 本で、5 本ごとに長く太い。 */
export const ticksOf = (radius: number): readonly { readonly angle: number; readonly from: number; readonly to: number; readonly width: number }[] =>
  Array.from({ length: 60 }, (_, i) => ({ angle: i * 6, from: radius * (i % 5 === 0 ? 0.92 : 0.96), to: radius, width: radius * (i % 5 === 0 ? 0.017 : 0.006) }));

/** 針の輪郭。先が細く、軸の後ろに少し出る。12 時を向く。 */
export function handPath({ kind, length, width }: DialHand): string {
  const tail = length * (kind === 'second' ? 0.25 : 0.13);
  const n = (value: number): string => value.toFixed(2);
  return `M${n(-width * 0.7)} ${n(tail)}L${n(-width)} ${n(-length * 0.45)}L0 ${n(-length)}L${n(width)} ${n(-length * 0.45)}L${n(width * 0.7)} ${n(tail)}Z`;
}
