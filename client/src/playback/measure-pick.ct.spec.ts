import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as at from '@coderline/alphatab';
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

// 32 bars, one note per beat: long enough that the horizontal view's one
// line runs well past the screen.
const LONG_GP = (() => {
  const settings = new at.Settings();
  const importer = new at.importer.AlphaTexImporter();
  const bars = Array.from({ length: 32 }, () => '0.4.4 2.4.4 3.4.4 5.4.4').join(' | ');
  importer.initFromString(`\\tempo 120\n.\n\\track "Guitar"\n\\ts 4 4 ${bars}`, settings);
  return Buffer.from(new at.exporter.Gp7Exporter().export(importer.readScore(), settings));
})();

test.beforeEach(async ({ page }) => {
  await page.route('**/fixture.gp', (route) => route.fulfill({ body: gpBuffer, contentType: 'application/octet-stream' }));
  await page.route('**/long.gp', (route) => route.fulfill({ body: LONG_GP, contentType: 'application/octet-stream' }));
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

test('once the pick ends, the host’s click on the tab seeks again', async ({ mount, page }) => {
  await mountReady(mount, page);
  await pushSession(page, 'host-1', makeSession('host-1'));
  await page.evaluate(() => (window as unknown as Win).__startMeasurePick('lobby-cursor'));
  const bar3 = await beatPoint(page, 3);
  await page.mouse.click(bar3.x, bar3.y);
  await expect.poll(() => pickResult(page)).toBe(3);

  const bar2 = await beatPoint(page, 2);
  await page.mouse.click(bar2.x, bar2.y);
  await expect.poll(() => seeks(page)).toHaveLength(1);
});

test('a press during a pick doesn’t arm the next seek event as a host seek', async ({ mount, page }) => {
  await mountReady(mount, page);
  await pushSession(page, 'host-1', makeSession('host-1'));
  await page.evaluate(() => {
    const w = window as unknown as Win;
    w.__startMeasurePick('start-marker');
    w.__getApi().beatMouseDown.trigger(null);
    w.__cancelMeasurePick();
    // A late seek event with no click behind it (alphaTab's own, after a
    // Stop's pause) must not go out as a host seek.
    w.__getApi().playerPositionChanged.trigger({ currentTime: 0, endTime: 10, currentTick: 5000, endTick: 0, isSeek: true, originalTempo: 120, modifiedTempo: 120 });
  });
  await page.waitForTimeout(400);
  expect(await seeks(page)).toEqual([]);
});

test('a click in the tab that hits no bar keeps the pick waiting', async ({ mount, page }) => {
  await mountReady(mount, page);
  await pushSession(page, 'host-1', makeSession('host-1'));
  await page.evaluate(() => (window as unknown as Win).__startMeasurePick('early-stop'));
  // Below the last row of the sheet: inside the tab, on no beat.
  const empty = await page.evaluate(() => {
    const surface = document.querySelector('.at-surface') as HTMLElement;
    const r = surface.getBoundingClientRect();
    const api = (window as unknown as { __getApi: () => { boundsLookup: { staffSystems: { realBounds: { y: number; h: number } }[] } } }).__getApi();
    const last = api.boundsLookup.staffSystems[api.boundsLookup.staffSystems.length - 1].realBounds;
    return { x: r.left + r.width / 2, y: r.top + Math.min(last.y + last.h + 20, r.height - 2) };
  });
  await page.mouse.click(empty.x, empty.y);
  await page.waitForTimeout(300);
  expect(await pickActive(page)).toBe(true);
  expect(await pickResult(page)).toBeUndefined();
});

test('a non-host engine picks too (the UI, not the binding, keeps picking to the host)', async ({ mount, page }) => {
  await mountReady(mount, page);
  await pushSession(page, 'member-1', makeSession('host-1'));
  await page.evaluate(() => (window as unknown as Win).__startMeasurePick('lobby-cursor'));
  const p = await beatPoint(page, 2);
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => pickResult(page)).toBe(2);
  expect(await seeks(page)).toEqual([]);
});

test('rebuilding the engine during a pick cancels it, and the old engine can no longer resolve one', async ({ mount, page }) => {
  await mountReady(mount, page);
  await pushSession(page, 'host-1', makeSession('host-1'));
  await page.evaluate(() => {
    const w = window as unknown as Win & { __oldApi: unknown };
    w.__oldApi = w.__getApi();
    w.__startMeasurePick('early-stop');
    // A view change rebuilds the engine (a same-kind part switch doesn't).
    (window as unknown as { __switchHorizontal: (on: boolean) => void }).__switchHorizontal(true);
  });
  await expect.poll(() => pickResult(page)).toBeNull();
  expect(await pickActive(page)).toBe(false);

  // A new pick isn't resolved by the destroyed engine's listener.
  const resolvedByOld = await page.evaluate(() => {
    const w = window as unknown as Win & { __oldApi: ReturnType<Win['__getApi']> & { beatMouseUp: { trigger: (b: unknown) => void } } };
    w.__startMeasurePick('early-stop');
    // The destroyed api has dropped its score: a beat shaped like bar 2's.
    w.__oldApi.beatMouseUp.trigger({ voice: { bar: { masterBar: { index: 1 } } } });
    return w.__measurePick() === null;
  });
  expect(resolvedByOld).toBe(false);
});

test('in the horizontal view, a click on a bar scrolled into view picks it', async ({ mount, page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await mountReady(mount, page, { gpFilePath: '/long.gp', horizontal: true });
  await page.waitForSelector('.at-surface svg', { timeout: 20_000 });
  await pushSession(page, 'host-1', makeSession('host-1'));
  // Scroll the one-line sheet so bar 20 is in the middle of the band.
  const scrolled = await page.evaluate(() => {
    const api = (window as unknown as Win).__getApi();
    const beat = api.score.tracks[0].staves[0].bars[19].voices[0].beats[0];
    const b = api.boundsLookup.findBeat(beat)!.visualBounds;
    const scroller = document.querySelector('.tab-scroll') as HTMLElement;
    scroller.scrollLeft = b.x - scroller.clientWidth / 2;
    return scroller.scrollLeft;
  });
  expect(scrolled).toBeGreaterThan(0);

  await page.evaluate(() => (window as unknown as Win).__startMeasurePick('early-stop'));
  const p = await beatPoint(page, 20);
  expect(p.x).toBeGreaterThan(0);
  expect(p.x).toBeLessThan(844);
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => pickResult(page)).toBe(20);
  expect(await seeks(page)).toEqual([]);
});

// --- Hover highlight (Phase 5): the bar a click would pick, outlined ------

/** Where bar N's highlight should sit on the page: its master bar's visual bounds. */
function barBox(page: Page, bar: number) {
  return page.evaluate((index) => {
    const api = (window as unknown as { __getApi: () => { boundsLookup: { findMasterBarByIndex: (i: number) => { visualBounds: { x: number; y: number; w: number; h: number } } } } }).__getApi();
    const vb = api.boundsLookup.findMasterBarByIndex(index).visualBounds;
    const r = document.querySelector('.at-surface')!.getBoundingClientRect();
    return { x: r.left + vb.x, y: r.top + vb.y, width: vb.w, height: vb.h };
  }, bar - 1);
}

async function expectHighlightOn(page: Page, bar: number) {
  const want = await barBox(page, bar);
  await expect(page.locator('.pick-hover')).toBeVisible();
  const got = (await page.locator('.pick-hover').boundingBox())!;
  expect(Math.abs(got.x - want.x)).toBeLessThan(2);
  expect(Math.abs(got.y - want.y)).toBeLessThan(2);
  expect(Math.abs(got.width - want.width)).toBeLessThan(2);
  expect(Math.abs(got.height - want.height)).toBeLessThan(2);
}

test('during a pick the bar under the mouse is outlined, following the pointer, and gone when the pick ends', async ({ mount, page }) => {
  await mountReady(mount, page);
  await pushSession(page, 'host-1', makeSession('host-1'));
  // No highlight outside a pick.
  const p2 = await beatPoint(page, 2);
  await page.mouse.move(p2.x, p2.y);
  await expect(page.locator('.pick-hover')).toHaveCount(0);

  await page.evaluate(() => (window as unknown as Win).__startMeasurePick('early-stop'));
  await page.mouse.move(p2.x + 1, p2.y);
  await expectHighlightOn(page, 2);
  const p3 = await beatPoint(page, 3);
  await page.mouse.move(p3.x, p3.y);
  await expectHighlightOn(page, 3);

  await page.evaluate(() => (window as unknown as Win).__cancelMeasurePick());
  await expect(page.locator('.pick-hover')).toHaveCount(0);
  // The listener went with the pick: moving again draws nothing.
  await page.mouse.move(p2.x, p2.y);
  await page.waitForTimeout(100);
  await expect(page.locator('.pick-hover')).toHaveCount(0);
});

test('touch input gets no hover highlight', async ({ mount, page }) => {
  await mountReady(mount, page);
  await page.evaluate(() => (window as unknown as Win).__startMeasurePick('early-stop'));
  const p = await beatPoint(page, 2);
  await page.evaluate(({ x, y }) => {
    document.elementFromPoint(x, y)!.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
  }, p);
  await page.waitForTimeout(100);
  await expect(page.locator('.pick-hover')).toHaveCount(0);
});

test('in the horizontal view the highlight follows the scrolled sheet', async ({ mount, page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await mountReady(mount, page, { gpFilePath: '/long.gp', horizontal: true });
  await page.waitForSelector('.at-surface svg', { timeout: 20_000 });
  await page.evaluate(() => {
    const api = (window as unknown as Win).__getApi();
    const beat = api.score.tracks[0].staves[0].bars[19].voices[0].beats[0];
    const b = api.boundsLookup.findBeat(beat)!.visualBounds;
    const scroller = document.querySelector('.tab-scroll') as HTMLElement;
    scroller.scrollLeft = b.x - scroller.clientWidth / 2;
  });
  await page.evaluate(() => (window as unknown as Win).__startMeasurePick('lobby-cursor'));
  const p = await beatPoint(page, 20);
  await page.mouse.move(p.x, p.y);
  await expectHighlightOn(page, 20);
});
