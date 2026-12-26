import { memo, useMemo } from 'react';
import { type Faults, type MechanicalMovement, type Movement, ratchetAngle } from '../../engine';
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
  missingTooth,
  type Point,
  polar,
  ratchetPath,
  ratchetRadius,
  RIM,
  ROLLER_JEWEL,
  senseOf,
  toothPhases,
} from '../model/geometry';
import { slippedAngle, slips } from '../model/look';
import { motorShape } from '../model/motor';
import { type Lens, project } from '../model/orbit';
import { bodyKey, partColor, type PartKey } from '../model/parts';
import type { Slab } from '../model/stack';
import { teethBlurred } from '../model/whirl';
import { ControlPart, Heart } from './ControlParts';
import { DialFace, Hand } from './DialParts';
import { ForkGhost, Hairspring } from './EscapementParts';
import { GapMark } from './GapMark';
import { mechanical, Moving } from './Moving';
import { bar, type Layer, paint, shade } from './paint';
import { PowerPart, Wires } from './PowerParts';
import { Selectable, type Selecting } from './Selectable';
import type { Text } from '../../text';
import { Ring, ringOf, Whirling } from './Whirling';
import { ClickGhost } from './WindingParts';

// 「立体」と「分解」の、平たい部品 1 枚（docs/architecture.md 5.15）。面と側面と輪郭を、同じ形で描く。

interface PinProps {
  readonly movement: MechanicalMovement;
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
    <Moving place={mechanical(({ balance }) => `translate(${project(lens, jewelCenter(movement, balance) ?? [0, 0], 0).join(' ')})`)}>
      <Selectable part="balance" onSelect={onSelect}>
        <line data-pin="" x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke={shade('var(--color-jewel)', 42)} strokeWidth={2 * JEWEL_RADIUS * escapementScale(movement.escapement)} />
      </Selectable>
    </Moving>
  );
}

/** 速く回って歯を描けないときの、歯車 1 枚。 */
function FastDisc({ layer, inner, outer, color }: { readonly layer: Layer; readonly inner: number; readonly outer: number; readonly color: string }) {
  if (layer === 'face') return <Ring inner={inner} outer={outer} color={color} />;
  return <circle r={outer} fillOpacity={0.5} {...paint(layer, color, 0.35)} />;
}

interface SlabPartsProps<M extends Movement = Movement> {
  readonly movement: M;
  readonly faults: Faults | undefined;
  readonly shape: Slab['shape'];
  readonly layer: Layer;
  readonly dial: Dial;
  readonly text: Text;
  readonly onSelect: Selecting['onSelect'];
  /** 輪郭だけを描く部品 */
  readonly only?: PartKey;
  /** 歯の欠けたところに、印を付けるか */
  readonly marked?: boolean;
}

const at = (center: Point | null): string => `translate(${center?.[0] ?? 0} ${center?.[1] ?? 0})`;

/** 平たい部品 1 枚。図の原点に置き、姿に合わせて動かす。 */
export const SlabParts = memo(function SlabParts(props: SlabPartsProps) {
  const { movement, faults, shape, layer, dial, text, onSelect, marked = false } = props;
  const phases = useMemo(() => toothPhases(movement), [movement]);
  const missing = useMemo(() => missingTooth(movement, faults, phases), [movement, faults, phases]);

  switch (shape.kind) {
    case 'gear': {
      const { gear, body, main, spring } = shape;
      const color = main ? partColor(movement, bodyKey(body)) : 'var(--color-motion)';
      const turn = phases.get(gear.id) ?? 0;
      return (
        <g transform={at(bodyCenter(movement, body))}>
          <Moving place={({ bodies }, { handsShown }) => `rotate(${(bodies[body] ?? 0) + slippedAngle(movement, gear, body, handsShown) + turn})`}>
            <Selectable part={bodyKey(body)} onSelect={onSelect}>
              <Whirling blurred={(pose, player) => teethBlurred(movement, body, gear.teeth, pose, player, slips(movement, gear))} instead={<FastDisc layer={layer} {...ringOf(gear)} color={color} />}>
                <path d={gearPath(gear, gear.teeth >= 30 && !spring, missing?.gear === gear.id ? missing.index : null)} fillRule="evenodd" {...paint(layer, color, 0.35)} />
                {spring && layer === 'face' ? <path d={mainspringPath(gear)} fill="none" stroke={color} strokeWidth={0.6} opacity={0.75} /> : null}
                {marked && layer === 'face' && missing?.gear === gear.id ? <GapMark gear={gear} index={missing.index} /> : null}
              </Whirling>
            </Selectable>
          </Moving>
        </g>
      );
    }
    case 'dial':
      return (
        <g pointerEvents="none">
          <circle r={dial.radius * RIM} fill="var(--color-dial)" fillOpacity={0.13} stroke="var(--color-dial-edge)" strokeWidth={1.2} />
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
    case 'battery':
    case 'crystal':
    case 'circuit':
    case 'coil':
    case 'stator':
    case 'magnet':
      if (movement.kind !== 'quartz') return null;
      return (
        <>
          {/* 線は、回路と一緒に、いちばん奥の面に描く */}
          {shape.kind === 'circuit' && layer === 'face' ? <Wires wires={motorShape(movement).wires} /> : null}
          <PowerPart movement={movement} part={shape.kind} layer={layer} onSelect={onSelect} />
        </>
      );
    default:
      return movement.kind === 'mechanical' ? <WorksParts {...props} movement={movement} /> : null;
  }
});

/** 機械式の、脱進機・巻き上げ・ボタンのしくみの 1 枚。 */
function WorksParts({ movement, faults, shape, layer, onSelect, only }: SlabPartsProps<MechanicalMovement>) {
  const { escapement, escapeBody, springBody, winding } = movement;
  const escape = useMemo(() => escapementShape(escapement), [escapement]);
  /** 脱進機の模式図を、図に重ねる */
  const local = `${at(bodyCenter(movement, escapeBody))} rotate(${escapement.direction}) scale(${escapementScale(escapement)}) scale(${senseOf(movement)} 1)`;

  switch (shape.kind) {
    case 'escape-wheel': {
      const color = 'var(--color-escape)';
      return (
        <g transform={local}>
          <Moving place={({ bodies }) => `rotate(${escape.wheelStart + senseOf(movement) * (bodies[escapeBody] ?? 0)})`}>
            <Selectable part={bodyKey(escapeBody)} onSelect={onSelect}>
              <Whirling blurred={(pose, player) => teethBlurred(movement, escapeBody, escapement.wheel.teeth, pose, player)} instead={<FastDisc layer={layer} inner={74} outer={100} color={color} />}>
                {layer === 'outline' ? null : <path d={[20, 110, 200, 290].map((angle) => `M0 0L${polar(64, angle).join(' ')}`).join('')} {...bar(layer, color, 7)} />}
                <path d={escapeWheelPath(escapement.wheel.teeth)} fillRule="evenodd" {...paint(layer, color, 1.6)} />
              </Whirling>
            </Selectable>
          </Moving>
        </g>
      );
    }
    case 'fork': {
      const color = 'var(--color-fork)';
      const [entry, exit] = escape.pallets;
      if (faults?.fork === true) {
        // 外したところは、表の面だけに、形を点線でなぞる
        if (layer === 'side') return null;
        return (
          <g transform={`${local} translate(0 ${escape.forkY})`}>
            <Selectable part="fork" onSelect={onSelect}>
              <ForkGhost pallets={escape.pallets} width={layer === 'outline' ? 5 : 2.4} />
            </Selectable>
          </g>
        );
      }
      const arms = `M${entry.hold.join(' ')}L0 0L${exit.hold.join(' ')}M0 0L0 -46`;
      return (
        <g transform={local}>
          <Moving place={mechanical(({ fork }) => `translate(0 ${escape.forkY}) rotate(${fork})`)}>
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
          <Moving place={mechanical(({ balance }) => `translate(0 ${escape.balanceY}) rotate(${balance})`)}>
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
                <Whirling blurred={(_, { unwinding }) => unwinding} instead={<FastDisc layer={layer} inner={ratchetRadius(winding) * 0.89} outer={ratchetRadius(winding)} color="var(--color-winding)" />}>
                  <path d={ratchetPath(winding)} fillRule="evenodd" {...look} />
                </Whirling>
              </Selectable>
            </Moving>
          )}
          {only === 'ratchet' ? null : faults?.click === true ? (
            layer === 'side' ? null : (
              <g transform={`translate(${pivot[0]} ${pivot[1]})`}>
                <Selectable part="click" onSelect={onSelect}>
                  <ClickGhost path={path} width={layer === 'outline' ? 1.2 : 0.6} />
                </Selectable>
              </g>
            )
          ) : (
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
    case 'pusher':
    case 'column':
    case 'hammer':
    case 'lever':
      return <ControlPart movement={movement} part={shape.kind} layer={layer} onSelect={onSelect} />;
    case 'heart':
      return <Heart movement={movement} which={shape.which} layer={layer} onSelect={onSelect} />;
    default:
      return null;
  }
}
