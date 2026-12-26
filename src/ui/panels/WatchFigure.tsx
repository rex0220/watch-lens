import { memo, useCallback, useMemo, useRef } from 'react';
import type { Faults, MechanicalMovement, Movement, Pose, QuartzMovement } from '../../engine';
import type { Text } from '../../text';
import { usePose } from '../hooks/use-player';
import { dialOf } from '../model/dial';
import { dimensionsOf } from '../model/dimensions';
import { controlLabels } from '../model/control';
import { balanceCenter, bodyCenter, escapementScale, extentOf, gearPath, labelPlaces, LABEL_SIZE, mainspringPath, MARGIN, missingTooth, type Point, quartzLabels, radiusOf, RIM, toothPhases, topMargin } from '../model/geometry';
import { layerOfGear, type Layers, slippedAngle, slips, type View } from '../model/look';
import { currentRoute, type Flow, flowOpacity, FLOWS } from '../model/marks';
import { bodyKey, bodyOf, carriesForce, gearsOf, partColor, POWER_KEYS } from '../model/parts';
import { ControlPart, ControlParts } from './ControlParts';
import { DialFace, Hands } from './DialParts';
import { EscapementParts } from './EscapementParts';
import { GapMark } from './GapMark';
import { Moving } from './Moving';
import { PowerParts } from './PowerParts';
import { Selectable, type Selecting } from './Selectable';
import { SizeMarks } from './SizeMarks';
import { teethBlurred } from '../model/whirl';
import { Ring, ringOf, Whirling } from './Whirling';
import { WindingParts } from './WindingParts';

/** 力の道をつなぐ線。力か電気が通っている間は、はっきり見せる。 */
function ForcePath({ points, flow = 'force' }: { readonly points: readonly Point[]; readonly flow?: Flow }) {
  const line = useRef<SVGGElement>(null);
  usePose(useCallback(({ phase }: Pose) => line.current?.setAttribute('opacity', flowOpacity(flow, phase)), [flow]));
  const { color, dash } = FLOWS[flow];
  return (
    <g ref={line} data-flow={flow} pointerEvents="none" fill="none" stroke={color} strokeWidth={flow === 'force' ? 1.1 : 1.5} strokeLinecap={flow === 'force' ? 'butt' : 'round'}>
      {points.slice(1).map((to, i) => {
        const from = points[i] ?? to;
        const angle = (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;
        return (
          <g key={i}>
            <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} strokeDasharray={dash.join(' ')} />
            <path transform={`translate(${(from[0] + 2 * to[0]) / 3} ${(from[1] + 2 * to[1]) / 3}) rotate(${angle})`} d="M2.6 0L-2 2.2L-2 -2.2Z" fill={color} stroke="var(--color-panel)" strokeWidth={0.4} />
          </g>
        );
      })}
    </g>
  );
}

interface WorksProps extends Selecting {
  readonly movement: MechanicalMovement;
  readonly layers: Layers;
  readonly faults: Faults | undefined;
}

/** 機械式の、輪列の上に重ねるもの: 巻き上げ、脱進機、ボタンのしくみ */
function Works({ movement, layers, faults, selected, onSelect }: WorksProps) {
  const { springBody, escapeBody, escapement } = movement;
  const [barrel, escape] = [bodyCenter(movement, springBody), bodyCenter(movement, escapeBody)];
  return (
    <>
      {layers.winding && barrel !== null ? (
        <g transform={`translate(${barrel[0]} ${barrel[1]})`}>
          <WindingParts movement={movement} removed={faults?.click === true} selected={selected} onSelect={onSelect} />
        </g>
      ) : null}
      {layers.escapement && escape !== null ? (
        <g transform={`translate(${escape[0]} ${escape[1]}) rotate(${escapement.direction}) scale(${escapementScale(escapement)})`}>
          <EscapementParts movement={movement} detail={false} removed={faults?.fork === true} selected={selected} onSelect={onSelect} />
        </g>
      ) : null}
      {layers.control ? <ControlParts movement={movement} selected={selected} onSelect={onSelect} /> : null}
    </>
  );
}

interface NamesProps<M extends Movement> {
  readonly movement: M;
  readonly layers: Layers;
  readonly text: Text;
}

/** 名前 1 つ。y は、文字の真ん中 */
const Name = ({ at: [x, y], color, children }: { readonly at: Point; readonly color: string; readonly children: string }) => (
  <text x={x} y={y + LABEL_SIZE * 0.36} fill={color}>
    {children}
  </text>
);

function MechanicalNames({ movement, layers, text }: NamesProps<MechanicalMovement>) {
  const { path, bodies, springBody } = movement;
  const places = useMemo(
    () => labelPlaces(movement, movement.path.map((index) => text.name(movement.bodies[index]?.name ?? '')), text.winding.ratchet),
    [movement, text],
  );
  const [barrel, balance] = [bodyCenter(movement, springBody), balanceCenter(movement)];
  return (
    <>
      {path.map((index, order) => {
        const place = places[order];
        const body = bodies[index];
        if (!place || body === undefined || radiusOf(body) === 0 || !layers.main) return null;
        return (
          <Name key={index} at={place} color={partColor(movement, bodyKey(index))}>
            {text.name(body.name)}
          </Name>
        );
      })}
      {barrel === null || !layers.winding ? null : (
        <Name at={barrel} color="var(--color-winding)">
          {text.winding.ratchet}
        </Name>
      )}
      {balance === null || !layers.escapement ? null : (
        <text x={balance[0]} y={balance[1] + 13} fill="var(--color-balance)">
          {text.escapement.balance}
        </text>
      )}
      {layers.control
        ? controlLabels(movement, (key) => text.button[key]).map(({ key, at, name }) => (
            <Name key={key} at={at} color={partColor(movement, key)}>
              {name}
            </Name>
          ))
        : null}
    </>
  );
}

function QuartzNames({ movement, layers, text }: NamesProps<QuartzMovement>) {
  const { path, bodies, rotorBody } = movement;
  const nameOf = (part: (typeof POWER_KEYS)[number] | number): string => (typeof part === 'number' ? text.name(bodies[part]?.name ?? '') : text.motor.names[part]);
  const places = quartzLabels(movement, nameOf);
  return (
    <>
      {POWER_KEYS.map((key) => {
        const at = places.power.get(key);
        return at === undefined || !layers[key === 'coil' || key === 'stator' ? 'motor' : 'power'] ? null : (
          <Name key={key} at={at} color={partColor(movement, key)}>
            {nameOf(key)}
          </Name>
        );
      })}
      {path.map((index, order) => {
        const at = places.path[order];
        return !at || !(layers.main || (index === rotorBody && layers.motor)) ? null : (
          <Name key={index} at={at} color={partColor(movement, bodyKey(index))}>
            {nameOf(index)}
          </Name>
        );
      })}
    </>
  );
}

interface WatchFigureProps extends Selecting {
  readonly movement: Movement;
  readonly view: View;
  readonly layers: Layers;
  readonly faults: Faults | undefined;
  /** ゼンマイの力がかかっているか。切れていれば、力の道を描かない */
  readonly powered: boolean;
  readonly text: Text;
  readonly className: string;
}

/** 時計の図（UI-03・UI-09）。文字盤の側から見て描く。歯車は、力の通る順に色を付ける。 */
export const WatchFigure = memo(function WatchFigure({ movement, view, layers, faults, powered, text, className, selected, onSelect }: WatchFigureProps) {
  const phases = useMemo(() => toothPhases(movement), [movement]);
  const dial = useMemo(() => dialOf(movement), [movement]);
  const missing = useMemo(() => missingTooth(movement, faults, phases), [movement, faults, phases]);
  const { bodies, path } = movement;
  const springBody = movement.kind === 'quartz' ? null : movement.springBody;
  const extent = extentOf(movement);
  const [frame, top] = [extent * MARGIN, extent * topMargin(movement)];

  const wheels = [...path, ...bodies.map(({ index }) => index).filter((index) => !path.includes(index))].flatMap((index) => {
    const body = bodies[index];
    const center = bodyCenter(movement, index);
    if (body === undefined || center === null) return [];
    const gears = [...gearsOf(body)].sort((a, b) => b.teeth * b.module - a.teeth * a.module);
    return gears.map((gear, order) => ({ gear, index, center, main: carriesForce(movement, gear), layer: layerOfGear(movement, gear), spring: index === springBody && order === 0 }));
  });
  // アンクルが無ければ、力はガンギ車で終わる。クオーツでは、分針の車で終わる
  const forcePoints = [...path.map((index) => bodyCenter(movement, index)), movement.kind === 'quartz' || faults?.fork === true ? null : balanceCenter(movement)].filter((point) => point !== null);
  const pathOf = (gear: (typeof wheels)[number]['gear'], spring: boolean): string => gearPath(gear, gear.teeth >= 30 && !spring, missing?.gear === gear.id ? missing.index : null);
  const chosen = selected === null ? null : bodyOf(movement, selected);
  const train = view !== 'dial';

  return (
    <svg role="img" aria-label={text.watch.labels[view]} viewBox={`${-frame} ${-top} ${2 * frame} ${frame + top}`} className={className}>
      {train ? (
        <>
          <circle r={extent * RIM} fill="#2b2d3a" stroke="var(--color-line)" strokeWidth={0.6} />
          {movement.kind === 'quartz' ? <PowerParts movement={movement} layers={layers} selected={selected} onSelect={onSelect} /> : null}
          {wheels.map(({ gear, index, center, main, layer, spring }) => {
            if (!layers[layer]) return null;
            const color = main ? partColor(movement, bodyKey(index)) : 'var(--color-motion)';
            // 香箱は、中のゼンマイを見せるので抜かない
            const shape = pathOf(gear, spring);
            return (
              <Moving key={gear.id} place={(pose, { handsShown }) => `translate(${center[0]} ${center[1]}) rotate(${(pose.bodies[index] ?? 0) + slippedAngle(movement, gear, index, handsShown) + (phases.get(gear.id) ?? 0)})`}>
                <Selectable part={bodyKey(index)} onSelect={onSelect}>
                  <Whirling blurred={(pose, player) => teethBlurred(movement, index, gear.teeth, pose, player, slips(movement, gear))} instead={<Ring {...ringOf(gear)} color={color} />}>
                    <path d={shape} fill={color} fillOpacity={gear.teeth > 15 ? 0.3 : 0.95} fillRule="evenodd" stroke={color} strokeWidth={0.35} />
                    {spring ? <path d={mainspringPath(gear)} fill="none" stroke={color} strokeWidth={0.6} opacity={0.75} /> : null}
                    {layers.names && missing?.gear === gear.id ? <GapMark gear={gear} index={missing.index} /> : null}
                  </Whirling>
                </Selectable>
              </Moving>
            );
          })}
          {movement.kind === 'quartz' ? null : <Works movement={movement} layers={layers} faults={faults} selected={selected} onSelect={onSelect} />}
          {/* 選んだ軸の輪郭は、ほかの歯車に隠れないように、上に重ねる */}
          {wheels
            .filter(({ index, layer }) => index === chosen?.index && layers[layer])
            .map(({ gear, index, center, spring }) => (
              <Moving key={gear.id} place={(pose, { handsShown }) => `translate(${center[0]} ${center[1]}) rotate(${(pose.bodies[index] ?? 0) + slippedAngle(movement, gear, index, handsShown) + (phases.get(gear.id) ?? 0)})`}>
                <g data-outline={gear.id} pointerEvents="none" fill="none" stroke="var(--color-ink)" strokeWidth={0.9}>
                  <Whirling blurred={(pose, player) => teethBlurred(movement, index, gear.teeth, pose, player, slips(movement, gear))} instead={<circle r={ringOf(gear).outer} />}>
                    <path d={pathOf(gear, spring)} />
                  </Whirling>
                </g>
              </Moving>
            ))}
          {layers.force && powered ? <ForcePath points={forcePoints} /> : null}
          {layers.force && movement.kind === 'quartz' ? <ForcePath flow="current" points={currentRoute(movement, { power: 0 }).map(({ at }) => at)} /> : null}
        </>
      ) : movement.kind === 'quartz' ? null : (
        <ControlPart movement={movement} part="pusher" layer="flat" onSelect={null} />
      )}
      {view === 'train' ? null : (
        <>
          <DialFace dial={dial} movement={movement} solid={!train} text={text} />
          <Hands dial={dial} movement={movement} solid={!train} />
        </>
      )}
      {train && layers.names ? (
        <g pointerEvents="none" fontSize={LABEL_SIZE} fontWeight={600} textAnchor="middle" stroke="#1b1c25" strokeWidth={1.3} paintOrder="stroke">
          {movement.kind === 'quartz' ? <QuartzNames movement={movement} layers={layers} text={text} /> : <MechanicalNames movement={movement} layers={layers} text={text} />}
        </g>
      ) : null}
      {train && layers.sizes && selected !== null ? <SizeMarks dimensions={dimensionsOf(movement, selected, layers)} /> : null}
    </svg>
  );
});
