import { type ReactNode, useCallback, useMemo, useRef } from 'react';
import type { Faults, Movement, Pose } from '../../engine';
import type { Text } from '../../text';
import { type Turn, useShown } from '../hooks/use-orbit';
import { usePose } from '../hooks/use-player';
import { placeCallouts } from '../model/callouts';
import { dimensionsOf } from '../model/dimensions';
import { LABEL_SIZE } from '../model/geometry';
import type { Layers } from '../model/look';
import { forceRoute, frameOf, letteringOf, namedDiscs, ROOM_FOR_NAMES, routePaths, type Size, sizeLines } from '../model/marks';
import { planeAt } from '../model/orbit';
import { bodyOf, partColor, type PartKey, shownName } from '../model/parts';
import type { Floor, Stack } from '../model/stack';

// 「立体」と「分解」の図に重ねる、力の道・寸法・名前（docs/architecture.md 5.15）。どれも、向きが変わるたびに描き直す。

const CAPTION = { fontWeight: 600, textAnchor: 'middle', stroke: '#1b1c25', paintOrder: 'stroke' } as const;

/** 力の道。輪列が動いている間は、はっきり見せる（4.7）。 */
function Force({ children }: { readonly children: ReactNode }) {
  const line = useRef<SVGGElement>(null);
  usePose(useCallback(({ phase }: Pose) => line.current?.setAttribute('opacity', phase === 'impulse' || phase === 'drop' ? '1' : '0.5'), []));
  return (
    <g ref={line} data-force="">
      {children}
    </g>
  );
}

interface SolidMarksProps {
  readonly movement: Movement;
  readonly stack: Stack;
  readonly floors: readonly Floor[];
  readonly faced: boolean;
  readonly layers: Layers;
  readonly faults: Faults | undefined;
  readonly powered: boolean;
  readonly selected: PartKey | null;
  readonly size: Size;
  readonly turn: Turn;
  readonly text: Text;
}

export function SolidMarks({ movement, stack, floors, faced, layers, faults, powered, selected, size, turn, text }: SolidMarksProps) {
  const { lens, orbit, turning } = useShown(turn, (shown) => shown);
  const { gap } = orbit;
  const route = useMemo(() => forceRoute(movement, stack, faults), [movement, stack, faults]);
  const { seen, letter } = letteringOf(movement, frameOf(movement, stack, faced, lens, gap), size);
  const unit = letter / LABEL_SIZE;
  const dimensions = layers.sizes && selected !== null ? dimensionsOf(movement, selected, layers) : null;
  const lines = dimensions === null ? [] : sizeLines(dimensions, stack, lens, gap, seen, letter);
  const { tags, discs } = namedDiscs(movement, floors, gap, (part) => shownName(movement, part, text, faults));
  const callouts = layers.names && !turning && Math.min(size.width, size.height) >= ROOM_FOR_NAMES ? placeCallouts(tags, discs, { lens, frame: seen, size: letter, taken: lines }) : [];
  const { line, arrows } = routePaths(route, lens, gap, unit);
  const round = dimensions?.diameter ?? null;
  return (
    <g pointerEvents="none">
      {layers.force && powered ? (
        <Force>
          <path d={line} fill="none" stroke="var(--color-here)" strokeWidth={1.1 * unit} strokeDasharray={`${2.2 * unit} ${1.4 * unit}`} />
          <path d={arrows} fill="var(--color-here)" stroke="var(--color-panel)" strokeWidth={0.4 * unit} />
        </Force>
      ) : null}
      {round === null ? null : (
        <g transform={planeAt(lens, (stack.wheels.get(round.wheel) ?? 0) * gap)}>
          <circle cx={round.center[0]} cy={round.center[1]} r={round.radius} fill="none" stroke="var(--color-ink)" strokeWidth={0.5 * unit} strokeDasharray={`${2 * unit} ${1.4 * unit}`} />
        </g>
      )}
      {lines.map(({ key, text: caption, from, to, at }) => (
        <g key={key} data-size={key === 'diameter' ? 'diameter' : 'distance'}>
          <line
            x1={from[0]}
            y1={from[1]}
            x2={to[0]}
            y2={to[1]}
            stroke="var(--color-ink)"
            strokeWidth={(key === 'diameter' ? 0.6 : 0.9) * unit}
            strokeLinecap="round"
            strokeDasharray={key === 'diameter' ? undefined : `${0.6 * unit} ${1.6 * unit}`}
          />
          <text x={at[0]} y={at[1] + letter * 0.36} fontSize={letter * 0.94} strokeWidth={1.3 * unit} fill={key === 'diameter' ? 'var(--color-ink)' : 'var(--color-here)'} {...CAPTION}>
            {caption}
          </text>
        </g>
      ))}
      {callouts.map(({ key, text: name, at, rim, end }) => {
        const part = tags.find((tag) => tag.key === key)?.part ?? 'balance';
        const color = partColor(movement, part);
        return (
          <g key={key} data-name={bodyOf(movement, part)?.name ?? part}>
            <line x1={rim[0]} y1={rim[1]} x2={end[0]} y2={end[1]} stroke={color} strokeWidth={0.6 * unit} />
            <circle cx={rim[0]} cy={rim[1]} r={0.8 * unit} fill={color} />
            <text x={at[0]} y={at[1] + letter * 0.36} fontSize={letter} strokeWidth={1.3 * unit} fill={color} {...CAPTION}>
              {name}
            </text>
          </g>
        );
      })}
    </g>
  );
}
