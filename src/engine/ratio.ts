/** 既約分数。分母は正で、符号は分子が持つ。桁あふれが起きないように `BigInt` を使う（AD-02）。 */
export interface Ratio {
  readonly num: bigint;
  readonly den: bigint;
}

export function ratio(num: bigint | number, den: bigint | number = 1n): Ratio {
  let n = BigInt(num);
  let d = BigInt(den);
  if (d === 0n) throw new RangeError('分母が 0 です');
  if (d < 0n) [n, d] = [-n, -d];
  let a = n < 0n ? -n : n;
  let b = d;
  while (b !== 0n) [a, b] = [b, a % b];
  return { num: n / a, den: d / a };
}

export const ZERO: Ratio = ratio(0);

export const add = (a: Ratio, b: Ratio): Ratio => ratio(a.num * b.den + b.num * a.den, a.den * b.den);
export const subtract = (a: Ratio, b: Ratio): Ratio => ratio(a.num * b.den - b.num * a.den, a.den * b.den);
export const multiply = (a: Ratio, b: Ratio): Ratio => ratio(a.num * b.num, a.den * b.den);
export const negate = (a: Ratio): Ratio => ({ num: -a.num, den: a.den });
export const absolute = (a: Ratio): Ratio => (a.num < 0n ? negate(a) : a);

/** 負なら a < b、0 なら等しい、正なら a > b。 */
export function compare(a: Ratio, b: Ratio): number {
  const difference = a.num * b.den - b.num * a.den;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

export const equals = (a: Ratio, b: Ratio): boolean => a.num === b.num && a.den === b.den;

export const toNumber = (a: Ratio): number => Number(a.num) / Number(a.den);

/** 回転数の、1 回転に満たない部分（0 以上 1 未満）。小数へ直す前に整数の部分を除くので、何回転しても精度が落ちない。 */
export function fractionOfTurn(turns: Ratio): number {
  const rest = ((turns.num % turns.den) + turns.den) % turns.den;
  return Number(rest) / Number(turns.den);
}
