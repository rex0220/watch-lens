import { memo, useMemo } from 'react';
import type { QuartzMovement } from '../../engine';
import type { Layers } from '../model/look';
import { type Box, magnetAngle, type MotorShape, motorShape } from '../model/motor';
import { bodyKey, type PowerKey } from '../model/parts';
import { Moving, quartz } from './Moving';
import { type Layer, paint } from './paint';
import { Selectable, type Selecting } from './Selectable';

// クオーツの、電気の部品とモーター（docs/architecture.md 5.21）。正面と立体で、同じ形を描く。

const at = ([x, y]: readonly [number, number]): string => `translate(${x} ${y})`;
const placed = ({ center, angle }: Box): string => `${at(center)} rotate(${angle})`;

interface MagnetProps {
  readonly radius: number;
  /** N 極の側に、白い丸を付けるか。字を入れられない時計の図で、色のほかでも向きが分かるように（UI-06） */
  readonly marked?: boolean;
}

/** ローターの磁石。N 極が、図の右を向く姿 */
export function Magnet({ radius: r, marked = false }: MagnetProps) {
  return (
    <>
      <path d={`M0 ${-r}A${r} ${r} 0 0 1 0 ${r}Z`} fill="var(--color-north)" />
      <path d={`M0 ${-r}A${r} ${r} 0 0 0 0 ${r}Z`} fill="var(--color-south)" />
      <circle r={r} fill="none" stroke="var(--color-ink)" strokeWidth={Math.max(0.4, r * 0.05)} />
      {/* 上に重なるカナ（歯先は、磁石の半径の 0.62 倍）に隠れないところに置く */}
      {marked ? <circle data-north="" cx={r * 0.76} r={r * 0.2} fill="var(--color-ink)" stroke="var(--color-canvas)" strokeWidth={r * 0.05} /> : null}
    </>
  );
}

/** コイルの巻き線。長さ width の中に、すき間なく並べる */
export const windings = (width: number, height: number, step: number): string => {
  const count = Math.floor((width - 3) / step);
  return Array.from({ length: count }, (_, i) => `M${(-width / 2 + 1.5 + step * (i + 0.2)).toFixed(2)} ${-height / 2}L${(-width / 2 + 1.5 + step * (i + 0.8)).toFixed(2)} ${height / 2}`).join('');
};

/** 水晶の、音叉の形の振動子。右が、開いているほう */
export const forkPath = (width: number, height: number): string => {
  const [x, y] = [width * 0.32, height * 0.17];
  return `M${x} ${-y}H${-x}V${y}H${x}`;
};

interface PowerPartProps {
  readonly movement: QuartzMovement;
  readonly part: PowerKey | 'magnet';
  /** 立体の図での、面・側面・輪郭。正面の図では flat */
  readonly layer: Layer | 'flat';
  /** 正面の図で、選んであるか。輪郭も描く */
  readonly chosen?: boolean;
  readonly onSelect: Selecting['onSelect'];
}

/** 正面の図では、歯車と同じ薄い塗りにする */
const look = (layer: Layer | 'flat', color: string, edge: number, chosen: boolean) => ({
  ...(layer === 'flat' ? { fill: color, fillOpacity: 0.24, stroke: color, strokeWidth: edge } : paint(layer, color, edge)),
  ...(chosen ? { stroke: 'var(--color-ink)', strokeWidth: 1.1 } : {}),
});

/** 電池・水晶・回路・コイル・ステーターと、ローターの磁石のどれか 1 つ。動くのは磁石だけ。 */
export const PowerPart = memo(function PowerPart({ movement, part, layer, chosen = false, onSelect }: PowerPartProps) {
  const shape = useMemo(() => motorShape(movement), [movement]);
  /** 面に描き込むもの（巻き線など）を出すか */
  const detailed = layer === 'flat' || layer === 'face';
  const color = `var(--color-${part})`;
  switch (part) {
    case 'magnet': {
      const { center, radius } = shape.rotor;
      return (
        <Moving place={quartz((pose) => `${at(center)} rotate(${movement.motor.angle + magnetAngle(movement, pose)})`)}>
          <Selectable part={bodyKey(movement.rotorBody)} onSelect={onSelect}>
            {detailed ? <Magnet radius={radius} marked /> : <circle r={radius} {...paint(layer, 'var(--color-rotor)', 0.4)} />}
            {chosen ? <circle r={radius} fill="none" stroke="var(--color-ink)" strokeWidth={1.1} /> : null}
          </Selectable>
        </Moving>
      );
    }
    case 'battery': {
      const { center, radius } = shape.battery;
      return (
        <g transform={at(center)}>
          <Selectable part="battery" onSelect={onSelect}>
            <circle r={radius} {...look(layer, color, 0.6, chosen)} />
            {detailed ? (
              <>
                <circle r={radius * 0.8} fill="none" stroke={color} strokeWidth={0.4} />
                <path d={`M-3 ${-radius * 0.45}h6m-3 -3v6`} fill="none" stroke={color} strokeWidth={1} />
              </>
            ) : null}
          </Selectable>
        </g>
      );
    }
    case 'crystal':
    case 'circuit':
    case 'coil': {
      const box = shape[part];
      const { width, height } = box;
      return (
        <g transform={placed(box)}>
          <Selectable part={part} onSelect={onSelect}>
            <rect x={-width / 2} y={-height / 2} width={width} height={height} rx={part === 'crystal' ? height / 2 : 1.5} {...look(layer, color, 0.6, chosen)} />
            {detailed && part === 'coil' ? <path d={windings(width, height, 2.6)} fill="none" stroke={color} strokeWidth={0.7} opacity={0.8} /> : null}
            {detailed && part === 'crystal' ? <path d={forkPath(width, height)} fill="none" stroke={color} strokeWidth={0.8} opacity={0.8} /> : null}
          </Selectable>
        </g>
      );
    }
    case 'stator': {
      const { path, bore, turn } = shape.stator;
      return (
        <g transform={`${at(shape.rotor.center)} rotate(${turn})`}>
          <Selectable part="stator" onSelect={onSelect}>
            <path d={`${path}M${bore} 0A${bore} ${bore} 0 1 0 ${-bore} 0A${bore} ${bore} 0 1 0 ${bore} 0Z`} fillRule="evenodd" {...look(layer, color, 0.5, chosen)} />
          </Selectable>
        </g>
      );
    }
  }
});

/** 電池・水晶・回路・コイルをつなぐ線 */
export const Wires = ({ wires }: Pick<MotorShape, 'wires'>) => (
  <path data-wires="" pointerEvents="none" d={wires.map((points) => `M${points.map((point) => point.join(' ')).join('L')}`).join('')} fill="none" stroke="var(--color-coil)" strokeWidth={0.7} strokeLinejoin="round" opacity={0.7} />
);

/** 正面の図の、輪列の下に敷く電気の部品とモーター。 */
export function PowerParts({ movement, layers, selected, onSelect }: Selecting & { readonly movement: QuartzMovement; readonly layers: Layers }) {
  const { wires } = useMemo(() => motorShape(movement), [movement]);
  const shared = { movement, layer: 'flat', onSelect } as const;
  return (
    <>
      {layers.motor ? <PowerPart {...shared} part="stator" chosen={selected === 'stator'} /> : null}
      {layers.power ? (
        <>
          <Wires wires={wires} />
          {(['battery', 'circuit', 'crystal'] as const).map((part) => (
            <PowerPart key={part} {...shared} part={part} chosen={selected === part} />
          ))}
        </>
      ) : null}
      {layers.motor ? (
        <>
          <PowerPart {...shared} part="coil" chosen={selected === 'coil'} />
          <PowerPart {...shared} part="magnet" chosen={selected === bodyKey(movement.rotorBody)} />
        </>
      ) : null}
    </>
  );
}
