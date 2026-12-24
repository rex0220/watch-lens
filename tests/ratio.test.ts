import { describe, expect, it } from 'vitest';
import { absolute, add, compare, equals, fractionOfTurn, multiply, negate, ratio, subtract, toNumber } from '../src/engine/ratio';

describe('既約分数（ENG-04）', () => {
  it('約分し、符号は分子に寄せる', () => {
    expect(ratio(6, -8)).toEqual({ num: -3n, den: 4n });
    expect(ratio(8, -6)).toEqual({ num: -4n, den: 3n });
    expect(ratio(0, -5)).toEqual({ num: 0n, den: 1n });
    expect(() => ratio(1, 0)).toThrow(RangeError);
    expect(() => ratio(0.5)).toThrow(RangeError);
  });

  it('四則と比べ方', () => {
    expect(add(ratio(1, 6), ratio(1, 3))).toEqual(ratio(1, 2));
    expect(subtract(ratio(1, 6), ratio(1, 3))).toEqual(ratio(-1, 6));
    expect(multiply(ratio(-2, 3), ratio(9, 4))).toEqual(ratio(-3, 2));
    expect(absolute(ratio(-2, 3))).toEqual(ratio(2, 3));
    expect([compare(ratio(1, 3), ratio(1, 2)), compare(ratio(2, 4), ratio(1, 2)), compare(ratio(0), ratio(-1))]).toEqual([-1, 0, 1]);
    expect(equals(ratio(2, 4), ratio(1, 2))).toBe(true);
    expect(toNumber(ratio(-3, 4))).toBe(-0.75);
  });

  it('1 回転に満たない部分は、何回転していても、負でも、誤差が出ない', () => {
    expect(fractionOfTurn(ratio(-1, 4))).toBe(0.75);
    expect(fractionOfTurn(ratio(5))).toBe(0);
    expect(fractionOfTurn(add(ratio(10n ** 30n), ratio(1, 3)))).toBe(1 / 3);
  });

  it('1 回転にごく近くても、1 には丸めない', () => {
    expect(fractionOfTurn(ratio(-1, 10n ** 20n))).toBe(0);
    expect(fractionOfTurn(ratio(10n ** 400n - 1n, 10n ** 400n))).toBe(0);
  });

  it('分子と分母がどれだけ大きくても、値を小数に直せる', () => {
    const huge = 10n ** 400n + 1n;
    expect(toNumber(ratio(huge, 3n * huge + 1n))).toBeCloseTo(1 / 3, 15);
    expect(toNumber(ratio(-7n * huge, 2n * huge + 1n))).toBeCloseTo(-3.5, 14);
    expect(toNumber(ratio(1n, huge))).toBe(0);
    expect(toNumber(ratio(-huge))).toBe(Number.NEGATIVE_INFINITY);
    // 片方だけが大きいとき。答えは 2 の累乗なので、ちょうど同じになる
    for (const power of [999, 1000, 1001, 1020, 1023]) {
      for (const sign of [1n, -1n]) {
        expect(toNumber(ratio(sign * 2n ** BigInt(power)))).toBe(Number(sign) * 2 ** power);
        expect(toNumber(ratio(sign, 2n ** BigInt(power)))).toBe(Number(sign) * 2 ** -power);
      }
    }
    for (const sign of [1n, -1n]) expect(toNumber(ratio(sign * (2n ** 1030n + 1n), 2n ** 990n))).toBe(Number(sign) * 2 ** 40);
    expect(toNumber(ratio(2n ** 990n + 1n, 2n ** 1030n))).toBe(2 ** -40);
  });

  it('作った分数は書き換えられない', () => {
    for (const value of [ratio(1, 2), negate(ratio(1, 2)), add(ratio(1), ratio(2))]) expect(Object.isFrozen(value)).toBe(true);
  });
});
