import { test, expect } from '@playwright/experimental-ct-svelte';
import AppHarness from '../test-harness/AppHarness.svelte';
import { participant, routeFixtures, session, setStore } from '../test-harness/app-fixtures';

/**
 * progress-strip-times-and-seek (ui.md Position strip): in the Lobby the top
 * strip shows readiness until this device has loaded a song, then the
 * position strip, for the host a slider.
 */
test.beforeEach(async ({ page }) => {
  await routeFixtures(page);
});

const host = (selectedPart: number | null) =>
  session('lobby', { participants: [participant('p1', { displayName: 'Alice', role: 'host', readiness: 'ready', selectedPart }), participant('bob')] });

test('the Lobby shows readiness before a song loads, and the position strip once one has', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, 'lobby', host(null));
  // Alice is ready, Bob isn't: half filled.
  const readiness = page.locator('.hazard-wrap [role="progressbar"]');
  await expect(readiness).toHaveAttribute('aria-valuenow', '50');
  await expect(page.getByRole('slider', { name: 'Song position' })).toHaveCount(0);

  await setStore(page, 'lobby', host(0));
  const strip = page.getByRole('slider', { name: 'Song position' });
  await expect(strip).toBeVisible({ timeout: 20_000 });
  await expect(strip).toHaveAttribute('aria-valuetext', /^0:00 of \d+:\d\d, bar 1 beat 1$/);
  await expect(page.locator('.hazard-wrap .hazard-bar')).toHaveCount(0);
});

test('a member sees the position strip as a progressbar', async ({ mount, page }) => {
  await mount(AppHarness);
  await setStore(page, 'lobby', host(0), 'bob');
  await expect(page.getByRole('progressbar', { name: 'Song position' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('slider', { name: 'Song position' })).toHaveCount(0);
});
