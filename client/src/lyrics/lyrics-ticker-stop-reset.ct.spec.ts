import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import * as at from '@coderline/alphatab';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import PlaybackEngineHarness from '../test-harness/PlaybackEngineHarness.svelte';

/**
 * Stop and seek back into a wordless intro, through the real engine (owner
 * report 2026-11-29, Cracker "Low": the ticker stayed where playback left
 * it). A Stop is what correctDrift does on one (playback-sync.ts): pause,
 * then park the cursor at the start. The song sings nothing until bar 3,
 * so the park point is before the first syllable, which has been sung.
 */
const BAR = 3840;
const GP = (() => {
  const settings = new at.Settings();
  const importer = new at.importer.AlphaTexImporter();
  const sung = '0.4.4 2.4.4 3.4.4 5.4.4';
  importer.initFromString(
    `\\tempo 120\n.\n\\track "Voice"\n\\lyrics "one two three four five six seven eight"\n\\ts 4 4 r.1 | r.1 | ${sung} | ${sung} | r.1`,
    settings,
  );
  return Buffer.from(new at.exporter.Gp7Exporter().export(importer.readScore(), settings));
})();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RECORDING_MP3 = fs.readFileSync(path.resolve(__dirname, '../../test-fixtures/fixture-catalog/recording-aligned/recording.mp3'));
// 120bpm: two bars every 4s of the recording.
const SYNC_POINTS = [
  { barIndex: 0, barOccurence: 0, barPosition: 0, millisecondOffset: 0 },
  { barIndex: 2, barOccurence: 0, barPosition: 0, millisecondOffset: 4000 },
];

type Win = { __getApi: () => at.AlphaTabApi; __switchSource: (s: string) => void };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function mountSong(mount: any, page: Page, scroll: string, source: 'synth' | 'recording') {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route('**/intro.gp', (route) => route.fulfill({ body: GP, contentType: 'application/octet-stream' }));
  await page.route('**/recording.mp3', (route) => route.fulfill({ body: RECORDING_MP3, contentType: 'audio/mpeg' }));
  await page.evaluate((value) => {
    localStorage.setItem('sync-tab-scroll:lyrics-measure-bar-line', 'on');
    localStorage.setItem('sync-tab-scroll:lyrics-measure-bar-number', 'on');
    localStorage.setItem('sync-tab-scroll:lyrics-ticker-scroll', value);
  }, scroll);
  await mount(PlaybackEngineHarness, {
    props: {
      gpFilePath: '/intro.gp',
      trackIndex: 0,
      recordingPath: '/recording.mp3',
      syncPoints: SYNC_POINTS,
      songOverrides: { lyricsTrackIndex: 0, lyricsLineIndex: 0, lyricLineBreaks: [8] },
    },
  });
  if (source === 'recording') await page.evaluate(() => (window as unknown as Win).__switchSource('recording'));
  await page.waitForFunction(() => (window as unknown as Win).__getApi()?.isReadyForPlayback === true, undefined, { timeout: 20_000 });
  await page.waitForSelector('.lyrics-overlay', { timeout: 20_000 });
}

/** Plays into bar 3's words, then stops as correctDrift does: pause, park at tick 0. */
async function playThenStop(page: Page) {
  await page.evaluate(() => (window as unknown as Win).__getApi().play());
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Win).__getApi().tickPosition), { timeout: 20_000 })
    .toBeGreaterThan(2 * BAR + 1200);
  await page.evaluate(() => {
    const api = (window as unknown as Win).__getApi();
    api.pause();
    api.tickPosition = 0;
  });
  // alphaTab can report one late position after pause() that moves the
  // cursor off the park point; correctDrift re-parks on its next check,
  // as this does.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const api = (window as unknown as Win).__getApi();
          if (api.tickPosition > 100) api.tickPosition = 0;
          return api.tickPosition;
        }),
      { intervals: [250] },
    )
    .toBeLessThan(100);
}

const offsetFromCenter = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel)!.getBoundingClientRect();
    const overlay = document.querySelector('.lyrics-overlay')!.getBoundingClientRect();
    return el.left + el.width / 2 - (overlay.left + overlay.width / 2);
  }, selector);

for (const source of ['synth', 'recording'] as const) {
  test(`(Every syllable, ${source}) Stop moves the ticker back to bar 1`, async ({ mount, page }) => {
    await mountSong(mount, page, 'constant', source);
    await playThenStop(page);
    await expect(page.locator('.lyrics-measure-marker--current')).toHaveText('1');
    await expect.poll(() => offsetFromCenter(page, '.lyrics-measure-marker--current').then(Math.abs), { timeout: 3_000 }).toBeLessThan(3);
  });
}

test('(Smooth) Stop moves the band back: the first word is ahead of the playhead line again', async ({ mount, page }) => {
  await mountSong(mount, page, 'glide', 'synth');
  await playThenStop(page);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const line = document.querySelector('.lyrics-glide-playhead')!.getBoundingClientRect();
        const first = document.querySelector('.lyrics-overlay .hview-lyrics-item')!.getBoundingClientRect();
        return first.left - (line.left + line.width / 2);
      }),
    )
    .toBeGreaterThan(100);
  await expect(page.locator('.lyrics-overlay .hview-lyrics-marker.lyrics-measure-marker--current')).toHaveText('1');
});
