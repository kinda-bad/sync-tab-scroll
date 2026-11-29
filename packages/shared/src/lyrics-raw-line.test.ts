import { describe, expect, it } from 'vitest';
import { walkSyllablesFromRawLine } from './lyrics-raw-line';

// The raw line is chunked by alphaTab's real `at.model.Lyrics` chunker and
// dispatched with the shared `dispatchLyrics`; these fake beats carry just the
// flags the beat classification reads (GraceType.None = 0, SlideOutType.None = 0,
// SlideOutType.Shift = 1).
function beat(absolutePlaybackStart: number, opts: { rest?: boolean; tie?: boolean; grace?: boolean; shiftSlide?: boolean } = {}) {
  return {
    absolutePlaybackStart,
    isRest: opts.rest ?? false,
    graceType: opts.grace ? 1 : 0,
    notes: [{ isTieDestination: opts.tie ?? false, slideOutType: opts.shiftSlide ? 1 : 0 }],
  };
}

function score(bars: ReturnType<typeof beat>[][]) {
  return {
    tracks: [{ staves: [{ bars: bars.map((beats, index) => ({ index, voices: [{ beats }] })) }] }],
  } as unknown as Parameters<typeof walkSyllablesFromRawLine>[0];
}

describe('walkSyllablesFromRawLine', () => {
  it('lands non-empty chunks on singable beats, skipping rests and tie destinations', () => {
    const s = score([[beat(0), beat(10, { rest: true }), beat(20, { tie: true }), beat(30)]]);
    expect(walkSyllablesFromRawLine(s, 0, 'hel-lo world')).toEqual([
      { text: 'hel-', tickPosition: 0 },
      { text: 'lo', tickPosition: 30 },
    ]);
  });

  it('skips grace beats and shift-slide origins for non-empty chunks', () => {
    const s = score([[beat(0, { grace: true }), beat(5), beat(10, { shiftSlide: true }), beat(20)]]);
    expect(walkSyllablesFromRawLine(s, 0, 'a b')).toEqual([
      { text: 'a', tickPosition: 5 },
      { text: 'b', tickPosition: 20 },
    ]);
  });

  it('burns an empty chunk (double space) on the very next beat of any kind', () => {
    const s = score([[beat(0), beat(10, { tie: true }), beat(20), beat(30)]]);
    expect(walkSyllablesFromRawLine(s, 0, 'one  two')).toEqual([
      { text: 'one', tickPosition: 0 },
      { text: 'two', tickPosition: 20 },
    ]);
  });

  it('starts dispatch at the first beat of startBar', () => {
    const s = score([[beat(0)], [beat(100)], [beat(200)]]);
    expect(walkSyllablesFromRawLine(s, 0, 'x y', 1)).toEqual([
      { text: 'x', tickPosition: 100 },
      { text: 'y', tickPosition: 200 },
    ]);
  });
});
