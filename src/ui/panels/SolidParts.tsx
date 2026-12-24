import { memo, useMemo } from 'react';
import { type Movement, ratchetAngle } from '../../engine';
import { type Dial } from '../model/dial';
import {
  BALANCE_RADIUS,
  bodyCenter,
  clickLift,
  clickShape,
  escapementScale,
  escapementShape,
  escapeWheelPath,
  FORK_HORNS,
  gearPath,
  JEWEL_RADIUS,
  jewelCenter,
  mainspringPath,
  type Point,
  polar,
  ratchetPath,
  ROLLER_JEWEL,
  senseOf,
  toothPhases,
} from '../model/geometry';
import { type Lens, project } from '../model/orbit';
import { bodyKey, partColor, type PartKey } from '../model/parts';
import type { Slab } from '../model/stack';
import { DialFace, Hand } from './DialParts';
import { Hairspring } from './EscapementParts';
import { Moving } from './Moving';
import { Selectable, type Selecting } from './Selectable';
import type { Text } from '../../text';

// 「立体」と「分解」の、平たい部品 1 枚（docs/architecture.md 5.15）。面と側面と輪郭を、同じ形で描く。

/** 表に見える面、厚みを見せるための側面、選んだ部品の輪郭 */
export type Layer = 'face' | 'side' | 'outline';

/** 色を、地の色と混ぜて暗くする。share は、残す割合（%） */
export const shade = (color: string, share: number): string => `color-mix(in srgb, ${color} ${share}%, var(--color-panel))`;

/** 面で塗る形の見せ方。edge は、線の太さ */
function paint(layer: Layer, color: string, edge: number) {
  if (layer === 'outline') return { fill: 'none', stroke: 'var(--color-ink)', strokeWidth: edge * 2.6 };
  if (layer === 'side') return { fill: shade(color, 42), stroke: shade(color, 42), strokeWidth: edge * 0.3 };
  return { fill: shade(color, 72), fillOpacity: 0.94, stroke: color, strokeWidth: edge };
}
/** 太い線で描く形（腕と輪）の見せ方 */
const bar = (layer: Layer, color: string, width: number) =>
  ({ fill: 'none', stroke: layer === 'side' ? shade(color, 42) : shade(color, 80), strokeWidth: width, strokeLinecap: 'round', strokeLinejoin: 'round' }) as const;

interface PinProps {
  readonly movement: Movement;
  readonly lens: Lens;
  /** 両端の高さ（図の長さ） */
  readonly from: number;
  readonly to: number;
  readonly onSelect: Selecting['onSelect'];
}

/** 振り石の側面。高さの向きは面の行列では写せないので、写した後の図に、太い線で描く。 */
export function JewelPin({ movement, lens, from, to, onSelect }: PinProps) {
  const [p, q] = [project(lens, [0, 0], from), project(lens, [0, 0], to)];
  return (
    <Moving place={({ balance }) => `translate(${project(lens, jewelCenter(movement, balance) ?? [0, 0], 0).join(' ')})`}>
      <Selectable part="balance" onSelect={onSelect}>
        <line data-pin="" x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke={shade('var(--color-jewel)', 42)} strokeWidth={2 * JEWEL_RADIUS * escapementScale(movement.escapement)} />
      </Selectable>
    </Moving>
  );
}

interface SlabPartsProps {
  readonly movement: Movement;
  readonly shape: Slab['shape'];
  readonly layer: Layer;
  readonly dial: Dial;
  readonly text: Text;
  readonly onSelect: Selecting['onSelect'];
  /** 輪郭だけを描く部品 */
  readonly only?: PartKey;
}

/** 平たい部品 1 枚。図の原点に置き、姿に合わせて動かす。 */
export const SlabParts = memo(function SlabParts({ movement, shape, layer, dial, text, onSelect, only }: SlabPartsProps) {
  const { escapement, escapeBody, springBody, winding } = movement;
  const phases = useMemo(() => toothPhases(movement), [movement]);
  const escape = useMemo(() => escapementShape(escapement), [escapement]);
  const at = (center: Point | null): string => `translate(${center?.[0] ?? 0} ${center?.[1] ?? 0})`;
  /** 脱進機の模式図を、図に重ねる */
  const local = `${at(bodyCenter(movement, escapeBody))} rotate(${escapement.direction}) scale(${escapementScale(escapement)}) scale(${senseOf(movement)} 1)`;

  switch (shape.kind) {
    case 'gear': {
      const { gear, body, main, spring } = shape;
      const color = main ? partColor(movement, bodyKey(body)) : 'var(--color-motion)';
      const turn = phases.get(gear.id) ?? 0;
      return (
        <g transform={at(bodyCenter(movement, body))}>
          <Moving place={({ bodies }) => `rotate(${(bodies[body] ?? 0) + turn})`}>
            <Selectable part={bodyKey(body)} onSelect={onSelect}>
              <path d={gearPath(gear, gear.teeth >= 30 && !spring)} fillRule="evenodd" {...paint(layer, color, 0.35)} />
              {spring && layer === 'face' ? <path d={mainspringPath(gear)} fill="none" stroke={color} strokeWidth={0.6} opacity={0.75} /> : null}
            </Selectable>
          </Moving>
        </g>
      );
    }
    case 'escape-wheel': {
      const color = 'var(--color-escape)';
      return (
        <g transform={local}>
          <Moving place={({ bodies }) => `rotate(${escape.wheelStart + senseOf(movement) * (bodies[escapeBody] ?? 0)})`}>
            <Selectable part={bodyKey(escapeBody)} onSelect={onSelect}>
              {layer === 'outline' ? null : <path d={[20, 110, 200, 290].map((angle) => `M0 0L${polar(64, angle).join(' ')}`).join('')} {...bar(layer, color, 7)} />}
              <path d={escapeWheelPath(escapement.wheel.teeth)} fillRule="evenodd" {...paint(layer, color, 1.6)} />
            </Selectable>
          </Moving>
        </g>
      );
    }
    case 'fork': {
      const color = 'var(--color-fork)';
      const [entry, exit] = escape.pallets;
      const arms = `M${entry.hold.join(' ')}L0 0L${exit.hold.join(' ')}M0 0L0 -46`;
      return (
        <g transform={local}>
          <Moving place={({ fork }) => `translate(0 ${escape.forkY}) rotate(${fork})`}>
            <Selectable part="fork" onSelect={onSelect}>
              {/* 腕は太い線なので、輪郭は、下に敷いた少し太い線で出す */}
              {layer === 'outline' ? <path d={arms} {...bar('face', 'var(--color-ink)', 15)} stroke="var(--color-ink)" /> : null}
              <path d={entry.path + exit.path} {...paint(layer === 'outline' ? 'face' : layer, 'var(--color-jewel)', 0.8)} />
              <path d={arms} {...bar(layer, color, 9)} />
              <path d={FORK_HORNS} fill={shade(color, layer === 'side' ? 42 : 80)} />
              {layer === 'side' ? null : <circle r={4.5} fill="var(--color-panel)" stroke={color} strokeWidth={2} />}
            </Selectable>
          </Moving>
        </g>
      );
    }
    case 'roller':
    case 'jewel':
    case 'balance': {
      const color = 'var(--color-balance)';
      return (
        <g transform={local}>
          <Moving place={({ balance }) => `translate(0 ${escape.balanceY}) rotate(${balance})`}>
            <Selectable part="balance" onSelect={onSelect}>
              {shape.kind === 'jewel' ? (
                <circle cy={ROLLER_JEWEL} r={JEWEL_RADIUS} {...paint(layer, 'var(--color-jewel)', 0.8)} />
              ) : shape.kind === 'roller' ? (
                <circle r={17} {...paint(layer, color, 1.5)} />
              ) : layer === 'outline' ? (
                [-1, 1].map((side) => <circle key={side} r={BALANCE_RADIUS + side * 5} {...paint(layer, color, 1.2)} />)
              ) : (
                <>
                  <path d="M-79 0L79 0" {...bar(layer, color, 7)} />
                  <circle r={BALANCE_RADIUS} {...bar(layer, color, 8)} />
                  <circle r={10} {...paint(layer, color, 1)} />
                  <circle cy={-BALANCE_RADIUS} r={6} fill={layer === 'side' ? shade(color, 42) : color} />
                </>
              )}
            </Selectable>
          </Moving>
        </g>
      );
    }
    case 'hairspring':
      return (
        <g transform={local}>
          <Hairspring balanceY={escape.balanceY} width={2.4} />
        </g>
      );
    case 'ratchet': {
      const { pivot, path, head } = clickShape(winding);
      const look = paint(layer, 'var(--color-winding)', 0.35);
      return (
        <g transform={`${at(bodyCenter(movement, springBody))} rotate(${winding.direction})`}>
          {only === 'click' ? null : (
            <Moving place={(_, { woundShown }) => `rotate(${ratchetAngle(movement, woundShown)})`}>
              <Selectable part="ratchet" onSelect={onSelect}>
                <path d={ratchetPath(winding)} fillRule="evenodd" {...look} />
              </Selectable>
            </Moving>
          )}
          {only === 'ratchet' ? null : (
            <Moving place={(_, { woundShown }) => `translate(${pivot[0]} ${pivot[1]}) rotate(${clickLift(winding, woundShown)})`}>
              <Selectable part="click" onSelect={onSelect}>
                <path d={path} {...look} />
                <circle r={head} {...look} />
              </Selectable>
            </Moving>
          )}
        </g>
      );
    }
    case 'dial':
      return (
        <g pointerEvents="none">
          <circle r={dial.radius * 1.035} fill="var(--color-dial)" fillOpacity={0.13} stroke="var(--color-dial-edge)" strokeWidth={1.2} />
          <DialFace dial={dial} movement={movement} solid={false} text={text} />
        </g>
      );
    case 'hand': {
      const hand = dial.hands.find(({ kind }) => kind === shape.hand);
      return hand === undefined ? null : (
        <g pointerEvents="none" stroke="var(--color-panel)" strokeWidth={0.4}>
          <Hand hand={hand} movement={movement} solid={false} />
        </g>
      );
    }
  }
});
