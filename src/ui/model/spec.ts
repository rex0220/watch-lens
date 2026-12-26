import type { Consumption, Forecast, Movement, Spec } from '../../engine';
import { longSpan, orLess, signed, withUnit } from '../../text/format';
import type { Words } from './places';

// 機構の値の表（BLD-06、docs/architecture.md 5.22）。元にしたモデルと並べて比べる。

export type SpecKey = keyof Words['t']['spec']['rows'];
export interface SpecRow {
  readonly key: SpecKey;
  readonly text: string;
  /** 求められた値か。違えば text はわけで、比べるときに、違いの印を付けない */
  readonly known: boolean;
}

/** 見通し。計算しているところなら working */
export type Outlook = Forecast | 'working';

/** 秒の数。針の 1 回転は、小さな違いも見えるように、秒の小数 2 桁まで書く */
const time = (seconds: number, { text: { span } }: Words, n: number): string => (seconds < 0.01 ? span.seconds(seconds.toPrecision(2)) : longSpan(seconds, span, n));

/** 表の行。spec は、計算した機構の値（specOf）。outlook は、機械式の、満巻きから動かしたときの見通し */
export function specRows(movement: Movement, { hands, unwinding, consumption }: Spec, outlook: Outlook, words: Words): readonly SpecRow[] {
  const { t: { spec: t }, text } = words;
  const row = (key: SpecKey, value: string | null, why = t.noRate): SpecRow => ({ key, text: value ?? why, known: value !== null });
  const turns = (['hour', 'minute', 'second'] as const).map((kind): SpecRow => {
    const hand = hands.find((each) => each.kind === kind);
    if (hand === undefined) return row(kind, null, t.noHand);
    if (hand.seconds === null) return row(kind, null, t.still);
    const written = time(hand.seconds, words, 2);
    return row(kind, hand.backwards ? t.backwards(written) : written);
  });
  if (movement.kind === 'quartz') return [...turns, ...electricity(consumption, row)];
  const long = (seconds: number): string => time(seconds, words, 0);
  const full = row('unwinding', unwinding === null ? null : long(unwinding));
  if (outlook === 'working') return [...turns, row('running', null, t.working), full, row('amplitude', null, t.working), row('rate', null, t.working)];
  const { amplitude, dailyRate, after, settled, end } = outlook;
  const dead = end !== null && end.beat === 0;
  /** 落ち着くまで動かしていない値には、そのことを添える。途中で止まって落ち着かなかったものは、止まる注意が別に出る */
  const note = (value: string): string => (settled ? value : t.unsettled(value, after.toLocaleString('en-US')));
  return [
    ...turns,
    row('running', end === null || dead ? null : long((end.beat * 3600) / movement.beatsPerHour), dead ? t.stopped : t.unsure),
    full,
    row('amplitude', amplitude === null ? null : note(`${amplitude.toFixed(1)}°`), dead ? t.stopped : t.noRate),
    row('rate', dailyRate === null ? null : note(text.meters.rateText(signed(dailyRate, 2))), dead ? t.stopped : t.noRate),
  ];
}
const electricity = (consumption: Consumption | null, row: (key: SpecKey, value: string | null) => SpecRow): readonly SpecRow[] => [
  row('energy', consumption === null ? null : withUnit(consumption.battery, 'J')),
  row('current', consumption === null ? null : withUnit(consumption.current, 'A')),
];

/** 比べる 2 つの値が違うか。書いた文字で比べるので、見えない桁の違いには、印を付けない */
export const differs = (was: SpecRow | undefined, now: SpecRow): boolean => was !== undefined && was.known && now.known && was.text !== now.text;

/** 大きさ（バイト）を、KB で書く */
export const kilobytes = (bytes: number): string => `${orLess(bytes / 1024, 1, (least) => least).replace(/\.0$/, '')} KB`;
