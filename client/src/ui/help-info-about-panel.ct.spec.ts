import { test, expect } from '@playwright/experimental-ct-svelte';
import type { CatalogSong, Session } from '@sync-tab-scroll/shared';
import AppHarness from '../test-harness/AppHarness.svelte';

// T008 (help-info-about-panel-in-nav-b), menu-consolidation: Help and About
// are sections of the Bar's Menu (the old Help & About modal's Info tab is
// folded into About); About renders the alphaTab/Songsterr shoutout links,
// the GitHub source link, and the sponsor link.

const song: CatalogSong = {
  id: 'creep',
  catalogueId: 'default',
  name: 'Creep',
  artist: 'Radiohead',
  gpFilePath: '/fixture.gp',
  parts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
  lyricsLrc: null,
  lyricsTrackIndex: null,
  lyricsLineIndex: null,
  lyricLineBreaks: null,
  recordingPath: null,
  syncPoints: null,
};

function lobbySession(): Session {
  return {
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
}

async function setStore(page: import('@playwright/test').Page, session: Session) {
  await page.evaluate(
    ({ session, song }) => {
      const store = (window as unknown as { __clientStore: { update: (fn: (s: unknown) => unknown) => void } }).__clientStore;
      const wsClient = (window as unknown as { __wsClient: unknown }).__wsClient;
      store.update((s) => ({ ...(s as object), view: 'lobby', session, selfParticipantId: 'p1', catalog: [song], wsClient }));
    },
    { session, song },
  );
}

async function openAbout(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'About', exact: true }).click();
}

test('the Menu has Help and About sections, and no separate Help & About button', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, lobbySession());

  await expect(page.getByRole('button', { name: 'Help & About' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();

  await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'About', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Help', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Info', exact: true })).toHaveCount(0);
});

test('the About tab renders the alphaTab/Songsterr shoutout, GitHub source link, and sponsor link', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, lobbySession());

  await openAbout(page);

  await expect(page.getByText(/alphaTab/i)).toBeVisible();
  await expect(page.getByText(/Songsterr/i)).toBeVisible();
  await expect(page.locator('a[href="https://github.com/kinda-bad/sync-tab-scroll"]')).toBeVisible();
  await expect(page.locator('a[href="https://github.com/sponsors/moui72"]')).toBeVisible();
});

// Links had no style of their own, so they rendered in the browser's default
// blue: close to unreadable on the dark themes' near-black surfaces. They now
// use the theme's primary color (--riot) and are always underlined.
for (const theme of ['dark', 'light', 'cyberpunk-dark', 'cyberpunk-light', 'mono-dark', 'mono-light']) {
  test(`About tab links use the theme's primary color, not browser-default blue (${theme})`, async ({ mount, page }) => {
    await mount(AppHarness);
    await setStore(page, lobbySession());
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, theme);

    await openAbout(page);
    const link = page.locator('a[href="https://github.com/kinda-bad/sync-tab-scroll"]');
    await expect(link).toBeVisible();

    const readColors = () =>
      link.evaluate((a) => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--riot)';
        a.parentElement!.appendChild(probe);
        const riot = getComputedStyle(probe).color;
        probe.remove();
        const style = getComputedStyle(a);
        return { riot, link: style.color, underline: style.textDecorationLine };
      });
    // Polled: the theme switch above cross-fades text color over 150ms.
    await expect.poll(async () => { const c = await readColors(); return c.link === c.riot; }).toBe(true);
    expect((await readColors()).underline).toContain('underline');
  });
}

test('a hovered link switches to the normal text color', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, lobbySession());

  await openAbout(page);
  const link = page.locator('a[href="https://github.com/kinda-bad/sync-tab-scroll"]');
  await link.hover();

  const readColors = () =>
    link.evaluate((a) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--ink)';
      a.parentElement!.appendChild(probe);
      const ink = getComputedStyle(probe).color;
      probe.remove();
      return { ink, link: getComputedStyle(a).color };
    });
  await expect.poll(async () => { const c = await readColors(); return c.link === c.ink; }).toBe(true);
});

test('the About tab shows a version mark', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, lobbySession());

  await openAbout(page);
  // The CT bundle is built without a commit, so it reports a dev build.
  await expect(page.getByTestId('version-mark')).toHaveText('Version dev');
});
