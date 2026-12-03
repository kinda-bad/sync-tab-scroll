import { test, expect } from '@playwright/experimental-ct-svelte';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import PlaybackEngineHarness from '../test-harness/PlaybackEngineHarness.svelte';
import { lightTabColors, monoDarkTabColors, monoLightTabColors } from '../tab/brand-colors';
import type { PlaybackStatus } from '@sync-tab-scroll/shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GP_PATH = path.resolve(__dirname, '../../test-fixtures/synthetic-song.gp');
const gpBuffer = fs.readFileSync(GP_PATH);
// 87 BPM variant (generated from synthetic-song.gp via alphaTab's
// Gp7Exporter) for real-playback tempo assertions: the base fixture is
// 120 BPM, the same value as `PlaybackState.bpm`'s hardcoded default, so
// a tempo read off it can't distinguish "real tempo" from "nobody ever
// read the tempo" — the exact coincidence that masked the shipped
// hardcoded-120 bug.
const GP_87_PATH = path.resolve(__dirname, '../../test-fixtures/synthetic-song-87bpm.gp');
const gp87Buffer = fs.readFileSync(GP_87_PATH);
// Two real, distinct-content tracks (track 0: frets 3/5, track 1: frets
// 8/10 — same notes shifted, not a byte-identical clone) for the
// part-switch regression test below: a single-track fixture can't tell
// "re-rendered the new track" apart from "rendered nothing new at all".
const GP_TWO_TRACK_PATH = path.resolve(__dirname, '../../test-fixtures/two-track-song.gp');
const gpTwoTrackBuffer = fs.readFileSync(GP_TWO_TRACK_PATH);

let pageErrors: string[];

test.beforeEach(async ({ page }) => {
  await page.route('**/fixture.gp', (route) => route.fulfill({ body: gpBuffer, contentType: 'application/octet-stream' }));
  await page.route('**/two-track.gp', (route) => route.fulfill({ body: gpTwoTrackBuffer, contentType: 'application/octet-stream' }));
  pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
});

// settings-menu-reorganization: the Settings modal's Lobby cursor and Early
// stop inputs take bars, converted against the bars this engine publishes.
for (const isLyricsPart of [false, true]) {
  test(`publishes the loaded song's bars in playback order (${isLyricsPart ? 'headless lyrics part' : 'tab part'})`, async ({ mount, page }) => {
    await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0, isLyricsPart } });

    await expect
      .poll(() => page.evaluate(() => ((window as unknown as { __getBarTickMap: () => { plays: unknown[] } | null }).__getBarTickMap()?.plays.length ?? 0)), { timeout: 20_000 })
      .toBeGreaterThan(0);
    const plays = await page.evaluate(() => (window as unknown as { __getBarTickMap: () => { plays: { bar: number; start: number; end: number }[] } }).__getBarTickMap().plays);
    expect(plays[0]).toMatchObject({ bar: 1, start: 0 });
    for (const p of plays) expect(p.end).toBeGreaterThan(p.start);
  });
}

/**
 * SCOPE NOTE (rewritten 2026-07-04): this file previously documented that
 * `api.isReadyForPlayback` "never becomes true under browser automation"
 * (blamed on Chrome's autoplay policy). That diagnosis was wrong: the
 * synth worker was dying on a silent 404 of `/assets/alphaTab.worker.mjs`
 * because (a) ct-core only honors `ctViteConfig` from `projects[0]` and
 * (b) alphaTab's ESM worker files were never emitted into the CT bundle —
 * both fixed in playwright.config.ts. Real synth playback now runs under
 * headless CT: `isReadyForPlayback` resolves in ~2s and `play()` produces
 * genuine ticking `playerPositionChanged` events (see the real-playback
 * test below). The clientStore-subscription logic gated on
 * `isReadyForPlayback` (drift correction, Spotlight force-follow,
 * host-only paused-only seek) is therefore now testable here — currently
 * still covered at the pure-function level by `playback-sync.test.ts`;
 * porting it to real-playback CT coverage is an open follow-up.
 */
test('constructs the engine and renders real tab output without crashing', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });

  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  await page.waitForTimeout(500);
  expect(pageErrors).toEqual([]);
});

/**
 * Regression test for the theme-persistence bug (feedback-theme-persistence-bed6):
 * `ensurePlaybackEngine()` used to hardcode a freshly-created engine's
 * `state.theme` (and the `theme` passed to `createTabRenderer()`) to
 * `'dark'`, ignoring the persisted theme preference. The engine now reads
 * `theme.ts`'s `themePreference` (which the document palette follows too).
 * Stores the preference via `page.evaluate` (so it's in place before
 * `PlaybackEngineHarness.svelte`'s `onMount` calls `ensurePlaybackEngine`)
 * and asserts the rendered tab's
 * glyph color matches `lightTabColors.foreground`, not the dark default —
 * mirroring `tab-renderer.ct.spec.ts`'s "setTheme visibly changes rendered
 * resource colors" test's computed-style-on-`svg text` assertion style.
 */
test('a freshly-created engine picks up the stored theme instead of hardcoding dark', async ({ mount, page }) => {
  // Playwright CT's `page` fixture has already navigated to the mount
  // index page by the time the test body runs, so `addInitScript` (which
  // only affects *future* navigations) is too late here — store the
  // preference directly instead, before `mount()` injects/mounts the
  // component into that already-loaded document.
  await page.evaluate(() => {
    localStorage.setItem('sync-tab-scroll:theme', 'light');
  });

  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  // Resolve lightTabColors.foreground (an alphaTab Color instance, r/g/b/a
  // fields) to the same canonical string format getComputedStyle returns,
  // by round-tripping it through the browser's own CSS color parser rather
  // than hand-formatting an "rgb(...)" literal that might not match
  // however alphaTab actually serializes the fill.
  const { r, g, b, a } = lightTabColors.foreground;
  const expectedFill = await page.evaluate(
    ({ r, g, b, a }) => {
      const probe = document.createElement('div');
      probe.style.color = `rgba(${r}, ${g}, ${b}, ${a / 255})`;
      document.body.appendChild(probe);
      const resolved = getComputedStyle(probe).color;
      probe.remove();
      return resolved;
    },
    { r, g, b, a },
  );

  const actualFill = await component.getByTestId('tab-container').locator('svg text').first().evaluate((el) => getComputedStyle(el).fill);
  expect(actualFill).toBe(expectedFill);
});

// Mono (brand.md, Themes › Mono): the engine's theme read must recognize
// both Mono values too, not fall back to riot's dark colors.
for (const [theme, colors] of [['mono-dark', monoDarkTabColors], ['mono-light', monoLightTabColors]] as const) {
  test(`a freshly-created engine renders ${theme}'s ink-colored notation`, async ({ mount, page }) => {
    await page.evaluate((t) => {
      localStorage.setItem('sync-tab-scroll:theme', t);
    }, theme);
    const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
    await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });
    const { r, g, b, a } = colors.foreground;
    const expectedFill = await page.evaluate(
      ({ r, g, b, a }) => {
        const probe = document.createElement('div');
        probe.style.color = `rgba(${r}, ${g}, ${b}, ${a / 255})`;
        document.body.appendChild(probe);
        const resolved = getComputedStyle(probe).color;
        probe.remove();
        return resolved;
      },
      { r, g, b, a },
    );
    const actualFill = await component.getByTestId('tab-container').locator('svg text').first().evaluate((el) => getComputedStyle(el).fill);
    expect(actualFill).toBe(expectedFill);
  });
}

/**
 * Playback-tick-report reporter (plan-playback-sync-fixes): deliberately not
 * gated on `api.isReadyForPlayback` (see SCOPE NOTE above — that flag never
 * resolves under browser automation), so it's testable here independent of
 * that known limitation. Drives the real `clientStore` (exposed by the
 * harness as `window.__clientStore` for this purpose) rather than the real
 * WS server.
 */
function makeSession(overrides: { hostId: string; status: PlaybackStatus }) {
  return {
    code: 'ABCD',
    selectedSong: 'creep',
    availableParts: [],
    participants: [],
    hostId: overrides.hostId,
    playbackState: { status: overrides.status, tickPosition: 0, bpm: 120, serverTimestamp: Date.now() },
    countInEnabled: false,
    lobbyCursorTick: null,
    spotlightMode: false,
  };
}

test('reports tickPosition periodically while host and running', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  await page.evaluate((session) => {
    (window as unknown as { __clientStore: { update: (fn: (s: unknown) => unknown) => void } }).__clientStore.update((s) => ({
      ...(s as object),
      selfParticipantId: 'host-1',
      session,
    }));
  }, makeSession({ hostId: 'host-1', status: 'running' }));

  await expect
    .poll(
      async () => {
        const messages = await page.evaluate(() => (window as unknown as { __sentMessages: { type: string }[] }).__sentMessages);
        return messages.filter((m) => m.type === 'playback-tick-report').length;
      },
      { timeout: 5_000 },
    )
    .toBeGreaterThan(0);

  const reports = await page.evaluate(() =>
    (window as unknown as { __sentMessages: { type: string; tickPosition?: number }[] }).__sentMessages.filter((m) => m.type === 'playback-tick-report'),
  );
  const tickPosition = await page.evaluate(() => (window as unknown as { __getApi: () => { tickPosition: number } }).__getApi().tickPosition);
  expect(reports[0].tickPosition).toBe(tickPosition);
});

test('does not report tickPosition when not host', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  await page.evaluate((session) => {
    (window as unknown as { __clientStore: { update: (fn: (s: unknown) => unknown) => void } }).__clientStore.update((s) => ({
      ...(s as object),
      selfParticipantId: 'member-1',
      session,
    }));
  }, makeSession({ hostId: 'host-1', status: 'running' }));

  await page.waitForTimeout(1_500);
  const reports = await page.evaluate(() =>
    (window as unknown as { __sentMessages: { type: string }[] }).__sentMessages.filter((m) => m.type === 'playback-tick-report'),
  );
  expect(reports).toEqual([]);
});

/**
 * The position strip's tick store (plan-hazard-bar-progress, when the
 * hazard bar showed song position; now PlaybackStrip.svelte does): a third,
 * narrowly-scoped `playerPositionChanged` subscription (distinct from the
 * lrc-line-matching and seek-broadcast ones already covered above) writes
 * the current tick to `playbackPosition` (playback-position.ts) on every real
 * alphaTab instance, unconditionally (no host/session gating).
 *
 * DRIVING NOTE: this test injects a known `currentTick` via
 * `api.playerPositionChanged.trigger(...)` (the same public method
 * alphaTab's worker-message handler uses internally) so the expected
 * tick is exact and deterministic. It is *not* because real emission is
 * impossible — the real-playback test below drives the genuine synth
 * loop. (A previous version of this note claimed real position broadcasts
 * "never happen under browser automation"; that was the dead-synth-worker
 * config bug described in the SCOPE NOTE above, not a real limitation.)
 */
async function readPlaybackPosition(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const store = (window as unknown as { __playbackPosition: { subscribe: (fn: (p: number) => void) => () => void } }).__playbackPosition;
    let value: unknown;
    const unsub = store.subscribe((p) => {
      value = p;
    });
    unsub();
    return value as number;
  });
}

test('tracks the current tick in playbackPosition from playerPositionChanged', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  expect(await readPlaybackPosition(page)).toBe(0);

  await page.evaluate(() => {
    const api = (window as unknown as {
      __getApi: () => { playerPositionChanged: { trigger: (e: unknown) => void } };
    }).__getApi();
    api.playerPositionChanged.trigger({ currentTime: 5, endTime: 10, currentTick: 1234, endTick: 3840, isSeek: false, originalTempo: 120, modifiedTempo: 120 });
  });

  await expect.poll(() => readPlaybackPosition(page), { timeout: 5_000 }).toBeGreaterThan(0);
  expect(await readPlaybackPosition(page)).toBe(1234);
});

/**
 * Real synth playback, end to end: waits for `isReadyForPlayback`, calls
 * `api.play()`, and asserts on events emitted by alphaTab's actual
 * playback loop — no `trigger()` injection anywhere. Uses the 87 BPM
 * fixture (see top of file) so the tempo assertion cannot pass by
 * coinciding with a hardcoded 120 default. This is the regression guard
 * for the shipped never-read-the-real-tempo bug class: any future path
 * that fakes or defaults tempo instead of reading it from the score
 * fails the `originalTempo === 87` assertion.
 */
test('real playback emits real tempo and drives playbackPosition', async ({ mount, page }) => {
  await page.route('**/fixture-87.gp', (route) => route.fulfill({ body: gp87Buffer, contentType: 'application/octet-stream' }));

  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture-87.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  await page.evaluate(() => {
    const api = (window as unknown as {
      __getApi: () => { playerPositionChanged: { on: (fn: (e: unknown) => void) => void } };
    }).__getApi();
    const events: unknown[] = [];
    (window as unknown as { __posEvents: unknown[] }).__posEvents = events;
    api.playerPositionChanged.on((e) => {
      const ev = e as { currentTime: number; endTime: number; originalTempo: number };
      events.push({ currentTime: ev.currentTime, endTime: ev.endTime, originalTempo: ev.originalTempo });
    });
  });

  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __getApi: () => { isReadyForPlayback: boolean } }).__getApi().isReadyForPlayback), {
      timeout: 15_000,
    })
    .toBe(true);

  await page.evaluate(() => (window as unknown as { __getApi: () => { play: () => boolean } }).__getApi().play());

  // Skip the stale all-zero events alphaTab re-fires before the loop ticks.
  const readRealEvents = () =>
    page.evaluate(() =>
      ((window as unknown as { __posEvents: { currentTime: number; endTime: number; originalTempo: number }[] }).__posEvents ?? []).filter((e) => e.currentTime > 0),
    );
  await expect.poll(async () => (await readRealEvents()).length, { timeout: 10_000 }).toBeGreaterThan(0);
  await expect.poll(() => readPlaybackPosition(page), { timeout: 10_000 }).toBeGreaterThan(0);
  const realEvents = await readRealEvents();
  expect(realEvents[0].originalTempo).toBe(87);
  expect(realEvents[0].endTime).toBeGreaterThan(0);

  await page.evaluate(() => (window as unknown as { __getApi: () => { stop: () => void } }).__getApi().stop());
});

test('does not report tickPosition when status is not running', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  await page.evaluate((session) => {
    (window as unknown as { __clientStore: { update: (fn: (s: unknown) => unknown) => void } }).__clientStore.update((s) => ({
      ...(s as object),
      selfParticipantId: 'host-1',
      session,
    }));
  }, makeSession({ hostId: 'host-1', status: 'paused' }));

  await page.waitForTimeout(1_500);
  const reports = await page.evaluate(() =>
    (window as unknown as { __sentMessages: { type: string }[] }).__sentMessages.filter((m) => m.type === 'playback-tick-report'),
  );
  expect(reports).toEqual([]);
});

/**
 * Constitution Principle X (feedback-code-audit-2026-11-28 F004): every
 * engine rebuild used to leave the old engine's clientStore subscription
 * and its 1 s tick-report interval running, so each rebuild added another
 * reporter. After two rebuilds only the live engine may report: about one
 * report a second, not three.
 */
test('a rebuilt engine stops the old instance sending playback-tick-report', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  await page.evaluate((session) => {
    (window as unknown as { __clientStore: { update: (fn: (s: unknown) => unknown) => void } }).__clientStore.update((s) => ({
      ...(s as object),
      selfParticipantId: 'host-1',
      session,
    }));
  }, makeSession({ hostId: 'host-1', status: 'running' }));

  // Two rebuilds (a song change tears the engine down and builds a new one).
  await page.evaluate(() => {
    const w = window as unknown as { __switchSong: (id: string, gp: string, trackIndex: number) => void };
    w.__switchSong('rebuild-1', '/fixture.gp', 0);
    w.__switchSong('rebuild-2', '/fixture.gp', 0);
  });

  await page.evaluate(() => {
    (window as unknown as { __sentMessages: unknown[] }).__sentMessages.length = 0;
  });
  await page.waitForTimeout(3_200);
  const reports = await page.evaluate(
    () => (window as unknown as { __sentMessages: { type: string }[] }).__sentMessages.filter((m) => m.type === 'playback-tick-report').length,
  );
  // One live reporter gives 3 in 3.2 s; three leaked ones would give 9.
  expect(reports).toBeGreaterThan(0);
  expect(reports).toBeLessThanOrEqual(4);
});

/**
 * Regression test: switching parts previously changed which row showed the
 * pink "selected" state in the Song & part modal, but never re-rendered the
 * tab, because `ensurePlaybackEngine` short-circuited unconditionally
 * (`if (state) return;`) on any call after the first — including a later
 * call with a genuinely different trackIndex. Uses a real two-track
 * fixture with distinct content per track (not a clone), since a
 * single-track fixture can't distinguish "re-rendered the new track" from
 * "rendered nothing new at all."
 */
test('switching parts (a later ensurePlaybackEngine call with a different trackIndex) re-renders the new track', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/two-track.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  const svgBefore = await component.getByTestId('tab-container').locator('svg').first().evaluate((el) => el.outerHTML);
  expect(svgBefore).toContain('>3<');
  expect(svgBefore).not.toContain('>8<');

  await page.evaluate(() => (window as unknown as { __switchPart: (t: number) => void }).__switchPart(1));

  await expect
    .poll(async () => component.getByTestId('tab-container').locator('svg').first().evaluate((el) => el.outerHTML))
    .toContain('>8<');
  const svgAfter = await component.getByTestId('tab-container').locator('svg').first().evaluate((el) => el.outerHTML);
  expect(svgAfter).toContain('>10<');
  expect(svgAfter).not.toContain('>3<');
});

/**
 * Regression test for the silent-render-failure bug (feedback-session-lifecycle-6876,
 * tasks-session-lifecycle-836f T007/T008): reproduces the narrow race where
 * `scoreLoaded` fires (and `tab-renderer.ts`'s own unconditional `api.render()`
 * silently no-ops) while the tab container is still `display: none`. Mirrors
 * App.svelte's real usage exactly: the container becomes visible, then
 * `renderNowVisible()` is called exactly once afterward (App.svelte's own
 * `tick().then(rAF(...))` one-shot, triggered by that same visibility
 * change) — never called while still hidden, since real usage couldn't do
 * that (visibility and the call are driven by the same reactive value).
 * Isolates whether alphaTab's own native `ResizeObserver`-driven
 * `triggerResize()` (confirmed present in
 * `node_modules/@coderline/alphatab/dist/alphaTab.js`'s `AlphaTabApi`
 * constructor: `this.container.resize.on(throttle(() => { if
 * (this.container.width !== this._renderer.width) this.triggerResize() }))`)
 * already self-heals this on its own in a real browser engine (Playwright
 * CT) — empirically it does not — or whether it genuinely needs T008's
 * explicit fix.
 */
test('recovers from scoreLoaded firing while the container is still hidden', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0, startHidden: true } });

  // Confirm the premise: scoreLoaded fires while hidden, and its own render is a no-op (no SVG yet).
  await page.waitForFunction(
    () => (window as unknown as { __getEngineState: () => { scoreLoaded: boolean } | undefined }).__getEngineState()?.scoreLoaded === true,
    { timeout: 20_000 },
  );
  await expect(component.getByTestId('tab-container').locator('svg')).toHaveCount(0);

  // Now make the container visible, then call renderNowVisible() exactly once — matching App.svelte's real, single call site.
  await page.evaluate(() => {
    document.querySelector('[data-testid="tab-container"]')!.setAttribute('style', '');
  });
  await page.evaluate(() => (window as unknown as { __renderNowVisible: () => void }).__renderNowVisible());

  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });
});

function readEngineReady(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    let value: unknown;
    const unsub = (window as unknown as { __clientStore: { subscribe: (fn: (s: unknown) => void) => () => void } }).__clientStore.subscribe(
      (s) => (value = (s as { engineReady: boolean }).engineReady),
    );
    unsub();
    return value as boolean;
  });
}

/**
 * Regression test for the loading-indicator signal (T009,
 * tasks-session-lifecycle-836f): `clientStore.engineReady` must stay false
 * until the tab has actually rendered, then flip true — this is exactly
 * what `Playback.svelte`'s loading banner keys off. Not a Svelte-component
 * test of `Playback.svelte` itself (its `{#if !$clientStore.engineReady}`
 * is a one-line conditional with no logic of its own worth a dedicated
 * harness for) — this covers the actual production logic
 * (`markEngineReadyIfComplete`) that drives it, end-to-end against a real
 * alphaTab render.
 */
test('clientStore.engineReady flips true only once the tab has actually rendered', async ({ mount, page }) => {
  // Deliberately hidden at mount: proves engineReady only flips once a real,
  // visible render actually happens (T008's renderedWhileVisible gate), not
  // merely once scoreLoaded fires — the fixture is small enough that
  // scoreLoaded (and, if this gate didn't exist, engineReady) could
  // otherwise flip before this test even gets to check.
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0, startHidden: true } });

  await page.waitForFunction(
    () => (window as unknown as { __getEngineState: () => { scoreLoaded: boolean } | undefined }).__getEngineState()?.scoreLoaded === true,
    { timeout: 20_000 },
  );
  expect(await readEngineReady(page)).toBe(false);

  await page.evaluate(() => {
    document.querySelector('[data-testid="tab-container"]')!.setAttribute('style', '');
  });
  await page.evaluate(() => (window as unknown as { __renderNowVisible: () => void }).__renderNowVisible());

  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => readEngineReady(page), { timeout: 5_000 }).toBe(true);
});

/**
 * T002 (tasks-part-mute-toggle-f0d4.md): a change to a track's mute
 * preference calls alphaTab's own api.changeTrackMute([track], muted)
 * against the loaded engine's score track matching trackIndex. No throw
 * when the score hasn't loaded yet, since changeTrackMute needs real Track
 * objects that only exist once scoreLoaded has fired.
 */
test('a mute preference change calls api.changeTrackMute with the matching loaded track', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/two-track.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  await page.evaluate(() => (window as unknown as { __setTrackMute: (t: number, m: boolean) => void }).__setTrackMute(1, true));

  const calls = await page.evaluate(() => (window as unknown as { __changeTrackMuteCalls: { trackIndexes: number[]; mute: boolean }[] }).__changeTrackMuteCalls);
  expect(calls).toEqual([{ trackIndexes: [1], mute: true }]);
});

test('a mute preference change does not throw when the score has not loaded yet', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/two-track.gp', trackIndex: 0, startHidden: true } });

  // Call immediately, before scoreLoaded has necessarily fired — must not throw.
  const threw = await page.evaluate(() => {
    try {
      (window as unknown as { __setTrackMute: (t: number, m: boolean) => void }).__setTrackMute(0, true);
      return false;
    } catch {
      return true;
    }
  });
  expect(threw).toBe(false);

  await expect(component.getByTestId('tab-container')).toBeAttached();
});

/**
 * T003 (tasks-part-mute-toggle-f0d4.md): a participant's previously-muted
 * parts must stay muted across a reload/rejoin — every track whose
 * stored mute preference (preferences.ts `trackMute`) is on gets
 * changeTrackMute([track], true) applied automatically once scoreLoaded
 * fires, not just within the same live engine instance (T002 covers that
 * live-toggle path; this covers persistence surviving a fresh engine).
 * PlaybackEngineHarness's fixed song.id is 'creep' (see the harness file).
 */
test('applies persisted mute preferences to every matching track once scoreLoaded fires', async ({ mount, page }) => {
  await page.evaluate(() => {
    localStorage.setItem('sync-tab-scroll:mute:creep:1', 'on');
  });

  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/two-track.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  const calls = await page.evaluate(
    () => (window as unknown as { __changeTrackMuteCalls: { trackIndexes: number[]; mute: boolean }[] }).__changeTrackMuteCalls,
  );
  expect(calls).toEqual([{ trackIndexes: [1], mute: true }]);
});

test('applies no mute calls when no mute preference is stored for the song', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/two-track.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  const calls = await page.evaluate(
    () => (window as unknown as { __changeTrackMuteCalls: { trackIndexes: number[]; mute: boolean }[] }).__changeTrackMuteCalls,
  );
  expect(calls).toEqual([]);
});

/**
 * A part the band doesn't play (`CatalogPart.unused`) starts muted in the
 * synth until this device sets its mute itself.
 */
const UNUSED_SECOND_PART = {
  parts: [
    { instrumentName: 'Guitar', trackIndex: 0 },
    { instrumentName: 'Bass', trackIndex: 1, unused: true },
  ],
};

test("mutes a part the band doesn't play once scoreLoaded fires", async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/two-track.gp', trackIndex: 0, songOverrides: UNUSED_SECOND_PART } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  const calls = await page.evaluate(
    () => (window as unknown as { __changeTrackMuteCalls: { trackIndexes: number[]; mute: boolean }[] }).__changeTrackMuteCalls,
  );
  expect(calls).toEqual([{ trackIndexes: [1], mute: true }]);
});

test("leaves a part the band doesn't play unmuted when this device unmuted it", async ({ mount, page }) => {
  await page.evaluate(() => {
    localStorage.setItem('sync-tab-scroll:mute:creep:1', 'off');
  });

  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/two-track.gp', trackIndex: 0, songOverrides: UNUSED_SECOND_PART } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  const calls = await page.evaluate(
    () => (window as unknown as { __changeTrackMuteCalls: { trackIndexes: number[]; mute: boolean }[] }).__changeTrackMuteCalls,
  );
  expect(calls).toEqual([]);
});

test("reads a part the band doesn't play from the session's parts when the session has the song", async ({ mount, page }) => {
  // The song's own parts mark nothing unused (as before a meta.json edit);
  // the session's, the ones Settings › Audio lists, mark the second part.
  const component = await mount(PlaybackEngineHarness, {
    props: { gpFilePath: '/two-track.gp', trackIndex: 0, sessionParts: UNUSED_SECOND_PART.parts },
  });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  const calls = await page.evaluate(
    () => (window as unknown as { __changeTrackMuteCalls: { trackIndexes: number[]; mute: boolean }[] }).__changeTrackMuteCalls,
  );
  expect(calls).toEqual([{ trackIndexes: [1], mute: true }]);
});

test('debounces rapid host seeks into a single broadcast carrying the last tick', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  await page.evaluate((session) => {
    (window as unknown as { __clientStore: { update: (fn: (s: unknown) => unknown) => void } }).__clientStore.update((s) => ({
      ...(s as object),
      selfParticipantId: 'host-1',
      session,
    }));
  }, makeSession({ hostId: 'host-1', status: 'paused' }));

  // A real host can't click-to-seek before alphaTab is actually ready for
  // playback (the seek-broadcast listener itself is gated on
  // isReadyForPlayback, since alphaTab fires its own internal isSeek:true
  // position-reset while still preparing MIDI, well before that point) —
  // wait for the same real condition before firing synthetic seeks, rather
  // than racing it.
  await page.waitForFunction(
    () => (window as unknown as { __getApi: () => { isReadyForPlayback: boolean } }).__getApi().isReadyForPlayback === true,
    { timeout: 20_000 },
  );

  await page.evaluate(() => {
    const api = (window as unknown as {
      __getApi: () => { playerPositionChanged: { trigger: (e: unknown) => void }; beatMouseDown: { trigger: (beat: unknown) => void } };
    }).__getApi();
    // Each synthetic seek follows a click press, as a real click-to-seek does
    // (only click-originated seeks are broadcast).
    const trigger = (currentTick: number) => {
      api.beatMouseDown.trigger(null);
      api.playerPositionChanged.trigger({ currentTime: 0, endTime: 10, currentTick, endTick: 0, isSeek: true, originalTempo: 120, modifiedTempo: 120 });
    };
    trigger(100);
    trigger(200);
    trigger(300);
  });

  await page.waitForTimeout(300);

  const seeks = await page.evaluate(() =>
    (window as unknown as { __sentMessages: { type: string; action?: string; tickPosition?: number }[] }).__sentMessages.filter(
      (m) => m.type === 'playback-control' && m.action === 'seek',
    ),
  );
  expect(seeks).toHaveLength(1);
  expect(seeks[0].tickPosition).toBe(300);
});

/**
 * Regression test for the song-switch stale-score race (feedback F001,
 * T002 tasks-widgets-gp5-songswitch-a046.md). `EngineState` carried no
 * song identity, so a second `ensurePlaybackEngine()` call for a
 * DIFFERENT song (same part kind + track index — exactly what
 * App.svelte's reactive block does after the host's selectedSong
 * broadcast) hit the early-return ladder and left the old api — old
 * score, old lyrics, old synth MIDI — loaded; the host's Start then
 * played the OLD song. Asserts a same-track-index song switch actually
 * loads the new file: fixture.gp has 1 track, two-track.gp has 2, so the
 * loaded score's track count flips 1 -> 2 only if the new GP file was
 * really fetched/parsed by a fresh engine.
 */
test('a song switch with the same track index loads the new song (not the stale score)', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  await page.evaluate(() => {
    (window as unknown as { __switchSong: (id: string, gp: string, trackIndex: number) => void }).__switchSong('two-track', '/two-track.gp', 0);
  });

  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const state = (window as unknown as { __getEngineState: () => { score?: { tracks: unknown[] } } | undefined }).__getEngineState();
          return state?.score?.tracks.length ?? 0;
        }),
      { timeout: 20_000 },
    )
    .toBe(2);

  await page.waitForTimeout(500);
  expect(pageErrors).toEqual([]);
});

/**
 * T015: alphaTab fixes playerMode at construction, so a Session.playbackSource
 * change (synth -> recording) must tear down and rebuild the engine — reusing
 * the same rebuild path as a song change. Asserts the rebuild happened (a fresh
 * api instance) and that the new engine is a backing-track player (playerMode
 * EnabledBackingTrack), not the synth.
 */
test('a session audio-source switch rebuilds the engine as a backing-track player', async ({ mount, page }) => {
  const recordingRoot = path.resolve(__dirname, '../../test-fixtures/fixture-catalog/recording-aligned');
  const recMp3 = fs.readFileSync(path.join(recordingRoot, 'recording.mp3'));
  const recSyncPoints = JSON.parse(fs.readFileSync(path.join(recordingRoot, 'meta.json'), 'utf8')).syncPoints;
  // The recording engine reuses the same fixture.gp already routed in beforeEach
  // for its notation; only the mp3 needs its own route.
  await page.route('**/recording.mp3', (route) => route.fulfill({ body: recMp3, contentType: 'audio/mpeg' }));

  const component = await mount(PlaybackEngineHarness, {
    props: { gpFilePath: '/fixture.gp', trackIndex: 0, recordingPath: '/recording.mp3', syncPoints: recSyncPoints },
  });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  const before = await page.evaluate(() => {
    const api = (window as unknown as { __getApi: () => { settings: { player: { playerMode: number } } } }).__getApi();
    return { playerMode: api.settings.player.playerMode };
  });
  // Synth engine: playerMode is the default (not EnabledBackingTrack === 3).
  expect(before.playerMode).not.toBe(3);

  // Snapshot the readiness sends already emitted by the synth mount so we can
  // assert the recording engine emits a NEW 'loaded' after the switch.
  const loadedBefore = await page.evaluate(
    () =>
      (window as unknown as { __sentMessages: { type: string; readiness?: string }[] }).__sentMessages.filter(
        (m) => m.type === 'readiness-update' && m.readiness === 'loaded',
      ).length,
  );

  await page.evaluate(() => (window as unknown as { __switchSource: (s: string) => void }).__switchSource('recording'));
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  const after = await page.evaluate(async () => {
    const api = (window as unknown as { __getApi: () => { settings: { player: { playerMode: number } } } }).__getApi();
    return { playerMode: api.settings.player.playerMode };
  });
  expect(after.playerMode).toBe(3);

  // T014 integration guard: the recording engine must actually reach readiness.
  // A backing-track instance loads no sound font, so waitUntilReady keys off
  // midiLoaded instead of soundFontLoaded — if that event never fired for a
  // real EnabledBackingTrack instance, this participant would hang in 'loading'
  // forever. Assert a NEW readiness-update:loaded lands after the switch,
  // exercising reportAssetReadiness -> waitUntilReady({recording:true}) ->
  // midiLoaded against real alphaTab.
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (window as unknown as { __sentMessages: { type: string; readiness?: string }[] }).__sentMessages.filter(
              (m) => m.type === 'readiness-update' && m.readiness === 'loaded',
            ).length,
        ),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(loadedBefore);

  expect(pageErrors).toEqual([]);
});

/**
 * T022 (regression guard for the T019-surfaced wiring gap): the recording-
 * mode free-run in `correctDrift` (T004) is reached from production only if
 * the engine's real clientStore subscription (now `bindSessionSync`) passes
 * `isBackingParticipant`. Before the fix, `playback-engine.ts` called
 * `correctDrift` with 4 args, so `isBackingParticipant` was always undefined
 * in production and a recording-mode participant seek-chased the notated-tempo
 * projection — the exact 60–80ms behaviour T004 exists to prevent.
 *
 * This test deliberately does NOT call `correctDrift` directly — a direct call
 * is precisely the blind spot that let the missing argument ship. It drives
 * the real subscription via `__clientStore`, and switches synth -> recording
 * (the rebuild window where a stale-subscription/proxy bug would live), rather
 * than mounting straight into recording mode.
 *
 * Setup: a NON-HOST participant (correctDrift's isHost guard early-returns for
 * the host, so the host could never exercise this branch), running playback on
 * its own backing audio, then a host tick-report placed far ahead — far enough
 * that the notated-tempo projection would seek if the free-run branch were not
 * entered. Assertion: `api.tickPosition` is NOT repositioned to that far-ahead
 * target (delta stays small; the participant free-runs its own audio).
 *
 * NOTE: a green result here proves only that the mechanism is wired through the
 * production call path. It does NOT prove host-seek-following for backing
 * participants (T019, env-blocked) nor real cross-device sync (T021, manual).
 */
test('a recording-mode non-host participant does not seek-chase a far-ahead host tick (production subscription wiring)', async ({ mount, page }) => {
  const recordingRoot = path.resolve(__dirname, '../../test-fixtures/fixture-catalog/recording-aligned');
  const recMp3 = fs.readFileSync(path.join(recordingRoot, 'recording.mp3'));
  const recSyncPoints = JSON.parse(fs.readFileSync(path.join(recordingRoot, 'meta.json'), 'utf8')).syncPoints;
  await page.route('**/recording.mp3', (route) => route.fulfill({ body: recMp3, contentType: 'audio/mpeg' }));

  // Mount as a synth participant, then switch to recording through the real
  // ensurePlaybackEngine rebuild path (T015's plumbing) — NOT born in recording.
  const component = await mount(PlaybackEngineHarness, {
    props: { gpFilePath: '/fixture.gp', trackIndex: 0, recordingPath: '/recording.mp3', syncPoints: recSyncPoints },
  });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  await page.evaluate(() => (window as unknown as { __switchSource: (s: string) => void }).__switchSource('recording'));
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });

  // Confirm the rebuilt engine really is a backing-track player (the engine
  // truth the production wiring keys `isBackingParticipant` off of) and is
  // ready to play.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const api = (window as unknown as { __getApi: () => { isReadyForPlayback: boolean; score?: { backingTrack?: unknown } } }).__getApi();
          return api.isReadyForPlayback && api.score?.backingTrack != null;
        }),
      { timeout: 20_000 },
    )
    .toBe(true);

  // Drive the real subscription: a NON-HOST (selfParticipantId !== hostId),
  // status running. correctDrift's running-not-playing branch starts this
  // participant's own backing audio.
  await page.evaluate((session) => {
    (window as unknown as { __clientStore: { update: (fn: (s: unknown) => unknown) => void } }).__clientStore.update((s) => ({
      ...(s as object),
      selfParticipantId: 'member-1',
      session,
    }));
  }, makeSession({ hostId: 'host-1', status: 'running' }));

  // The far-ahead extrapolation gate is only reached once the participant is
  // actually Playing (otherwise the running-not-playing branch — which the fix
  // does NOT gate — would itself reposition, robbing the test of teeth).
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __getApi: () => { playerState: number } }).__getApi().playerState), { timeout: 10_000 })
    .toBe(1);

  // Score length is 7680 ticks (measured). Place the host report at 6000 —
  // comfortably below the end tick (so an assignment can't be masked by
  // alphaTab clamping to the end), yet far above the participant's own
  // free-run position, so the notated-tempo projection would drift-correct by
  // thousands of ticks if the backing free-run branch were not entered.
  const FAR_AHEAD_TICK = 6000;

  const before = await page.evaluate(() => (window as unknown as { __getApi: () => { tickPosition: number } }).__getApi().tickPosition);

  // Fresh serverTimestamp so the latency extrapolation adds ~0 ticks (the seek
  // target, if it ran, is ~FAR_AHEAD_TICK — not pushed past the end tick).
  await page.evaluate(
    (target) => {
      (window as unknown as { __clientStore: { update: (fn: (s: unknown) => unknown) => void } }).__clientStore.update((s) => {
        const state = s as { session: { playbackState: { tickPosition: number; serverTimestamp: number } } };
        return {
          ...state,
          session: {
            ...state.session,
            playbackState: { ...state.session.playbackState, tickPosition: target, serverTimestamp: Date.now() },
          },
        };
      });
    },
    FAR_AHEAD_TICK,
  );

  // Give any (erroneous) seek a moment to land, plus a little natural free-run.
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => (window as unknown as { __getApi: () => { tickPosition: number } }).__getApi().tickPosition);

  // Delta-based, baseline-independent: with the fix the participant free-runs
  // (delta is just a few hundred ticks of natural audio advance); without it
  // the extrapolation seek snaps tickPosition to ~FAR_AHEAD_TICK, a jump of
  // thousands. 3000 sits well clear of both bands.
  expect(after - before).toBeLessThan(3000);
  // And it did not land at the far-ahead target itself.
  expect(after).toBeLessThan(FAR_AHEAD_TICK - 1500);

  expect(pageErrors).toEqual([]);
});

/**
 * progress-strip-times-and-seek: the bar map carries each pass's beats and
 * the song clock, the synth's once the MIDI loads, and the recording's in
 * recording mode once the audio's length is known (song-clock.ts).
 */
type ClockMap = { plays: { beats?: number[]; start: number }[]; clock?: { lengthMs: number; tickToMs: (t: number) => number } | null } | null;

test('publishes beats and the synth clock with the bar map', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __getApi: () => { isReadyForPlayback: boolean } }).__getApi().isReadyForPlayback), { timeout: 15_000 }).toBe(true);

  const result = await page.evaluate(async () => {
    const w = window as unknown as {
      __getBarTickMap: () => ClockMap;
      __getApi: () => { tickPosition: number; playerPositionChanged: { on: (fn: (e: { endTime: number }) => void) => void } };
    };
    const api = w.__getApi();
    const endTime = await new Promise<number>((resolve) => {
      api.playerPositionChanged.on((e) => resolve(e.endTime));
      api.tickPosition = 100;
    });
    const map = w.__getBarTickMap();
    return { endTime, lengthMs: map?.clock?.lengthMs ?? null, beats: map?.plays[0].beats ?? null };
  });
  expect(result.beats?.length).toBeGreaterThan(1);
  expect(result.lengthMs).not.toBeNull();
  expect(Math.abs(result.lengthMs! - result.endTime)).toBeLessThan(5);
});

test('in recording mode the clock follows the recording, not the synth', async ({ mount, page }) => {
  // 16 bars notated at 120 bpm (32 s), recorded at 130 bpm (29.538 s).
  const recordingRoot = path.resolve(__dirname, '../../test-fixtures/fixture-catalog/recording-skewed');
  const recGp = fs.readFileSync(path.join(recordingRoot, 'recording-skewed.gp'));
  const recMp3 = fs.readFileSync(path.join(recordingRoot, 'recording.mp3'));
  const recSyncPoints = JSON.parse(fs.readFileSync(path.join(recordingRoot, 'meta.json'), 'utf8')).syncPoints;
  await page.route('**/skewed.gp', (route) => route.fulfill({ body: recGp, contentType: 'application/octet-stream' }));
  await page.route('**/recording.mp3', (route) => route.fulfill({ body: recMp3, contentType: 'audio/mpeg' }));

  const component = await mount(PlaybackEngineHarness, {
    props: { gpFilePath: '/skewed.gp', trackIndex: 0, recordingPath: '/recording.mp3', syncPoints: recSyncPoints },
  });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });
  const lengthMs = () => page.evaluate(() => (window as unknown as { __getBarTickMap: () => ClockMap }).__getBarTickMap()?.clock?.lengthMs ?? 0);
  await expect.poll(lengthMs, { timeout: 20_000 }).toBeCloseTo(32_000, -1);

  await page.evaluate(() => (window as unknown as { __switchSource: (s: string) => void }).__switchSource('recording'));
  // The song's end in the recording (alphaTab's own end sync point), not the synth's 32 s.
  await expect.poll(lengthMs, { timeout: 20_000 }).toBeCloseTo(29_538, -1);
  const bar9 = await page.evaluate(() => {
    const map = (window as unknown as { __getBarTickMap: () => ClockMap & { plays: { start: number }[] } }).__getBarTickMap()!;
    return map.clock!.tickToMs(map.plays[8].start);
  });
  // Bar 9 starts at its sync point's recording time.
  expect(bar9).toBeCloseTo(recSyncPoints[8].millisecondOffset, 0);
});

test('a rebuilt engine stops the old instance writing the position or the bar map', async ({ mount, page }) => {
  const component = await mount(PlaybackEngineHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
  await expect(component.getByTestId('tab-container').locator('svg').first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __getBarTickMap: () => ClockMap }).__getBarTickMap()?.clock != null), { timeout: 20_000 }).toBe(true);

  const after = await page.evaluate(() => {
    type Emitter = { trigger: (e: unknown) => void };
    const w = window as unknown as {
      __getApi: () => { playerPositionChanged: Emitter; midiLoad: Emitter; tickCache: unknown };
      __switchSong: (id: string, gp: string, trackIndex: number) => void;
      __getBarTickMap: () => ClockMap;
      __playbackPosition: { subscribe: (fn: (v: number) => void) => () => void };
    };
    const old = w.__getApi();
    const oldLookup = old.tickCache;
    w.__switchSong('rebuild-1', '/fixture.gp', 0);
    // destroy() drops the old instance's tick cache, and without one the
    // bar map's publisher returns early: put it back, so only the removed
    // listener keeps the old instance from writing the map.
    Object.defineProperty(old, 'tickCache', { get: () => oldLookup });
    // The teardown cleared the map; the old instance's events must not write.
    old.playerPositionChanged.trigger({ currentTime: 1, endTime: 2, currentTick: 4321, endTick: 9999, isSeek: false, originalTempo: 120, modifiedTempo: 120 });
    old.midiLoad.trigger({});
    let position = -1;
    w.__playbackPosition.subscribe((v) => (position = v))();
    return { position, map: w.__getBarTickMap() };
  });
  expect(after.position).not.toBe(4321);
  expect(after.map).toBeNull();
});
