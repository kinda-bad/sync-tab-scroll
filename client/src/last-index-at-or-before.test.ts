import { describe, expect, it } from 'vitest';
import { lastIndexAtOrBefore } from './last-index-at-or-before';

const at = (n: number) => n;

describe('lastIndexAtOrBefore', () => {
  it('is -1 for an empty list or a position before the first item', () => {
    expect(lastIndexAtOrBefore([], at, 5)).toBe(-1);
    expect(lastIndexAtOrBefore([10, 20], at, 5)).toBe(-1);
  });

  it('is the item exactly at the position', () => {
    expect(lastIndexAtOrBefore([0, 10, 20], at, 10)).toBe(1);
  });

  it('is the last item before a position between two items', () => {
    expect(lastIndexAtOrBefore([0, 10, 20], at, 15)).toBe(1);
  });

  it('is the last item past the end', () => {
    expect(lastIndexAtOrBefore([0, 10, 20], at, 99)).toBe(2);
  });

  it('takes the last of several items at the same position', () => {
    expect(lastIndexAtOrBefore([0, 10, 10, 20], at, 10)).toBe(2);
  });

  it('matches a linear scan on every position', () => {
    const items = [0, 3, 3, 7, 12, 12, 12, 30];
    for (let p = -2; p <= 32; p++) {
      let expected = -1;
      for (let i = 0; i < items.length; i++) if (items[i] <= p) expected = i;
      expect(lastIndexAtOrBefore(items, at, p)).toBe(expected);
    }
  });
});
