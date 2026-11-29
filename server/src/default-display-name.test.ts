import { describe, expect, it } from 'vitest';
import { fromRoman, isBlankDisplayName, nextDefaultDisplayName, nthDefaultName, splitNumeral, toRoman, uniqueDisplayName } from './default-display-name.js';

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

describe('fromRoman', () => {
  it.each([
    ['I', 1], ['II', 2], ['IV', 4], ['IX', 9], ['XIV', 14], ['XLIX', 49], ['MCMXCIV', 1994],
  ])('%s → %i', (numeral, n) => {
    expect(fromRoman(numeral)).toBe(n);
  });

  it.each(['', 'IIII', 'IC', 'VX', 'ii', 'Max', 'MIXED'])('rejects %j', (text) => {
    expect(fromRoman(text)).toBeNull();
  });
});

describe('splitNumeral', () => {
  it('splits off a trailing numeral after a space', () => {
    expect(splitNumeral('Ann III')).toEqual(['Ann', 3]);
    expect(splitNumeral('Louis XIV')).toEqual(['Louis', 14]);
    expect(splitNumeral('Mary Ann II')).toEqual(['Mary Ann', 2]);
  });

  it('treats a name without one as numeral 1', () => {
    expect(splitNumeral('Ann')).toEqual(['Ann', 1]);
    expect(splitNumeral('XIV')).toEqual(['XIV', 1]);
    expect(splitNumeral('Ann ii')).toEqual(['Ann ii', 1]);
    expect(splitNumeral('Ann IIII')).toEqual(['Ann IIII', 1]);
  });
});

describe('uniqueDisplayName', () => {
  it('keeps a name no one has', () => {
    expect(uniqueDisplayName('Ann', ['Bill', 'Cam'])).toBe('Ann');
  });

  it('adds II to a taken name without a numeral', () => {
    expect(uniqueDisplayName('Ann', ['Ann'])).toBe('Ann II');
  });

  it('increments a taken name that ends in a numeral', () => {
    expect(uniqueDisplayName('Ann II', ['Ann II'])).toBe('Ann III');
    expect(uniqueDisplayName('Louis XIV', ['Louis XIV'])).toBe('Louis XV');
    expect(uniqueDisplayName('Bill', ['Bill'])).toBe('Bill II');
  });

  it('skips numbered names that are also taken', () => {
    expect(uniqueDisplayName('Ann', ['Ann', 'Ann II', 'Ann III'])).toBe('Ann IV');
    expect(uniqueDisplayName('Ann II', ['Ann II', 'Ann III'])).toBe('Ann IV');
  });

  it('ignores case and surrounding spaces when comparing', () => {
    expect(uniqueDisplayName('ann', ['Ann'])).toBe('ann II');
    expect(uniqueDisplayName('Ann', ['ann ii', ' ANN '])).toBe('Ann III');
  });

  it('shortens the base, not the numeral, to stay within 64 characters', () => {
    const long = 'A'.repeat(64);
    const result = uniqueDisplayName(long, [long]);
    expect(result).toBe(`${'A'.repeat(61)} II`);
    expect(result.length).toBe(64);
  });
});
