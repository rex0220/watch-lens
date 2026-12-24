import { memo, useCallback, useMemo, useRef, useState } from 'react';
import type { Body, Gear, Movement, Pose } from '../../engine';
import { usePose } from '../hooks/use-player';
import {
  balanceCenter,
  escapementScale,
  extentOf,
  gearPath,
  labelPlaces,
  LABEL_SIZE,
  mainspringPath,
  type Point,
  radiusOf,
  SCALE,
  toothPhases,
} from '../model/geometry';
import type { Text } from '../model/text';
import { EscapementParts } from './EscapementParts';
import { Moving } from './Moving';
import { Panel } from './Panel';

type Layer = keyof Text['train']['layers'];
const LAYERS: readonly Layer[] = ['main', 'escapement', 'motion', 'force', 'names'];

/** 軸の色。力の通る順に、香箱、中間の車、ガンギ車。中間の車が少なければ、後ろの色から使う。 */
function pathColors(count: number): readonly string[] {
  const between = ['extra', 'center', 'third', 'fourth'];
  const start = Math.max(0, between.length - (count - 2));
  return Array.from({ length: count }, (_, i) => {
    const name = i === 0 ? 'barrel' : i === count - 1 ? 'escape' : between[(start + i - 1) % between.length];
    return `var(--color-${name})`;
  });
}

const centerOf = ({ position }: Body): Point | null => (position === null ? null : [position.x * SCALE, position.y * SCALE]);

/** 力の道: ゼンマイの軸からテンプまでをつなぐ線。輪列が動いている間は、はっきり見せる。 */
function ForcePath({ points }: { readonly points: readonly Point[] }) {
  const line = useRef<SVGGElement>(null);
  usePose(
    useCallback(({ phase }: Pose) => line.current?.setAttribute('opacity', phase === 'impulse' || phase === 'drop' ? '1' : '0.5'), []),
  );
  return (
    <g ref={line} fill="none" stroke="var(--color-here)" strokeWidth={1.1}>
      {points.slice(1).map((to, i) => {
        const from = points[i] ?? to;
        const angle = (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;
        return (
          <g key={to.join()}>
            <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} strokeDasharray="2.2 1.4" />
            <path transform={`translate(${(from[0] + 2 * to[0]) / 3} ${(from[1] + 2 * to[1]) / 3}) rotate(${angle})`} d="M2.6 0L-2 2.2L-2 -2.2Z" fill="var(--color-here)" stroke="var(--color-panel)" strokeWidth={0.4} />
          </g>
        );
      })}
    </g>
  );
}

interface TrainViewProps {
  readonly movement: Movement;
  /** ゼンマイの力がかかっているか。切れていれば、力の道を描かない */
  readonly powered: boolean;
  readonly text: Text;
}

/** 輪列の図（UI-03）。歯車は、力の通る順に色を付ける。 */
export const TrainView = memo(function TrainView({ movement, powered, text }: TrainViewProps) {
  const t = text.train;
  const [shown, setShown] = useState<Readonly<Record<Layer, boolean>>>({ main: true, escapement: true, motion: false, force: true, names: true });
  const phases = useMemo(() => toothPhases(movement), [movement]);
  const places = useMemo(() => labelPlaces(movement, movement.path.map((index) => movement.bodies[index]?.name ?? '')), [movement]);
  const { bodies, meshes, path, springBody, escapeBody, escapement } = movement;
  const colors = pathColors(path.length);
  const extent = extentOf(movement) + 2;
  const balance = balanceCenter(movement);
  const escape = bodies[escapeBody] ? centerOf(bodies[escapeBody]) : null;

  /** 力を伝える歯車か。力の道の軸に付いていても、日の裏へつながる歯車（筒カナ）は入れない */
  const carries = (gear: Gear): boolean =>
    meshes.some(({ gears, bodies: ends }) => gears.some(({ id }) => id === gear.id) && ends.every((index) => path.includes(index)));
  const wheels = [...path, ...bodies.map(({ index }) => index).filter((index) => !path.includes(index))].flatMap((index) => {
    const body = bodies[index];
    const center = body === undefined ? null : centerOf(body);
    if (body === undefined || center === null) return [];
    const gears = body.parts.filter((part): part is Gear => part.type === 'gear').sort((a, b) => b.teeth * b.module - a.teeth * a.module);
    return gears.map((gear, order) => ({ gear, index, center, main: carries(gear), spring: index === springBody && order === 0 }));
  });
  const forcePoints = [...path.map((index) => (bodies[index] ? centerOf(bodies[index]) : null)), balance].filter((point) => point !== null);

  return (
    <Panel
      title={`${t.title}（${movement.name}）`}
      aside={
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {LAYERS.map((key) => (
            <label key={key} className="flex items-center gap-1.5 text-sm text-muted">
              <input type="checkbox" checked={shown[key]} onChange={({ target }) => setShown({ ...shown, [key]: target.checked })} className="accent-accent" />
              {t.layers[key]}
            </label>
          ))}
        </div>
      }
    >
      <svg role="img" aria-label={t.label} viewBox={`${-extent} ${-extent} ${2 * extent} ${2 * extent}`} className="mx-auto block h-auto w-full max-w-2xl">
        <circle r={extent - 0.5} fill="#2b2d3a" stroke="var(--color-line)" strokeWidth={0.6} />
        {wheels.map(({ gear, index, center, main, spring }) => {
          if (!shown[main ? 'main' : 'motion']) return null;
          const color = main ? (colors[path.indexOf(index)] ?? '') : 'var(--color-motion)';
          const large = gear.teeth > 15;
          return (
            <Moving key={gear.id} place={(pose) => `translate(${center[0]} ${center[1]}) rotate(${(pose.bodies[index] ?? 0) + (phases.get(gear.id) ?? 0)})`}>
              {/* 香箱は、中のゼンマイを見せるので抜かない */}
              <path d={gearPath(gear, gear.teeth >= 30 && !spring)} fill={color} fillOpacity={large ? 0.3 : 0.95} fillRule="evenodd" stroke={color} strokeWidth={0.35} />
              {spring ? <path d={mainspringPath(gear)} fill="none" stroke={color} strokeWidth={0.6} opacity={0.75} /> : null}
            </Moving>
          );
        })}
        {shown.escapement && escape !== null ? (
          <g transform={`translate(${escape[0]} ${escape[1]}) rotate(${escapement.direction}) scale(${escapementScale(escapement)})`}>
            <EscapementParts movement={movement} detail={false} />
          </g>
        ) : null}
        {shown.force && powered ? <ForcePath points={forcePoints} /> : null}
        {shown.names ? (
          <g fontSize={LABEL_SIZE} fontWeight={600} textAnchor="middle" stroke="#1b1c25" strokeWidth={1.3} paintOrder="stroke">
            {path.map((index, order) => {
              const place = places[order];
              const body = bodies[index];
              if (!place || body === undefined || radiusOf(body) === 0) return null;
              return (
                <text key={index} x={place[0]} y={place[1] + LABEL_SIZE * 0.36} fill={colors[order]}>
                  {body.name}
                </text>
              );
            })}
            {balance === null ? null : (
              <text x={balance[0]} y={balance[1] + 13} fill="var(--color-balance)">
                {text.escapement.balance}
              </text>
            )}
          </g>
        ) : null}
      </svg>
    </Panel>
  );
});
