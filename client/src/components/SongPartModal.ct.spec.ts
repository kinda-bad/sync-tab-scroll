import { test, expect } from '@playwright/experimental-ct-svelte';
import SongPartModalHarness from '../test-harness/SongPartModalHarness.svelte';
import type { CatalogSong, Catalogue, Session } from '@sync-tab-scroll/shared';

function baseSession(overrides: Partial<Session> = {}): Session {
  return {
    code: 'ABCD',
    selectedSong: null,
    availableParts: [],
    participants: [
      { id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 0 , userId: null},
      { id: 'member-1', displayName: 'Member', role: 'member', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 1 , userId: null},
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
    ...overrides,
  };
}

function song(id: string, catalogueId: string): CatalogSong {
  return {
    id,
    catalogueId,
    name: id,
    artist: 'Artist',
    gpFilePath: `/catalog/${id}/song.gp`,
    parts: [],
    lyricsLrc: null,
    lyricsTrackIndex: null,
    lyricsLineIndex: null,
    lyricLineBreaks: null,
    recordingPath: null,
    syncPoints: null,
  };
}

// The server now withholds a locked catalogue's metadata entirely
// (`visibleCatalog`, infrastructure.md), so a locked private "Premium Pack"
// never reaches the client: only the public "default" catalogue and its song
// are delivered. The client can't render — or even name — what it never sees.
const catalogues: Catalogue[] = [{ id: 'default', name: 'default', public: true }];
const catalog: CatalogSong[] = [song('creep', 'default')];

// Once unlocked, the server re-broadcasts a wider catalog that now includes the
// private catalogue's metadata and songs.
const unlockedCatalogues: Catalogue[] = [
  { id: 'default', name: 'default', public: true },
  { id: 'premium-pack', name: 'Premium Pack', public: false },
];
const unlockedCatalog: CatalogSong[] = [song('creep', 'default'), song('bonus', 'premium-pack')];

test("a public catalogue's songs render directly in the picker", async ({ mount }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: baseSession(), selfParticipantId: 'host-1', catalog, catalogues },
  });

  await expect(component.getByText('creep')).toBeVisible();
});

test('a locked private catalogue is absent from the picker entirely — no name, no locked indicator, no songs', async ({ mount }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: baseSession(), selfParticipantId: 'host-1', catalog, catalogues },
  });

  // The client never received the locked catalogue, so nothing about it renders.
  await expect(component.getByText('Premium Pack')).toHaveCount(0);
  await expect(component.getByText('bonus')).toHaveCount(0);
  await expect(component.getByTestId('locked-indicator')).toHaveCount(0);
});

test('the host sees a single standalone "Enter activation key" control', async ({ mount }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: baseSession(), selfParticipantId: 'host-1', catalog, catalogues },
  });

  // One persistent host-only control, not attached to any catalogue group.
  await expect(component.getByRole('button', { name: 'Enter activation key' })).toHaveCount(1);
});

test('a non-host participant sees no locked groups and no unlock control', async ({ mount }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: baseSession(), selfParticipantId: 'member-1', catalog, catalogues },
  });

  await expect(component.getByText('Premium Pack')).toHaveCount(0);
  await expect(component.getByRole('button', { name: 'Enter activation key' })).toHaveCount(0);
});

test('an unlocked private catalogue lists its group and songs, with no locked indicator', async ({ mount }) => {
  // After a successful unlock the server's wider catalog arrives: the private
  // catalogue's metadata and songs are now present, so its group appears.
  const unlocked = baseSession({ unlockedCatalogueIds: ['premium-pack'] });

  const component = await mount(SongPartModalHarness, {
    props: { session: unlocked, selfParticipantId: 'host-1', catalog: unlockedCatalog, catalogues: unlockedCatalogues },
  });

  await expect(component.getByText('Premium Pack')).toBeVisible();
  await expect(component.getByText('bonus')).toBeVisible();
  await expect(component.getByTestId('locked-indicator')).toHaveCount(0);
});

test('submitting an activation key sends a keyless catalogue-unlock message', async ({ mount, page }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: baseSession(), selfParticipantId: 'host-1', catalog, catalogues },
  });

  await component.getByRole('button', { name: 'Enter activation key' }).click();
  await component.getByPlaceholder('Enter activation key').fill('s3cr3t');
  await component.getByRole('button', { name: 'Unlock' }).click();

  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages);
  expect(sent).toContainEqual({ type: 'catalogue-unlock', key: 's3cr3t' });
});

// feedback-song-part-control-during-playb-dba8 F002: during playback, a
// different song needs a full stop and reset for everyone (song-select.ts
// stops playback), so the host confirms first. In the Lobby (stopped)
// tapping a song sends at once.
const twoSongs: CatalogSong[] = [song('creep', 'default'), song('bonus', 'default')];
const sentSongSelects = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { __sentMessages: { type: string }[] }).__sentMessages.filter((m) => m.type === 'song-select'));

for (const status of ['running', 'paused'] as const) {
  test(`host choosing a different song while ${status}: confirm first, Cancel sends nothing`, async ({ mount, page }) => {
    const component = await mount(SongPartModalHarness, {
      props: {
        session: baseSession({ selectedSong: 'creep', playbackState: { status, tickPosition: 5000, bpm: 120, serverTimestamp: 0 } }),
        selfParticipantId: 'host-1',
        catalog: twoSongs,
        catalogues,
      },
    });

    await component.getByRole('button', { name: 'Change song' }).click();
    await component.getByRole('button', { name: 'bonus' }).click();

    await expect(component.getByText(/stops playback for everyone/)).toBeVisible();
    expect(await sentSongSelects(page)).toEqual([]);

    await component.getByRole('button', { name: 'Cancel' }).click();
    await expect(component.getByText(/stops playback for everyone/)).toHaveCount(0);
    expect(await sentSongSelects(page)).toEqual([]);
  });
}

test('host confirming a different song during playback sends song-select', async ({ mount, page }) => {
  const component = await mount(SongPartModalHarness, {
    props: {
      session: baseSession({ selectedSong: 'creep', playbackState: { status: 'paused', tickPosition: 5000, bpm: 120, serverTimestamp: 0 } }),
      selfParticipantId: 'host-1',
      catalog: twoSongs,
      catalogues,
    },
  });

  await component.getByRole('button', { name: 'Change song' }).click();
  await component.getByRole('button', { name: 'bonus' }).click();
  await page.evaluate(() => {
    (window as unknown as { __playbackProgress: { set: (p: number) => void } }).__playbackProgress.set(0.6);
  });
  await component.getByRole('button', { name: 'Stop and switch' }).click();

  expect(await sentSongSelects(page)).toEqual([{ type: 'song-select', songId: 'bonus' }]);
  // Same reset as the bar's Stop: the hazard strip's progress goes back to 0.
  expect(
    await page.evaluate(() => {
      let p = -1;
      (window as unknown as { __playbackProgress: { subscribe: (fn: (v: number) => void) => () => void } }).__playbackProgress.subscribe((v) => (p = v))();
      return p;
    }),
  ).toBe(0);
});

test('re-selecting the current song during playback sends at once, with no warning (a server no-op)', async ({ mount, page }) => {
  const component = await mount(SongPartModalHarness, {
    props: {
      session: baseSession({ selectedSong: 'creep', playbackState: { status: 'paused', tickPosition: 5000, bpm: 120, serverTimestamp: 0 } }),
      selfParticipantId: 'host-1',
      catalog: twoSongs,
      catalogues,
    },
  });

  await component.getByRole('button', { name: 'Change song' }).click();
  await component.getByRole('button', { name: 'creep' }).click();

  await expect(component.getByText(/stops playback for everyone/)).toHaveCount(0);
  expect(await sentSongSelects(page)).toEqual([{ type: 'song-select', songId: 'creep' }]);
});

test('in the Lobby (stopped) a different song is selected at once, with no confirm', async ({ mount, page }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: baseSession({ selectedSong: 'creep' }), selfParticipantId: 'host-1', catalog: twoSongs, catalogues },
  });

  await component.getByRole('button', { name: 'Change song' }).click();
  await component.getByRole('button', { name: 'bonus' }).click();

  await expect(component.getByText(/stops playback for everyone/)).toHaveCount(0);
  expect(await sentSongSelects(page)).toEqual([{ type: 'song-select', songId: 'bonus' }]);
});

// feedback-song-catalog-picker-unwieldy-7c3e F004: the whole row is the tap
// target. No per-row "Select" button; the row itself is a real button named
// after the song (or part), with the artist as its description.
function partSession(overrides: Partial<Session> = {}): Session {
  return baseSession({
    selectedSong: 'creep',
    availableParts: [
      { trackIndex: 0, instrumentName: 'Guitar' },
      { trackIndex: 1, instrumentName: 'Bass' },
    ],
    ...overrides,
  });
}

test('host: each song row is one button named after the song, with no Select buttons', async ({ mount, page }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: baseSession(), selfParticipantId: 'host-1', catalog: twoSongs, catalogues },
  });

  await expect(component.getByRole('button', { name: 'Select' })).toHaveCount(0);
  const row = component.getByRole('button', { name: 'bonus', exact: true });
  await expect(row).toHaveAccessibleDescription('Artist');
  // The button fills its row: clicking near the row's right edge still picks.
  const li = component.getByRole('listitem').filter({ hasText: 'bonus' });
  const liBox = (await li.boundingBox())!;
  const btnBox = (await row.boundingBox())!;
  expect(btnBox.width).toBeGreaterThan(liBox.width - 2);
  await row.focus();
  await page.keyboard.press('Enter');
  expect(await sentSongSelects(page)).toEqual([{ type: 'song-select', songId: 'bonus' }]);
});

test('non-host: song rows are plain text, not buttons', async ({ mount }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: baseSession(), selfParticipantId: 'member-1', catalog: twoSongs, catalogues },
  });

  await expect(component.getByText('bonus')).toBeVisible();
  await expect(component.getByRole('button', { name: 'bonus' })).toHaveCount(0);
  await expect(component.getByRole('button', { name: 'Select' })).toHaveCount(0);
});

test('while browsing, the current song row is highlighted and marked current', async ({ mount }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: baseSession({ selectedSong: 'creep' }), selfParticipantId: 'host-1', catalog: twoSongs, catalogues },
  });

  await component.getByRole('button', { name: 'Change song' }).click();
  await expect(component.getByRole('button', { name: 'creep' })).toHaveAttribute('aria-current', 'true');
  await expect(component.getByRole('button', { name: 'bonus' })).not.toHaveAttribute('aria-current');
});

test('part rows are buttons; tapping one sends part-select', async ({ mount, page }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: partSession(), selfParticipantId: 'member-1', catalog: twoSongs, catalogues },
  });

  await expect(component.getByRole('button', { name: 'Select' })).toHaveCount(0);
  await component.getByRole('button', { name: 'Bass' }).click();
  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages);
  expect(sent).toContainEqual({ type: 'part-select', part: 1 });
});

test('the selected part row is highlighted, marked current, and not a button', async ({ mount }) => {
  const session = partSession();
  session.participants[1].selectedPart = 0;
  const component = await mount(SongPartModalHarness, {
    props: { session, selfParticipantId: 'member-1', catalog: twoSongs, catalogues },
  });

  const current = component.getByRole('listitem').filter({ hasText: 'Guitar' });
  await expect(current).toHaveAttribute('aria-current', 'true');
  await expect(current.getByRole('button')).toHaveCount(0);
  await expect(component.getByRole('button', { name: 'Guitar' })).toHaveCount(0);
  await expect(component.getByRole('button', { name: 'Bass' })).toBeEnabled();
});

test('the Lyrics row is a disabled button when the song has no .lrc', async ({ mount }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: partSession(), selfParticipantId: 'member-1', catalog: twoSongs, catalogues },
  });
  await expect(component.getByRole('button', { name: 'Lyrics' })).toBeDisabled();
});

test('the Lyrics row, once picked, is current and not a button', async ({ mount }) => {
  const session = partSession();
  session.participants[1].selectedPart = 'lyrics';
  const withLyrics = twoSongs.map((s) => (s.id === 'creep' ? { ...s, lyricsLrc: '/catalog/creep/lyrics.lrc' } : s));
  const component = await mount(SongPartModalHarness, {
    props: { session, selfParticipantId: 'member-1', catalog: withLyrics, catalogues },
  });

  await expect(component.getByRole('listitem').filter({ hasText: 'Lyrics' })).toHaveAttribute('aria-current', 'true');
  await expect(component.getByRole('button', { name: 'Lyrics' })).toHaveCount(0);
});

// feedback song-catalog-picker-unwieldy-7c3e F001–F003: an even, collapsible,
// searchable catalog list. Made-up titles and artists.
function namedSong(id: string, catalogueId: string, name: string, artist: string): CatalogSong {
  return { ...song(id, catalogueId), name, artist };
}
const threeCatalogues: Catalogue[] = [
  { id: 'default', name: 'House Set', public: true },
  { id: 'pack-b', name: 'Pack B', public: true },
  { id: 'pack-c', name: 'Pack C', public: true },
];
const spreadCatalog: CatalogSong[] = [
  namedSong('s1', 'default', 'Paper Lanterns', 'The Gray Owls'),
  namedSong('s2', 'default', 'Café Señora', 'Zoë Brandt'),
  namedSong('s3', 'pack-b', "Don't Look Down", 'Night/Shift'),
  namedSong('s4', 'pack-c', 'Harbor Lights', 'The Gray Owls'),
];
const mountGrouped = (mount: Parameters<Parameters<typeof test>[2]>[0]['mount'], selfParticipantId = 'host-1') =>
  mount(SongPartModalHarness, {
    props: { session: baseSession(), selfParticipantId, catalog: spreadCatalog, catalogues: threeCatalogues },
  });

async function sectionGaps(page: import('@playwright/test').Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="catalog-section"]')].map((section) => {
      const heading = section.querySelector('[data-testid="catalog-heading"]')!.getBoundingClientRect();
      const list = section.querySelector('ul')!.getBoundingClientRect();
      const prev = section.previousElementSibling!.getBoundingClientRect();
      return { above: Math.round(heading.top - prev.bottom), below: Math.round(list.top - heading.bottom) };
    }),
  );
}

test('F001: every catalogue heading has the same space above and below', async ({ mount, page }) => {
  await mountGrouped(mount);
  const gaps = await sectionGaps(page);
  expect(gaps).toHaveLength(3);
  for (const g of gaps) expect(g).toEqual(gaps[0]);
  expect(gaps[0].above).toBeGreaterThan(gaps[0].below);
});

test('F001: the lone "Catalog" heading is spaced the same as grouped ones', async ({ mount, page }) => {
  const first = await mountGrouped(mount);
  const grouped = (await sectionGaps(page))[0];
  await first.unmount();
  await mount(SongPartModalHarness, {
    props: { session: baseSession(), selfParticipantId: 'host-1', catalog: twoSongs, catalogues },
  });
  const lone = await sectionGaps(page);
  expect(lone).toEqual([grouped]);
});

test('F002: a catalogue heading is a toggle that collapses and expands its songs, by mouse or keyboard', async ({ mount, page }) => {
  const component = await mountGrouped(mount);
  const section = component.getByTestId('catalog-section').filter({ hasText: 'Pack B' });
  const toggle = section.getByTestId('catalog-heading');
  await expect(section).toHaveAttribute('open');

  await toggle.click();
  await expect(component.getByText("Don't Look Down")).toBeHidden();
  await expect(section).not.toHaveAttribute('open');
  await expect(component.getByText('Paper Lanterns')).toBeVisible();

  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(component.getByText("Don't Look Down")).toBeVisible();
});

test('F002: collapsed sections are remembered in this browser', async ({ mount, page }) => {
  const component = await mountGrouped(mount);
  await component.getByTestId('catalog-heading').filter({ hasText: 'Pack C' }).click();
  await expect(component.getByText('Harbor Lights')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:collapsed-catalogues'))).toBe('["pack-c"]');

  await component.unmount();
  const again = await mountGrouped(mount);
  await expect(again.getByText('Harbor Lights')).toBeHidden();
  await expect(again.getByTestId('catalog-section').filter({ hasText: 'Pack C' })).not.toHaveAttribute('open');
  await page.evaluate(() => localStorage.removeItem('sync-tab-scroll:collapsed-catalogues'));
});

test('F002: a lone ungrouped catalog has no toggle', async ({ mount }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: baseSession(), selfParticipantId: 'host-1', catalog: twoSongs, catalogues },
  });
  await expect(component.getByText('Catalog', { exact: true })).toBeVisible();
  await expect(component.locator('summary, details')).toHaveCount(0);
});

test('F003: the search box hides songs matching neither title nor artist, and empty sections', async ({ mount }) => {
  const component = await mountGrouped(mount);
  const search = component.getByRole('searchbox', { name: 'Search songs' });

  await search.fill('gray owls');
  await expect(component.getByRole('button', { name: 'Paper Lanterns' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Harbor Lights' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Café Señora' })).toHaveCount(0);
  await expect(component.getByText('Pack B')).toHaveCount(0);
  await expect(component.getByRole('status')).toHaveText('2 songs match');

  await search.fill('dont look');
  await expect(component.getByRole('button', { name: "Don't Look Down" })).toBeVisible();
  await expect(component.getByRole('status')).toHaveText('1 song matches');

  await search.fill('cafe senora');
  await expect(component.getByRole('button', { name: 'Café Señora' })).toBeVisible();

  await search.fill('zzz');
  await expect(component.getByRole('status')).toHaveText('No songs match');
  await expect(component.getByRole('listitem')).toHaveCount(0);

  await search.fill('');
  await expect(component.getByRole('status')).toHaveText('');
  await expect(component.getByRole('listitem')).toHaveCount(4);
});

test('F003: a search opens collapsed sections that have matches, without remembering that', async ({ mount, page }) => {
  const component = await mountGrouped(mount);
  await component.getByTestId('catalog-heading').filter({ hasText: 'Pack C' }).click();
  await expect(component.getByText('Harbor Lights')).toBeHidden();

  await component.getByRole('searchbox', { name: 'Search songs' }).fill('harbor');
  await expect(component.getByText('Harbor Lights')).toBeVisible();

  await component.getByRole('searchbox', { name: 'Search songs' }).fill('');
  await expect(component.getByText('Harbor Lights')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:collapsed-catalogues'))).toBe('["pack-c"]');
  await page.evaluate(() => localStorage.removeItem('sync-tab-scroll:collapsed-catalogues'));
});

test('F003: non-hosts can search too', async ({ mount }) => {
  const component = await mountGrouped(mount, 'member-1');
  await component.getByRole('searchbox', { name: 'Search songs' }).fill('harbor');
  await expect(component.getByText('Harbor Lights')).toBeVisible();
  await expect(component.getByText('Paper Lanterns')).toHaveCount(0);
});

test('F003: picking a song clears the search', async ({ mount }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: baseSession({ selectedSong: 's1' }), selfParticipantId: 'host-1', catalog: spreadCatalog, catalogues: threeCatalogues },
  });
  await component.getByRole('button', { name: 'Change song' }).click();
  await component.getByRole('searchbox', { name: 'Search songs' }).fill('harbor');
  await component.getByRole('button', { name: 'Harbor Lights' }).click();
  // The harness session doesn't follow the pick, so the summary is back.
  await component.getByRole('button', { name: 'Change song' }).click();
  await expect(component.getByRole('searchbox', { name: 'Search songs' })).toHaveValue('');
});

for (const width of [360, 390]) {
  test.describe(`at ${width}px`, () => {
    // A narrow desktop window, not isMobile: the CT shell (playwright/
    // index.html) has no viewport meta, so mobile emulation would lay out
    // at 980px. The e2e small-screen spec covers real mobile emulation.
    test.use({ viewport: { width, height: 740 } });

    test('long titles truncate inside full-width row buttons, with no sideways scroll', async ({ mount, page }) => {
      const longCatalog = [
        ...spreadCatalog,
        namedSong('s5', 'pack-b', 'An Extremely Long Made Up Song Title That Keeps Going Well Past The Edge', 'A Band With An Equally Long Made Up Name'),
      ];
      const component = await mount(SongPartModalHarness, {
        props: { session: baseSession(), selfParticipantId: 'host-1', catalog: longCatalog, catalogues: threeCatalogues },
      });
      const row = component.getByRole('button', { name: /An Extremely Long/ });
      await expect(row).toBeVisible();
      // No sideways scroll on the page or in any scrollable box (an
      // overflow-y: auto modal body also scrolls sideways; ui.md).
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement;
        const scrollers = [...document.querySelectorAll('*')].filter((el) => ['auto', 'scroll'].includes(getComputedStyle(el).overflowX));
        return doc.scrollWidth > doc.clientWidth || scrollers.some((el) => el.scrollWidth > el.clientWidth);
      });
      expect(overflow).toBe(false);
      const box = (await row.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    });
  });
}

// Parts the band doesn't play (CatalogPart.unused, owner request 2026-11-30)
// sit in a collapsed section below the rest and Lyrics.
function unusedSession(selectedPart: number | null = null): Session {
  const session = baseSession({
    selectedSong: 'creep',
    availableParts: [
      { trackIndex: 0, instrumentName: 'Original Lead', unused: true },
      { trackIndex: 1, instrumentName: 'Bass' },
      { trackIndex: 2, instrumentName: 'Original Rhythm', unused: true },
      { trackIndex: 3, instrumentName: 'Bill (Guitar)' },
    ],
  });
  session.participants[1].selectedPart = selectedPart;
  return session;
}

test('unused parts are listed last, in a collapsed "Not played by the band" section', async ({ mount }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: unusedSession(), selfParticipantId: 'member-1', catalog: twoSongs, catalogues },
  });

  const section = component.getByTestId('unused-parts');
  await expect(section.locator('summary')).toHaveText(/Not played by the band \(2\)/);
  await expect(section).not.toHaveAttribute('open');
  await expect(component.getByRole('button', { name: 'Original Lead' })).toBeHidden();

  // The parts the band plays, then Lyrics, come first, in their own order.
  const firstList = component.locator('ul.list').first().getByRole('listitem');
  await expect(firstList).toHaveText([/Bass/, /Bill/, /Lyrics/]);

  await section.locator('summary').click();
  await expect(component.getByRole('button', { name: 'Original Lead' })).toBeVisible();
  await expect(section.getByRole('listitem')).toHaveText([/Original Lead/, /Original Rhythm/]);
});

test('the unused section starts open when your own part is in it', async ({ mount }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: unusedSession(2), selfParticipantId: 'member-1', catalog: twoSongs, catalogues },
  });
  await expect(component.getByTestId('unused-parts')).toHaveAttribute('open');
  await expect(component.getByRole('listitem').filter({ hasText: 'Original Rhythm' })).toHaveAttribute('aria-current', 'true');
});

test('a song with no unused parts has no unused section', async ({ mount }) => {
  const component = await mount(SongPartModalHarness, {
    props: { session: partSession(), selfParticipantId: 'member-1', catalog: twoSongs, catalogues },
  });
  await expect(component.getByTestId('unused-parts')).toHaveCount(0);
});
