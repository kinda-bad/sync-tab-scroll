import { test, expect } from '@playwright/experimental-ct-svelte';
import SettingsModalHarness from '../test-harness/SettingsModalHarness.svelte';
import type { Session } from '@sync-tab-scroll/shared';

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

// A loaded song's bars as playback-engine.ts would publish them (bar-tick.ts):
// eight 4/4 bars at 960 ticks per quarter, no repeats.
const BAR = 3840;
const EIGHT_BARS = { plays: Array.from({ length: 8 }, (_, i) => ({ bar: i + 1, start: i * BAR, end: (i + 1) * BAR })) };

// ---------------------------------------------------------------------------
// Tab structure (settings-menu-reorganization): five tabs by what the user
// is trying to do — People (list + host transfer), Playback (start marker,
// early stop, lobby cursor), View (theme, bars per row), Lyrics (the lyrics
// ticker) and Audio (audio source, count-in, metronome, tracks). Who can
// change a control is shown on it (a "Host" badge), not by its tab.
// ---------------------------------------------------------------------------

const TABS = ['People', 'Playback', 'View', 'Lyrics', 'Audio'];

test('the modal has People, Playback, View, Lyrics and Audio tabs, defaulting to People', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });

  for (const tab of TABS) await expect(component.getByRole('button', { name: tab, exact: true })).toBeVisible();
  for (const old of ['Participants', 'Session', 'Preferences', 'Tracks']) {
    await expect(component.getByRole('button', { name: old, exact: true })).toHaveCount(0);
  }

  // People content renders by default; Playback content does not.
  await expect(component.getByText('Member')).toBeVisible();
  await expect(component.getByText(/lobby cursor/i)).toHaveCount(0);
});

test('no section label repeats across tabs (one home per setting)', async ({ mount }) => {
  const session = baseSession({ selectedSong: 'creep', availableParts: [{ trackIndex: 0, instrumentName: 'Guitar' }] });
  const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'host-1', catalog: [recordingSong()], barTicks: EIGHT_BARS } });

  const labels: string[] = [];
  for (const tab of TABS) {
    await component.getByRole('button', { name: tab, exact: true }).click();
    labels.push(...(await component.locator('.section-label').evaluateAll((els) => els.map((e) => e.firstChild?.textContent?.trim() ?? ''))));
  }
  expect(labels.length).toBeGreaterThan(8);
  expect(new Set(labels).size).toBe(labels.length);
  expect(labels).not.toContain('Playback audio');
});

test('host-only sections carry a "Host" badge, shown to non-hosts too', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1', barTicks: EIGHT_BARS } });

  await component.getByRole('button', { name: 'Playback', exact: true }).click();
  for (const name of ['Start marker', 'Count-in', 'Early stop point', 'Lobby cursor', 'Spotlight mode']) {
    await expect(component.locator('.section-label', { hasText: name }).locator('.host-badge')).toHaveText('Host');
  }
  // One note for the whole tab, not one per section (F002).
  await expect(component.getByText('Only the host can change these.')).toHaveCount(1);

  await component.getByRole('button', { name: 'Audio', exact: true }).click();
  // Personal settings carry no badge.
  await expect(component.locator('.section-label', { hasText: 'Metronome' }).locator('.host-badge')).toHaveCount(0);
});

test('the View tab holds two orthogonal theme controls, for any participant', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'View' }).click();
  await expect(component.getByRole('combobox', { name: 'Theme' })).toBeVisible();
  await expect(component.getByText(/Light mode|Dark mode/)).toBeVisible();
});

// ---------------------------------------------------------------------------
// Two orthogonal theme controls (brand.md Themes, ui.md Settings View): a
// theme dropdown listing every theme (feedback-settings-playback-and-view-
// tabs-5d21 F003) and the light/dark toggle, computing one of 6 flat
// `data-theme` values. Each control must act independently of the other,
// and the combined value must persist across a simulated reload
// (re-reading localStorage, through theme.ts's own themePreference).
// ---------------------------------------------------------------------------

const THEME_COMBINATIONS: Array<{ family: 'Riot' | 'Cyberpunk' | 'Mono'; mode: 'Dark' | 'Light'; expected: string }> = [
  { family: 'Riot', mode: 'Dark', expected: 'dark' },
  { family: 'Riot', mode: 'Light', expected: 'light' },
  { family: 'Cyberpunk', mode: 'Dark', expected: 'cyberpunk-dark' },
  { family: 'Cyberpunk', mode: 'Light', expected: 'cyberpunk-light' },
  { family: 'Mono', mode: 'Dark', expected: 'mono-dark' },
  { family: 'Mono', mode: 'Light', expected: 'mono-light' },
];

for (const { family, mode, expected } of THEME_COMBINATIONS) {
  test(`selecting theme=${family} + mode=${mode} produces data-theme='${expected}' and persists it`, async ({ mount, page }) => {
    // Start from a known baseline (riot/dark). Also set `data-theme`
    // directly, as main.ts's own bootstrap (`startDocumentTheme()`) does
    // before any view mounts in the real app.
    await page.evaluate(() => {
      localStorage.setItem('sync-tab-scroll:theme', 'dark');
      document.documentElement.dataset.theme = 'dark';
    });
    const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });
    await component.getByRole('button', { name: 'View' }).click();

    await component.getByRole('combobox', { name: 'Theme' }).selectOption({ label: family });
    if (mode === 'Light') {
      // The mode button is labeled with the mode a click switches *to*.
      await component.getByText('Light mode').click();
    }

    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe(expected);

    const stored = await page.evaluate(() => localStorage.getItem('sync-tab-scroll:theme'));
    expect(stored).toBe(expected);

    // Simulated reload: Playwright CT mounts don't survive a real
    // page.reload(), so unmount and mount fresh, and check the dropdown
    // reads the stored theme back.
    await component.unmount();
    const component2 = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });
    await component2.getByRole('button', { name: 'View' }).click();
    await expect(component2.getByRole('combobox', { name: 'Theme' })).toHaveValue(family.toLowerCase());
  });
}

test('the theme dropdown lists every theme', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });
  await component.getByRole('button', { name: 'View' }).click();

  const options = await component.getByRole('combobox', { name: 'Theme' }).locator('option').allTextContents();
  expect(options).toEqual(['Riot', 'Cyberpunk', 'Mono']);
  // No cycling "Theme: X" button any more.
  await expect(component.getByRole('button', { name: /^Theme:/ })).toHaveCount(0);
});

test('the theme dropdown and light/dark toggle act independently: switching mode does not reset the theme', async ({ mount, page }) => {
  await page.evaluate(() => localStorage.setItem('sync-tab-scroll:theme', 'cyberpunk-dark'));
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });
  await component.getByRole('button', { name: 'View' }).click();

  const select = component.getByRole('combobox', { name: 'Theme' });
  await expect(select).toHaveValue('cyberpunk');
  await component.getByText('Light mode').click();

  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('cyberpunk-light');
  await expect(select).toHaveValue('cyberpunk');
});

test('picking a theme from the dropdown keeps the light/dark mode', async ({ mount, page }) => {
  await page.evaluate(() => localStorage.setItem('sync-tab-scroll:theme', 'light'));
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });
  await component.getByRole('button', { name: 'View' }).click();

  const select = component.getByRole('combobox', { name: 'Theme' });
  await select.selectOption('mono');
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('mono-light');
  await select.selectOption('riot');
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
});

test('a stored Mono theme shows as Mono in the dropdown and keeps it when the mode changes', async ({ mount, page }) => {
  await page.evaluate(() => localStorage.setItem('sync-tab-scroll:theme', 'mono-dark'));
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });
  await component.getByRole('button', { name: 'View' }).click();

  await expect(component.getByRole('combobox', { name: 'Theme' })).toHaveValue('mono');
  await component.getByText('Light mode').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('mono-light');
});

// --- Playback tab: host-broadcast run-through controls ---------------------

test('Playback tab: a member sees the lobby cursor as a bar, and no control they could act on', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, {
    props: { session: baseSession({ lobbyCursorTick: 2 * BAR + 960, spotlightMode: true }), selfParticipantId: 'member-1', barTicks: EIGHT_BARS },
  });

  await component.getByRole('button', { name: 'Playback' }).click();
  await expect(component.getByText('Host is pointing at bar 3.')).toBeVisible();
  await expect(component.getByText("Spotlight is on: your view follows the host's cursor.")).toBeVisible();
  await expect(component.getByRole('button', { name: 'Set lobby cursor' })).toHaveCount(0);
  await expect(component.getByRole('button', { name: /Spotlight mode/ })).toHaveCount(0);
  await expect(component.getByRole('spinbutton')).toHaveCount(0);
  await expect(component.getByText('Count-in is off for everyone.')).toBeVisible();
  await expect(component.getByRole('button', { name: /Count-in:/ })).toHaveCount(0);

  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages);
  expect(sent).toEqual([]);
});

// feedback-settings-playback-and-view-tabs-5d21 F002/F008: the Playback tab
// runs in the order of a run-through (where it starts, the count-in before
// it, where it stops, then pointing at a bar), with Count-in moved here from
// Audio and Spotlight mode its own section.
test('Playback tab: sections run Start marker, Count-in, Early stop point, Lobby cursor, Spotlight mode', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1', barTicks: EIGHT_BARS } });

  await component.getByRole('button', { name: 'Playback' }).click();
  const labels = await component.locator('.section-label').evaluateAll((els) => els.map((e) => e.firstChild?.textContent?.trim() ?? ''));
  expect(labels).toEqual(['Start marker', 'Count-in', 'Early stop point', 'Lobby cursor', 'Spotlight mode']);
});

test('Playback tab: the host sees lobby-cursor, Spotlight and Count-in controls; Audio keeps the metronome but not Count-in', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1', barTicks: EIGHT_BARS } });

  await component.getByRole('button', { name: 'Playback' }).click();
  await expect(component.getByText('Set lobby cursor')).toBeVisible();
  await expect(component.getByText('Clear', { exact: true })).toBeVisible();
  await expect(component.getByText(/Spotlight mode:/)).toBeVisible();
  await expect(component.getByRole('button', { name: /Count-in:/ })).toBeVisible();

  await component.getByRole('button', { name: 'Audio' }).click();
  await expect(component.getByText(/Count-in/)).toHaveCount(0);
  await expect(component.getByRole('group', { name: 'Metronome' })).toBeVisible();
});

// feedback-settings-playback-and-view-tabs-5d21 F001: each bar input says
// it takes a measure, with a visible label tied to the input.
test('Playback tab: every bar input has a visible "Measure" label tied to it', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1', barTicks: EIGHT_BARS } });
  await component.getByRole('button', { name: 'Playback' }).click();

  const labels = component.locator('label', { hasText: /^Measure$/ });
  await expect(labels).toHaveCount(3);
  for (const label of await labels.all()) {
    await expect(label).toBeVisible();
    const id = await label.getAttribute('for');
    expect(id).toBeTruthy();
    await expect(component.locator(`input#${id}[type="number"]`)).toBeVisible();
  }
});

test('Playback tab: the host sets the lobby cursor by bar, sent as that bar\'s start tick', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1', barTicks: EIGHT_BARS } });
  await component.getByRole('button', { name: 'Playback' }).click();

  await component.getByRole('spinbutton', { name: 'Lobby cursor measure' }).fill('5');
  await component.getByRole('button', { name: 'Set lobby cursor' }).click();
  await page.waitForTimeout(300);

  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: { type: string }[] }).__sentMessages);
  expect(sent.filter((m) => m.type === 'lobby-cursor-set')).toEqual([{ type: 'lobby-cursor-set', tickPosition: 4 * BAR }]);
});

test('Playback tab: with no song loaded on this device, the bar inputs are disabled and say why', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession({ lobbyCursorTick: 960 }), selfParticipantId: 'host-1' } });
  await component.getByRole('button', { name: 'Playback' }).click();

  await expect(component.getByRole('spinbutton', { name: 'Lobby cursor measure' })).toBeDisabled();
  await expect(component.getByRole('button', { name: 'Set lobby cursor' })).toBeDisabled();
  await expect(component.getByRole('button', { name: 'Set early-stop point' })).toBeDisabled();
  await expect(component.getByText(/Pick your part first/).first()).toBeVisible();
  // The readout can't name a bar yet, but still says a cursor is set.
  await expect(component.getByText('The host is pointing at a spot in the song.')).toBeVisible();
  // Clearing needs no bars.
  await expect(component.getByRole('button', { name: 'Clear', exact: true })).toBeEnabled();
});

test('Playback tab: the Spotlight hint copy renders for the host', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1' } });

  await component.getByRole('button', { name: 'Playback' }).click();
  await expect(
    component.getByText(
      "Spotlight mode forces every participant's view to follow the lobby cursor. Off: it's just a marker — cursor position and Spotlight state both reset when playback starts.",
    ),
  ).toBeVisible();
});

test('button label reflects countInEnabled', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, {
    props: { session: baseSession({ countInEnabled: true }), selfParticipantId: 'host-1' },
  });

  await component.getByRole('button', { name: 'Playback' }).click();
  await expect(component.getByText('Count-in: On')).toBeVisible();
});

// F021: every on/off toggle reads "<name>: On" / "<name>: Off".
test('Spotlight mode toggle uses the same On/Off capitalization as every other toggle', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, {
    props: { session: baseSession({ spotlightMode: true }), selfParticipantId: 'host-1' },
  });

  await component.getByRole('button', { name: 'Playback' }).click();
  await expect(component.getByRole('button', { name: 'Spotlight mode: On', exact: true })).toBeVisible();
});

// --- Audio tab: personal metronome -----------------------------------------

// feedback-settings-playback-and-view-tabs-5d21 F007: separate visual (the
// beat widget) and audible (the click) metronome settings.
test('Audio tab: any participant sees separate visual and audible metronome toggles; each persists locally and sends nothing', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'Audio' }).click();
  const group = component.getByRole('group', { name: 'Metronome' });
  await expect(group.getByRole('button', { name: 'Visual: Off' })).toBeVisible();
  await expect(group.getByRole('button', { name: 'Audible: Off' })).toBeVisible();

  await group.getByRole('button', { name: 'Visual: Off' }).click();
  await expect(group.getByRole('button', { name: 'Visual: On' })).toBeVisible();
  await expect(group.getByRole('button', { name: 'Audible: Off' })).toBeVisible();
  // Only the changed setting is written; the other keeps reading its default.
  expect(await page.evaluate(() => [localStorage.getItem('sync-tab-scroll:metronome-visual'), localStorage.getItem('sync-tab-scroll:metronome-audible')])).toEqual([
    'on',
    null,
  ]);

  await group.getByRole('button', { name: 'Audible: Off' }).click();
  await expect(group.getByRole('button', { name: 'Audible: On' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:metronome-audible'))).toBe('on');

  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages);
  expect(sent).toEqual([]);
});

// --- Lyrics tab: every lyrics ticker setting in one place (T002/T004) -------

test('Lyrics tab: the lyrics ticker font size control renders all four options and selecting one persists it', async ({
  mount,
  page,
}) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'Lyrics' }).click();
  await expect(component.getByRole('button', { name: 'Small' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Medium' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Large' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Huge' })).toBeVisible();

  await component.getByRole('button', { name: 'Huge' }).click();

  const stored = await page.evaluate(() => localStorage.getItem('sync-tab-scroll:lyrics-ticker-font-size'));
  expect(stored).toBe('huge');
});

// T005 (tasks-icons-a11y-ticker-a10d.md, feature
// lyrics-ticker-position-preference): personal Preferences control for the
// ticker's viewport position — Top | Bottom, default bottom, persisted
// client-side like the font-size steps.
test('Lyrics tab: the lyrics ticker position control renders Top/Bottom and selecting Top persists it', async ({
  mount,
  page,
}) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'Lyrics' }).click();
  await expect(component.getByRole('button', { name: 'Top' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Bottom' })).toBeVisible();

  await component.getByRole('button', { name: 'Top' }).click();
  const stored = await page.evaluate(() => localStorage.getItem('sync-tab-scroll:lyrics-ticker-position'));
  expect(stored).toBe('top');
});

// feedback-settings-playback-and-view-tabs-5d21 F005: Measure markers is two
// settings, the bar line and the bar number.
test('Lyrics tab: Measure markers has separate bar line and bar number toggles, both on by default, persisted, sending nothing', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'Lyrics' }).click();
  await expect(component.getByRole('button', { name: 'Bar lines: On' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Bar numbers: On' })).toBeVisible();

  await component.getByRole('button', { name: 'Bar lines: On' }).click();
  await expect(component.getByRole('button', { name: 'Bar lines: Off' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Bar numbers: On' })).toBeVisible();

  const stored = await page.evaluate(() => [
    localStorage.getItem('sync-tab-scroll:lyrics-measure-bar-line'),
    localStorage.getItem('sync-tab-scroll:lyrics-measure-bar-number'),
  ]);
  // Only the changed setting is written; the other keeps reading its default.
  expect(stored).toEqual(['off', null]);

  await component.getByRole('button', { name: 'Bar numbers: On' }).click();
  await expect(component.getByRole('button', { name: 'Bar numbers: Off' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:lyrics-measure-bar-number'))).toBe('off');

  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages);
  expect(sent).toEqual([]);
});

test('Lyrics tab: an old "Measure markers: On" shows as both bar lines and bar numbers on', async ({ mount, page }) => {
  await page.evaluate(() => localStorage.setItem('sync-tab-scroll:lyrics-measure-markers', 'on'));
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'Lyrics' }).click();
  await expect(component.getByRole('button', { name: 'Bar lines: On' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Bar numbers: On' })).toBeVisible();
});

// lyrics-ticker-scroll-modes: how the ticker moves, with the other lyrics
// settings. Personal, this device only. Smooth is the default since
// 2026-11-28, and the Anchor setting shows only for the other styles.
test('Lyrics tab: scrolling defaults to Smooth with no Anchor control; the other styles show Anchor (default Center); both persist and send nothing', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });
  await component.getByRole('button', { name: 'Lyrics', exact: true }).click();

  const anchor = component.getByRole('group', { name: 'Lyrics ticker anchor' });
  const scrolling = component.getByRole('group', { name: 'Lyrics ticker scrolling' });
  await expect(scrolling.getByRole('button', { name: 'Smooth' })).toHaveClass(/btn-riot/);
  await expect(anchor).toHaveCount(0);

  await scrolling.getByRole('button', { name: 'Every syllable' }).click();
  await expect(anchor.getByRole('button', { name: 'Center' })).toHaveClass(/btn-riot/);
  await expect(scrolling.getByRole('button', { name: 'At the edges' })).toBeVisible();

  await anchor.getByRole('button', { name: 'Left' }).click();
  await scrolling.getByRole('button', { name: 'One line at a time' }).click();
  await expect(anchor.getByRole('button', { name: 'Left' })).toHaveClass(/btn-riot/);

  expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:lyrics-ticker-anchor'))).toBe('left');
  expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:lyrics-ticker-scroll'))).toBe('line');
  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages);
  expect(sent).toEqual([]);
});

// --- Audio tab: personal per-part mute controls (T016-T018) ---------------

/**
 * T004 (tasks-part-mute-toggle-f0d4.md), moved to its own Tracks tab by
 * T016-T018 (plan-1619-2026-07-17-39c6.md, ui.md Tracks tab): a per-part
 * mute toggle for every entry in Session.availableParts, personal and
 * client-local (like the Metronome toggle in Preferences) — never a WS send.
 */
test('Tracks tab: a mute toggle renders per available part, reflecting stored mute state, and clicking flips its own visible state', async ({
  mount,
  page,
}) => {
  await page.evaluate(() => {
    localStorage.setItem('sync-tab-scroll:mute:creep:1', 'on');
  });

  const session = baseSession({
    selectedSong: 'creep',
    availableParts: [
      { trackIndex: 0, instrumentName: 'Lead Guitar' },
      { trackIndex: 1, instrumentName: 'Bass' },
    ],
  });
  const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'Audio' }).click();

  await expect(component.getByRole('button', { name: 'Mute Lead Guitar' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Unmute Bass' })).toBeVisible();

  await component.getByRole('button', { name: 'Mute Lead Guitar' }).click();
  await expect(component.getByRole('button', { name: 'Unmute Lead Guitar' })).toBeVisible();

  await component.getByRole('button', { name: 'Unmute Bass' }).click();
  await expect(component.getByRole('button', { name: 'Mute Bass' })).toBeVisible();
});

/**
 * T005 (tasks-part-mute-toggle-f0d4.md): confirms the click handler
 * actually persists the mute (not just local component state) — the stored
 * key must reflect the new value after a toggle click.
 */
test('Tracks tab: clicking a mute toggle persists the mute preference', async ({ mount, page }) => {
  const session = baseSession({
    selectedSong: 'creep',
    availableParts: [{ trackIndex: 0, instrumentName: 'Lead Guitar' }],
  });
  const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'Audio' }).click();
  await component.getByRole('button', { name: 'Mute Lead Guitar' }).click();
  await expect(component.getByRole('button', { name: 'Unmute Lead Guitar' })).toBeVisible();

  const stored = await page.evaluate(() => localStorage.getItem('sync-tab-scroll:mute:creep:0'));
  expect(stored).toBe('on');
});

/**
 * T006 (tasks-part-mute-toggle-f0d4.md, ui.md "no restriction" decision):
 * regression guard — a participant CAN mute the part they currently have
 * selected/rendered (Participant.selectedPart matching the toggled part's
 * trackIndex). Some practice workflows want to hear only the backing while
 * reading their own tab; nothing in this code path should block this.
 */
test('Tracks tab: a participant can mute their own currently-selected part (no restriction)', async ({ mount, page }) => {
  const session = baseSession({
    selectedSong: 'creep',
    availableParts: [
      { trackIndex: 0, instrumentName: 'Lead Guitar' },
      { trackIndex: 1, instrumentName: 'Bass' },
    ],
    participants: [
      { id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 0 , userId: null},
      { id: 'member-1', displayName: 'Member', role: 'member', connectionStatus: 'connected', selectedPart: 0, readiness: 'ready', joinedAt: 1 , userId: null},
    ],
  });
  const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'Audio' }).click();

  // member-1's own selectedPart is trackIndex 0 ("Lead Guitar") — muting it
  // must succeed exactly like muting any other part.
  await expect(component.getByRole('button', { name: 'Mute Lead Guitar' })).toBeVisible();
  await component.getByRole('button', { name: 'Mute Lead Guitar' }).click();
  await expect(component.getByRole('button', { name: 'Unmute Lead Guitar' })).toBeVisible();

  const stored = await page.evaluate(() => localStorage.getItem('sync-tab-scroll:mute:creep:0'));
  expect(stored).toBe('on');
});

test('Tracks tab: shows the personal-scope hint below the per-part mute rows', async ({ mount }) => {
  const session = baseSession({ selectedSong: 'creep', availableParts: [{ trackIndex: 0, instrumentName: 'Lead Guitar' }] });
  const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'Audio' }).click();
  await expect(component.getByText("Only you don't hear muted parts — everyone else still does.")).toBeVisible();
});

/**
 * T017/T018 (plan-1619-2026-07-17-39c6.md): each part renders in its own
 * row, not a shared wrapped row of buttons — the feedback's explicit "1
 * line per part" ask.
 */
test('Tracks tab: each part renders in its own row', async ({ mount, page }) => {
  const session = baseSession({
    selectedSong: 'creep',
    availableParts: [
      { trackIndex: 0, instrumentName: 'Lead Guitar' },
      { trackIndex: 1, instrumentName: 'Bass' },
    ],
  });
  const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'Audio' }).click();

  const rowCount = await page.evaluate(() => document.querySelectorAll('.track-row').length);
  // One .track-row per part -- not one shared row wrapping every part's
  // button together.
  expect(rowCount).toBe(2);
});

/**
 * T005 (tasks-settings-personal-prefs-bundle-ed57): a "Solo" button per
 * part row — clicking it mutes every other part while leaving the soloed
 * one unmuted, via the same per-song+track mute preference as the
 * ordinary mute toggles (no separate "solo" concept).
 */
test('Tracks tab: clicking "Solo" on a part mutes every other part, leaves it unmuted, and persists the mute preference', async ({
  mount,
  page,
}) => {
  const session = baseSession({
    selectedSong: 'creep',
    availableParts: [
      { trackIndex: 0, instrumentName: 'Lead Guitar' },
      { trackIndex: 1, instrumentName: 'Bass' },
      { trackIndex: 2, instrumentName: 'Drums' },
    ],
  });
  const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'Audio' }).click();

  await expect(component.getByRole('button', { name: 'Mute Lead Guitar' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Mute Bass' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Mute Drums' })).toBeVisible();

  const bassRow = component.locator('.track-row', { hasText: 'Bass' });
  await bassRow.getByRole('button', { name: 'Solo' }).click();

  await expect(component.getByRole('button', { name: 'Mute Bass' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Unmute Lead Guitar' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Unmute Drums' })).toBeVisible();

  const storedLead = await page.evaluate(() => localStorage.getItem('sync-tab-scroll:mute:creep:0'));
  const storedBass = await page.evaluate(() => localStorage.getItem('sync-tab-scroll:mute:creep:1'));
  const storedDrums = await page.evaluate(() => localStorage.getItem('sync-tab-scroll:mute:creep:2'));
  expect(storedLead).toBe('on');
  expect(storedBass).toBe('off');
  expect(storedDrums).toBe('on');
});

test('View tab: renders no mute-parts controls (they live under Audio)', async ({ mount }) => {
  const session = baseSession({ selectedSong: 'creep', availableParts: [{ trackIndex: 0, instrumentName: 'Lead Guitar' }] });
  const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'View' }).click();

  await expect(component.getByText(/Lead Guitar:/)).toHaveCount(0);
  await expect(component.getByText("Only you don't hear muted parts — everyone else still does.")).toHaveCount(0);
});

test('clicking Count-in sends count-in-set with the flipped value', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, {
    props: { session: baseSession({ countInEnabled: true }), selfParticipantId: 'host-1' },
  });

  await component.getByRole('button', { name: 'Playback' }).click();
  await component.getByText('Count-in: On').click();

  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages);
  expect(sent).toContainEqual({ type: 'count-in-set', enabled: false });
});

// --- Participants tab: host transfer (unchanged semantics) ----------------

test('the host sees "Make host" on every other row but not their own, and it sends host-delegate', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1' } });

  await expect(component.getByRole('button', { name: 'Make host' })).toHaveCount(1);
  await component.getByRole('button', { name: 'Make host' }).click();

  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages);
  expect(sent).toEqual([{ type: 'host-delegate', targetParticipantId: 'member-1' }]);
});

test('a non-host sees "Request to become host" on their own row, enabled, and it sends request-host', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });

  const requestButton = component.getByRole('button', { name: 'Request to become host' });
  await expect(requestButton).toBeEnabled();
  await expect(component.getByRole('button', { name: 'Make host' })).toHaveCount(0);

  await requestButton.click();

  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages);
  expect(sent).toEqual([{ type: 'request-host' }]);
});

test('a non-host\'s "Request to become host" is disabled while any request is pending', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, {
    props: { session: baseSession({ pendingHostRequest: 'member-1' }), selfParticipantId: 'member-1' },
  });

  await expect(component.getByRole('button', { name: 'Request to become host' })).toBeDisabled();
});

test('the host sees a "Decline" control on the pending-requester\'s row, and it sends host-request-decline', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, {
    props: { session: baseSession({ pendingHostRequest: 'member-1' }), selfParticipantId: 'host-1' },
  });

  await expect(component.getByRole('button', { name: 'Make host' })).toHaveCount(1);
  const declineButton = component.getByRole('button', { name: 'Decline' });
  await expect(declineButton).toHaveCount(1);

  await declineButton.click();

  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages);
  expect(sent).toEqual([{ type: 'host-request-decline' }]);
});

test('the host sees a "Remove" control on every other row but not their own, and it sends host-remove-participant', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1' } });

  await expect(component.getByRole('button', { name: 'Remove' })).toHaveCount(1);
  await component.getByRole('button', { name: 'Remove' }).click();
  // Nothing is sent until the host confirms (F005).
  expect(await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages)).toEqual([]);
  await component.getByRole('button', { name: 'Confirm remove' }).click();

  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages);
  expect(sent).toContainEqual({ type: 'host-remove-participant', participantId: 'member-1' });
});

test('the "Confirm remove" question goes away on its own after five seconds, sending nothing', async ({ mount, page }) => {
  await page.clock.install();
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1' } });

  await component.getByRole('button', { name: 'Remove' }).click();
  await expect(component.getByRole('button', { name: 'Confirm remove' })).toBeVisible();
  await page.clock.runFor(4000);
  await expect(component.getByRole('button', { name: 'Confirm remove' })).toBeVisible();
  await page.clock.runFor(1500);
  await expect(component.getByRole('button', { name: 'Confirm remove' })).toHaveCount(0);
  await expect(component.getByRole('button', { name: 'Remove' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages)).toEqual([]);
});

test('the People section says "Connecting…" while there is no session', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1' } });
  await expect(component.getByRole('button', { name: 'Remove' })).toBeVisible();

  await page.evaluate(() => {
    const store = (window as unknown as { __clientStore: { update: (fn: (s: Record<string, unknown>) => Record<string, unknown>) => void } }).__clientStore;
    store.update((s) => ({ ...s, session: null }));
  });
  await expect(component.getByText('Connecting…')).toBeVisible();
});

test('a non-host does not see a "Remove" control on any row', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });

  await expect(component.getByRole('button', { name: 'Remove' })).toHaveCount(0);
});

// --- Participants tab: selected-part display (plan-participant-selected-part) ---

test('a row shows the participant\'s selected instrument part in the sublabel', async ({ mount }) => {
  const session = baseSession({
    availableParts: [{ trackIndex: 0, instrumentName: 'Lead Guitar' }],
    participants: [
      { id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 0 , userId: null},
      { id: 'member-1', displayName: 'Member', role: 'member', connectionStatus: 'connected', selectedPart: 0, readiness: 'ready', joinedAt: 1 , userId: null},
    ],
  });
  const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'host-1' } });

  await expect(component.getByText('Lead Guitar')).toBeVisible();
});

test('a row shows "Lyrics" for a participant on the tab-less lyrics part', async ({ mount }) => {
  const session = baseSession({
    participants: [
      { id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 0 , userId: null},
      { id: 'member-1', displayName: 'Member', role: 'member', connectionStatus: 'connected', selectedPart: 'lyrics', readiness: 'ready', joinedAt: 1 , userId: null},
    ],
  });
  const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'host-1' } });

  await expect(component.locator('.row').getByText('Lyrics')).toBeVisible();
});

// T003 (tasks-icons-a11y-ticker-a10d.md, feedback F002): the "HOST" text
// badge is replaced by a lucide crown icon; the designation stays announced
// via visually-hidden "Host" text next to the aria-hidden icon.
test('the host row shows a crown icon (with SR-only "Host" text) alongside the selected part', async ({ mount }) => {
  const session = baseSession({
    availableParts: [{ trackIndex: 0, instrumentName: 'Lead Guitar' }],
    participants: [
      { id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'connected', selectedPart: 0, readiness: 'ready', joinedAt: 0 , userId: null},
      { id: 'member-1', displayName: 'Member', role: 'member', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 1 , userId: null},
    ],
  });
  const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'member-1' } });

  const hostRow = component.locator('.row', { hasText: 'Host' }).first();
  await expect(hostRow.locator('svg.lucide-crown')).toBeVisible();
  await expect(hostRow.locator('svg.lucide-crown')).toHaveAttribute('aria-hidden', 'true');
  // Accessible announcement survives the icon swap: SR-only text "Host".
  await expect(hostRow.locator('.sr-only', { hasText: 'Host' })).toHaveCount(1);
  await expect(hostRow.getByText('Lead Guitar')).toBeVisible();
  await expect(component.getByText(/HOST/)).toHaveCount(0);
});

test('a row with no selected part shows no part text', async ({ mount }) => {
  const session = baseSession({
    participants: [
      { id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 0 , userId: null},
      { id: 'member-1', displayName: 'Member', role: 'member', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 1 , userId: null},
    ],
  });
  const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'host-1' } });

  // Crown badge present even with no part selected; no "HOST" text at all.
  await expect(component.locator('svg.lucide-crown')).toBeVisible();
  await expect(component.getByText(/HOST/)).toHaveCount(0);
});

test('a non-host, non-requesting viewer sees a plain pending label on the requester\'s row, not a Decline button', async ({ mount }) => {
  const session = baseSession({
    pendingHostRequest: 'member-1',
    participants: [
      { id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 0 , userId: null},
      { id: 'member-1', displayName: 'Member', role: 'member', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 1 , userId: null},
      { id: 'member-2', displayName: 'Member 2', role: 'member', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 2 , userId: null},
    ],
  });
  const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'member-2' } });

  await expect(component.getByRole('button', { name: 'Decline' })).toHaveCount(0);
  await expect(component.getByRole('button', { name: 'Make host' })).toHaveCount(0);
  await expect(component.getByText('Requesting host')).toBeVisible();
});

test("the host's Playback tab bar inputs each have an accessible name", async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1', barTicks: EIGHT_BARS } });
  await component.getByRole('button', { name: 'Playback' }).click();

  await expect(component.getByRole('spinbutton')).toHaveCount(3);
  await expect(component.getByRole('spinbutton', { name: 'Start marker measure' })).toBeVisible();
  await expect(component.getByRole('spinbutton', { name: 'Lobby cursor measure' })).toBeVisible();
  await expect(component.getByRole('spinbutton', { name: 'Early stop measure' })).toBeVisible();
});

/**
 * Regression test for the rapid-click cursor-thrash bug
 * (feedback-lobby-cursor-race-4262, tasks-lobby-cursor-race-c9f8 T004/T005):
 * repeatedly clicking "Set lobby cursor" with different input values must
 * collapse into a single `lobby-cursor-set` broadcast (the last value), not
 * one broadcast per click.
 */
test('rapidly clicking "Set lobby cursor" debounces to a single lobby-cursor-set send with the last value', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1', barTicks: EIGHT_BARS } });
  await component.getByRole('button', { name: 'Playback' }).click();

  const input = component.getByRole('spinbutton', { name: 'Lobby cursor measure' });
  const setButton = component.getByRole('button', { name: 'Set lobby cursor' });

  await input.fill('2');
  await setButton.click();
  await input.fill('3');
  await setButton.click();
  await input.fill('4');
  await setButton.click();

  await page.waitForTimeout(300);

  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: { type: string; tickPosition?: number }[] }).__sentMessages);
  const cursorSets = sent.filter((m) => m.type === 'lobby-cursor-set');
  expect(cursorSets).toEqual([{ type: 'lobby-cursor-set', tickPosition: 3 * BAR }]);
});

/**
 * Regression test for the crammed-controls/unclear-Spotlight-relationship
 * feedback (feedback-settings-modal-followup-d914,
 * tasks-settings-modal-followup-bbd2 T001-T003).
 */
test('shows a Spotlight-mode hint in the Spotlight mode section', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1' } });
  await component.getByRole('button', { name: 'Playback' }).click();

  await expect(
    component.getByText('Spotlight mode forces every participant\'s view to follow the lobby cursor', { exact: false }),
  ).toBeVisible();
});

// --- Phone width -----------------------------------------------------------

test.describe('phone width', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  // The Menu is a full page with a section list at phone width
  // (menu-consolidation): each section opens as its own page.
  for (const width of [390, 360]) test(`no section of the Menu needs horizontal scrolling at ${width}px`, async ({ mount, page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1', barTicks: EIGHT_BARS } });

    for (const tab of TABS) {
      const back = page.getByRole('button', { name: 'Back to menu' });
      if (await back.count()) await back.click();
      await page.getByRole('button', { name: tab, exact: true }).click();
      await expect(page.getByRole('heading', { name: tab, exact: true })).toBeVisible();
      const scrollers = await page.evaluate(() => {
        const out: string[] = [];
        for (const el of Array.from(document.querySelectorAll('*'))) {
          if (el.scrollWidth - el.clientWidth <= 0) continue;
          const ox = getComputedStyle(el).overflowX;
          if (ox === 'auto' || ox === 'scroll') out.push(`${el.tagName.toLowerCase()}.${String(el.className)} (+${el.scrollWidth - el.clientWidth}px)`);
        }
        return out;
      });
      expect(scrollers, `${tab} tab: elements requiring horizontal scroll`).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------
// T004 (tasks-settings-ux-bundle-02e8.md): redesigned Tracks tab rows —
// exactly one line each: a display-only label (instrument prominent +
// detail dim, via part-display-name.ts), marquee (bounce) scroll only on
// overflow and never wrapping; a small icon-only mute button (lucide
// volume-off when muted / volume-2 when audible) via the Button iconOnly +
// tooltip idiom; Solo stays a text button. Plus the "Mute all" control
// (feature mute-all-parts-button): one action batch-mutes every part
// (same changeTrackMute mechanism as Solo), toggling back to all-unmuted
// when everything is already muted (plan OQ2 default); count-in/metronome
// stay untouched (countInVolume/metronomeVolume, never track channels);
// per-(song,track) persistence unchanged.
// ---------------------------------------------------------------------------

test.describe('Tracks tab redesign (T004)', () => {
  const trackSession = () =>
    baseSession({
      selectedSong: 'tiro',
      availableParts: [
        { trackIndex: 0, instrumentName: 'M. Bellamy (Vocals)' },
        { trackIndex: 1, instrumentName: 'Chris (bass)' },
        { trackIndex: 2, instrumentName: 'Dom (drums)' },
      ],
    });

  test('each part renders as a single-line row with a display-only, instrument-prominent label', async ({ mount, page }) => {
    const component = await mount(SettingsModalHarness, { props: { session: trackSession(), selfParticipantId: 'member-1' } });
    await component.getByRole('button', { name: 'Audio' }).click();

    await expect(component.locator('.track-row')).toHaveCount(3);

    // The label is not a button/interactive element; instrument prominent,
    // detail (performer) de-emphasized but present.
    const firstLabel = component.locator('.track-row').first().getByTestId('track-label');
    await expect(firstLabel).toBeVisible();
    const tag = await firstLabel.evaluate((el) => el.tagName.toLowerCase());
    expect(tag).not.toBe('button');
    await expect(firstLabel.locator('.track-instrument')).toHaveText('Vocals');
    await expect(firstLabel.locator('.track-detail')).toHaveText('M. Bellamy');

    // One line: the label never wraps.
    const whiteSpace = await firstLabel
      .getByTestId('track-marquee')
      .evaluate((el) => getComputedStyle(el).whiteSpace);
    expect(whiteSpace).toBe('nowrap');
  });

  test('the mute control is a small icon-only button toggling volume-2 (audible) to volume-off (muted), persisting per song+track', async ({
    mount,
    page,
  }) => {
    const component = await mount(SettingsModalHarness, { props: { session: trackSession(), selfParticipantId: 'member-1' } });
    await component.getByRole('button', { name: 'Audio' }).click();

    const bassRow = component.locator('.track-row', { hasText: 'Bass' });
    const muteButton = bassRow.getByRole('button', { name: 'Mute Bass · Chris' });
    await expect(muteButton).toBeVisible();
    // Icon-only: no visible text, lucide volume-2 while audible.
    await expect(muteButton.locator('svg.lucide-volume-2')).toBeVisible();
    await expect(muteButton).toHaveText('');

    await muteButton.click();
    const unmuteButton = bassRow.getByRole('button', { name: 'Unmute Bass · Chris' });
    await expect(unmuteButton.locator('svg.lucide-volume-off')).toBeVisible();

    const stored = await page.evaluate(() => localStorage.getItem('sync-tab-scroll:mute:tiro:1'));
    expect(stored).toBe('on');
  });

  test('Solo stays a text button on the redesigned rows', async ({ mount, page }) => {
    const component = await mount(SettingsModalHarness, { props: { session: trackSession(), selfParticipantId: 'member-1' } });
    await component.getByRole('button', { name: 'Audio' }).click();

    const bassRow = component.locator('.track-row', { hasText: 'Bass' });
    const solo = bassRow.getByRole('button', { name: 'Solo' });
    await expect(solo).toHaveText('Solo');
    await solo.click();

    expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:mute:tiro:0'))).toBe('on');
    expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:mute:tiro:1'))).toBe('off');
    expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:mute:tiro:2'))).toBe('on');
  });

  test('a long label marquees (bounce animation) only when its content overflows the row; short labels do not animate', async ({
    mount,
    page,
  }) => {
    const session = baseSession({
      selectedSong: 'tiro',
      availableParts: [
        { trackIndex: 0, instrumentName: 'Bass' },
        {
          trackIndex: 1,
          instrumentName: 'An Extremely Long Performer Name That Cannot Possibly Fit (Vocals)',
        },
      ],
    });
    await page.setViewportSize({ width: 420, height: 800 });
    const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'member-1' } });
    await component.getByRole('button', { name: 'Audio' }).click();

    const shortMarquee = component.locator('.track-row').nth(0).getByTestId('track-marquee');
    const longMarquee = component.locator('.track-row').nth(1).getByTestId('track-marquee');

    // Overflow measured (content vs container, lyrics-ticker style) and
    // reflected as a data attribute driving the CSS animation.
    await expect(longMarquee).toHaveAttribute('data-overflowing', 'true');
    await expect(shortMarquee).toHaveAttribute('data-overflowing', 'false');

    const longAnim = await longMarquee.evaluate((el) => getComputedStyle(el).animationName);
    const shortAnim = await shortMarquee.evaluate((el) => getComputedStyle(el).animationName);
    expect(longAnim).not.toBe('none');
    expect(shortAnim).toBe('none');

    // Bounce style: scroll-out-pause-return, i.e. an alternating animation,
    // not an infinite one-direction loop.
    const direction = await longMarquee.evaluate((el) => getComputedStyle(el).animationDirection);
    expect(direction).toContain('alternate');
  });

  test('"Mute all" mutes every part in one action and persists per song+track; pressing again unmutes all (simple toggle)', async ({
    mount,
    page,
  }) => {
    const component = await mount(SettingsModalHarness, { props: { session: trackSession(), selfParticipantId: 'member-1' } });
    await component.getByRole('button', { name: 'Audio' }).click();

    const muteAll = component.getByRole('button', { name: 'Mute all' });
    await expect(muteAll).toBeVisible({ timeout: 3000 });
    await muteAll.click();
    for (const idx of [0, 1, 2]) {
      expect(await page.evaluate((i) => localStorage.getItem(`sync-tab-scroll:mute:tiro:${i}`), idx)).toBe('on');
    }
    for (const idx of [0, 1, 2]) {
      const muteButtons = component.locator('.track-row').nth(idx).locator('svg.lucide-volume-off');
      await expect(muteButtons).toHaveCount(1);
    }

    // Everything muted: the same control now unmutes all.
    await component.getByRole('button', { name: 'Unmute all' }).click();
    for (const idx of [0, 1, 2]) {
      expect(await page.evaluate((i) => localStorage.getItem(`sync-tab-scroll:mute:tiro:${i}`), idx)).toBe('off');
    }
  });

  test('"Mute all" never touches count-in/metronome (no WS sends, metronome preference untouched)', async ({ mount, page }) => {
    await page.evaluate(() => {
      localStorage.setItem('sync-tab-scroll:metronome-visual', 'on');
      localStorage.setItem('sync-tab-scroll:metronome-audible', 'on');
    });
    const component = await mount(SettingsModalHarness, { props: { session: trackSession(), selfParticipantId: 'member-1' } });
    await component.getByRole('button', { name: 'Audio' }).click();

    const muteAll = component.getByRole('button', { name: 'Mute all' });
    await expect(muteAll).toBeVisible({ timeout: 3000 });
    await muteAll.click();

    // Track mutes go through changeTrackMute (track channels) only: nothing
    // is broadcast, and the personal metronome preference — the client-side
    // seam feeding metronomeVolume — is untouched. countInEnabled is
    // session state; no count-in-set was sent either.
    const sent = await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages);
    expect(sent).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:metronome-visual'))).toBe('on');
    expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:metronome-audible'))).toBe('on');
  });
});

// --- Audio tab: T017 host-only "Audio source" control --------------------

import type { CatalogSong } from '@sync-tab-scroll/shared';

function recordingSong(): CatalogSong {
  return {
    id: 'creep', catalogueId: 'default', name: 'Creep', artist: 'Radiohead',
    gpFilePath: '/creep.gp', parts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
    lyricsLrc: null, lyricsTrackIndex: null, lyricsLineIndex: null, lyricLineBreaks: null,
    recordingPath: '/creep/recording.mp3', syncPoints: [],
  };
}

function synthOnlySong(): CatalogSong {
  return { ...recordingSong(), recordingPath: null, syncPoints: null };
}

test('Audio tab: host sees the Audio source control for a recording-capable song and switching sends playback-source-set', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, {
    props: { session: baseSession({ selectedSong: 'creep', playbackSource: 'synth' }), selfParticipantId: 'host-1', catalog: [recordingSong()] },
  });
  await component.getByRole('button', { name: 'Audio' }).click();

  await expect(component.getByText('Audio source')).toBeVisible();
  await component.getByRole('button', { name: 'Recording' }).click();

  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages);
  expect(sent).toContainEqual({ type: 'playback-source-set', source: 'recording' });
});

test('Audio tab: the Audio source control is absent for a non-recording song', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, {
    props: { session: baseSession({ selectedSong: 'creep' }), selfParticipantId: 'host-1', catalog: [synthOnlySong()] },
  });
  await component.getByRole('button', { name: 'Audio' }).click();

  await expect(component.getByText('Audio source')).toHaveCount(0);
});

test('Audio tab: a non-host sees the current audio source read-only (no switch buttons)', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, {
    props: { session: baseSession({ selectedSong: 'creep', playbackSource: 'recording' }), selfParticipantId: 'member-1', catalog: [recordingSong()] },
  });
  await component.getByRole('button', { name: 'Audio' }).click();

  await expect(component.getByText('Audio source: Recording (set by host).')).toBeVisible();
  await expect(component.getByRole('button', { name: 'Synth' })).toHaveCount(0);
  await expect(component.getByRole('button', { name: 'Recording' })).toHaveCount(0);
});

test('Audio tab: host Audio source buttons are disabled while playback is running', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, {
    props: {
      session: baseSession({ selectedSong: 'creep', playbackSource: 'synth', playbackState: { status: 'running', tickPosition: 0, bpm: 120, serverTimestamp: 0 } }),
      selfParticipantId: 'host-1', catalog: [recordingSong()],
    },
  });
  await component.getByRole('button', { name: 'Audio' }).click();

  await expect(component.getByRole('button', { name: 'Recording' })).toBeDisabled();
  await expect(component.getByText('Stop playback to change the audio source.')).toBeVisible();
});

// --- T018: recording mode disables per-part mute/solo + personal metronome --

const RECORDING_REASON = 'Unavailable while playing the real recording — it is a single mixed track.';

function withParts(overrides: Partial<Session> = {}): Session {
  return baseSession({
    availableParts: [
      { instrumentName: 'Guitar', trackIndex: 0 },
      { instrumentName: 'Bass', trackIndex: 1 },
    ],
    selectedSong: 'creep',
    ...overrides,
  });
}

// feedback-settings-playback-and-view-tabs-5d21 F006: in recording mode the
// parts list and Mute all are replaced by the reason, not shown disabled
// above it.
test('Audio tab: recording mode replaces the parts list and Mute all with an explanatory reason', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, {
    props: { session: withParts({ playbackSource: 'recording' }), selfParticipantId: 'member-1', catalog: [recordingSong()] },
  });
  await component.getByRole('button', { name: 'Audio' }).click();

  await expect(component.locator('.section-label', { hasText: 'Tracks' })).toBeVisible();
  await expect(component.getByText(RECORDING_REASON)).toBeVisible();
  await expect(component.getByRole('button', { name: /^(Mute|Unmute) all$/ })).toHaveCount(0);
  await expect(component.getByRole('button', { name: /^(Mute|Unmute) Guitar$/ })).toHaveCount(0);
  await expect(component.getByRole('button', { name: 'Solo' })).toHaveCount(0);
  await expect(component.getByText('Guitar')).toHaveCount(0);
  await expect(component.getByText("Only you don't hear muted parts — everyone else still does.")).toHaveCount(0);
});

test('Audio tab: synth mode leaves mute/solo enabled', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, {
    props: { session: withParts({ playbackSource: 'synth' }), selfParticipantId: 'member-1', catalog: [recordingSong()] },
  });
  await component.getByRole('button', { name: 'Audio' }).click();

  await expect(component.getByRole('button', { name: 'Mute all' })).toBeEnabled();
  await expect(component.getByRole('button', { name: 'Mute Guitar' })).toBeEnabled();
  await expect(component.getByText(RECORDING_REASON)).toHaveCount(0);
});

// The visual metronome stays available in recording mode
// (feedback-recording-mode-metronome-lock-reconsidered-c415 F001, see
// recording-metronome-unlock.ct.spec.ts); the audible one can't play over
// the recording, so its control is replaced by a short note (F007). The
// note doesn't name the library.
test('Audio tab: in recording mode the audible metronome is replaced by a note; the visual one stays', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, {
    props: { session: withParts({ playbackSource: 'recording' }), selfParticipantId: 'member-1', catalog: [recordingSong()] },
  });
  await component.getByRole('button', { name: 'Audio' }).click();

  await expect(component.getByRole('button', { name: /^Visual:/ })).toBeEnabled();
  await expect(component.getByRole('button', { name: /^Audible:/ })).toHaveCount(0);
  await expect(component.getByText("The audible metronome isn't available while playing the recording.")).toBeVisible();
  await expect(component.getByText(/alphaTab/)).toHaveCount(0);
});

test('an old "Metronome: On" shows as both visual and audible on', async ({ mount, page }) => {
  await page.evaluate(() => localStorage.setItem('sync-tab-scroll:metronome', 'on'));
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });
  await component.getByRole('button', { name: 'Audio' }).click();

  await expect(component.getByRole('button', { name: 'Visual: On' })).toBeVisible();
  await expect(component.getByRole('button', { name: 'Audible: On' })).toBeVisible();
});

// Each Playback bar input shows its session value, and goes back to 1 when
// that value is cleared (user, 2026-11-28: after clearing a start marker
// "the value in the box still shows the old value. it should reset it to 1").
for (const { name, set } of [
  { name: 'Start marker measure', set: { startMarkerBar: 5 } },
  { name: 'Lobby cursor measure', set: { lobbyCursorTick: 4 * BAR } },
  { name: 'Early stop measure', set: { earlyStopTick: 5 * BAR } },
] as const) {
  test(`the ${name} input follows the session value and resets to 1 when it's cleared`, async ({ mount, page }) => {
    const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1', barTicks: EIGHT_BARS } });
    await component.getByRole('button', { name: 'Playback' }).click();
    const input = component.getByRole('spinbutton', { name });
    await expect(input).toHaveValue('1');

    const push = (session: Session) =>
      page.evaluate((session) => {
        const store = (window as unknown as { __clientStore: { update: (fn: (s: object) => object) => void } }).__clientStore;
        store.update((s) => ({ ...s, session }));
      }, session);
    await push(baseSession(set));
    await expect(input).toHaveValue('5');

    await push(baseSession());
    await expect(input).toHaveValue('1');
  });
}

// Parts the band doesn't play (CatalogPart.unused) are listed last in
// Settings › Audio and start muted, until this device sets them.
test('Audio: unused parts are listed last and start muted; a choice of your own wins', async ({ mount, page }) => {
  await page.evaluate(() => localStorage.setItem('sync-tab-scroll:mute:low:2', 'off'));
  const session = baseSession({
    selectedSong: 'low',
    availableParts: [
      { trackIndex: 0, instrumentName: 'Original Lead', unused: true },
      { trackIndex: 1, instrumentName: 'Bass' },
      { trackIndex: 2, instrumentName: 'Original Solo', unused: true },
    ],
  });
  const component = await mount(SettingsModalHarness, { props: { session, selfParticipantId: 'member-1' } });
  await component.getByRole('button', { name: 'Audio' }).click();

  const rows = component.locator('.track-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Bass');
  await expect(component.getByText('Not played by the band (muted at first):')).toBeVisible();
  // Bass plays; Original Lead starts muted; Original Solo was unmuted on this device.
  await expect(rows.nth(0).locator('svg.lucide-volume-off')).toHaveCount(0);
  await expect(rows.nth(1)).toContainText('Lead');
  await expect(rows.nth(1).locator('svg.lucide-volume-off')).toHaveCount(1);
  await expect(rows.nth(2).locator('svg.lucide-volume-off')).toHaveCount(0);
});
