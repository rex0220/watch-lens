import { Fragment, memo, type ReactNode, useMemo } from 'react';
import type { Faults, MechanicalMovement, Movement } from '../../engine';
import type { Text } from '../../text';
import { type Turn, useDrag, useShown } from '../hooks/use-orbit';
import { useSize } from '../hooks/use-size';
import { TIP_RADIUS } from '../model/control';
import { dialOf } from '../model/dial';
import type { Layers, View } from '../model/look';
import { frameOf } from '../model/marks';
import { planeAt, project, THICKNESS } from '../model/orbit';
import { bodyKey, partColor, type PartKey } from '../model/parts';
import { type Floor, floorsOf, type MechanicalStack, type Rod, type Slab, type Stack, stackOf } from '../model/stack';
import { tipShift } from './ControlParts';
import { Moving } from './Moving';
import { shade } from './paint';
import type { Selecting } from './Selectable';
import { SolidMarks } from './SolidMarks';
import { JewelPin, SlabParts } from './SolidParts';

// 時計の図の「立体」と「分解」（UI-12・docs/architecture.md 5.15）。
// 平たい部品を、高さごとの行列で写し、奥から順に描く。動く部品は transform だけを書き換える（AD-14）。

/** 側面を、何枚に分けて描くか */
const SLICES = 5;
/** 部品の厚み（歯車に対する比）。書いていないものは、厚みを描かない */
const THICK: Partial<Record<Slab['shape']['kind'], number>> = { gear: 1, 'escape-wheel': 0.7, fork: 0.7, roller: 0.7, balance: 0.85, ratchet: 0.6, column: 0.8, hammer: 0.5, lever: 0.5, heart: 0.8, pusher: 0.4, battery: 1.6, crystal: 0.9, circuit: 0.3, coil: 1.2, stator: 0.4, magnet: 1 };

interface PlaneProps {
  readonly turn: Turn;
  readonly level: number;
  /** 層の真ん中からの高さ（図の長さ） */
  readonly lift?: number;
  readonly children: ReactNode;
}

/** 文字盤と平行な面。向きが変わると、行列だけを書き換える。 */
function Plane({ turn, level, lift = 0, children }: PlaneProps) {
  const { lens, orbit } = useShown(turn, (shown) => shown);
  return <g transform={planeAt(lens, level * orbit.gap + lift)}>{children}</g>;
}

/** 軸。層と層の間ごとに切ってある。 */
function Rods({ turn, movement, rods }: { readonly turn: Turn; readonly movement: Movement; readonly rods: readonly Rod[] }) {
  const { lens, orbit } = useShown(turn, (shown) => shown);
  return (
    <g pointerEvents="none">
      {rods.map(({ key, at, from, to, part }) => {
        const half = from === to ? THICKNESS / 2 : 0;
        const [p, q] = [project(lens, at, from * orbit.gap - half), project(lens, at, to * orbit.gap + half)];
        const line = <line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke={shade(partColor(movement, part), 78)} strokeWidth={part === 'balance' ? 1.6 : part === 'lever' ? 2 * TIP_RADIUS : 2.2} />;
        // レバーの先は、レバーと一緒に動く
        return part === 'lever' && movement.kind === 'mechanical' ? (
          <Moving key={key} place={(_, player) => `translate(${project(lens, tipShift(movement, player), 0).join(' ')})`}>
            {line}
          </Moving>
        ) : (
          <Fragment key={key}>{line}</Fragment>
        );
      })}
    </g>
  );
}

/** 振り石の側面。振り座から、アンクルの層まで伸びる */
function Pin({ turn, movement, stack: { roller, fork }, onSelect }: { readonly turn: Turn; readonly movement: MechanicalMovement; readonly stack: MechanicalStack; readonly onSelect: Selecting['onSelect'] }) {
  const { lens, orbit } = useShown(turn, (shown) => shown);
  return <JewelPin movement={movement} lens={lens} from={roller * orbit.gap} to={fork * orbit.gap} onSelect={onSelect} />;
}

/** 選んだ部品の輪郭を描く部品か */
function chosen({ shape }: Slab, selected: PartKey, movement: Movement): boolean {
  switch (shape.kind) {
    case 'gear':
      return selected === bodyKey(shape.body);
    case 'escape-wheel':
      return movement.kind === 'mechanical' && selected === bodyKey(movement.escapeBody);
    case 'magnet':
      return movement.kind === 'quartz' && selected === bodyKey(movement.rotorBody);
    case 'ratchet':
      return selected === 'ratchet' || selected === 'click';
    case 'heart':
      return selected === bodyKey(shape.body);
    default:
      return shape.kind === selected;
  }
}

interface SolidFigureProps extends Selecting {
  readonly movement: Movement;
  readonly turn: Turn;
  readonly view: Exclude<View, 'dial'>;
  readonly layers: Layers;
  readonly faults: Faults | undefined;
  readonly powered: boolean;
  /** タッチで上下に引いたとき、ページを送るか */
  readonly upright: boolean;
  readonly text: Text;
  readonly className: string;
}

export const SolidFigure = memo(function SolidFigure({ movement, turn, view, layers, faults, powered, upright, text, className, selected, onSelect }: SolidFigureProps) {
  const stance = useShown(turn, (shown) => shown.stance);
  const back = useShown(turn, (shown) => shown.back);
  const [size, measure] = useSize();
  const drag = useDrag(turn, upright, onSelect);
  const faced = view !== 'train';
  const stack = useMemo(() => stackOf(movement), [movement]);
  const dial = useMemo(() => dialOf(movement), [movement]);
  const floors = useMemo(() => floorsOf(movement, stack, layers, faced), [movement, stack, layers, faced]);
  /** 見ている側へ向かう高さの向き */
  const near = back ? -1 : 1;

  const floorParts = ({ level, slabs, rods }: Floor): ReactNode => {
    const shared = { movement, faults, dial, text, onSelect, marked: layers.names };
    const pin = movement.kind === 'mechanical' && stack.kind === 'mechanical' && slabs.some(({ shape }) => shape.kind === 'jewel') ? <Pin turn={turn} movement={movement} stack={stack} onSelect={onSelect} /> : null;
    return (
      <g data-level={level}>
        {/* 振り石は、アンクルより奥の振り座から伸びる。裏からは、アンクルの手前に見える */}
        {back ? null : pin}
        {/* 層の側面をすべて描いてから、表の面を描く。噛み合う相手の側面が、手前の歯車の面にかからない */}
        <g data-layer="side">
          {Array.from({ length: SLICES }, (_, i) =>
            slabs.map(({ key, shape }) => {
              const thick = (THICK[shape.kind] ?? 0) * THICKNESS;
              return thick === 0 ? null : (
                <Plane key={`${key}/${i}`} turn={turn} level={level} lift={near * thick * (i / SLICES - 0.5)}>
                  <SlabParts {...shared} shape={shape} layer="side" />
                </Plane>
              );
            }),
          )}
        </g>
        <Rods turn={turn} movement={movement} rods={rods} />
        <g data-layer="face">
          {slabs.map(({ key, shape }) => (
            <Plane key={key} turn={turn} level={level} lift={(near * (THICK[shape.kind] ?? 0) * THICKNESS) / 2}>
              {/* 裏から見えるのは、振り石の先ではなく、側面の端 */}
              <SlabParts {...shared} shape={shape} layer={back && shape.kind === 'jewel' ? 'side' : 'face'} />
            </Plane>
          ))}
        </g>
        {back ? pin : null}
      </g>
    );
  };
  // 奥から描く。裏から見るときは、逆の順
  const rows = floors.flatMap((floor) => [
    <Fragment key={floor.level}>{floorParts(floor)}</Fragment>,
    <Rods key={`${floor.level}>`} turn={turn} movement={movement} rods={floor.above} />,
  ]);
  if (back) rows.reverse();

  return (
    <Canvas turn={turn} movement={movement} stack={stack} faced={faced} label={text.watch.stanceLabels[stance]} className={className} measure={measure} drag={drag}>
      {rows}
      {selected === null
        ? null
        : floors.flatMap(({ level, slabs }) =>
            slabs
              .filter((slab) => chosen(slab, selected, movement))
              .map(({ key, shape }) => (
                <Plane key={`outline-${key}`} turn={turn} level={level} lift={(near * (THICK[shape.kind] ?? 0) * THICKNESS) / 2}>
                  <g data-outline={key} pointerEvents="none">
                    <SlabParts movement={movement} faults={faults} dial={dial} text={text} onSelect={null} shape={shape} layer="outline" only={selected} />
                  </g>
                </Plane>
              )),
          )}
      {size === null ? null : (
        <SolidMarks movement={movement} stack={stack} floors={floors} faced={faced} layers={layers} faults={faults} powered={powered} selected={selected} size={size} turn={turn} text={text} />
      )}
    </Canvas>
  );
});

interface CanvasProps {
  readonly turn: Turn;
  readonly movement: Movement;
  readonly stack: Stack;
  readonly faced: boolean;
  readonly label: string;
  readonly className: string;
  readonly measure: ReturnType<typeof useSize>[1];
  readonly drag: ReturnType<typeof useDrag>;
  readonly children: ReactNode;
}

/** 図の枠。向きに合わせて、図の全体が入るようにする。 */
function Canvas({ turn, movement, stack, faced, label, className, measure, drag, children }: CanvasProps) {
  const { lens, orbit } = useShown(turn, (shown) => shown);
  const { x, y, width, height } = frameOf(movement, stack, faced, lens, orbit.gap);
  return (
    <svg ref={measure} role="img" aria-label={label} viewBox={`${x} ${y} ${width} ${height}`} className={`cursor-grab select-none active:cursor-grabbing ${className}`} {...drag}>
      {children}
    </svg>
  );
}
