import { clockGained, type QuartzReading } from '../../engine';
import { drawText, lostTexts, type PulseMark, type Text } from '../../text';
import type { QuartzPlayer } from '../model/player';
import { PER_ROW, placeOfMark, pulseRecord, RECORDED } from '../model/pulses';
import { Panel } from './Panel';

/** 図の幅、1 段の高さ、下に凡例を書く帯の高さ、印の大きさの半分 */
const [WIDTH, ROW, BAND, MARK] = [480, 22, 18, 5];
const STEP = WIDTH / PER_ROW;
const HEIGHT = (ROW * RECORDED) / PER_ROW;
/** 図の中の字。スマートフォンの幅では、図が縮むぶん大きくする */
const SMALL = { className: 'text-[10px] max-sm:text-[13px]', fill: 'var(--color-muted)' } as const;
const COLORS: Readonly<Record<PulseMark, string>> = { turned: 'var(--color-ok)', missed: 'var(--color-changed)', resent: 'var(--color-here)' };
const MARKS = ['turned', 'missed', 'resent'] as const satisfies readonly PulseMark[];

/** 1 つの印。色のほかに、形でも分ける（UI-06） */
function Mark({ mark, x, y }: { readonly mark: PulseMark; readonly x: number; readonly y: number }) {
  const at = `translate(${x} ${y})`;
  if (mark === 'turned') return <circle data-mark={mark} transform={at} r={MARK - 0.5} fill={COLORS.turned} />;
  if (mark === 'missed') return <path data-mark={mark} transform={at} d={`M${-MARK} ${-MARK}L${MARK} ${MARK}M${-MARK} ${MARK}L${MARK} ${-MARK}`} stroke={COLORS.missed} strokeWidth={2.4} />;
  return <path data-mark={mark} transform={at} d={`M0 ${-MARK - 0.5}L${MARK + 0.5} ${MARK}H${-MARK - 0.5}Z`} fill={COLORS.resent} />;
}

interface PulseValuesProps {
  readonly player: QuartzPlayer;
  readonly reading: QuartzReading;
  readonly text: Text;
}

/** パルスの記録と、その値（QTZ-14）。 */
export function PulseValues({ player, reading, text }: PulseValuesProps) {
  const { record: t, meters } = text;
  const { marks, resent, lost } = pulseRecord(player);
  const [current, years] = drawText(reading.consumption, text);
  const counts = Object.fromEntries(MARKS.map((mark) => [mark, marks.filter((each) => each === mark).length])) as Record<PulseMark, number>;
  const values = [
    { label: meters.lost, value: meters.lostText(...lostTexts(lost, clockGained(player.movement, 1))) },
    { label: t.resent, value: t.resentText(String(resent)) },
    { label: meters.average, value: current },
    { label: meters.life, value: years },
  ];
  /** 凡例の、左の端からの位置 */
  const legend: Readonly<Record<PulseMark, number>> = { turned: 62, missed: 150, resent: 232 };
  return (
    <>
      <dl className="m-0 grid grid-cols-2 gap-x-2 gap-y-1.5 sm:grid-cols-[repeat(4,auto)]">
        {values.map(({ label, value }) => (
          <div key={label} className="border-l-3 border-line pl-2">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="m-0 font-mono text-sm leading-5 tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <svg role="img" aria-label={t.label(RECORDED, counts)} viewBox={`0 0 ${WIDTH} ${HEIGHT + BAND}`} className="mt-2 block h-auto w-full rounded bg-canvas">
        <path d={`M0 ${ROW}H${WIDTH}M0 ${HEIGHT}H${WIDTH}`} stroke="var(--color-line)" strokeWidth={0.8} />
        {marks.map((mark, index) => {
          const [x, y] = placeOfMark(index, marks.length, STEP, ROW);
          return <Mark key={marks.length - index} mark={mark} x={x} y={y} />;
        })}
        <text x={4} y={HEIGHT + 13} {...SMALL}>
          {t.old}
        </text>
        <text x={WIDTH - 4} y={HEIGHT + 13} textAnchor="end" {...SMALL}>
          {t.now}
        </text>
        {/* 凡例。印と同じ形を、小さめに描く */}
        <g data-legend="">
          {MARKS.map((mark) => (
            <g key={mark} transform={`translate(${legend[mark]} ${HEIGHT + 9.5})`}>
              <g transform="scale(0.7)">
                <Mark mark={mark} x={0} y={0} />
              </g>
              <text x={7} y={3.5} {...SMALL}>
                {t.marks[mark]}
              </text>
            </g>
          ))}
        </g>
      </svg>
      <p className="mt-1.5 text-xs text-muted">{t.note(RECORDED)}</p>
    </>
  );
}

export function PulsePanel(props: PulseValuesProps) {
  return (
    <Panel title={props.text.record.title}>
      <PulseValues {...props} />
    </Panel>
  );
}
