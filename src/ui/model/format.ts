// 数値の書き方。値は計算の結果をそのまま受け取り、ここでは桁と単位だけを決める。

/** 有効桁 n 桁。0 が続くだけの桁は書かない。 */
export const digits = (value: number, n = 3): string => Number(value.toPrecision(n)).toLocaleString('en-US', { maximumFractionDigits: 12 });

/** 小数 n 桁。「-0.0」とは書かない。 */
export function fixed(value: number, n: number): string {
  const text = value.toFixed(n);
  return Number(text) === 0 ? text.replace('-', '') : text;
}

/** 正の数に + を付ける。 */
export function signed(value: number, n: number): string {
  const text = fixed(value, n);
  return Number(text) > 0 ? `+${text}` : text;
}

const PREFIXES = [
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
  [1e-12, 'p'],
] as const;

const prefixFor = (value: number) => PREFIXES.find(([least]) => Math.abs(value) >= least * 0.9995) ?? PREFIXES[4];

/** 大きさに合った接頭語を付ける（0.0012 N·m → 1.2 mN·m）。 */
export function withUnit(value: number, unit: string, n = 3): string {
  if (value === 0) return `0 ${unit}`;
  const [size, prefix] = prefixFor(value);
  return `${digits(value / size, n)} ${prefix}${unit}`;
}

/** 足し引きする値を、いちばん大きい値に合わせた同じ単位・同じ桁（6 桁）で書く。 */
export function aligned(values: readonly number[], unit: string): readonly string[] {
  const most = Math.max(...values.map(Math.abs));
  if (most === 0) return values.map(() => `0 ${unit}`);
  const [size, prefix] = prefixFor(most);
  const decimals = Math.max(0, 5 - Math.floor(Math.log10(most / size)));
  return values.map((value) => `${fixed(value / size, decimals)} ${prefix}${unit}`);
}

/** 小数 n 桁。わずかに残っている量を 0 と書かずに、「0.001 未満」と書く。 */
export function orLess(value: number, n: number): string {
  const least = 10 ** -n;
  return value > 0 && value < least ? `${fixed(least, n)} 未満` : fixed(value, n);
}

const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/** 1.4e-9 → 1.4 × 10⁻⁹ */
export function power(value: number): string {
  if (value === 0) return '0';
  const [mantissa = '', exponent = ''] = value.toExponential(1).split('e');
  return `${mantissa} × 10${exponent.replace('+', '').replace('-', '⁻').replace(/\d/g, (digit) => SUPERSCRIPTS[Number(digit)] ?? '')}`;
}

/** 経過した時間を、時:分:秒（小数 1 桁）に直す。秒は切り捨てる。 */
export function duration(seconds: number): string {
  const tenths = Math.floor(seconds * 10);
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${Math.floor(tenths / 36_000)}:${two(Math.floor(tenths / 600) % 60)}:${two(Math.floor(tenths / 10) % 60)}.${tenths % 10}`;
}

/** 0 時からの秒数を、時:分:秒 に直す。1 日を超えたら、次の日の時刻にする。 */
export function clock(seconds: number): string {
  const inDay = ((seconds % 86_400) + 86_400) % 86_400;
  return [inDay / 3600, (inDay / 60) % 60, inDay % 60].map((value) => String(Math.floor(value)).padStart(2, '0')).join(':');
}
