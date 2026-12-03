import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import PlaybackEngineHarness from '../test-harness/PlaybackEngineHarness.svelte';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GP_PATH = path.resolve(__dirname, '../../test-fixtures/fixture-catalog/lyrics-in-tab/lyrics-in-tab.gp');
const gpBuffer = fs.readFileSync(GP_PATH);

test.beforeEach(async ({ page }) => {
  await page.route('**/fixture.gp', (route) => route.fulfill({ body: gpBuffer, contentType: 'application/octet-stream' }));
});

/**
 * progress-strip-times-and-seek: the host-seek entry point (`seekAsHost`)
 * the position strip and arrow keys use runs what a real tab click does: it
 * moves the cursor at once, broadcasts one debounced `seek`, and while
 * stopped holds the tick locally until the server echoes it. Same real-engine
 * harness and readiness polling as default-start-point.ct.spec.ts.
 */
type Win = {
  __getApi: () => { isReadyForPlayback: boolean; tickPosition: number; score: { masterBars: unknown[] }; tickCache: { getMasterBarStart: (bar: unknown) => number } };
  __sentMessages: { type: string; action?: string; tickPosition?: number }[];
  __clientStore: { update: (fn: (s: unknown) => unknown) => void };
  __seekAsHost: (tick: number) => boolean;
  __startMeasurePick: (target: string) => void;
  __hostTabSeeks: () => number;
};

function makeSession(hostId: string, status: 'stopped' | 'running' | 'paused', tickPosition = 0) {
  return {
    code: 'ABCD',
    selectedSong: 'creep',
    availableParts: [],
    participants: [],
    hostId,
    playbackState: { status, tickPosition, bpm: 120, serverTimestamp: Date.now() },
    countInEnabled: false,
    playbackSource: 'synth' as const,
    lobbyCursorTick: null,
    spotlightMode: false,
    earlyStopTick: null,
    hostBarsPerRow: null,
    startMarkerBar: null,
  };
}

async function mountReady(mount: any, page: Page) {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__getApi().isReadyForPlayback), { timeout: 15_000 }).toBe(true);
}

async function pushSession(page: Page, selfParticipantId: string, session: ReturnType<typeof makeSession>) {
  await page.evaluate(
    ({ selfParticipantId, session }) => {
      (window as unknown as Win).__clientStore.update((s) => ({ ...(s as object), selfParticipantId, session: { ...session, playbackState: { ...session.playbackState, serverTimestamp: Date.now() } } }));
    },
    { selfParticipantId, session },
  );
}

const barStart = (page: Page, bar: number) =>
  page.evaluate((bar) => {
    const api = (window as unknown as Win).__getApi();
    return api.tickCache.getMasterBarStart(api.score.masterBars[bar - 1]);
  }, bar);
const seeks = (page: Page) => page.evaluate(() => (window as unknown as Win).__sentMessages.filter((m) => m.type === 'playback-control' && m.action === 'seek'));
const tickNow = (page: Page) => page.evaluate(() => (window as unknown as Win).__getApi().tickPosition);
const seekAsHost = (page: Page, tick: number) => page.evaluate((tick) => (window as unknown as Win).__seekAsHost(tick), tick);

test('a host seek while stopped moves the cursor, sends one seek, and holds until the echo', async ({ mount, page }) => {
  await mountReady(mount, page);
  await pushSession(page, 'host-1', makeSession('host-1', 'stopped'));
  const bar3 = await barStart(page, 3);

  expect(await seekAsHost(page, bar3)).toBe(true);
  await expect.poll(() => seeks(page)).toEqual([{ type: 'playback-control', action: 'seek', tickPosition: bar3 }]);
  // Before the echo, another store update doesn't snap the cursor back to 0.
  await pushSession(page, 'host-1', makeSession('host-1', 'stopped'));
  await page.waitForTimeout(300);
  expect(Math.abs((await tickNow(page)) - bar3)).toBeLessThanOrEqual(10);
  // The echo: it sticks, and nothing more is sent.
  await pushSession(page, 'host-1', makeSession('host-1', 'stopped', bar3));
  await page.waitForTimeout(300);
  expect(Math.abs((await tickNow(page)) - bar3)).toBeLessThanOrEqual(10);
  expect(await seeks(page)).toHaveLength(1);
});

test('a host seek while paused sends one seek', async ({ mount, page }) => {
  await mountReady(mount, page);
  await pushSession(page, 'host-1', makeSession('host-1', 'paused'));
  const bar2 = await barStart(page, 2);
  await seekAsHost(page, bar2);
  await expect.poll(() => seeks(page)).toEqual([{ type: 'playback-control', action: 'seek', tickPosition: bar2 }]);
  expect(Math.abs((await tickNow(page)) - bar2)).toBeLessThanOrEqual(10);
});

test('a non-host, or a host while running, sends nothing and reports no seek', async ({ mount, page }) => {
  await mountReady(mount, page);
  const bar2 = await barStart(page, 2);
  await pushSession(page, 'member-1', makeSession('host-1', 'stopped'));
  expect(await seekAsHost(page, bar2)).toBe(false);
  await pushSession(page, 'host-1', makeSession('host-1', 'running'));
  expect(await seekAsHost(page, bar2)).toBe(false);
  await page.waitForTimeout(500);
  expect(await seeks(page)).toEqual([]);
});

test('a burst of host seeks sends one debounced seek, to the last tick', async ({ mount, page }) => {
  await mountReady(mount, page);
  await pushSession(page, 'host-1', makeSession('host-1', 'stopped'));
  const [bar2, bar3, bar4] = [await barStart(page, 2), await barStart(page, 3), await barStart(page, 4)];
  await page.evaluate(
    (ticks) => {
      for (const t of ticks) (window as unknown as Win).__seekAsHost(t);
    },
    [bar2, bar3, bar4],
  );
  await page.waitForTimeout(500);
  expect(await seeks(page)).toEqual([{ type: 'playback-control', action: 'seek', tickPosition: bar4 }]);
  expect(Math.abs((await tickNow(page)) - bar4)).toBeLessThanOrEqual(10);
});

test('a burst of host seeks after a press on the tab that seeked nothing still sends only the last tick', async ({ mount, page }) => {
  await mountReady(mount, page);
  // The host presses a beat while playing: alphaTab reports the press
  // (beatMouseDown) whatever the seek settings say, and no seek follows it.
  await pushSession(page, 'host-1', makeSession('host-1', 'running'));
  await page.evaluate(() => (window as unknown as { __getApi: () => { beatMouseDown: { trigger: (beat: unknown) => void } } }).__getApi().beatMouseDown.trigger(null));
  await pushSession(page, 'host-1', makeSession('host-1', 'paused'));
  await page.waitForTimeout(300);
  const [bar2, bar3, bar4] = [await barStart(page, 2), await barStart(page, 3), await barStart(page, 4)];
  const tabSeeksBefore = await page.evaluate(() => (window as unknown as Win).__hostTabSeeks());
  // alphaTab reports each assignment late, so the earlier targets' position
  // events arrive once only the last target is remembered as programmatic.
  await page.evaluate(
    (ticks) => {
      for (const t of ticks) (window as unknown as Win).__seekAsHost(t);
    },
    [bar2, bar3, bar4],
  );
  await page.waitForTimeout(500);
  expect(await seeks(page)).toEqual([{ type: 'playback-control', action: 'seek', tickPosition: bar4 }]);
  expect(await page.evaluate(() => (window as unknown as Win).__hostTabSeeks())).toBe(tabSeeksBefore);
});

test('a press on the tab while running does not send the next stray seek as a tab click', async ({ mount, page }) => {
  await mountReady(mount, page);
  await pushSession(page, 'host-1', makeSession('host-1', 'running'));
  await page.evaluate(() => (window as unknown as { __getApi: () => { beatMouseDown: { trigger: (beat: unknown) => void } } }).__getApi().beatMouseDown.trigger(null));
  await pushSession(page, 'host-1', makeSession('host-1', 'paused'));
  await page.waitForTimeout(300);
  const bar3 = await barStart(page, 3);
  const tabSeeksBefore = await page.evaluate(() => (window as unknown as Win).__hostTabSeeks());
  // Stands in for alphaTab's own late seek after a pause: a seek event that
  // no click and no seekAsHost asked for.
  await page.evaluate((t) => ((window as unknown as { __getApi: () => { tickPosition: number } }).__getApi().tickPosition = t), bar3);
  await page.waitForTimeout(500);
  expect(await seeks(page)).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as Win).__hostTabSeeks())).toBe(tabSeeksBefore);
});

test('a host seek during a pick from the tab sends nothing and leaves the pick active', async ({ mount, page }) => {
  await mountReady(mount, page);
  await pushSession(page, 'host-1', makeSession('host-1', 'paused'));
  const before = await tickNow(page);
  await page.evaluate(() => (window as unknown as Win).__startMeasurePick('start-marker'));
  await seekAsHost(page, await barStart(page, 3));
  await page.waitForTimeout(500);
  expect(await seeks(page)).toEqual([]);
  expect(await tickNow(page)).toBe(before);
  expect(await page.evaluate(() => (window as unknown as { __measurePick: () => unknown }).__measurePick())).not.toBeNull();
});

test('a host seek before the player is ready moves nothing and reports no seek', async ({ mount, page }) => {
  // Hold the SoundFont back: the MIDI exists, but the player isn't ready.
  let releaseSoundFont!: () => void;
  const held = new Promise<void>((resolve) => (releaseSoundFont = resolve));
  await page.route('**/soundfont/**', async (route) => {
    await held;
    await route.continue();
  });
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __getApi: () => { tickCache: unknown } }).__getApi().tickCache != null), { timeout: 15_000 }).toBe(true);
  await pushSession(page, 'host-1', makeSession('host-1', 'stopped'));
  const before = await tickNow(page);
  const notReady = !(await page.evaluate(() => (window as unknown as Win).__getApi().isReadyForPlayback));
  const seeked = await seekAsHost(page, await barStart(page, 2));
  await page.waitForTimeout(300);
  const [sent, after] = [await seeks(page), await tickNow(page)];
  releaseSoundFont();
  expect(notReady).toBe(true);
  expect(seeked).toBe(false);
  expect(sent).toEqual([]);
  // alphaTab settles a tick or so off on its own; nowhere near bar 2.
  expect(Math.abs(after - before)).toBeLessThanOrEqual(10);
});
