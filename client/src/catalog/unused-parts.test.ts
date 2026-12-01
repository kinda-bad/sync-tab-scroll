import { describe, expect, it } from 'vitest';
import { splitUnusedParts } from './unused-parts';

describe('splitUnusedParts', () => {
  it('splits played from unused parts, each keeping its index', () => {
    const parts = [{ trackIndex: 0 }, { trackIndex: 1, unused: true }, { trackIndex: 2, unused: false }];
    expect(splitUnusedParts(parts)).toEqual({
      played: [
        { part: parts[0], i: 0 },
        { part: parts[2], i: 2 },
      ],
      unused: [{ part: parts[1], i: 1 }],
    });
  });

  it('counts any truthy unused, as the default mute does', () => {
    const parts = [{ trackIndex: 0, unused: 'true' as unknown as boolean }];
    expect(splitUnusedParts(parts).unused).toHaveLength(1);
  });
});
