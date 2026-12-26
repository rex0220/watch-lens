// 数値の書き方。値は計算の結果をそのまま受け取り、ここでは桁と単位だけを決める。

/** 有効桁 n 桁。0 が続くだけの桁は書かない。 */
export const digits = (value: number, n = 3): string => Number(value.toPrecision(n)).toLocaleString('en-US', { maximumFractionDigits: 12 });

/** 機構に書かれた ID や名前を、文の中に入れるときの形。制御文字と、文字の向きを変える文字を除き、長いものは 40 文字で切る。 */
export function shown(written: string): string {
  const plain = [...written.replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Cs}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '')];
  return plain.length > 40 ? `${plain.slice(0, 40).join('')}…` : plain.join('');
}

/** 英語で、数と名詞を書く。1 のときだけ単数形にする。複数形が s を付けるだけの名詞に使う */
export const counted = (count: string | number, noun: string): string => `${count} ${noun}${String(count) === '1' ? '' : 's'}`;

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

/** 足し引きの結果。正なら +、負なら − を付ける。 */
export const signedWithUnit = (value: number, unit: string, n = 3): string => `${value > 0 ? '+' : value < 0 ? '−' : ''}${withUnit(Math.abs(value), unit, n)}`;

/** 足し引きする値を、いちばん大きい値に合わせた同じ単位・同じ桁（6 桁）で書く。 */
export function aligned(values: readonly number[], unit: string): readonly string[] {
  const most = Math.max(...values.map(Math.abs));
  if (most === 0) return values.map(() => `0 ${unit}`);
  const [size, prefix] = prefixFor(most);
  const decimals = Math.max(0, 5 - Math.floor(Math.log10(most / size)));
  return values.map((value) => `${fixed(value / size, decimals)} ${prefix}${unit}`);
}

/** 小数 n 桁。わずかに残っている量を 0 と書かずに、less で「0.001 未満」のように書く。 */
export function orLess(value: number, n: number, less: (least: string) => string): string {
  const least = 10 ** -n;
  return value > 0 && value < least ? less(fixed(least, n)) : fixed(value, n);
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

/** 計った時間を、分:秒（小数 3 桁）に直す。1 時間からは、時:分:秒にする。 */
export function lap(seconds: number): string {
  const whole = Math.round(seconds * 1000);
  const [minutes, rest] = [Math.floor(whole / 60_000), whole % 60_000];
  const late = `${String(Math.floor(rest / 1000)).padStart(2, '0')}.${String(rest % 1000).padStart(3, '0')}`;
  return minutes < 60 ? `${minutes}:${late}` : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${late}`;
}

/** 時間の長さを、大きさに合った単位で書く。units は、単位を付ける言葉。 */
export function span(seconds: number, units: Readonly<Record<'seconds' | 'minutes' | 'hours' | 'days', (value: string) => string>>): string {
  if (seconds < 60) return units.seconds(digits(seconds));
  if (seconds < 3600) return units.minutes(digits(seconds / 60));
  return seconds <= 72 * 3600 ? units.hours(digits(seconds / 3600)) : units.days(digits(seconds / 86_400));
}

/** 時間の長さを、時・分・秒に分けて書く（1168 → 19 分 28 秒）。秒は小数 n 桁までで、0 のところは書かない。units は、単位を付ける言葉。 */
export function longSpan(seconds: number, units: Readonly<Record<'seconds' | 'minutes' | 'hours', (value: string) => string>>, n = 0): string {
  const whole = Number(seconds.toFixed(n));
  const values = [Math.floor(whole / 3600), Math.floor((whole % 3600) / 60), Number((whole % 60).toFixed(n))] as const;
  if (whole < 60 || values[0] >= 1e6) return whole < 60 ? units.seconds(String(whole)) : units.hours(digits(seconds / 3600));
  return (['hours', 'minutes', 'seconds'] as const).flatMap((unit, i) => (values[i] === 0 ? [] : [units[unit](String(values[i]))])).join(' ');
}

/** 0 時からの秒数を、時:分:秒 に直す。1 日を超えたら、次の日の時刻にする。 */
export function clock(seconds: number): string {
  const inDay = ((seconds % 86_400) + 86_400) % 86_400;
  return [inDay / 3600, (inDay / 60) % 60, inDay % 60].map((value) => String(Math.floor(value)).padStart(2, '0')).join(':');
}
