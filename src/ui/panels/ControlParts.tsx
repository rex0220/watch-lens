import { memo, type ReactNode, useMemo } from 'react';
import type { MechanicalMovement } from '../../engine';
import { type ArmPaths, columnPaths, type ControlPose, controlPose, type ControlShape, controlShape, hammerPaths, heartPath, leverPaths, NOSE_RADIUS, pusherPaths, TIP_RADIUS } from '../model/control';
import type { Point } from '../model/geometry';
import { bodyKey, type ControlKey, partColor, type PartKey } from '../model/parts';
import type { Player } from '../model/player';
import { Moving } from './Moving';
import { bar, type Layer, paint, shade } from './paint';
import { Selectable, type Selecting } from './Selectable';

// ストップウォッチの、ボタンのしくみ（docs/architecture.md 5.16）。正面と立体で、同じ形を描く。

/** いまの、ボタンのしくみの姿 */
const poseOf = (shape: ControlShape, { record, pressShown }: Player): ControlPose => controlPose(shape, record.state.stopwatch?.pushes ?? 0, pressShown);
const at = ([x, y]: Point): string => `translate(${x} ${y})`;

interface ControlPartProps {
  readonly movement: MechanicalMovement;
  readonly part: ControlKey | 'pusher';
  /** 立体の図での、面・側面・輪郭。正面の図では flat */
  readonly layer: Layer | 'flat';
  /** 正面の図で、選んであるか。輪郭も描く */
  readonly chosen?: boolean;
  readonly onSelect: Selecting['onSelect'];
}

/** 支点のまわりに回る部品。腕は太い線なので、選んだときの輪郭は、下に敷いた少し太い線で出す。 */
function Arms({ paths: { arms, faces, hook }, width, layer, chosen, color }: { readonly paths: ArmPaths; readonly width: number; readonly layer: Layer | 'flat'; readonly chosen: boolean; readonly color: string }) {
  const lines = [[arms, width], [faces, 2], [hook, 2 * NOSE_RADIUS]] as const;
  const under = chosen || layer === 'outline';
  const usual = layer === 'side' ? 'side' : 'face';
  return (
    <>
      {under ? lines.map(([d, wide]) => (d === '' ? null : <path key={d} d={d} {...bar('face', color, wide + 1.6)} stroke="var(--color-ink)" />)) : null}
      {lines.map(([d, wide]) => (d === '' ? null : <path key={d} d={d} {...bar(usual, color, wide)} />))}
      {layer === 'side' ? <circle r={3} fill={shade(color, 42)} /> : <circle r={3} fill="var(--color-panel)" stroke={color} strokeWidth={1.4} />}
    </>
  );
}

/** ボタンの棒、コラムホイール、ハンマー、レバーのどれか 1 つ。押した回数だけで、姿が決まる。 */
export const ControlPart = memo(function ControlPart({ movement, part, layer, chosen = false, onSelect }: ControlPartProps) {
  const shape = controlShape(movement);
  const paths = useMemo(() => (shape === null ? null : { column: columnPaths(shape.column), hammer: hammerPaths(shape), lever: leverPaths(shape), pusher: pusherPaths(shape) }), [shape]);
  if (shape === null || paths === null) return null;
  const turning = (pivot: Point, turn: (pose: ControlPose) => number, key: ControlKey, children: ReactNode): ReactNode => (
    <Moving place={(_, player) => `${at(pivot)} rotate(${turn(poseOf(shape, player))})`}>
      <Selectable part={key} onSelect={onSelect}>
        {children}
      </Selectable>
    </Moving>
  );
  switch (part) {
    case 'pusher': {
      const color = 'var(--color-winding)';
      const usual = layer === 'side' ? 'side' : 'face';
      return layer === 'outline' ? null : (
        <Moving place={(_, player) => `translate(0 ${poseOf(shape, player).button * shape.pusher.travel})`}>
          <g data-button="" pointerEvents="none">
            <path d={paths.pusher.rod} {...bar(usual, color, 2)} />
            <path d={paths.pusher.head} {...paint(usual, color, 0.5)} />
          </g>
        </Moving>
      );
    }
    case 'column': {
      const color = 'var(--color-column)';
      const marked = chosen || layer === 'outline';
      const look = paint(layer === 'flat' ? 'face' : layer, color, 0.5);
      return turning(shape.column.center, ({ column }) => column, 'column', (
        <>
          <path d={paths.column.teeth} {...look} {...(layer === 'flat' ? { fillOpacity: 0.55 } : {})} {...(marked ? { stroke: 'var(--color-ink)', strokeWidth: 1 } : {})} />
          {layer === 'outline' ? null : <path d={paths.column.columns} fill={layer === 'side' ? shade(color, 42) : color} />}
          {layer === 'side' || layer === 'outline' ? null : <circle r={2.4} fill="var(--color-panel)" stroke={color} />}
        </>
      ));
    }
    case 'hammer':
      return turning(shape.hammer.pivot, ({ hammer }) => hammer, 'hammer', <Arms paths={paths.hammer} width={4} layer={layer} chosen={chosen} color="var(--color-hammer)" />);
    case 'lever':
      return turning(shape.lever.pivot, ({ lever }) => lever, 'lever', <Arms paths={paths.lever} width={2 * TIP_RADIUS} layer={layer} chosen={chosen} color="var(--color-lever)" />);
  }
});

interface HeartProps extends Omit<ControlPartProps, 'part'> {
  /** 0 が秒針、1 が分針 */
  readonly which: 0 | 1;
}

/** ハートカム。針と一緒に回る。 */
export const Heart = memo(function Heart({ movement, which, layer, chosen = false, onSelect }: HeartProps) {
  const shape = controlShape(movement);
  if (shape === null) return null;
  const { outward, faces } = shape.hammer;
  const { heart, body, center } = faces[which];
  const marked = chosen || layer === 'outline';
  return (
    <Moving place={({ bodies }) => `${at(center)} rotate(${bodies[body] ?? 0})`}>
      <Selectable part={bodyKey(body)} onSelect={onSelect}>
        <path d={heartPath(heart, outward)} {...paint(layer === 'flat' ? 'face' : layer, partColor(movement, bodyKey(body)), 0.4)} {...(marked ? { stroke: 'var(--color-ink)', strokeWidth: 0.9 } : {})} />
        {layer === 'side' || layer === 'outline' ? null : <circle r={1.4} fill="var(--color-panel)" />}
      </Selectable>
    </Moving>
  );
});

/** 正面の図に重ねる、ボタンのしくみの全部。奥から順に描く。 */
export function ControlParts({ movement, selected, onSelect }: Selecting & { readonly movement: MechanicalMovement }) {
  const shape = controlShape(movement);
  if (shape === null) return null;
  const shared = { movement, layer: 'flat', onSelect } as const;
  const [second, minute] = shape.hammer.faces.map(({ body }): PartKey => bodyKey(body));
  return (
    <>
      <ControlPart {...shared} part="pusher" />
      <ControlPart {...shared} part="column" chosen={selected === 'column'} />
      <Heart {...shared} which={0} chosen={selected === second} />
      <Heart {...shared} which={1} chosen={selected === minute} />
      <ControlPart {...shared} part="hammer" chosen={selected === 'hammer'} />
      <ControlPart {...shared} part="lever" chosen={selected === 'lever'} />
    </>
  );
}

/** レバーの先の、押さえた姿からのずれ。立体の図で、テンプの層まで伸ばす棒を動かすのに使う。 */
export function tipShift(movement: MechanicalMovement, player: Player): Point {
  const shape = controlShape(movement);
  if (shape === null) return [0, 0];
  const { pivot, tip } = shape.lever;
  const turn = (poseOf(shape, player).lever * Math.PI) / 180;
  const [x, y, sin, cos] = [tip[0] - pivot[0], tip[1] - pivot[1], Math.sin(turn), Math.cos(turn)];
  return [x * cos - y * sin - x, x * sin + y * cos - y];
}
