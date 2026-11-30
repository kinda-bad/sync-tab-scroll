/**
 * Check that a .gp edit changed only what it should: every track of the
 * "before" file is unchanged, at the same index, in the "after" file, and the
 * song's bars (master bars: time signatures, repeats, tempo marks) are
 * unchanged. Lists any tracks the "after" file adds.
 *
 * Usage, from the repo root:
 *   packages/pipeline/node_modules/.bin/tsx tools/catalog-patches/gp-compare-tracks.ts <before.gp> <after.gp> [<track index> ...]
 *
 * Optional track indexes are tracks that are *allowed* to differ (a custom
 * part being edited); every other track must be identical.
 *
 * Both files are read by alphaTab, as the app reads them, and compared as
 * alphaTab's own JSON form of the score, without its internal ids. So it works
 * whatever wrote the file (a script or Guitar Pro), and it catches changes a
 * text diff can't attribute, such as a shared beat edited for one track.
 * Exits 1 when anything that should be unchanged differs.
 */
import * as fs from 'node:fs';
import * as at from '@coderline/alphatab';

const [beforePath, afterPath, ...allowed] = process.argv.slice(2);
if (!beforePath || !afterPath) {
  console.error('usage: gp-compare-tracks.ts <before.gp> <after.gp> [<track index> ...]');
  process.exit(2);
}
const allowedIndexes = new Set(allowed.map(Number));

function load(path: string): any {
  const score = at.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(fs.readFileSync(path)), new at.Settings());
  return JSON.parse(at.model.JsonConverter.scoreToJson(score), (key, value) =>
    // alphaTab's internal ids, and note-to-note links (ties, slurs, hammer-ons)
    // stored as those ids, differ between loads of different files.
    key === 'id' || key.endsWith('noteid') ? undefined : value,
  );
}

/** The first path where two JSON values differ, or null when equal. */
function firstDifference(a: unknown, b: unknown, path = ''): string | null {
  if (typeof a !== typeof b || Array.isArray(a) !== Array.isArray(b) || (a === null) !== (b === null)) return path || '(root)';
  if (a && typeof a === 'object') {
    const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
    for (const key of keys) {
      const d = firstDifference((a as any)[key], (b as any)[key], `${path}.${key}`);
      if (d) return d;
    }
    return null;
  }
  return a === b ? null : path;
}

const before = load(beforePath);
const after = load(afterPath);
let failed = false;

const masterBars = firstDifference(before.masterbars, after.masterbars, 'masterbars');
console.log(masterBars ? `CHANGED  bars (master bars), first difference at ${masterBars}` : `ok       bars: ${before.masterbars.length}`);
if (masterBars) failed = true;

before.tracks.forEach((track: any, i: number) => {
  const other = after.tracks[i];
  if (!other) {
    console.log(`MISSING  track ${i} "${track.name}"`);
    failed = true;
    return;
  }
  const d = firstDifference(track, other, `tracks[${i}]`);
  if (!d) console.log(`ok       track ${i} "${track.name}"`);
  else if (allowedIndexes.has(i)) console.log(`changed  track ${i} "${other.name}" (allowed), first difference at ${d}`);
  else {
    console.log(`CHANGED  track ${i} "${track.name}", first difference at ${d}`);
    failed = true;
  }
});
after.tracks.slice(before.tracks.length).forEach((track: any, j: number) => {
  console.log(`added    track ${before.tracks.length + j} "${track.name}"`);
});
process.exit(failed ? 1 : 0);
