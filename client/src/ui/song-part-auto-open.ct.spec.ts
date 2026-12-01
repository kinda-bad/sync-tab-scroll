import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import type { CatalogSong, Participant, Session } from '@sync-tab-scroll/shared';
import AppHarness from '../test-harness/AppHarness.svelte';
import { participant, routeFixtures, session, setSession, setStore, song } from '../test-harness/app-fixtures';

// ui.md Lobby View: the Song & part picker opens by itself whenever this
// participant has no song or no part, and once dismissed stays closed until
// reopened from the Bar. A dismissal holds only for the current song in the
// current session: the picker opens by itself again when the host changes
// (or first picks) the song, and in the next session after Leave or Removed.

test.beforeEach(async ({ page }) => {
  await routeFixtures(page);
});

const songB: CatalogSong = { ...song, id: 'song-b', name: 'Song B' };
const catalog = [song, songB];

// Self is Bob, a member with no part yet; Alice hosts and picks the song.
const SELF = 'bob';

function memberSession(view: 'lobby' | 'playback', over: Partial<Session> = {}, self: Partial<Participant> = {}): Session {
  const base = session(view);
  return {
    ...base,
    participants: [base.participants[0], participant(SELF, { selectedPart: null, readiness: 'no-part', ...self })],
    ...over,
  };
}

const noSongYet: Partial<Session> = { selectedSong: null, availableParts: [] };

async function enter(page: Page, view: 'lobby' | 'playback', s: Session) {
  await setStore(page, view, s, SELF, catalog);
}

// What Leave session and "removed by the host" both do (store.ts resetToLanding).
async function goToLanding(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __clientStore: { update: (fn: (x: unknown) => unknown) => void } };
    w.__clientStore.update((x) => ({ ...(x as object), view: 'landing', session: null, selfParticipantId: null }));
  });
}

const picker = (page: Page) => page.getByRole('dialog', { name: 'Song & part' });

async function dismiss(page: Page) {
  await picker(page).getByRole('button', { name: 'Close' }).click();
  await expect(picker(page)).toHaveCount(0);
}

test('dismissed without a part, it stays closed through a start and stop of the same song', async ({ mount, page }) => {
  await mount(AppHarness);
  await enter(page, 'lobby', memberSession('lobby'));
  await expect(picker(page)).toBeVisible();
  await dismiss(page);
  // The host starts and then stops (ws-client.ts moves the view to playback
  // and back): "needs a song or part" goes false and true again, with the
  // same song in the same session and still no part.
  await enter(page, 'playback', memberSession('playback'));
  await expect(page.getByRole('button', { name: 'Song & part' })).toBeVisible();
  await enter(page, 'lobby', memberSession('lobby'));
  await page.waitForTimeout(100);
  await expect(picker(page)).toHaveCount(0);
});

test('reopens by itself when the host changes song and that clears your part', async ({ mount, page }) => {
  await mount(AppHarness);
  await enter(page, 'lobby', memberSession('lobby'));
  await expect(picker(page)).toBeVisible();
  await dismiss(page);
  // Part picked for the first song, then the host switches to song B, which resets it.
  await setSession(page, memberSession('lobby', {}, { selectedPart: 0, readiness: 'loaded' }));
  await setSession(page, memberSession('lobby', { selectedSong: songB.id }));
  await expect(picker(page)).toBeVisible();
});

test('dismissed before any song is chosen, it reopens by itself when the host picks the first song', async ({ mount, page }) => {
  await mount(AppHarness);
  await enter(page, 'lobby', memberSession('lobby', noSongYet));
  await expect(picker(page)).toBeVisible();
  await dismiss(page);
  await setSession(page, memberSession('lobby'));
  await expect(picker(page)).toBeVisible();
});

test('reopens by itself in the next session after leaving, even with the same code', async ({ mount, page }) => {
  await mount(AppHarness);
  await enter(page, 'lobby', memberSession('lobby'));
  await expect(picker(page)).toBeVisible();
  await dismiss(page);
  await goToLanding(page);
  await enter(page, 'lobby', memberSession('lobby'));
  await expect(picker(page)).toBeVisible();
});

test('reopens by itself after leaving and joining a different session', async ({ mount, page }) => {
  await mount(AppHarness);
  await enter(page, 'lobby', memberSession('lobby'));
  await expect(picker(page)).toBeVisible();
  await dismiss(page);
  await goToLanding(page);
  await enter(page, 'lobby', memberSession('lobby', { code: 'WXYZ', ...noSongYet }));
  await expect(picker(page)).toBeVisible();
});
