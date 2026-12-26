import { memo, useCallback, useMemo, useRef } from 'react';
import type { Pose, QuartzMovement } from '../../engine';
import type { Text } from '../../text';
import { digits, fixed } from '../../text/format';
import { usePose } from '../hooks/use-player';
import { CLOSEUP, closeupStator, type Lamp, lampsAt, magnetAngle, PLOT, plotAt, plotPath, STAGES, turned, WAVE, waveOf } from '../model/motor';
import { bodyKey, type PartKey } from '../model/parts';
import type { Player } from '../model/player';
import { FIGURE_LABEL } from './EscapementFigure';
import { Moving, quartz } from './Moving';
import { forkPath, Magnet, windings } from './PowerParts';
import { Selectable, type Selecting } from './Selectable';

// クオーツのモーターの拡大図（docs/architecture.md 5.21）。脱進機の拡大図の代わりに出す。大きさの比を変えた模式図で、横は -125 から 125。

/** 灯りの間隔、大きさ、左上 */
const LAMP = { step: 13.7, width: 11.4, height: 14, left: -84, top: 18 } as const;
/** これより弱い電流では、磁力の矢印を出さない（A） */
const FAINT = 4e-6;

/** 水晶の振動を 2 で割る段ごとの灯り。塗る・枠だけ・斜線の、形でも見分けられるようにする。 */
function Lamps({ movement }: { readonly movement: QuartzMovement }) {
  const group = useRef<SVGGElement>(null);
  const { frequency } = movement.motor.crystal;
  usePose(
    useCallback(
      (pose: Pose, { tempo, interval }: Player) => {
        const { current } = group;
        if (current === null || pose.kind !== 'quartz') return;
        for (const [stage, lamp] of lampsAt(pose.count, tempo * interval * frequency).entries()) {
          const each = current.children[stage];
          if (each?.getAttribute('data-lamp') === lamp) continue;
          each?.setAttribute('data-lamp', lamp);
          const show = (part: number, when: Lamp): void => each?.children[part]?.setAttribute('display', lamp === when ? 'inline' : 'none');
          show(1, 'on');
          show(2, 'blurred');
        }
      },
      [frequency],
    ),
  );
  const { width, height } = LAMP;
  const frame = { width, height, rx: 2 };
  return (
    <g ref={group}>
      {Array.from({ length: STAGES }, (_, stage) => (
        <g key={stage} transform={`translate(${LAMP.left + LAMP.step * stage} ${LAMP.top})`}>
          <rect {...frame} fill="var(--color-raised)" stroke="var(--color-circuit)" strokeWidth={0.7} strokeOpacity={0.7} />
          <rect {...frame} fill="var(--color-circuit)" display="none" />
          <path d={`M1 ${height - 4}L${width - 4} 1M1.5 ${height - 0.5}L${width - 0.5} 1.5M5 ${height - 0.5}L${width - 0.5} 5.5`} stroke="var(--color-circuit)" strokeWidth={1.1} opacity={0.65} display="none" />
        </g>
      ))}
    </g>
  );
}

/** 磁力の向き。電流の向きで入れ替わる。FAINT より弱ければ、流れていても省く。 */
function FieldArrows() {
  const group = useRef<SVGGElement>(null);
  usePose(
    useCallback((pose: Pose) => {
      if (group.current === null || pose.kind !== 'quartz') return;
      const strength = Math.abs(pose.current);
      group.current.setAttribute('opacity', strength < FAINT ? '0' : fixed(Math.min(1, 0.4 + strength / 4e-4), 2));
      // 正の電流では、コイルの中を左から右へ通り、右の腕を下り、左の腕を上る
      for (const [i, arrow] of [...group.current.children].entries()) arrow.setAttribute('transform', `translate(${i === 0 ? -93 : 93} 114) scale(1 ${(i === 0 ? -1 : 1) * (pose.current < 0 ? -1 : 1)})`);
    }, []),
  );
  return (
    <g ref={group} data-field="" pointerEvents="none" fill="var(--color-here)" stroke="var(--color-here)">
      {[0, 1].map((side) => (
        <g key={side}>
          <path d="M0 -26V18" strokeWidth={2.4} />
          <path d="M0 28L-5.5 16H5.5Z" stroke="none" />
        </g>
      ))}
    </g>
  );
}

/** N と S の字。磁石と一緒に回るが、字は立てたまま */
function Poles({ movement }: { readonly movement: QuartzMovement }) {
  const { center, radius } = CLOSEUP.rotor;
  return (['N', 'S'] as const).map((pole, i) => (
    <Moving
      key={pole}
      place={quartz((pose) => {
        const [x, y] = turned([radius * 0.56, 0], magnetAngle(movement, pose) + 180 * i);
        return `translate(${center[0] + x} ${center[1] + y})`;
      })}
    >
      <text y={5} fontSize={14} fontWeight={700} textAnchor="middle" fill="var(--color-canvas)" pointerEvents="none">
        {pole}
      </text>
    </Moving>
  ));
}

/** 電流と、ローターの回った角度。 */
function Readouts({ text }: { readonly text: Text }) {
  const current = useRef<SVGTextElement>(null);
  const angle = useRef<SVGTextElement>(null);
  usePose(
    useCallback(
      (pose: Pose) => {
        if (current.current === null || angle.current === null || pose.kind !== 'quartz') return;
        current.current.textContent = text.motor.current(`${fixed(pose.current * 1e6, 0)} µA`);
        angle.current.textContent = text.motor.turned(fixed(pose.moved, 0));
      },
      [text],
    ),
  );
  return (
    <>
      <text ref={current} x={-121} y={182} fill="var(--color-coil)" {...FIGURE_LABEL} />
      <text ref={angle} x={121} y={182} textAnchor="end" fill="var(--color-rotor)" {...FIGURE_LABEL} />
    </>
  );
}

/** コイルの電流の線（QTZ-06）。上が、パルスの向き。向きの合わないパルスの線を、破線で重ねる。 */
function CurrentPlot({ movement, text }: { readonly movement: QuartzMovement; readonly text: Text }) {
  const { battery, rotor, circuit, crystal } = movement.motor;
  const t = text.motor;
  const [solid, dashed] = useMemo(() => {
    const push = { voltage: battery.voltage, load: rotor.load };
    return [true, false].map((aligned) => plotPath(waveOf(movement, { ...push, aligned })));
  }, [movement, battery, rotor]);
  const dot = useRef<SVGCircleElement>(null);
  usePose(
    useCallback((pose: Pose, player: Player) => {
      if (dot.current === null || pose.kind !== 'quartz' || player.kind !== 'quartz') return;
      const { segments, start } = player.beat;
      const at = player.seconds - (segments[1]?.from ?? 0);
      const seen = at >= 0 && at <= WAVE;
      dot.current.setAttribute('display', seen ? 'inline' : 'none');
      if (!seen) return;
      const [x, y] = plotAt({ at, current: pose.current * (start.quartz?.polarity ?? 1) });
      dot.current.setAttribute('cx', x.toFixed(2));
      dot.current.setAttribute('cy', y.toFixed(2));
    }, []),
  );
  const width = circuit.pulse / crystal.frequency;
  const [end] = plotAt({ at: width, current: 0 });
  const { left, right, zero, top } = PLOT;
  const bottom = zero + 7;
  const tick = { y: bottom + 11, fill: 'var(--color-muted)', ...FIGURE_LABEL };
  return (
    <g pointerEvents="none">
      <text x={-121} y={203} fill="var(--color-coil)" {...FIGURE_LABEL}>
        {t.wave}
      </text>
      <text x={right} y={203} textAnchor="end" fill="var(--color-muted)" {...FIGURE_LABEL}>
        {t.waveUp}
      </text>
      <rect x={left} y={top - 5} width={end - left} height={bottom - top + 5} fill="var(--color-here)" opacity={0.1} />
      <path d={`M${left} ${zero}H${right}M${left} ${top - 5}V${bottom}M${left - 3} ${top}H${left}`} fill="none" stroke="var(--color-line)" strokeWidth={0.8} />
      <path data-wave="dashed" d={dashed} fill="none" stroke="var(--color-motion)" strokeWidth={1.2} strokeDasharray="3 2.4" />
      <path data-wave="solid" d={solid} fill="none" stroke="var(--color-coil)" strokeWidth={1.9} strokeLinejoin="round" />
      <circle ref={dot} r={3.2} fill="var(--color-ink)" />
      <text x={left - 4} y={top + 4} textAnchor="end" fill="var(--color-muted)" {...FIGURE_LABEL}>
        500
      </text>
      <text x={left - 4} y={zero + 4} textAnchor="end" fill="var(--color-muted)" {...FIGURE_LABEL}>
        0
      </text>
      <text x={right} y={top + 6} textAnchor="end" fill="var(--color-coil)" {...FIGURE_LABEL}>
        {t.solid}
      </text>
      <text x={right} y={top + 19} textAnchor="end" fill="var(--color-motion)" {...FIGURE_LABEL}>
        {t.dashed}
      </text>
      <text x={end} textAnchor="middle" {...tick}>
        {t.milliseconds(digits(width * 1000, 2))}
      </text>
      <text x={right} textAnchor="end" {...tick}>
        {t.milliseconds(digits(WAVE * 1000, 2))}
      </text>
    </g>
  );
}

interface MotorFigureProps extends Selecting {
  readonly movement: QuartzMovement;
  /** 「眺める」か。数値と電流の線を出さない（UI-11） */
  readonly plain: boolean;
  readonly text: Text;
  readonly className: string;
}

/** モーターの拡大図（QTZ-06）: 水晶と 15 段の灯り、コイルと磁力の向き、ステーターとローター、電流の線。 */
export const MotorFigure = memo(function MotorFigure({ movement, plain, text, className, selected, onSelect }: MotorFigureProps) {
  const t = text.motor;
  const stator = useMemo(() => closeupStator(movement), [movement]);
  const { coil, rotor } = CLOSEUP;
  const rotorKey = bodyKey(movement.rotorBody);
  const edge = (key: PartKey, usual: string, width: number) => (selected === key ? { stroke: 'var(--color-ink)', strokeWidth: width + 1.4 } : { stroke: usual, strokeWidth: width });
  const [lampsEnd, lampsBottom] = [LAMP.left + LAMP.step * STAGES - (LAMP.step - LAMP.width), LAMP.top + LAMP.height];
  const middle = LAMP.top + LAMP.height / 2;
  return (
    <svg role="img" aria-label={t.label} viewBox={`-125 0 250 ${plain ? 190 : 276}`} className={className}>
      <path d={`M-93 ${middle}H${LAMP.left}`} stroke="var(--color-coil)" strokeWidth={1} />
      <Selectable part="crystal" onSelect={onSelect}>
        <g transform={`translate(-107 ${middle})`}>
          <rect x={-14} y={-6.5} width={28} height={13} rx={6.5} fill="var(--color-crystal)" fillOpacity={0.2} {...edge('crystal', 'var(--color-crystal)', 0.8)} />
          <path d={forkPath(28, 13)} fill="none" stroke="var(--color-crystal)" strokeWidth={1.2} />
        </g>
      </Selectable>
      <Selectable part="circuit" onSelect={onSelect}>
        <title>{t.lampNote}</title>
        {/* すき間を押しても選べるように、下に敷く */}
        <rect x={LAMP.left - 2} y={LAMP.top - 2} width={lampsEnd - LAMP.left + 4} height={LAMP.height + 4} rx={3} fill="var(--color-circuit)" fillOpacity={0.08} {...(selected === 'circuit' ? { stroke: 'var(--color-ink)', strokeWidth: 1.4 } : {})} />
        <Lamps movement={movement} />
      </Selectable>
      <text x={-121} y={12} fill="var(--color-crystal)" {...FIGURE_LABEL}>
        {t.names.crystal}
      </text>
      <text x={LAMP.left + 10} y={12} fill="var(--color-circuit)" {...FIGURE_LABEL}>
        {plain ? t.names.circuit : `${t.names.circuit}${text.lang === 'ja' ? '　' : ': '}${t.stages(STAGES)}`}
      </text>
      {plain ? null : (
        <>
          <text x={-121} y={45} fill="var(--color-muted)" {...FIGURE_LABEL}>
            {t.vibrations(movement.motor.crystal.frequency.toLocaleString('en-US'))}
          </text>
          <text x={106} y={45} textAnchor="end" fill="var(--color-muted)" {...FIGURE_LABEL}>
            {t.perSecond}
          </text>
        </>
      )}
      <Selectable part="stator" onSelect={onSelect}>
        <path d={stator} fillRule="evenodd" fill="var(--color-stator)" fillOpacity={0.28} strokeLinejoin="round" {...edge('stator', 'var(--color-stator)', 0.9)} />
      </Selectable>
      {/* コイルの両端は、回路につながる */}
      <path d={`M117 ${lampsBottom}V66H${coil.right}M111 ${lampsBottom}V50H-116V66H${coil.left}`} pointerEvents="none" fill="none" stroke="var(--color-coil)" strokeWidth={1} />
      <Selectable part="coil" onSelect={onSelect}>
        <rect x={coil.left} y={coil.top} width={coil.right - coil.left} height={coil.bottom - coil.top} rx={3} fill="var(--color-panel)" />
        <rect x={coil.left} y={coil.top} width={coil.right - coil.left} height={coil.bottom - coil.top} rx={3} fill="var(--color-coil)" fillOpacity={0.3} {...edge('coil', 'var(--color-coil)', 0.9)} />
        <path transform={`translate(0 ${(coil.top + coil.bottom) / 2})`} d={windings(coil.right - coil.left, coil.bottom - coil.top - 2, 3.2)} stroke="var(--color-coil)" strokeWidth={0.9} opacity={0.75} />
      </Selectable>
      <FieldArrows />
      <Moving place={quartz((pose) => `translate(${rotor.center[0]} ${rotor.center[1]}) rotate(${magnetAngle(movement, pose)})`)}>
        <Selectable part={rotorKey} onSelect={onSelect}>
          <Magnet radius={rotor.radius} />
          <circle r={3} fill="var(--color-panel)" />
          {selected === rotorKey ? <circle r={rotor.radius} fill="none" stroke="var(--color-ink)" strokeWidth={3} /> : null}
        </Selectable>
      </Moving>
      <Poles movement={movement} />
      <text y={(coil.top + coil.bottom) / 2 + 4} textAnchor="middle" fill="var(--color-coil)" {...FIGURE_LABEL}>
        {t.names.coil}
      </text>
      <text x={-60} y={162} textAnchor="middle" fill="var(--color-stator)" {...FIGURE_LABEL}>
        {t.names.stator}
      </text>
      <text y={182} textAnchor="middle" fill="var(--color-rotor)" {...FIGURE_LABEL}>
        {t.rotor}
      </text>
      {plain ? null : (
        <>
          <Readouts text={text} />
          <CurrentPlot movement={movement} text={text} />
        </>
      )}
    </svg>
  );
});
