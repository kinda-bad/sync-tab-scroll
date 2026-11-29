import { describe, expect, it } from 'vitest';
import { syllableLineMapper } from './lyrics-lines';

describe('syllableLineMapper', () => {
  it('maps each written syllable index to its line by the per-line counts', () => {
    const lineOf = syllableLineMapper([2, 3], { pastEnd: 'drop' });
    expect([0, 1, 2, 3, 4].map(lineOf)).toEqual([0, 0, 1, 1, 1]);
  });

  it('skips empty lines: a syllable after a zero-count line belongs to the next line', () => {
    const lineOf = syllableLineMapper([0, 2, 0, 1], { pastEnd: 'drop' });
    expect([0, 1, 2].map(lineOf)).toEqual([1, 1, 3]);
  });

  describe("past the last line break", () => {
    it("'drop' maps it to no line", () => {
      expect(syllableLineMapper([2], { pastEnd: 'drop' })(2)).toBeUndefined();
      expect(syllableLineMapper([], { pastEnd: 'drop' })(0)).toBeUndefined();
    });

    it("'clamp' maps it to the last line (line 0 when there are no breaks)", () => {
      expect(syllableLineMapper([2, 1], { pastEnd: 'clamp' })(5)).toBe(1);
      expect(syllableLineMapper([2, 0], { pastEnd: 'clamp' })(2)).toBe(1);
      expect(syllableLineMapper([], { pastEnd: 'clamp' })(0)).toBe(0);
    });
  });
});
