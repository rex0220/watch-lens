import { memo } from 'react';
import type { Movement } from '../../engine';
import type { Text } from '../../text';
import { type Dial, type DialHand, handAngle, handPath, type Scale, ticksOf } from '../model/dial';
import { type Point, polar, RIM } from '../model/geometry';
import { handBlurred } from '../model/whirl';
import { Moving } from './Moving';
import { Whirling } from './Whirling';

interface FaceProps {
  readonly dial: Dial;
  readonly movement: Movement;
  /** 文字盤だけの見え方か。そうでなければ、輪列に重ねる目盛りだけを描く */
  readonly solid: boolean;
  readonly text: Text;
}

/** 目盛りの輪。 */
function Ticks({ center: [x, y], radius, scale }: { readonly center: Point; readonly radius: number; readonly scale: Scale }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke="currentColor">
      {ticksOf(radius, scale).map(({ angle, from, to, width }) => (
        <line key={angle} y1={-from} y2={-to} strokeWidth={width} transform={`rotate(${angle})`} />
      ))}
    </g>
  );
}

/** 文字盤（UI-09）。目盛りの位置は、針の付いた軸の位置から決まる。 */
export const DialFace = memo(function DialFace({ dial: { radius, scale, small }, movement, solid, text }: FaceProps) {
  /** 名前を書く側。小さな文字盤の反対側 */
  const side = small !== null && small.center[1] < 0 ? 1 : -1;
  const word = (at: Point, size: number, content: string, key = content) => (
    <text key={key} x={at[0]} y={at[1] + size * 0.36} fontSize={size}>
      {content}
    </text>
  );
  return (
    <g color={solid ? 'var(--color-dial-ink)' : 'var(--color-ink)'} pointerEvents="none">
      {solid ? <circle r={radius * RIM} fill="var(--color-dial)" stroke="var(--color-dial-edge)" strokeWidth={1.2} /> : null}
      <Ticks center={[0, 0]} radius={radius} scale={scale} />
      {small === null ? null : (
        <>
          <circle cx={small.center[0]} cy={small.center[1]} r={small.radius} fill="currentColor" fillOpacity={0.07} stroke="currentColor" strokeWidth={0.4} />
          <Ticks center={small.center} radius={small.radius * 0.97} scale={small.scale} />
        </>
      )}
      {solid ? (
        <g fill="currentColor" textAnchor="middle" fontWeight={600}>
          {scale.numbers
            .map((number, i) => ({ number, at: polar(radius * 0.8, (i * 360) / scale.numbers.length) }))
            // 小さな文字盤にかかる数字は書かない
            .filter(({ at }) => small === null || Math.hypot(at[0] - small.center[0], at[1] - small.center[1]) > small.radius + 7)
            .map(({ number, at }) => word(at, 12, String(number)))}
          {small === null
            ? null
            : small.scale.numbers.map((number, i, { length }) => {
                const [x, y] = polar(small.radius * 0.64, (i * 360) / length);
                return word([small.center[0] + x, small.center[1] + y], small.radius * 0.24, String(number), `small-${number}`);
              })}
          {word([0, side * radius * (side < 0 ? 0.5 : 0.41)], 6.4, 'WATCH LENS')}
          <g fontWeight={400}>{word([0, side * radius * (side < 0 ? 0.41 : 0.5)], 4, movement.kind === 'quartz' ? text.motor.dialNote(movement.motor.crystal.frequency.toLocaleString('en-US')) : text.meters.beatsNote(movement.beatsPerHour.toLocaleString('en-US')))}</g>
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

/** 針 1 本。軸の角度に、初めの時刻と、針だけを進めた時間を足して回す（5.3）。ストップウォッチでは、どちらも 0。 */
export function Hand({ hand, movement, solid }: HandProps) {
  const { kind, body, center, width } = hand;
  /** 針を合わせるとき、筒カナや筒車と一緒に回る針か。秒針は、押したときに合わせ終わっている（5.20） */
  const slipping = kind !== 'second';
  const color = kind === 'second' ? 'var(--color-second-hand)' : solid ? 'var(--color-dial-hand)' : 'var(--color-ink)';
  return (
    <Moving place={({ bodies }, { record, handsShown }) => `translate(${center[0]} ${center[1]}) rotate(${handAngle(movement, kind, slipping ? handsShown : record.state.hands, bodies[body] ?? 0)})`}>
      <g data-hand={kind} fill={color}>
        {/* 速く回りすぎて針が止まって見えないように、通るところを薄い円で描く */}
        <Whirling blurred={(pose, player) => handBlurred(movement, body, kind, pose, player, slipping)} instead={<circle r={hand.length} stroke="none" fillOpacity={0.22} />}>
          <path d={handPath(hand)} />
        </Whirling>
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
