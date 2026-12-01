import { test, expect } from '@playwright/experimental-ct-svelte';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CatalogSong, Session } from '@sync-tab-scroll/shared';
import AppHarness from '../test-harness/AppHarness.svelte';

// ui.md Lobby View: the Song & part picker opens by itself once whenever
// this participant has no song or no part, and once dismissed stays closed
// until reopened from the Bar. The dismissal is tied to the current song in
// the current session (DEFECTS.md ui.md: it used to stick for the whole page
// load, so a host song change or a later session never reopened it).

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const gpBuffer = fs.readFileSync(path.resolve(__dirname, '../../test-fixtures/synthetic-song.gp'));

test.beforeEach(async ({ page }) => {
  await page.route('**/*.gp', (route) => route.fulfill({ body: gpBuffer, contentType: 'application/octet-stream' }));
});

const PARTS = [{ instrumentName: 'Guitar', trackIndex: 0 }];

function song(id: string): CatalogSong {
  return {
    id,
    catalogueId: 'default',
    name: `Test Song ${id}`,
    artist: 'Test Artist',
    gpFilePath: `/catalog/${id}/song.gp`,
    parts: PARTS,
    lyricsLrc: null,
    lyricsTrackIndex: null,
    lyricsLineIndex: null,
    lyricLineBreaks: null,
    recordingPath: null,
    syncPoints: null,
  };
}

const catalog = [song('song-a'), song('song-b')];

// Self is a non-host member ('member-1'); the host picks the song.
function session({
  code = 'ABCD',
  selectedSong = 'song-a' as string | null,
  selectedPart = null as number | null,
  hostReadiness = 'no-part' as 'no-part' | 'loaded' | 'ready',
} = {}): Session {
  return {
    code,
    selectedSong,
    availableParts: selectedSong ? PARTS : [],
    participants: [
      { id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'connected', selectedPart: null, readiness: hostReadiness, joinedAt: 0, userId: null },
      {
        id: 'member-1',
        displayName: 'Member',
        role: 'member',
        connectionStatus: 'connected',
        selectedPart,
        readiness: selectedPart === null ? 'no-part' : 'loaded',
        joinedAt: 1,
        userId: null,
      },
    ],
    hostId: 'host-1',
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
}

async function setLobby(page: import('@playwright/test').Page, s: Session) {
  await page.evaluate(
    ({ s, catalog }) => {
      const w = window as unknown as { __clientStore: { update: (fn: (x: unknown) => unknown) => void }; __wsClient: unknown };
      w.__clientStore.update((x) => ({ ...(x as object), view: 'lobby', session: s, selfParticipantId: 'member-1', catalog, wsClient: w.__wsClient }));
    },
    { s, catalog },
  );
}

// What Leave session and "removed by the host" both do (store.ts resetToLanding).
async function goToLanding(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __clientStore: { update: (fn: (x: unknown) => unknown) => void } };
    w.__clientStore.update((x) => ({ ...(x as object), view: 'landing', session: null, selfParticipantId: null }));
  });
}

const picker = (page: import('@playwright/test').Page) => page.getByRole('dialog', { name: 'Song & part' });

async function dismiss(page: import('@playwright/test').Page) {
  await picker(page).getByRole('button', { name: 'Close' }).click();
  await expect(picker(page)).toHaveCount(0);
}

test('dismissed without a part, it stays closed while the song is unchanged', async ({ mount, page }) => {
  await mount(AppHarness);
  await setLobby(page, session());
  await expect(picker(page)).toBeVisible();
  await dismiss(page);
  // An unrelated broadcast (the host's readiness changes) is not a reason to reopen.
  await setLobby(page, session({ hostReadiness: 'loaded' }));
  await page.waitForTimeout(100);
  await expect(picker(page)).toHaveCount(0);
});

test('reopens by itself when the host changes song and that clears your part', async ({ mount, page }) => {
  await mount(AppHarness);
  await setLobby(page, session());
  await expect(picker(page)).toBeVisible();
  await dismiss(page);
  // Part picked for song A, then the host switches to song B, which resets it.
  await setLobby(page, session({ selectedPart: 0 }));
  await setLobby(page, session({ selectedSong: 'song-b', selectedPart: null }));
  await expect(picker(page)).toBeVisible();
});

test('reopens by itself in the next session after leaving, even with the same code', async ({ mount, page }) => {
  await mount(AppHarness);
  await setLobby(page, session());
  await expect(picker(page)).toBeVisible();
  await dismiss(page);
  await goToLanding(page);
  await setLobby(page, session());
  await expect(picker(page)).toBeVisible();
});

test('reopens by itself after leaving and joining a different session', async ({ mount, page }) => {
  await mount(AppHarness);
  await setLobby(page, session());
  await expect(picker(page)).toBeVisible();
  await dismiss(page);
  await goToLanding(page);
  await setLobby(page, session({ code: 'WXYZ', selectedSong: null }));
  await expect(picker(page)).toBeVisible();
});
