import * as at from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { buildLrc } from './lrc-writer.js';
import { buildPlaybackOrder, buildTickToMs, extractSyllablesFromRawLine } from './gp-parser.js';

/** 120bpm: one 4/4 bar is exactly 2s, so playback position reads straight off the timestamps. */
function scoreFromTex(tex: string): at.model.Score {
  const settings = new at.Settings();
  const importer = new at.importer.AlphaTexImporter();
  importer.initFromString(tex, settings);
  return importer.readScore();
}

describe('buildLrc', () => {
  it('writes one start + gap entry per line for a score without repeats', () => {
    const score = scoreFromTex(`\\tempo 120\n.\n\\track "V"\n\\ts 4 4 0.4.1 | 0.4.1 | 0.4.1`);
    const syllables = extractSyllablesFromRawLine(score, 0, 'one two three');
    const lrc = buildLrc(['one', 'two three'], [1, 2], syllables, buildPlaybackOrder(score), buildTickToMs(score));
    expect(lrc).toBe('[00:00.00]one\n[00:00.00]\n[00:02.00]two three\n[00:04.00]\n');
  });

  it('drops syllables past the last line break (no line text to write)', () => {
    const score = scoreFromTex(`\\tempo 120\n.\n\\track "V"\n\\ts 4 4 0.4.1 | 0.4.1 | 0.4.1`);
    const syllables = extractSyllablesFromRawLine(score, 0, 'one two three');
    const lrc = buildLrc(['one two'], [2], syllables, buildPlaybackOrder(score), buildTickToMs(score));
    expect(lrc).toBe('[00:00.00]one two\n[00:02.00]\n');
  });

  it('places lines after a repeat on the playback timeline and repeats the repeated lines', () => {
    // 1 |: 2 | 3 (ending 1) :| 4 (ending 2) → played 1 2 3 2 4.
    const score = scoreFromTex(
      `\\tempo 120\n.\n\\track "V"\n\\ts 4 4 0.4.1 | \\ro 0.4.1 | \\ae 1 \\rc 2 0.4.1 | \\ae 2 0.4.1`,
    );
    const syllables = extractSyllablesFromRawLine(score, 0, 'intro keep secret after');
    const lrc = buildLrc(['intro', 'keep secret', 'after'], [1, 2, 1], syllables, buildPlaybackOrder(score), buildTickToMs(score));
    expect(lrc).toBe(
      [
        '[00:00.00]intro',
        '[00:00.00]',
        '[00:02.00]keep secret', // bars 2–3, first pass
        '[00:04.00]',
        '[00:06.00]keep secret', // bar 2 again (second pass skips ending 1)
        '[00:06.00]',
        '[00:08.00]after', // bar 4: 8s, not the written 6s
        '[00:08.00]',
        '',
      ].join('\n'),
    );
  });

  it('restarts a line when playback jumps back inside it', () => {
    // A repeat entirely inside one line: |: 1 :| x2 → the line is sung twice.
    const score = scoreFromTex(`\\tempo 120\n.\n\\track "V"\n\\ts 4 4 \\ro \\rc 2 0.4.4 0.4.4`);
    const syllables = extractSyllablesFromRawLine(score, 0, 'la di');
    const lrc = buildLrc(['la di'], [2], syllables, buildPlaybackOrder(score), buildTickToMs(score));
    expect(lrc).toBe('[00:00.00]la di\n[00:00.50]\n[00:02.00]la di\n[00:02.50]\n');
  });
});

describe('buildLrc with per-pass lyric lines', () => {
  // 1 |: 2 | 3 (ending 1) :| 4 (ending 2) → played 1 2 3 2 4; one quarter note per bar.
  const tex = `\\tempo 120\n.\n\\track "V"\n\\ts 4 4 0.4.4 r r r | \\ro 0.4.4 0.4.4 r r | \\ae 1 \\rc 2 0.4.1 | \\ae 2 0.4.1`;

  it("writes a repeated bar's second pass with line 2's own text and timing", () => {
    const score = scoreFromTex(tex);
    const syllables = extractSyllablesFromRawLine(score, 0, 'intro mid-dle part after');
    // Line 2 (GP line index 1) starts at bar 2 (0-based 1), one syllable, on its second beat.
    const passSyllables = extractSyllablesFromRawLine(score, 0, '+ other', 1);
    const lrc = buildLrc(['intro', 'mid-dle part', 'after'], [1, 3, 1], syllables, buildPlaybackOrder(score), buildTickToMs(score), [
      { line: 1, lines: ['+ other'], lineBreaks: [1], syllables: passSyllables },
    ]);
    expect(lrc).toBe(
      [
        '[00:00.00]intro',
        '[00:00.00]',
        '[00:02.00]mid-dle part', // pass 1: bars 2–3
        '[00:04.00]',
        '[00:06.50]+ other', // pass 2 of bar 2: line 2, on its second beat
        '[00:06.50]',
        '[00:08.00]after',
        '[00:08.00]',
        '',
      ].join('\n'),
    );
  });

  it('is byte-for-byte the same as before when there are no pass lines', () => {
    const score = scoreFromTex(tex);
    const syllables = extractSyllablesFromRawLine(score, 0, 'intro mid-dle part after');
    const order = buildPlaybackOrder(score);
    const tickToMs = buildTickToMs(score);
    const lines = ['intro', 'mid-dle part', 'after'];
    expect(buildLrc(lines, [1, 3, 1], syllables, order, tickToMs, [])).toBe(buildLrc(lines, [1, 3, 1], syllables, order, tickToMs));
  });
});

describe('extractSyllablesFromRawLine start bar', () => {
  it('dispatches from the first beat of the start bar', () => {
    const score = scoreFromTex(`\\tempo 120\n.\n\\track "V"\n\\ts 4 4 0.4.1 | 0.4.2 0.4.2 | 0.4.1`);
    expect(extractSyllablesFromRawLine(score, 0, 'x y z', 1)).toEqual([
      { text: 'x', tickPosition: 3840 },
      { text: 'y', tickPosition: 3840 + 1920 },
      { text: 'z', tickPosition: 2 * 3840 },
    ]);
  });
});
