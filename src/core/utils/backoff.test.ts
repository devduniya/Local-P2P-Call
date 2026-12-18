import { backoffDelay } from './backoff';

describe('backoffDelay', () => {
  it('doubles from the base delay and never exceeds the cap', () => {
    expect(backoffDelay(0, 1_000, 8_000)).toBe(1_000);
    expect(backoffDelay(1, 1_000, 8_000)).toBe(2_000);
    expect(backoffDelay(2, 1_000, 8_000)).toBe(4_000);
    expect(backoffDelay(3, 1_000, 8_000)).toBe(8_000);
    expect(backoffDelay(10, 1_000, 8_000)).toBe(8_000);
  });

  it('rejects negative or fractional attempt numbers', () => {
    expect(() => backoffDelay(-1, 1_000, 8_000)).toThrow(RangeError);
    expect(() => backoffDelay(1.5, 1_000, 8_000)).toThrow(RangeError);
  });
});
