import { memo } from 'react';
import type { Movement } from '../../engine';
import type { Text } from '../../text';
import { type Dial, type DialHand, handAngle, handPath, ticksOf } from '../model/dial';
import { type Point, polar } from '../model/geometry';
import { Moving } from './Moving';

interface FaceProps {
  readonly dial: Dial;
  readonly movement: Movement;
  /** 文字盤だけの見え方か。そうでなければ、輪列に重ねる目盛りだけを描く */
  readonly solid: boolean;
  readonly text: Text;
}

/** 目盛りの輪。 */
function Ticks({ center: [x, y], radius }: { readonly center: Point; readonly radius: number }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke="currentColor">
      {ticksOf(radius).map(({ angle, from, to, width }) => (
        <line key={angle} y1={-from} y2={-to} strokeWidth={width} transform={`rotate(${angle})`} />
      ))}
    </g>
  );
}

/** 文字盤（UI-09）。目盛りの位置は、針の付いた軸の位置から決まる。 */
export const DialFace = memo(function DialFace({ dial: { radius, small }, movement, solid, text }: FaceProps) {
  const word = (at: Point, size: number, content: string, key = content) => (
    <text key={key} x={at[0]} y={at[1] + size * 0.36} fontSize={size}>
      {content}
    </text>
  );
  return (
    <g color={solid ? 'var(--color-dial-ink)' : 'var(--color-ink)'} pointerEvents="none">
      {solid ? <circle r={radius * 1.035} fill="var(--color-dial)" stroke="var(--color-dial-edge)" strokeWidth={1.2} /> : null}
      <Ticks center={[0, 0]} radius={radius} />
      {small === null ? null : (
        <>
          <circle cx={small.center[0]} cy={small.center[1]} r={small.radius} fill="currentColor" fillOpacity={0.07} stroke="currentColor" strokeWidth={0.4} />
          <Ticks center={small.center} radius={small.radius * 0.97} />
        </>
      )}
      {solid ? (
        <g fill="currentColor" textAnchor="middle" fontWeight={600}>
          {Array.from({ length: 12 }, (_, i) => i + 1)
            .map((hour) => ({ hour, at: polar(radius * 0.8, hour * 30) }))
            // 小さな秒の目盛りにかかる数字は書かない
            .filter(({ at }) => small === null || Math.hypot(at[0] - small.center[0], at[1] - small.center[1]) > small.radius + 7)
            .map(({ hour, at }) => word(at, 12, String(hour)))}
          {small === null
            ? null
            : [60, 15, 30, 45].map((second) => {
                const [x, y] = polar(small.radius * 0.64, second * 6);
                return word([small.center[0] + x, small.center[1] + y], small.radius * 0.24, String(second), `small-${second}`);
              })}
          {word([0, -radius * 0.5], 6.4, 'WATCH LENS')}
          <g fontWeight={400}>{word([0, -radius * 0.41], 4, text.meters.beatsNote(movement.beatsPerHour.toLocaleString('en-US')))}</g>
        </g>
      ) : null}
    </g>
  );
});

interface HandProps {
  readonly hand: DialHand;
  readonly movement: Movement;
  readonly solid: boolean;
}

/** 針 1 本。軸の角度に、初めの時刻と、針だけを進めた時間を足して回す（5.3）。 */
export function Hand({ hand, movement, solid }: HandProps) {
  const { kind, body, center, width } = hand;
  const color = kind === 'second' ? 'var(--color-second-hand)' : solid ? 'var(--color-dial-hand)' : 'var(--color-ink)';
  return (
    <Moving place={({ bodies }, { record }) => `translate(${center[0]} ${center[1]}) rotate(${handAngle(movement, kind, record.state, bodies[body] ?? 0)})`}>
      <g data-hand={kind} fill={color}>
        <path d={handPath(hand)} />
        <circle r={Math.max(1.4, width * 1.5)} />
      </g>
    </Moving>
  );
}

/** 重ねた針。 */
export const Hands = memo(function Hands({ dial, movement, solid }: { readonly dial: Dial; readonly movement: Movement; readonly solid: boolean }) {
  return (
    <g pointerEvents="none" stroke={solid ? 'var(--color-dial)' : 'var(--color-panel)'} strokeWidth={0.4}>
      {dial.hands.map((hand) => (
        <Hand key={hand.kind} hand={hand} movement={movement} solid={solid} />
      ))}
    </g>
  );
});
