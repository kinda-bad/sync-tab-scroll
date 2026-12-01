import { test, expect } from '@playwright/experimental-ct-svelte';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CatalogSong, Session } from '@sync-tab-scroll/shared';
import AppHarness from '../test-harness/AppHarness.svelte';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GP_PATH = path.resolve(__dirname, '../../test-fixtures/synthetic-song.gp');
const gpBuffer = fs.readFileSync(GP_PATH);
const LRC_CONTENT = `[00:00.00]Hello there\n[00:02.00]General Kenobi`;

test.beforeEach(async ({ page }) => {
  await page.route('**/fixture.gp', (route) => route.fulfill({ body: gpBuffer, contentType: 'application/octet-stream' }));
  await page.route('**/fixture-lyrics.lrc', (route) => route.fulfill({ body: LRC_CONTENT, contentType: 'text/plain' }));
});

const song: CatalogSong = {
  id: 'creep',
  catalogueId: 'default',
  name: 'Creep',
  artist: 'Radiohead',
  gpFilePath: '/fixture.gp',
  parts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
  lyricsLrc: '/fixture-lyrics.lrc',
  lyricsTrackIndex: 0,
  lyricsLineIndex: 0,
  lyricLineBreaks: [2],
  recordingPath: null,
  syncPoints: null,
};

function instrumentSession(view: 'lobby' | 'playback'): Session {
  return {
    code: 'ABCD',
    selectedSong: 'creep',
    availableParts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
    participants: [
      { id: 'p1', displayName: 'Alice', role: 'host', connectionStatus: 'connected', selectedPart: 0, readiness: 'ready', joinedAt: 0, userId: null },
    ],
    hostId: 'p1',
    playbackState: { status: view === 'playback' ? 'running' : 'stopped', tickPosition: 0, bpm: 120, serverTimestamp: 0 },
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
}

async function setStore(page: import('@playwright/test').Page, view: 'lobby' | 'playback', session: Session) {
  await page.evaluate(
    ({ session, song, view }) => {
      const store = (window as unknown as { __clientStore: { update: (fn: (s: unknown) => unknown) => void } }).__clientStore;
      const wsClient = (window as unknown as { __wsClient: unknown }).__wsClient;
      store.update((s) => ({
        ...(s as object),
        view,
        session,
        selfParticipantId: 'p1',
        catalog: [song],
        wsClient,
      }));
    },
    { session, song, view },
  );
}

// T002/T003 (tasks-bottom-bar-icons-47a6.md), menu-consolidation: the
// Bar holds Song & part · Menu · Mute sound · transport · Ready, all icon-only, each
// still exposing its label via aria-label (Button.svelte's iconOnly).
// Settings, Help & About, the lyrics toggle and Leave session moved into
// the Menu (menu.ct.spec.ts).
test('lobby: Song & part, Menu and Start render icon-only; nothing else moved back in', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, 'lobby', instrumentSession('lobby'));

  const songPart = page.getByRole('button', { name: 'Song & part' });
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  const start = page.getByRole('button', { name: 'Start' });

  await expect(songPart).toBeVisible();
  await expect(menu).toBeVisible();
  await expect(start).toBeVisible();
  await expect(songPart).toHaveText('');
  await expect(menu).toHaveText('');
  await expect(start).toHaveText('');

  const bar = page.locator('.bar-wrap');
  for (const name of ['Settings', 'Help & About', 'Leave session', /Toggle lyrics/]) {
    await expect(bar.getByRole('button', { name })).toHaveCount(0);
  }
});

test('playback (instrument part): Pause/Resume and Stop render icon-only in the bar', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, 'playback', instrumentSession('playback'));

  const pause = page.getByRole('button', { name: 'Pause' });
  const stop = page.getByRole('button', { name: 'Stop' });

  await expect(pause).toBeVisible();
  await expect(stop).toBeVisible();
  await expect(pause).toHaveText('');
  await expect(stop).toHaveText('');

  // Moved out of Playback.svelte's own body into the bar (T003) — no
  // standalone control left in the view's own markup.
  await expect(page.locator('.playback-controls button')).toHaveCount(0);
});

// feedback-song-part-control-during-playb-dba8 F001: the "Song & part"
// control stays in the bar through playback (ui.md: present in both Lobby
// and Playback), not just in the Lobby.
test('playback: the Song & part control stays visible in the bar', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, 'playback', instrumentSession('playback'));

  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  const songPart = page.getByRole('button', { name: 'Song & part' });
  await expect(songPart).toBeVisible();
  await expect(songPart).toBeEnabled();
});

// feedback-song-part-control-during-playb-dba8 F002: opening Song & part
// mid-song never stops or resets anything. A host opening it while running
// pauses (so they can look without the band racing on); a non-host, who
// has no transport control, leaves session playback alone; a host already
// paused sends nothing.
const playbackMessages = (page: import('@playwright/test').Page) =>
  page.evaluate(() =>
    (window as unknown as { __sentMessages: { type: string }[] }).__sentMessages.filter((m) => m.type === 'playback-control' || m.type === 'song-select'),
  );

function asNonHost(session: Session): Session {
  return {
    ...session,
    hostId: 'p2',
    participants: [
      ...session.participants.map((p) => ({ ...p, role: 'member' as const })),
      { id: 'p2', displayName: 'Bob', role: 'host', connectionStatus: 'connected', selectedPart: 0, readiness: 'ready', joinedAt: 1, userId: null },
    ],
  };
}

for (const { name, session, expected } of [
  { name: 'host, running: pauses', session: instrumentSession('playback'), expected: [{ type: 'playback-control', action: 'pause' }] },
  {
    name: 'host, paused: sends nothing',
    session: { ...instrumentSession('playback'), playbackState: { ...instrumentSession('playback').playbackState, status: 'paused' as const } },
    expected: [],
  },
  { name: 'non-host, running: leaves playback alone', session: asNonHost(instrumentSession('playback')), expected: [] },
]) {
  test(`opening Song & part during playback (${name})`, async ({ mount, page }) => {
    await mount(AppHarness);
    await setStore(page, 'playback', session);
    await page.getByRole('button', { name: 'Song & part' }).click();

    await expect(page.getByRole('dialog', { name: 'Song & part' })).toBeVisible();
    expect(await playbackMessages(page)).toEqual(expected);

    // Closing it doesn't resume or stop either.
    await page.getByRole('dialog', { name: 'Song & part' }).getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog', { name: 'Song & part' })).toHaveCount(0);
    expect(await playbackMessages(page)).toEqual(expected);
  });
}

// Space starts, pauses and resumes (ui/space-toggle.ts, owner request
// 2026-11-30): the host only, not while a dialog is open; a focused Bar
// button doesn't swallow it.
const paused = (session: Session): Session => ({ ...session, playbackState: { ...session.playbackState, status: 'paused' as const } });

for (const { name, session, expected } of [
  { name: 'host, running: pauses', session: instrumentSession('playback'), expected: [{ type: 'playback-control', action: 'pause' }] },
  { name: 'host, paused: resumes', session: paused(instrumentSession('playback')), expected: [{ type: 'playback-control', action: 'resume' }] },
  { name: 'non-host: does nothing', session: asNonHost(instrumentSession('playback')), expected: [] },
]) {
  test(`Space during playback (${name})`, async ({ mount, page }) => {
    await mount(AppHarness);
    await setStore(page, 'playback', session);
    await expect(page.locator('.bar-wrap')).toBeVisible();
    await page.keyboard.press('Space');
    expect(await playbackMessages(page)).toEqual(expected);
  });
}

test('Space in the Lobby starts, like Start', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, 'lobby', instrumentSession('lobby'));
  await expect(page.getByRole('button', { name: 'Start' })).toBeEnabled();
  await page.keyboard.press('Space');
  expect(await playbackMessages(page)).toEqual([{ type: 'playback-control', action: 'start' }]);
});

test('Space in the Lobby with no song selected does nothing', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, 'lobby', { ...instrumentSession('lobby'), selectedSong: null });
  await expect(page.getByRole('button', { name: 'Start' })).toBeDisabled();
  // The Song & part modal auto-opens without a song; close it so only the song gate is tested.
  const dialog = page.getByRole('dialog', { name: 'Song & part' });
  if (await dialog.count()) await dialog.getByRole('button', { name: 'Close' }).click();
  await page.keyboard.press('Space');
  expect(await playbackMessages(page)).toEqual([]);
});

test('Space with a Bar button focused still pauses, without pressing that button', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, 'playback', instrumentSession('playback'));
  await page.getByRole('button', { name: 'Stop' }).focus();
  await page.keyboard.press('Space');
  expect(await playbackMessages(page)).toEqual([{ type: 'playback-control', action: 'pause' }]);
});

test('Space while a dialog is open does nothing', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, 'playback', paused(instrumentSession('playback')));
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await page.keyboard.press('Space');
  expect(await playbackMessages(page)).toEqual([]);
});

// T002 (tasks-icons-a11y-ticker-a10d.md), menu-consolidation: the Menu
// control renders lucide `menu`; Leave session keeps lucide `power`
// (feedback-song-part-control-during-playb-dba8 F003), now inside the Menu.
test('icons: Menu renders lucide menu; Leave session in the Menu renders lucide power', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, 'lobby', instrumentSession('lobby'));

  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  await expect(menu.locator('svg.lucide-menu')).toBeVisible();
  await menu.click();
  const leave = page.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Leave session' });
  await expect(leave.locator('svg.lucide-power')).toBeVisible();
  await expect(leave.locator('svg.lucide-log-out')).toHaveCount(0);
});

// T001 (tasks-icons-a11y-ticker-a10d.md, feedback F005): Bar tooltips
// rendered UNDERNEATH the alphaTab tab view during Playback. The tooltip
// lives inside `.bar-wrap` (position: fixed, z-index — the stacking context
// every bar child, tooltip included, is trapped in), while alphaTab injects
// its own `.at-cursors` wrapper with an inline z-index: 1000 and the lyrics
// ticker sits at 1001 — both above the bar's old z-index: 100, so a child
// z-index could never escape to paint the tooltip over them. The fix raises
// the bar's own stacking context above both; the required order is
// tab cursors (1000) < lyrics ticker < bar/tooltip.
test('tooltip stacking: bar sits above the lyrics ticker, which sits above the alphaTab cursor layer', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, 'playback', instrumentSession('playback'));

  // Engine DOM present (the ticker is what the bar must out-stack).
  await page.waitForSelector('.lyrics-overlay');

  // Show a bar tooltip via mouse hover on an icon-only control.
  await page.getByRole('button', { name: 'Menu', exact: true }).hover();
  const tooltip = page.locator('body > [role="tooltip"]');
  await expect(tooltip).toBeVisible();

  const { tipZ, tipInBody, overlayZ } = await page.evaluate(() => {
    const tip = document.querySelector('[role="tooltip"]')!;
    return {
      // Portaled to <body>: found live, the Bar's torn-edge clip-path clips
      // every descendant's painting, so a tooltip inside the bar could
      // never fully render above it regardless of z-index.
      tipInBody: tip.parentElement === document.body,
      tipZ: Number(getComputedStyle(tip).zIndex),
      overlayZ: Number(getComputedStyle(document.querySelector('.lyrics-overlay')!).zIndex),
    };
  });
  expect(tipInBody).toBe(true);
  // Ticker still above alphaTab's .at-cursors inline z-index: 1000 …
  expect(overlayZ).toBeGreaterThan(1000);
  // … and the tooltip above the ticker, so it paints over both the tab
  // view and the ticker.
  expect(tipZ).toBeGreaterThan(overlayZ);
});

// The lyrics toggle's disabled reasons and its strip-padding collapse moved
// with it into Settings › Lyrics: menu.ct.spec.ts ("Show lyrics") and
// lyrics-availability.test.ts.

// User 2026-11-30, "make it easy to mute the audio in the app": a Bar
// button anyone can press, in the Lobby and in Playback, that silences
// this device and is remembered (preferences.ts `soundMuted`).
test('Mute sound: in the Bar for a non-host too, toggles, and is remembered', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, 'playback', asNonHost(instrumentSession('playback')));

  const mute = page.getByRole('button', { name: 'Mute sound' });
  await expect(mute).toBeVisible();
  await expect(mute).toHaveText('');
  await mute.click();

  const unmute = page.getByRole('button', { name: 'Unmute sound' });
  await expect(unmute).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:sound-muted'))).toBe('on');

  await unmute.click();
  await expect(page.getByRole('button', { name: 'Mute sound' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:sound-muted'))).toBe('off');
});

test('Mute sound: also in the Lobby', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, 'lobby', instrumentSession('lobby'));
  await expect(page.getByRole('button', { name: 'Mute sound' })).toBeVisible();
});
