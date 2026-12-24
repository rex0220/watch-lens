/** 既約分数。分母は正で、符号は分子が持つ。桁あふれが起きないように `BigInt` を使う（AD-02）。作った値は凍結する。 */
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
  return Object.freeze({ num: n / a, den: d / a });
}

export const ZERO: Ratio = ratio(0);

export const add = (a: Ratio, b: Ratio): Ratio => ratio(a.num * b.den + b.num * a.den, a.den * b.den);
export const subtract = (a: Ratio, b: Ratio): Ratio => ratio(a.num * b.den - b.num * a.den, a.den * b.den);
export const multiply = (a: Ratio, b: Ratio): Ratio => ratio(a.num * b.num, a.den * b.den);
export const negate = (a: Ratio): Ratio => Object.freeze({ num: -a.num, den: a.den });
export const absolute = (a: Ratio): Ratio => (a.num < 0n ? negate(a) : a);

/** 負なら a < b、0 なら等しい、正なら a > b。 */
export function compare(a: Ratio, b: Ratio): number {
  const difference = a.num * b.den - b.num * a.den;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

export const equals = (a: Ratio, b: Ratio): boolean => a.num === b.num && a.den === b.den;

/** 分子と分母をそのまま `Number` に直してよい大きさ。これより大きいと、値は小さくても桁あふれする。 */
const CONVERTIBLE = 1n << 1000n;

/** 2 進数での桁数（多くて 3 桁の誤差がある）。 */
const roughBits = (value: bigint): number => 4 * value.toString(16).length;

export function toNumber({ num, den }: Ratio): number {
  const size = num < 0n ? -num : num;
  if (size < CONVERTIBLE && den < CONVERTIBLE) return Number(num) / Number(den);
  // 商が 64 桁ほどの整数になるように、2 の累乗を掛けて割り、後で戻す
  const shift = 64 + roughBits(den) - roughBits(size);
  const quotient = shift >= 0 ? (size << BigInt(shift)) / den : size / (den << BigInt(-shift));
  const half = Math.trunc(shift / 2); // 2 ** -shift だけが桁あふれしないように、2 回に分ける
  const value = Number(quotient) * 2 ** -half * 2 ** (half - shift);
  return num < 0n ? -value : value;
}

/** 回転数の、1 回転に満たない部分（0 以上 1 未満）。小数へ直す前に整数の部分を除くので、何回転しても精度が落ちない。 */
export function fractionOfTurn(turns: Ratio): number {
  const rest = ((turns.num % turns.den) + turns.den) % turns.den;
  const fraction = toNumber({ num: rest, den: turns.den });
  return fraction < 1 ? fraction : 0; // 1 にごく近いと、小数では 1 に丸まる
}
