import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import AppHarness from '../test-harness/AppHarness.svelte';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { routeFixtures, session, setStore, song } from '../test-harness/app-fixtures';

// A 16-bar song, for walking several bars in a row.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const longGp = fs.readFileSync(path.resolve(__dirname, '../../test-fixtures/fixture-catalog/recording-skewed/recording-skewed.gp'));
const longSong = { ...song, gpFilePath: '/long.gp', lyricsLrc: null };

/**
 * progress-strip-times-and-seek (ui.md Arrow keys): the App's window keydown
 * turns the host's arrows into bar steps through seekAsHost, while paused or
 * stopped, and leaves them to fields that use them.
 */
test.beforeEach(async ({ page }) => {
  await routeFixtures(page);
  await page.setViewportSize({ width: 1280, height: 800 });
});

type Win = {
  __getApi: () => { isReadyForPlayback: boolean; tickPosition: number; tickCache: { masterBars: { start: number }[] } } | undefined;
  __sentMessages: { type: string; action?: string; tickPosition?: number }[];
};

async function pausedHost(page: Page) {
  await setStore(page, 'playback', session('playback', { playbackState: { status: 'paused', tickPosition: 0, bpm: 120, serverTimestamp: 0 } }));
  await expect(page.getByRole('slider', { name: 'Song position' })).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__getApi()?.isReadyForPlayback ?? false), { timeout: 15_000 }).toBe(true);
}

const passStart = (page: Page, i: number) => page.evaluate((i) => (window as unknown as Win).__getApi()!.tickCache.masterBars[i].start, i);
const seeks = (page: Page) => page.evaluate(() => (window as unknown as Win).__sentMessages.filter((m) => m.type === 'playback-control' && m.action === 'seek'));

test('a host’s Right while paused seeks to the next bar', async ({ mount, page }) => {
  await mount(AppHarness);
  await pausedHost(page);
  const bar2 = await passStart(page, 1);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => seeks(page)).toEqual([{ type: 'playback-control', action: 'seek', tickPosition: bar2 }]);
  expect(Math.abs((await page.evaluate(() => (window as unknown as Win).__getApi()!.tickPosition)) - bar2)).toBeLessThanOrEqual(10);
});

test('held Right steps several bars and sends one seek', async ({ mount, page }) => {
  await mount(AppHarness);
  await pausedHost(page);
  const passes = await page.evaluate(() => (window as unknown as Win).__getApi()!.tickCache.masterBars.length);
  expect(passes).toBeGreaterThan(1);
  // Repeats within the debounce: one seek, one pass on per repeat (wrapping
  // on a short song), however late alphaTab reports each step's position.
  const steps = passes + 1;
  const expected = await passStart(page, steps % passes);
  for (let i = 0; i < steps; i++) await page.keyboard.down('ArrowRight');
  await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(500);
  expect(await seeks(page)).toEqual([{ type: 'playback-control', action: 'seek', tickPosition: expected }]);
});

test('an arrow in a Settings measure field stays in the field and doesn’t seek; with the desktop Menu open elsewhere it seeks', async ({ mount, page }) => {
  await mount(AppHarness);
  await pausedHost(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Playback' }).click();
  const field = page.getByRole('spinbutton', { name: 'Lobby cursor measure' });
  await field.fill('12');
  await field.press('ArrowLeft');
  await page.waitForTimeout(400);
  expect(await seeks(page)).toEqual([]);
  await expect(field).toHaveValue('12');

  // Focus on the Menu's close button: the panel is non-modal, so the arrows seek.
  await page.getByRole('button', { name: 'Close menu' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await seeks(page)).length).toBe(1);
});

test('a member’s arrows do nothing', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, 'playback', session('playback', { playbackState: { status: 'paused', tickPosition: 0, bpm: 120, serverTimestamp: 0 } }), 'bob');
  await expect(page.getByRole('progressbar', { name: 'Song position' })).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(400);
  expect(await seeks(page)).toEqual([]);
});

test('quick presses each step one bar, however late alphaTab reports the position', async ({ mount, page }) => {
  await page.route('**/long.gp', (route) => route.fulfill({ body: longGp, contentType: 'application/octet-stream' }));
  await mount(AppHarness);
  await setStore(page, 'playback', session('playback', { playbackState: { status: 'paused', tickPosition: 0, bpm: 120, serverTimestamp: 0 } }), 'p1', [longSong]);
  const strip = page.getByRole('slider', { name: 'Song position' });
  await expect(strip).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__getApi()?.isReadyForPlayback ?? false), { timeout: 15_000 }).toBe(true);
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  // Bar 7, 12 s in at 120 bpm.
  await expect(strip).toHaveAttribute('aria-valuetext', '0:12 of 0:32, bar 7 beat 1');
  await expect.poll(() => seeks(page)).toEqual([{ type: 'playback-control', action: 'seek', tickPosition: 6 * 3840 }]);
});

type PickWin = { __startMeasurePick: () => void; __measurePick: () => unknown };
const tickNow = (page: Page) => page.evaluate(() => (window as unknown as Win).__getApi()!.tickPosition);

test('the arrows do nothing during a pick from the tab', async ({ mount, page }) => {
  await mount(AppHarness);
  await pausedHost(page);
  const before = await tickNow(page);
  await page.evaluate(() => (window as unknown as PickWin).__startMeasurePick());
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.waitForTimeout(500);
  expect(await seeks(page)).toEqual([]);
  expect(await tickNow(page)).toBe(before);
  expect(await page.evaluate(() => (window as unknown as PickWin).__measurePick())).not.toBeNull();
});

test('a press on the position strip during a pick cancels the pick and doesn’t seek', async ({ mount, page }) => {
  await mount(AppHarness);
  await pausedHost(page);
  const before = await tickNow(page);
  await page.evaluate(() => (window as unknown as PickWin).__startMeasurePick());
  const box = (await page.getByRole('slider', { name: 'Song position' }).boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height / 2);
  await expect.poll(() => page.evaluate(() => (window as unknown as PickWin).__measurePick())).toBeNull();
  await page.waitForTimeout(500);
  expect(await seeks(page)).toEqual([]);
  expect(await tickNow(page)).toBe(before);
  // The pick is over: the next press seeks as usual.
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height / 2);
  await expect.poll(() => seeks(page)).toHaveLength(1);
});

const longHost = async (page: Page, playbackState: { status: 'stopped' | 'paused' | 'running'; tickPosition: number }) =>
  setStore(page, 'playback', session('playback', { playbackState: { ...playbackState, bpm: 120, serverTimestamp: Date.now() } }), 'p1', [longSong]);

test('after Start and Stop park the cursor where a run of presses began, the next press steps from the cursor', async ({ mount, page }) => {
  await page.route('**/long.gp', (route) => route.fulfill({ body: longGp, contentType: 'application/octet-stream' }));
  await mount(AppHarness);
  await longHost(page, { status: 'stopped', tickPosition: 0 });
  const strip = page.getByRole('slider', { name: 'Song position' });
  await expect(strip).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__getApi()?.isReadyForPlayback ?? false), { timeout: 15_000 }).toBe(true);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(() => seeks(page)).toEqual([{ type: 'playback-control', action: 'seek', tickPosition: 3 * 3840 }]);
  // The server's echo, then Start and Stop: the Stop parks everyone back on bar 1.
  await longHost(page, { status: 'stopped', tickPosition: 3 * 3840 });
  await longHost(page, { status: 'running', tickPosition: 3 * 3840 });
  await expect(strip).toHaveAttribute('aria-disabled', 'true');
  await longHost(page, { status: 'stopped', tickPosition: 0 });
  await expect(strip).toHaveAttribute('aria-valuetext', '0:00 of 0:32, bar 1 beat 1');
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await seeks(page)).at(-1)).toEqual({ type: 'playback-control', action: 'seek', tickPosition: 3840 });
});

test('setting the start marker on a bar a run of presses passed through ends the run', async ({ mount, page }) => {
  await page.route('**/long.gp', (route) => route.fulfill({ body: longGp, contentType: 'application/octet-stream' }));
  await mount(AppHarness);
  await longHost(page, { status: 'stopped', tickPosition: 0 });
  const strip = page.getByRole('slider', { name: 'Song position' });
  await expect(strip).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__getApi()?.isReadyForPlayback ?? false), { timeout: 15_000 }).toBe(true);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(() => seeks(page)).toEqual([{ type: 'playback-control', action: 'seek', tickPosition: 3 * 3840 }]);
  // The server's echo of the run's seek, then the marker goes on bar 3,
  // which the run passed through, and the cursor parks there.
  await longHost(page, { status: 'stopped', tickPosition: 3 * 3840 });
  await setStore(
    page,
    'playback',
    session('playback', { startMarkerBar: 3, playbackState: { status: 'stopped', tickPosition: 2 * 3840, bpm: 120, serverTimestamp: Date.now() } }),
    'p1',
    [longSong],
  );
  await expect(strip).toHaveAttribute('aria-valuetext', /bar 3 beat 1/);
  const before = (await seeks(page)).length;
  await page.keyboard.press('ArrowRight');
  // From the cursor on bar 3 to bar 4, not from the run's last target to bar 5.
  await expect.poll(async () => (await seeks(page)).slice(before).at(-1)).toEqual({ type: 'playback-control', action: 'seek', tickPosition: 3 * 3840 });
});

test('a move of the Spotlight lobby cursor to a bar a run of presses passed through ends the run', async ({ mount, page }) => {
  await page.route('**/long.gp', (route) => route.fulfill({ body: longGp, contentType: 'application/octet-stream' }));
  await mount(AppHarness);
  await longHost(page, { status: 'stopped', tickPosition: 0 });
  const strip = page.getByRole('slider', { name: 'Song position' });
  await expect(strip).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__getApi()?.isReadyForPlayback ?? false), { timeout: 15_000 }).toBe(true);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(() => seeks(page)).toEqual([{ type: 'playback-control', action: 'seek', tickPosition: 3 * 3840 }]);
  // The server's echo of the run's seek, then Spotlight mode's lobby cursor
  // goes on bar 3, which the run passed through, and the cursor follows it.
  await longHost(page, { status: 'stopped', tickPosition: 3 * 3840 });
  await setStore(
    page,
    'playback',
    session('playback', { spotlightMode: true, lobbyCursorTick: 2 * 3840, playbackState: { status: 'stopped', tickPosition: 3 * 3840, bpm: 120, serverTimestamp: Date.now() } }),
    'p1',
    [longSong],
  );
  await expect(strip).toHaveAttribute('aria-valuetext', /bar 3 beat 1/);
  const before = (await seeks(page)).length;
  await page.keyboard.press('ArrowRight');
  // From the cursor on bar 3 to bar 4, not from the run's last target to bar 5.
  await expect.poll(async () => (await seeks(page)).slice(before).at(-1)).toEqual({ type: 'playback-control', action: 'seek', tickPosition: 3 * 3840 });
});

test('a host click on the tab, on a bar a run of presses passed through, ends the run', async ({ mount, page }) => {
  await page.route('**/long.gp', (route) => route.fulfill({ body: longGp, contentType: 'application/octet-stream' }));
  await mount(AppHarness);
  await longHost(page, { status: 'stopped', tickPosition: 0 });
  await expect(page.getByRole('slider', { name: 'Song position' })).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__getApi()?.isReadyForPlayback ?? false), { timeout: 15_000 }).toBe(true);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(() => seeks(page)).toEqual([{ type: 'playback-control', action: 'seek', tickPosition: 3 * 3840 }]);
  await longHost(page, { status: 'stopped', tickPosition: 3 * 3840 });
  // Back to bar 2 by a click on the tab: one of the run's earlier targets.
  const point = await page.evaluate(() => {
    type Api = {
      score: { tracks: { staves: { bars: { voices: { beats: unknown[] }[] }[] }[] }[] };
      boundsLookup: { findBeat: (beat: unknown) => { visualBounds: { x: number; y: number; w: number; h: number } } | null };
    };
    const api = (window as unknown as { __getApi: () => Api }).__getApi();
    const b = api.boundsLookup.findBeat(api.score.tracks[0].staves[0].bars[1].voices[0].beats[0])!.visualBounds;
    const r = document.querySelector('.at-surface')!.getBoundingClientRect();
    return { x: r.left + b.x + b.w / 2, y: r.top + b.y + b.h / 2 };
  });
  await page.mouse.click(point.x, point.y);
  // alphaTab settles a clicked tick a little off the bar line.
  await expect.poll(async () => Math.abs(((await seeks(page)).at(-1)?.tickPosition ?? -99) - 3840)).toBeLessThanOrEqual(10);
  const before = (await seeks(page)).length;
  await page.keyboard.press('ArrowRight');
  // From the cursor on bar 2 to bar 3, not from the run's last target to bar 5.
  await expect.poll(async () => (await seeks(page)).slice(before).at(-1)).toEqual({ type: 'playback-control', action: 'seek', tickPosition: 2 * 3840 });
});

test('presses before the player is ready move nothing, and the first press after steps one bar', async ({ mount, page }) => {
  await page.route('**/long.gp', (route) => route.fulfill({ body: longGp, contentType: 'application/octet-stream' }));
  // Hold the SoundFont back: the MIDI (and so the strip's clock) exists, but the player isn't ready.
  let releaseSoundFont!: () => void;
  const held = new Promise<void>((resolve) => (releaseSoundFont = resolve));
  await page.route('**/soundfont/**', async (route) => {
    await held;
    await route.continue();
  });
  await mount(AppHarness);
  // The session is stopped on bar 3; the cursor only gets there once the player is ready.
  await longHost(page, { status: 'stopped', tickPosition: 2 * 3840 });
  const strip = page.getByRole('slider', { name: 'Song position' });
  await expect(strip).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => (window as unknown as Win).__getApi()?.isReadyForPlayback ?? false)).toBe(false);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  releaseSoundFont();
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__getApi()?.isReadyForPlayback ?? false), { timeout: 15_000 }).toBe(true);
  // The next session broadcast parks the cursor on the session's bar.
  await longHost(page, { status: 'stopped', tickPosition: 2 * 3840 });
  await expect(strip).toHaveAttribute('aria-valuetext', '0:04 of 0:32, bar 3 beat 1');
  expect(await seeks(page)).toEqual([]);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => seeks(page)).toEqual([{ type: 'playback-control', action: 'seek', tickPosition: 3 * 3840 }]);
});

test('a seek from the position strip ends a run of arrow presses', async ({ mount, page }) => {
  await page.route('**/long.gp', (route) => route.fulfill({ body: longGp, contentType: 'application/octet-stream' }));
  await mount(AppHarness);
  await longHost(page, { status: 'paused', tickPosition: 0 });
  const strip = page.getByRole('slider', { name: 'Song position' });
  await expect(strip).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__getApi()?.isReadyForPlayback ?? false), { timeout: 15_000 }).toBe(true);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect(strip).toHaveAttribute('aria-valuetext', '0:06 of 0:32, bar 4 beat 1');
  // Back to where the run began, from the strip: the next press steps from there.
  const box = (await strip.boundingBox())!;
  await page.mouse.click(box.x + 1, box.y + box.height / 2);
  await expect(strip).toHaveAttribute('aria-valuetext', '0:00 of 0:32, bar 1 beat 1');
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await seeks(page)).at(-1)).toEqual({ type: 'playback-control', action: 'seek', tickPosition: 3840 });
});
