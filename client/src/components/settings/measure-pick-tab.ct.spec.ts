import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import SettingsModalHarness from '../../test-harness/SettingsModalHarness.svelte';
import type { Participant, Session } from '@sync-tab-scroll/shared';

/**
 * Settings › Playback's "pick from the tab" buttons (pick-measure-from-tab,
 * ui.md "Pick from the tab"). The click on the tab itself is the engine
 * binding's (measure-pick.ct.spec.ts); here a pick is ended through the
 * real controller, as the binding would.
 */
function participant(id: string, role: 'host' | 'member', selectedPart: Participant['selectedPart'] = 0): Participant {
  return { id, displayName: id, role, connectionStatus: 'connected', selectedPart, readiness: 'loaded', joinedAt: 0, userId: null };
}

function baseSession(overrides: Partial<Session> = {}, hostPart: Participant['selectedPart'] = 0): Session {
  return {
    code: 'ABCD',
    selectedSong: 'creep',
    availableParts: [],
    participants: [participant('host-1', 'host', hostPart), participant('member-1', 'member')],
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

const BAR = 3840;
const EIGHT_BARS = { plays: Array.from({ length: 8 }, (_, i) => ({ bar: i + 1, start: i * BAR, end: (i + 1) * BAR })) };

const PICKS = [
  { name: 'Pick start marker measure from the tab', input: 'Start marker measure', target: 'start-marker' },
  { name: 'Pick early stop measure from the tab', input: 'Early stop measure', target: 'early-stop' },
  { name: 'Pick lobby cursor measure from the tab', input: 'Lobby cursor measure', target: 'lobby-cursor' },
] as const;

type PickWin = { __measurePick: () => { target: string } | null; __resolveMeasurePick: (bar: number) => void; __cancelMeasurePick: () => void; __sentMessages: { type: string }[] };
const activePick = (page: Page) => page.evaluate(() => (window as unknown as PickWin).__measurePick());
const sent = (page: Page) => page.evaluate(() => (window as unknown as PickWin).__sentMessages);

test.afterEach(async ({ page }) => {
  await page.evaluate(() => (window as unknown as PickWin).__cancelMeasurePick?.());
});

test('each Measure input has a pick button that starts a pick for that field', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1', barTicks: EIGHT_BARS } });
  await component.getByRole('button', { name: 'Playback' }).click();
  for (const pick of PICKS) {
    const button = component.getByRole('button', { name: pick.name });
    await expect(button).toBeEnabled();
    // The hover text says what to do; the accessible name stays specific.
    await expect(button).toHaveAttribute('title', 'Click a bar in the tab');
    await button.click();
    expect(await activePick(page)).toEqual({ target: pick.target });
    await page.evaluate(() => (window as unknown as PickWin).__cancelMeasurePick());
  }
});

test('with no song loaded on this device, the pick buttons are disabled', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1' } });
  await component.getByRole('button', { name: 'Playback' }).click();
  for (const pick of PICKS) await expect(component.getByRole('button', { name: pick.name })).toBeDisabled();
});

test('a host on the Lyrics part has no tab to click: the pick buttons are disabled and say why', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession({}, 'lyrics'), selfParticipantId: 'host-1', barTicks: EIGHT_BARS } });
  await component.getByRole('button', { name: 'Playback' }).click();
  for (const pick of PICKS) await expect(component.getByRole('button', { name: pick.name })).toBeDisabled();
  await expect(component.getByText('Pick an instrument part to pick from the tab.').first()).toBeVisible();
});

test('a non-host sees no pick buttons', async ({ mount }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'member-1', barTicks: EIGHT_BARS } });
  await component.getByRole('button', { name: 'Playback' }).click();
  await expect(component.getByRole('button', { name: /from the tab/ })).toHaveCount(0);
});

test('a picked bar fills its input and focuses it, and nothing is sent until Set', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1', barTicks: EIGHT_BARS } });
  await component.getByRole('button', { name: 'Playback' }).click();
  await component.getByRole('button', { name: 'Pick early stop measure from the tab' }).click();
  await page.evaluate(() => (window as unknown as PickWin).__resolveMeasurePick(5));

  const input = component.getByRole('spinbutton', { name: 'Early stop measure' });
  await expect(input).toHaveValue('5');
  await expect(input).toBeFocused();
  // The other inputs keep their values.
  await expect(component.getByRole('spinbutton', { name: 'Lobby cursor measure' })).toHaveValue('1');
  expect(await sent(page)).toEqual([]);

  await component.getByRole('button', { name: 'Set early-stop point' }).click();
  expect((await sent(page)).filter((m) => m.type === 'early-stop-set')).toEqual([{ type: 'early-stop-set', tickPosition: 5 * BAR }]);
});

test('a cancelled pick leaves the input as it was, typing included', async ({ mount, page }) => {
  const component = await mount(SettingsModalHarness, { props: { session: baseSession(), selfParticipantId: 'host-1', barTicks: EIGHT_BARS } });
  await component.getByRole('button', { name: 'Playback' }).click();
  const input = component.getByRole('spinbutton', { name: 'Lobby cursor measure' });
  await input.fill('4');
  await component.getByRole('button', { name: 'Pick lobby cursor measure from the tab' }).click();
  await page.evaluate(() => (window as unknown as PickWin).__cancelMeasurePick());
  await expect(input).toHaveValue('4');
  expect(await sent(page)).toEqual([]);
});
