import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import PlaybackEngineHarness from '../test-harness/PlaybackEngineHarness.svelte';

/**
 * Picking a measure from the tab (pick-measure-from-tab, ui.md "Pick from
 * the tab"), engine side: during a pick, a real click on a bar resolves the
 * pick with that bar's written number and moves nothing (alphaTab's own
 * click handling reports the beat; session-sync-binding.ts turns seek on
 * click off for the length of the pick).
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Four bars on track 0.
const GP_PATH = path.resolve(__dirname, '../../test-fixtures/fixture-catalog/lyrics-in-tab/lyrics-in-tab.gp');
const gpBuffer = fs.readFileSync(GP_PATH);

type SentMessage = { type: string; action?: string; tickPosition?: number };
type Win = {
  __getApi: () => {
    isReadyForPlayback: boolean;
    tickPosition: number;
    score: { tracks: { staves: { bars: { voices: { beats: unknown[] }[] }[] }[] }[] };
    boundsLookup: { findBeat: (beat: unknown) => { visualBounds: { x: number; y: number; w: number; h: number } } | null };
    beatMouseDown: { trigger: (beat: unknown) => void };
    playerPositionChanged: { trigger: (e: unknown) => void };
  };
  __sentMessages: SentMessage[];
  __clientStore: { update: (fn: (s: unknown) => unknown) => void };
  __startMeasurePick: (target: string) => void;
  __cancelMeasurePick: () => void;
  __measurePick: () => unknown;
  __pickResult: number | null | undefined;
};

test.beforeEach(async ({ page }) => {
  await page.route('**/fixture.gp', (route) => route.fulfill({ body: gpBuffer, contentType: 'application/octet-stream' }));
});

function makeSession(hostId: string, status: 'stopped' | 'running' | 'paused' = 'stopped') {
  return {
    code: 'ABCD',
    selectedSong: 'creep',
    availableParts: [],
    participants: [],
    hostId,
    playbackState: { status, tickPosition: 0, bpm: 120, serverTimestamp: Date.now() },
    countInEnabled: false,
    playbackSource: 'synth',
    lobbyCursorTick: null,
    spotlightMode: false,
    earlyStopTick: null,
    hostBarsPerRow: null,
    startMarkerBar: null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function mountReady(mount: any, page: Page, props: Record<string, unknown> = {}) {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0, ...props } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__getApi().isReadyForPlayback), { timeout: 15_000 }).toBe(true);
  return component;
}

async function pushSession(page: Page, selfParticipantId: string, session: ReturnType<typeof makeSession>) {
  await page.evaluate(
    ({ selfParticipantId, session }) => {
      (window as unknown as Win).__clientStore.update((s) => ({ ...(s as object), selfParticipantId, session: { ...session, playbackState: { ...session.playbackState, serverTimestamp: Date.now() } } }));
    },
    { selfParticipantId, session },
  );
}

/** Page coordinates of the middle of a bar's first beat (1-based bar), scrolled into view. */
async function beatPoint(page: Page, bar: number): Promise<{ x: number; y: number }> {
  return page.evaluate((index) => {
    const api = (window as unknown as Win).__getApi();
    const beat = api.score.tracks[0].staves[0].bars[index].voices[0].beats[0];
    const b = api.boundsLookup.findBeat(beat)!.visualBounds;
    const surface = document.querySelector('.at-surface') as HTMLElement;
    let r = surface.getBoundingClientRect();
    const x = r.left + b.x + b.w / 2;
    const y = r.top + b.y + b.h / 2;
    if (x < 0 || x > window.innerWidth || y < 0 || y > window.innerHeight) {
      window.scrollTo(window.scrollX + x - window.innerWidth / 2, window.scrollY + y - window.innerHeight / 2);
      r = surface.getBoundingClientRect();
      return { x: r.left + b.x + b.w / 2, y: r.top + b.y + b.h / 2 };
    }
    return { x, y };
  }, bar - 1);
}

function seeks(page: Page) {
  return page.evaluate(() => (window as unknown as Win).__sentMessages.filter((m) => m.type === 'playback-control' && m.action === 'seek'));
}

const tickNow = (page: Page) => page.evaluate(() => (window as unknown as Win).__getApi().tickPosition);
const pickResult = (page: Page) => page.evaluate(() => (window as unknown as Win).__pickResult);
const pickActive = (page: Page) => page.evaluate(() => (window as unknown as Win).__measurePick() !== null);

test('a click on a bar during a pick resolves it with that bar, without seeking', async ({ mount, page }) => {
  await mountReady(mount, page);
  await pushSession(page, 'host-1', makeSession('host-1'));
  await page.waitForTimeout(300);
  const before = await tickNow(page);

  await page.evaluate(() => (window as unknown as Win).__startMeasurePick('early-stop'));
  const p = await beatPoint(page, 3);
  await page.mouse.click(p.x, p.y);

  await expect.poll(() => pickResult(page)).toBe(3);
  expect(await pickActive(page)).toBe(false);
  await page.waitForTimeout(400);
  expect(Math.abs((await tickNow(page)) - before)).toBeLessThanOrEqual(10);
  expect(await seeks(page)).toEqual([]);
});
