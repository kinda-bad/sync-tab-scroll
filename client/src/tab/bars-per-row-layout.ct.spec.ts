import { test, expect } from '@playwright/experimental-ct-svelte';
import SettingsModalHarness from '../test-harness/SettingsModalHarness.svelte';
import type { Session } from '@sync-tab-scroll/shared';

// Bars per row (feedback-settings-playback-and-view-tabs-5d21 F004): one set
// of Bars per row buttons sets your own layout (persisted client-side, like
// the theme), plus, for the host only, an "Everyone follows me" toggle that
// makes everyone else's layout follow the host's own choice, live, while
// it's on (bars-per-row-set carries the host's value, Session.hostBarsPerRow).
// A participant following the host sees their buttons disabled showing the
// host's value; their own stored choice comes back when the toggle goes off.

function baseSession(overrides: Partial<Session> = {}): Session {
  return {
    code: 'ABCD',
    selectedSong: null,
    availableParts: [],
    participants: [
      { id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 0, userId: null },
      { id: 'member-1', displayName: 'Member', role: 'member', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 1, userId: null },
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

type Sent = { __sentMessages: unknown[] };
const sentMessages = (page: import('@playwright/test').Page) => page.evaluate(() => (window as unknown as Sent).__sentMessages);
const setSession = (page: import('@playwright/test').Page, session: Session) =>
  page.evaluate((s) => {
    const store = (window as unknown as { __clientStore: { update: (fn: (v: Record<string, unknown>) => Record<string, unknown>) => void } }).__clientStore;
    store.update((v) => ({ ...v, session: s }));
  }, session);

test('View tab: there is one Bars per row group; picking a value persists it and sends nothing', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'View' }).click();
  await expect(component.getByRole('group', { name: 'Bars per row' })).toHaveCount(1);
  await expect(component.getByRole('group', { name: "Everyone's bars per row" })).toHaveCount(0);
  await expect(component.getByRole('group', { name: 'Your bars per row' })).toHaveCount(0);

  await component.getByRole('group', { name: 'Bars per row' }).getByRole('button', { name: '4', exact: true }).click();

  expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:bars-per-row'))).toBe('4');
  expect(await sentMessages(page)).toEqual([]);
});

test('View tab: a non-host member has no "Everyone follows me" toggle', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1' } });

  await component.getByRole('button', { name: 'View' }).click();
  await expect(component.getByRole('button', { name: /Everyone follows me/ })).toHaveCount(0);
});

test("View tab: the host turning on \"Everyone follows me\" sends the host's own bars per row", async ({ mount, page }) => {
  await page.evaluate(() => localStorage.setItem('sync-tab-scroll:bars-per-row', '5'));
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1' } });

  await component.getByRole('button', { name: 'View' }).click();
  await expect(component.locator('.sub-label', { hasText: 'Everyone follows me' }).locator('.host-badge')).toHaveText('Host');
  await component.getByRole('button', { name: 'Everyone follows me: Off' }).click();

  expect(await sentMessages(page)).toEqual([{ type: 'bars-per-row-set', hostBarsPerRow: { barsPerRow: 5 } }]);
});

test("View tab: the host's Auto is shared as Auto", async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1' } });

  await component.getByRole('button', { name: 'View' }).click();
  await component.getByRole('button', { name: 'Everyone follows me: Off' }).click();

  expect(await sentMessages(page)).toEqual([{ type: 'bars-per-row-set', hostBarsPerRow: { barsPerRow: null } }]);
});

test('View tab: while everyone follows the host, each change the host makes is sent live, and turning it off sends null', async ({ mount, page }) => {
  await page.evaluate(() => localStorage.setItem('sync-tab-scroll:bars-per-row', '5'));
  const component = await mount(SettingsModalHarness, {
    props: { session: baseSession({ hostBarsPerRow: { barsPerRow: 5 } }), selfParticipantId: 'host-1' },
  });

  await component.getByRole('button', { name: 'View' }).click();
  await component.getByRole('group', { name: 'Bars per row' }).getByRole('button', { name: '3', exact: true }).click();
  expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:bars-per-row'))).toBe('3');
  await component.getByRole('button', { name: 'Everyone follows me: On' }).click();

  expect(await sentMessages(page)).toEqual([
    { type: 'bars-per-row-set', hostBarsPerRow: { barsPerRow: 3 } },
    { type: 'bars-per-row-set', hostBarsPerRow: null },
  ]);
});

test("View tab: a member following the host sees the host's value, can't change it, and gets their own back when it's turned off", async ({
  mount,
  page,
}) => {
  await page.evaluate(() => localStorage.setItem('sync-tab-scroll:bars-per-row', '6'));
  const component = await mount(SettingsModalHarness, {
    props: { session: baseSession({ hostBarsPerRow: { barsPerRow: 4 } }), selfParticipantId: 'member-1' },
  });

  await component.getByRole('button', { name: 'View' }).click();
  const group = component.getByRole('group', { name: 'Bars per row' });
  await expect(group.getByRole('button', { name: '4', exact: true })).toHaveClass(/btn-riot/);
  await expect(group.getByRole('button', { name: '6', exact: true })).not.toHaveClass(/btn-riot/);
  for (const name of ['Auto', '3', '4', '5', '6']) await expect(group.getByRole('button', { name, exact: true })).toBeDisabled();
  await expect(component.getByText("You're following the host's layout: 4 bars per row. Your own choice comes back when the host turns this off.")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:bars-per-row'))).toBe('6');

  await setSession(page, baseSession({ hostBarsPerRow: null }));
  await expect(group.getByRole('button', { name: '6', exact: true })).toHaveClass(/btn-riot/);
  await expect(group.getByRole('button', { name: '6', exact: true })).toBeEnabled();
  await expect(component.getByText('Only your tab layout changes.')).toBeVisible();
});

test("View tab: a member following the host's Auto is told so", async ({ mount }) => {
  const component = await mount(SettingsModalHarness, {
    props: { session: baseSession({ hostBarsPerRow: { barsPerRow: null } }), selfParticipantId: 'member-1' },
  });

  await component.getByRole('button', { name: 'View' }).click();
  await expect(component.getByRole('group', { name: 'Bars per row' }).getByRole('button', { name: 'Auto', exact: true })).toHaveClass(/btn-riot/);
  await expect(component.getByText("You're following the host's layout: Auto. Your own choice comes back when the host turns this off.")).toBeVisible();
});
