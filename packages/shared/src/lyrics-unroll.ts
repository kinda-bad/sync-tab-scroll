import type * as at from '@coderline/alphatab';
import type { Syllable } from './lyrics-walk.js';

/** One played master bar, in playback order (a repeated bar appears once per pass). */
export interface MasterBarPlay {
  masterBarIndex: number;
  /** Playback (MIDI) tick at which this pass of the bar starts. */
  playbackStart: number;
}

/** The score's written bar starts plus alphaTab's playback order, the two inputs `unrollSyllables` needs. */
export interface PlaybackOrder {
  /** Written (notation) start tick of each master bar, indexed by `MasterBar.index`. Same tick space as `Beat.absolutePlaybackStart`. */
  masterBarStarts: number[];
  plays: MasterBarPlay[];
}

/**
 * A syllable placed on the playback timeline. `sourceIndex` points back into
 * the written syllable list it came from: the song's lyrics line, or, when
 * `line` is set, that per-pass lyric line's own list.
 */
export interface PlacedSyllable extends Syllable {
  sourceIndex: number;
  /** The GP lyric line this syllable came from, when it is a per-pass line (`PassLyricLine.line`). Absent for the song's lyrics line. */
  line?: number;
}

/**
 * One extra lyric line of the lyrics track, for a repeated section (feature
 * per-pass-lyrics). Guitar Pro's own convention: a track has up to five lyric
 * lines, and on a repeat, line 1 is sung on the first pass, line 2 on the
 * second, and so on. `line` is that 0-based GP line index, which is also the
 * 0-based pass it is sung on; `syllables` are its written-order syllables
 * (notation ticks), dispatched from the line's own start bar.
 */
export interface PassLyricLine {
  line: number;
  syllables: Syllable[];
}

/**
 * Reads the playback order from alphaTab's own `MidiTickLookup` (the
 * `api.tickCache` of a live player, or `MidiFileGenerator.tickLookup` when
 * generating offline). Its `masterBars` list holds one entry per played
 * bar, in playback order, with repeats, alternate endings and directions
 * already expanded by alphaTab's `MidiPlaybackController` — nothing here
 * re-derives repeat semantics (constitution Principle V). Type-only alphaTab
 * import: this reads properties and stays platform-free.
 */
export function playbackOrderOf(score: at.model.Score, tickLookup: at.midi.MidiTickLookup): PlaybackOrder {
  return {
    masterBarStarts: score.masterBars.map((masterBar) => masterBar.start),
    plays: tickLookup.masterBars.map((lookup) => ({ masterBarIndex: lookup.masterBar.index, playbackStart: lookup.start })),
  };
}

/**
 * Moves a written-order syllable stream (`walkSyllables` /
 * `dispatchLyrics` output, whose ticks are notation ticks) onto the playback
 * timeline: each syllable is emitted once per play of its bar, at
 * `play.playbackStart + (tick - masterBarStart)`. GP dispatches one syllable
 * set per written bar, so a repeated bar sings the same syllables on every
 * pass unless a per-pass lyric line says otherwise (below); a bar that is never played (e.g. skipped by a direction) emits
 * nothing. Used by both the client's ticker and the pipeline's `.lrc`
 * generation so the two stay on the same timeline (constitution Principle II).
 *
 * A syllable belongs to the last bar starting at or before its tick (clamped
 * to the first bar, for a grace-shifted tick just before bar 1).
 *
 * Per-pass lines (`passLines`, feature per-pass-lyrics): on pass k (0-based:
 * how many times the bar has already been played) of a bar, when the pass
 * line with `line === k` has any syllable in that bar, that pass shows those
 * syllables instead of the song line's; otherwise it falls back to the song
 * line. A bar played once never reads a pass line.
 */
export function unrollSyllables(
  syllables: Syllable[],
  masterBarStarts: number[],
  plays: MasterBarPlay[],
  passLines: PassLyricLine[] = [],
): PlacedSyllable[] {
  const byBar = indexByBar(syllables, masterBarStarts);
  const passByBar = new Map(passLines.map((pass) => [pass.line, { syllables: pass.syllables, byBar: indexByBar(pass.syllables, masterBarStarts) }]));

  const placed: PlacedSyllable[] = [];
  const timesPlayed = new Map<number, number>();
  for (const play of plays) {
    const barStart = masterBarStarts[play.masterBarIndex];
    const pass = timesPlayed.get(play.masterBarIndex) ?? 0;
    timesPlayed.set(play.masterBarIndex, pass + 1);

    const passLine = passByBar.get(pass);
    const passIndexes = passLine?.byBar.get(play.masterBarIndex);
    if (passLine && passIndexes) {
      for (const index of passIndexes) {
        const syllable = passLine.syllables[index];
        placed.push({ text: syllable.text, tickPosition: play.playbackStart + (syllable.tickPosition - barStart), sourceIndex: index, line: pass });
      }
      continue;
    }
    for (const index of byBar.get(play.masterBarIndex) ?? []) {
      const syllable = syllables[index];
      placed.push({ text: syllable.text, tickPosition: play.playbackStart + (syllable.tickPosition - barStart), sourceIndex: index });
    }
  }
  return placed;
}

/**
 * Whether `next`, placed right after `previous` on the playback timeline,
 * starts a new run of a lyric line rather than continuing it: where the lyric
 * line changes (the song line and a per-pass line, or two pass lines), or
 * where playback jumps back within one line (`sourceIndex` not increasing).
 * The `.lrc` writer and the client's whole-line ticker both cut lines here,
 * besides at their display-line breaks.
 */
export function startsNewLyricRun(previous: Pick<PlacedSyllable, 'sourceIndex' | 'line'>, next: Pick<PlacedSyllable, 'sourceIndex' | 'line'>): boolean {
  return previous.line !== next.line || next.sourceIndex <= previous.sourceIndex;
}

function indexByBar(syllables: Syllable[], masterBarStarts: number[]): Map<number, number[]> {
  const byBar = new Map<number, number[]>();
  syllables.forEach((syllable, index) => {
    const bar = barIndexAt(masterBarStarts, syllable.tickPosition);
    const list = byBar.get(bar);
    if (list) list.push(index);
    else byBar.set(bar, [index]);
  });
  return byBar;
}

function barIndexAt(masterBarStarts: number[], tick: number): number {
  let lo = 0;
  let hi = masterBarStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (masterBarStarts[mid] <= tick) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
