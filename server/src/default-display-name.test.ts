import { describe, expect, it } from 'vitest';
import { isBlankDisplayName, nextDefaultDisplayName, nthDefaultName, toRoman } from './default-display-name.js';

describe('toRoman', () => {
  it.each([
    [1, 'I'], [2, 'II'], [3, 'III'], [4, 'IV'], [5, 'V'], [9, 'IX'],
    [10, 'X'], [14, 'XIV'], [40, 'XL'], [49, 'XLIX'], [90, 'XC'], [400, 'CD'], [1994, 'MCMXCIV'],
  ])('%i → %s', (n, numeral) => {
    expect(toRoman(n)).toBe(numeral);
  });
});

describe('nthDefaultName', () => {
  it('is plain "Bill" for the first and adds a numeral after that', () => {
    expect(nthDefaultName(1)).toBe('Bill');
    expect(nthDefaultName(2)).toBe('Bill II');
    expect(nthDefaultName(3)).toBe('Bill III');
    expect(nthDefaultName(4)).toBe('Bill IV');
  });
});

describe('isBlankDisplayName', () => {
  it('treats empty and whitespace-only input as blank', () => {
    expect(isBlankDisplayName('')).toBe(true);
    expect(isBlankDisplayName('   ')).toBe(true);
    expect(isBlankDisplayName('Ann')).toBe(false);
  });
});

describe('nextDefaultDisplayName', () => {
  it('starts at "Bill" in an empty session', () => {
    expect(nextDefaultDisplayName([])).toBe('Bill');
  });

  it('counts up past the Bills already there', () => {
    expect(nextDefaultDisplayName(['Ann', 'Bill'])).toBe('Bill II');
    expect(nextDefaultDisplayName(['Bill', 'Bill II'])).toBe('Bill III');
  });

  it('skips a "Bill" someone typed themselves', () => {
    expect(nextDefaultDisplayName(['Bill'])).toBe('Bill II');
  });

  it('reuses the lowest free name', () => {
    expect(nextDefaultDisplayName(['Bill', 'Bill III'])).toBe('Bill II');
  });
});
