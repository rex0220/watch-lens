import { describe, expect, it } from 'vitest';
import { absolute, add, compare, equals, fractionOfTurn, multiply, ratio, subtract, toNumber } from '../src/engine/ratio';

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
});
