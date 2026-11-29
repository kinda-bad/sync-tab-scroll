import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CatalogSong, Session } from '@sync-tab-scroll/shared';
import AppHarness from '../test-harness/AppHarness.svelte';

/**
 * The horizontal view through the real App (feature horizontal-scroll-view):
 * the personal Settings → View row, the band layout it switches to,
 * and the "rotate your phone" prompt for phones in portrait.
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const gpBuffer = fs.readFileSync(path.resolve(__dirname, '../../test-fixtures/synthetic-song.gp'));

const song: CatalogSong = {
  id: 'creep',
  catalogueId: 'default',
  name: 'Creep',
  artist: 'Radiohead',
  gpFilePath: '/fixture.gp',
  parts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
  lyricsLrc: null,
  lyricsTrackIndex: 0,
  lyricsLineIndex: 0,
  lyricLineBreaks: [6, 7, 6],
  recordingPath: null,
  syncPoints: null,
};

const session: Session = {
  code: 'ABCD',
  selectedSong: 'creep',
  availableParts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
  participants: [
    { id: 'p1', displayName: 'Alice', role: 'host', connectionStatus: 'connected', selectedPart: 0, readiness: 'ready', joinedAt: 0, userId: null },
  ],
  hostId: 'p1',
  playbackState: { status: 'stopped', tickPosition: 0, bpm: 120, serverTimestamp: 0 },
  countInEnabled: false,
  playbackSource: 'synth',
  lobbyCursorTick: null,
  spotlightMode: false,
  pendingHostRequest: null,
  unlockedCatalogueIds: [],
  hostBarsPerRow: null,
  earlyStopTick: null,
  startMarkerBar: null,
};

test.beforeEach(async ({ page }) => {
  await page.route('**/fixture.gp', (route) => route.fulfill({ body: gpBuffer, contentType: 'application/octet-stream' }));
});

async function enterPlayback(page: Page) {
  await page.evaluate(
    ({ session, song }) => {
      const store = (window as unknown as { __clientStore: { update: (fn: (s: unknown) => unknown) => void } }).__clientStore;
      const wsClient = (window as unknown as { __wsClient: unknown }).__wsClient;
      store.update((s) => ({ ...(s as object), view: 'playback', session, selfParticipantId: 'p1', catalog: [song], wsClient }));
    },
    { session, song },
  );
  await page.waitForSelector('.engine-containers.visible .at-surface svg', { timeout: 20_000 });
}

async function turnOnHorizontalView(page: Page) {
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('button', { name: 'Horizontal view: Off' }).click();
  await expect(page.getByRole('button', { name: 'Horizontal view: On' })).toBeVisible();
  await page.getByRole('button', { name: 'Close menu' }).click();
  await expect(page.getByRole('dialog', { name: 'Menu' })).toHaveCount(0);
}

test('the View tab row turns the horizontal view on, persisted on this device only, and the tab rebuilds as one line', async ({
  mount,
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await mount(AppHarness);
  await enterPlayback(page);
  await turnOnHorizontalView(page);

  expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:horizontal-view'))).toBe('on');
  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: { type: string }[] }).__sentMessages.map((m) => m.type));
  expect(sent.filter((t) => t !== 'readiness-update')).toEqual([]);

  await expect(page.locator('.engine-containers.horizontal')).toBeVisible();
  await expect(page.locator('.hview-playhead')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __getApi: () => { boundsLookup?: { staffSystems: unknown[] } } }).__getApi()?.boundsLookup?.staffSystems.length), { timeout: 20_000 }).toBe(1);
  // No rotate prompt in landscape.
  await expect(page.locator('.hview-rotate-prompt')).toBeHidden();
});

test('a phone in portrait gets a rotate prompt over the tab, which leaves the Bar reachable and offers the paged view', async ({ mount, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mount(AppHarness);
  await enterPlayback(page);
  await turnOnHorizontalView(page);

  const prompt = page.locator('.hview-rotate-prompt');
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText('Turn your phone sideways');
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
  // The Bar isn't covered: its Menu control is still the topmost element at its own position.
  const box = (await page.getByRole('button', { name: 'Menu', exact: true }).first().boundingBox())!;
  const topmost = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label'), {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
  });
  expect(topmost).toBe('Menu');

  await prompt.getByRole('button', { name: 'Use the paged view instead' }).click();
  await expect(prompt).toHaveCount(0);
  await expect(page.locator('.engine-containers.horizontal')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:horizontal-view'))).toBe('off');
});

for (const size of [
  { width: 844, height: 390 },
  { width: 1280, height: 800 },
]) {
  test(`at ${size.width}x${size.height} the whole tab band, and the staff in it, sits between the hazard strip and the Bar`, async ({ mount, page }) => {
    await page.setViewportSize(size);
    await mount(AppHarness);
    await enterPlayback(page);
    await turnOnHorizontalView(page);
    await page.waitForSelector('.engine-containers.horizontal .at-surface svg', { timeout: 20_000 });
    await page.locator('.engine-containers.horizontal').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(1500);
    const geometry = await page.evaluate(() => {
      const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      return { bandBottom: rect('.tab-band').bottom, surfaceBottom: rect('.at-surface').bottom, barTop: rect('.bar-wrap').top, viewTop: rect('.engine-containers.horizontal').top };
    });
    expect(geometry.viewTop).toBeLessThanOrEqual(26);
    expect(geometry.bandBottom).toBeLessThanOrEqual(geometry.barTop + 1);
    expect(geometry.surfaceBottom).toBeLessThanOrEqual(geometry.barTop + 1);
  });
}

// The paged view's lyrics strip at the bottom sits above the Bar, however
// tall the Bar is (user, 2026-11-28: at phone width, where the Bar wraps
// onto several rows, it hid part of a "One line at a time" strip).
for (const scroll of ['line', 'glide', 'constant']) {
  test(`at phone width the bottom lyrics strip (${scroll}) sits fully above the Bar`, async ({ mount, page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate((value) => localStorage.setItem('sync-tab-scroll:lyrics-ticker-scroll', value), scroll);
    await mount(AppHarness);
    await enterPlayback(page);
    await page.waitForSelector('.lyrics-overlay', { timeout: 20_000 });
    await page.waitForTimeout(300);
    const g = await page.evaluate(() => {
      const strip = document.querySelector('.lyrics-overlay')!.getBoundingClientRect();
      const bar = document.querySelector('.bar-wrap')!.getBoundingClientRect();
      return { stripBottom: strip.bottom, barTop: bar.top, barHeight: bar.height };
    });
    expect(g.barHeight).toBeGreaterThan(56);
    expect(g.stripBottom).toBeLessThanOrEqual(g.barTop);
  });
}
