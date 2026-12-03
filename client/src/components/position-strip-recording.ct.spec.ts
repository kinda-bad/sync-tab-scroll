import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import AppHarness from '../test-harness/AppHarness.svelte';
import { session, setStore, song } from '../test-harness/app-fixtures';

/**
 * progress-strip-times-and-seek (ui.md Position strip): in recording mode the
 * strip's times follow the recording, not the synth. The skewed fixture is
 * notated at 120 bpm (16 bars, 32 s) and recorded at 130 bpm (29.538 s), so
 * bar 9 starts at 16 s in the synth but 14.77 s in the recording.
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../../test-fixtures/fixture-catalog/recording-skewed');
const gp = fs.readFileSync(path.join(ROOT, 'recording-skewed.gp'));
const mp3 = fs.readFileSync(path.join(ROOT, 'recording.mp3'));
const syncPoints = JSON.parse(fs.readFileSync(path.join(ROOT, 'meta.json'), 'utf8')).syncPoints;
const recordingSong = { ...song, gpFilePath: '/skewed.gp', recordingPath: '/recording.mp3', syncPoints, lyricsLrc: null };

test.beforeEach(async ({ page }) => {
  await page.route('**/skewed.gp', (route) => route.fulfill({ body: gp, contentType: 'application/octet-stream' }));
  await page.route('**/recording.mp3', (route) => route.fulfill({ body: mp3, contentType: 'audio/mpeg' }));
  await page.setViewportSize({ width: 1280, height: 800 });
});

type Win = { __getApi: () => { isReadyForPlayback: boolean; player?: { output?: { audioElement?: HTMLAudioElement } } } | undefined };
const audioSeconds = (page: Page) => page.evaluate(() => (window as unknown as Win).__getApi()?.player?.output?.audioElement?.currentTime ?? -1);

async function loadRecording(page: Page, over: Parameters<typeof session>[1] = {}) {
  await setStore(page, 'lobby', session('lobby', { playbackSource: 'recording', ...over }), 'p1', [recordingSong]);
  const strip = page.getByRole('slider', { name: 'Song position' });
  // The recording's clock replaces the synth's once the audio's length is known.
  await expect(page.getByTestId('strip-length')).toHaveText('0:29', { timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__getApi()?.isReadyForPlayback ?? false), { timeout: 15_000 }).toBe(true);
  return strip;
}

test('the length and a marker’s time are the recording’s', async ({ mount, page }) => {
  await mount(AppHarness);
  await loadRecording(page, { startMarkerBar: 9 });
  // Bar 9 at 14.77 s in the recording (16 s in the synth).
  await expect(page.getByTestId('strip-chip-start')).toHaveText('0:14');
});

test('the current time follows the recording when the host seeks, and while it plays', async ({ mount, page }) => {
  await mount(AppHarness);
  const strip = await loadRecording(page);
  // Shift+Left from bar 1 wraps to the last bar, bar 16: 27.69 s in the recording, 30 s in the synth.
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(strip).toHaveAttribute('aria-valuenow', '27');
  await expect.poll(() => audioSeconds(page)).toBeGreaterThan(27);
  expect(Math.floor(await audioSeconds(page))).toBe(27);

  // Back one bar, to bar 15, and play. This late the two clocks are over 2 s
  // apart (25.85 s in the recording, 28 s in the synth), so a label within a
  // second of the audio is on the recording's clock.
  await page.keyboard.press('ArrowLeft');
  await expect(strip).toHaveAttribute('aria-valuenow', '25');
  await setStore(page, 'playback', session('playback', { playbackSource: 'recording', playbackState: { status: 'running', tickPosition: 14 * 3840, bpm: 120, serverTimestamp: Date.now() } }), 'p1', [recordingSong]);
  await expect.poll(() => audioSeconds(page), { timeout: 10_000 }).toBeGreaterThan(26.2);
  for (let i = 0; i < 3; i++) {
    const shown = Number(await page.getByRole('slider', { name: 'Song position' }).getAttribute('aria-valuenow'));
    const heard = await audioSeconds(page);
    expect(Math.abs(shown - Math.floor(heard))).toBeLessThanOrEqual(1);
    await page.waitForTimeout(400);
  }
});
