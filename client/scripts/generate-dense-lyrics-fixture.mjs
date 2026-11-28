/**
 * Generates `client/test-fixtures/dense-lyrics.gp`: one guitar track whose
 * GP lyrics put a syllable on every eighth note, the shape that made
 * alphaTab's own lyrics row draw neighboring syllables on top of each other
 * at phone width (phone-playback-layout-fixes item 3). A second lyric line
 * starts at bar 3, so those bars also stack two rows (GP lyric line 2, as
 * per-pass lyrics use it).
 *
 * The words are synthetic filler, not lyrics from any song.
 *
 * Run: `node scripts/generate-dense-lyrics-fixture.mjs` from `client/`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as at from '@coderline/alphatab';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'test-fixtures', 'dense-lyrics.gp');

const BARS = 4;
// Short words, as sung on eighth notes: a bar of them fits a phone-width row
// once each syllable reserves its width, but not before. "were" and "nearer"
// have no ascenders or descenders: alphaTab spaces stacked lyric lines by the
// ink height of the line above, so they leave the least room for the line
// below.
const WORDS = ['when', 'you', 'were', 'here', 'be-', 'fore', 'could', 'nearer'];
/** One word per eighth note: 8 per bar. */
const line = (bars, offset) =>
  Array.from({ length: bars * 8 }, (_, i) => WORDS[(i + offset) % WORDS.length]).join(' ');

const bar = Array(8).fill('3.3').join(' ');
const tex = [
  '\\title "Dense Lyrics Fixture"',
  '\\tempo 90',
  '.',
  `\\lyrics "${line(BARS, 0)}"`,
  `\\lyrics 2 "${line(BARS - 2, 3)}"`,
  `:8 ${Array(BARS).fill(bar).join(' | ')}`,
].join('\n');

const importer = new at.importer.AlphaTexImporter();
importer.initFromString(tex, new at.Settings());
const score = importer.readScore();
const gp = new at.exporter.Gp7Exporter().export(score, new at.Settings());
fs.writeFileSync(OUT, gp);
console.log(`wrote ${OUT}`);
