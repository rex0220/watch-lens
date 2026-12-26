import { useMemo } from 'react';
import type { Text } from '../../text';
import { digits, fixed, signed } from '../../text/format';
import { jumpsSoFar } from '../model/lab';
import type { MechanicalPlayer } from '../model/player';
import { STRIKES } from '../model/sounds';
import { dotsOf, listen, type Listening, measureSounds, REACH, SPAN, type Standard, standardOf, wholeTick } from '../model/timegrapher';
import { Panel } from './Panel';

/** 点の図の幅と、点を描くところの高さ、下に凡例を書く帯の高さ */
const [WIDTH, HEIGHT, BAND] = [480, 104, 16];
/** 3 つの音の図の高さと、1 つ目の音の横の位置 */
const [STRIKES_HEIGHT, FIRST_X] = [46, 78];
/** 図の中の字。スマートフォンの幅では、図が縮むぶん大きくする。点と重なっても読めるように縁取る */
const SMALL = { className: 'text-[10px] max-sm:text-[13px]', fill: 'var(--color-muted)', stroke: 'var(--color-canvas)', strokeWidth: 3, paintOrder: 'stroke' } as const;
/** 点の大きさの半分 */
const DOT = 1.6;

const xOf = (share: number): number => share * WIDTH;
const yOf = (ms: number): number => (HEIGHT / 2) * (1 - ms / REACH);
const square = (x: number, y: number): string => `M${(x - DOT).toFixed(1)} ${(y - DOT).toFixed(1)}h${2 * DOT}v${2 * DOT}h${-2 * DOT}z`;
const circle = (x: number, y: number): string => `M${(x - DOT).toFixed(1)} ${y.toFixed(1)}a${DOT} ${DOT} 0 1 0 ${2 * DOT} 0a${DOT} ${DOT} 0 1 0 ${-2 * DOT} 0`;

interface ChartProps {
  readonly listening: Listening;
  readonly standard: Standard;
  readonly text: Text;
}

/** 音のずれを、新しいほうから 30 秒ぶん、点で描く。入りヅメの音は四角、出ヅメの音は輪。 */
function DriftChart({ listening, standard, text: { timegrapher: t } }: ChartProps) {
  const dots = dotsOf(listening, standard);
  const pathOf = (side: boolean, shape: typeof square): string => dots.flatMap(({ x, y, entry }) => (entry === side ? [shape(xOf(x), yOf(y))] : [])).join('');
  const lines = listening.changes.map((at) => xOf(1 - (listening.now - at) / SPAN));
  const newest = lines.at(-1);
  return (
    <svg role="img" aria-label={t.chart(SPAN)} viewBox={`0 0 ${WIDTH} ${HEIGHT + BAND}`} className="mt-2 block h-auto w-full rounded bg-canvas">
      <path d={`M0 ${HEIGHT / 2}H${WIDTH}M0 ${HEIGHT}H${WIDTH}`} stroke="var(--color-line)" />
      <path data-side="changes" d={[...new Set(lines)].map((x) => `M${x.toFixed(1)} 0V${HEIGHT}`).join('')} stroke="var(--color-changed)" strokeWidth={0.8} strokeDasharray="3 2" />
      <path data-side="exit" d={pathOf(false, circle)} fill="none" stroke="var(--color-fourth)" strokeWidth={0.9} />
      <path data-side="entry" d={pathOf(true, square)} fill="var(--color-center)" />
      <text x={4} y={11} {...SMALL}>
        {t.early(REACH)}
      </text>
      <text x={4} y={HEIGHT - 5} {...SMALL}>
        {t.late(REACH)}
      </text>
      <text x={4} y={HEIGHT + 12} {...SMALL}>
        {t.ago(SPAN)}
      </text>
      <text x={WIDTH - 4} y={HEIGHT + 12} textAnchor="end" {...SMALL}>
        {t.now}
      </text>
      {/* 凡例。点と同じ形を、大きめに描く */}
      <g transform={`translate(${WIDTH / 2} ${HEIGHT + 8.5})`}>
        <rect x={-112} y={-2} width={4} height={4} fill="var(--color-center)" />
        <text x={-104} y={3.5} {...SMALL}>
          {t.legend.entry}
        </text>
        <circle cx={22} r={2.3} fill="none" stroke="var(--color-fourth)" strokeWidth={1.2} />
        <text x={29} y={3.5} {...SMALL}>
          {t.legend.exit}
        </text>
      </g>
      {newest === undefined ? null : (
        <text x={newest + (newest > WIDTH / 2 ? -4 : 4)} y={11} textAnchor={newest > WIDTH / 2 ? 'end' : 'start'} {...SMALL} fill="var(--color-changed)">
          {t.changedHere}
        </text>
      )}
    </svg>
  );
}

/** 音の波の形。模式で、しだいに小さくなる揺れ。 */
const waveAt = (x: number, height: number): string =>
  `M${x} 17${Array.from({ length: 7 }, (_, i) => `L${(x + 1.6 * (i + 1)).toFixed(1)} ${(17 + (i % 2 === 0 ? -1 : 1) * height * 0.72 ** i).toFixed(1)}`).join('')}L${x + 14} 17`;
/** 3 つの音の大きさ（模式） */
const LOUD = [9, 12, 16] as const;

/** いちばん新しい 1 ビートの、3 つの音の並び。 */
function StrikesChart({ listening, standard: { nominal }, text: { timegrapher: t } }: ChartProps) {
  const at = wholeTick(listening)?.at;
  const times = at?.map((each) => each - (at[0] ?? 0));
  // 目盛りは、いつも同じにする。振り角が下がると、3 つ目までの間が開いて見える。入りきらないときだけ、2 倍ずつ縮める
  let whole = 0.2 * nominal;
  while ((times?.[2] ?? 0) > 0.75 * whole) whole *= 2;
  const placeOf = (time: number): number => FIRST_X + (time / whole) * (WIDTH - FIRST_X);
  return (
    <svg role="img" aria-label={t.strikes} viewBox={`0 0 ${WIDTH} ${STRIKES_HEIGHT}`} className="mt-1 block h-auto w-full">
      <line x2={WIDTH} y1={17} y2={17} stroke="var(--color-line)" />
      {times?.map((time, index) => {
        const kind = STRIKES[index] ?? 'hold';
        const x = placeOf(time);
        const name = t.names[kind];
        const late = x > 0.7 * WIDTH;
        return (
          <g key={kind}>
            <path d={waveAt(x, LOUD[index] ?? 0)} fill="none" stroke="var(--color-here)" strokeWidth={1} />
            {/* 解放と衝撃は近いので、名前を左右に分ける */}
            <text x={index === 0 ? x + 8 : late ? x + 14 : x} y={43} textAnchor={index === 0 || late ? 'end' : 'start'} {...SMALL}>
              {index === 0 ? name : t.after(name, digits(time * 1000))}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** タイムグラファーの値と図（LAB-07・LAB-08）。 */
export function SoundValues({ player, text }: { readonly player: MechanicalPlayer; readonly text: Text }) {
  const { timegrapher: t, meters } = text;
  const { movement, record, pose } = player;
  const standard = useMemo(() => standardOf(movement), [movement]);
  const listening = listen(player);
  const { rate, beatError, amplitude, silence } = measureSounds(player, listening, standard);
  const jumps = jumpsSoFar(movement, record.state, pose.turned);
  const values = [
    { label: t.rate, value: rate === null ? meters.none : meters.rateText(signed(rate, 1)) },
    { label: t.amplitude, value: amplitude === null ? meters.none : t.degrees(fixed(amplitude, 0)) },
    { label: t.beatError, value: beatError === null ? meters.none : t.milliseconds(fixed(beatError * 1000, 1)) },
    { label: t.jumps, value: jumps === null || jumps.count === 0 ? t.noJumps : t.jumpsText(jumps.count.toLocaleString('en-US'), jumps.moves ? digits(jumps.seconds) : null) },
  ];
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
      {silence === null ? null : <p className="mt-1.5 text-xs text-changed">{t.silence[silence]}</p>}
      {standard === null ? null : (
        <>
          <DriftChart {...{ listening, standard, text }} />
          <StrikesChart {...{ listening, standard, text }} />
          <p className="mt-1.5 text-xs text-muted">{t.note(fixed(standard.lift, 1))}</p>
        </>
      )}
      {record.state.faults?.tooth == null ? null : <p className="mt-1.5 text-xs text-muted">{t.jumpsNote}</p>}
    </>
  );
}

export function TimegrapherPanel(props: { readonly player: MechanicalPlayer; readonly text: Text }) {
  return (
    <Panel title={props.text.timegrapher.title}>
      <SoundValues {...props} />
    </Panel>
  );
}
