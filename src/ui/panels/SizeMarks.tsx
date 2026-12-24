import type { Dimensions } from '../model/dimensions';
import type { Point } from '../model/geometry';

const CAPTION = { fontWeight: 600, textAnchor: 'middle', stroke: '#1b1c25', strokeWidth: 1.3, paintOrder: 'stroke' } as const;

/** 選んだ部品の、直径と中心距離（UI-08）。 */
export function SizeMarks({ dimensions: { diameter, distances } }: { readonly dimensions: Dimensions }) {
  const arrow = ([x, y]: Point, side: number) => <path d={`M${x} ${y}l${3.2 * side} 1.1v-2.2Z`} fill="var(--color-ink)" />;
  return (
    <g pointerEvents="none">
      {distances.map(({ from, to, text }) => (
        <g key={to.join()}>
          <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} stroke="var(--color-ink)" strokeWidth={0.9} strokeDasharray="0.6 1.6" strokeLinecap="round" />
          <text x={from[0] + (to[0] - from[0]) * 0.62} y={from[1] + (to[1] - from[1]) * 0.62 - 1.5} fontSize={4.2} fill="var(--color-here)" {...CAPTION}>
            {text}
          </text>
        </g>
      ))}
      {diameter === null ? null : (
        <g transform={`translate(${diameter.center[0]} ${diameter.center[1]})`}>
          <circle r={diameter.radius} fill="none" stroke="var(--color-ink)" strokeWidth={0.5} strokeDasharray="2 1.4" />
          <line x1={-diameter.radius} x2={diameter.radius} stroke="var(--color-ink)" strokeWidth={0.6} />
          {arrow([-diameter.radius, 0], 1)}
          {arrow([diameter.radius, 0], -1)}
          {/* 小さい部品では、外に書く */}
          <text x={diameter.radius < 25 ? 0 : diameter.radius * 0.55} y={diameter.radius < 25 ? diameter.radius + 6 : 6.4} fontSize={4.8} fill="var(--color-ink)" {...CAPTION}>
            {diameter.text}
          </text>
        </g>
      )}
    </g>
  );
}
