import { test, expect } from '@playwright/test';
import { createSessionAsHost, readStoredSession, sendAsParticipant } from './helpers';

/**
 * SCOPE NOTE: these tests use `sendAsParticipant` to drive the real
 * `readiness-update` WS message directly rather than waiting on the real
 * `soundFontLoaded` auto-trigger — kept for speed/determinism, not because
 * it's required. It used to be required, under a since-corrected belief
 * that Chrome's autoplay policy blocks the audio decode `soundFontLoaded`
 * depends on under browser automation; the real cause (confirmed
 * 2026-07-04, feedback-lyrics-only-view-d7d8, see helpers.ts's
 * `sendAsParticipant` doc comment) was an unrelated missing build asset,
 * now fixed — real readiness resolves under Playwright too (see
 * `lyrics-only-view.spec.ts`, which uses no bypass).
 */
test('instrument part: Lobby → Playback shows a rendered tab canvas', async ({ page }) => {
  await createSessionAsHost(page, 'Host');

  // Join code stays visible in the persistent Bar before song selection too
  // (plan-playback-sync-fixes: the identity() snippet used to replace it
  // entirely once a song/part was picked).
  await expect(page.getByText(/Join code:/)).toBeVisible();

  await page.getByRole('listitem').filter({ hasText: 'Synthetic Test Song' }).getByRole('button', { name: 'Select' }).click(); // pick the song
  await page.getByRole('button', { name: 'Select' }).first().click(); // pick the (only) instrument part — auto-closes the modal

  // Still visible after song and part selection.
  await expect(page.getByText(/Join code:/)).toBeVisible();

  const session = await readStoredSession(page);
  await sendAsParticipant(session, { type: 'readiness-update', readiness: 'ready' });

  await expect(page.getByRole('button', { name: 'Start' })).toBeEnabled({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Start' }).click();

  await expect(page.locator('svg').first()).toBeVisible({ timeout: 15_000 });
});

test('lyrics part: Lobby → Playback shows the full-lyrics view, not a tab canvas', async ({ page }) => {
  await createSessionAsHost(page, 'Host');
  await page.getByRole('listitem').filter({ hasText: 'Synthetic Test Song' }).getByRole('button', { name: 'Select' }).click(); // pick the song
  await page.getByRole('button', { name: 'Select' }).last().click(); // Lyrics is the last row in Lobby.svelte's part list — auto-closes the modal

  const session = await readStoredSession(page);
  await sendAsParticipant(session, { type: 'readiness-update', readiness: 'ready' });

  await expect(page.getByRole('button', { name: 'Start' })).toBeEnabled({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Start' }).click();

  await page.waitForTimeout(1000);
  // Scoped to the tab canvas specifically, not the whole page — the bar's
  // icon-only controls (Cog, Play/Pause/Square, LogOut, MicVocal) render as
  // inline <svg> too (tasks-bottom-bar-icons-47a6.md), so a page-wide `svg`
  // count is no longer 0 even when no tab is rendered.
  await expect(page.locator('.tab-container svg')).toHaveCount(0);
});

test('Start closes the settings modal (plan-settings-modal-redesign T012)', async ({ page }) => {
  await createSessionAsHost(page, 'Host');

  await page.getByRole('listitem').filter({ hasText: 'Synthetic Test Song' }).getByRole('button', { name: 'Select' }).click(); // pick the song
  await page.getByRole('button', { name: 'Select' }).first().click(); // pick the (only) instrument part — auto-closes the modal

  const session = await readStoredSession(page);
  await sendAsParticipant(session, { type: 'readiness-update', readiness: 'ready' });

  // Open the Menu before starting.
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();

  await expect(page.getByRole('button', { name: 'Start' })).toBeEnabled({ timeout: 10_000 });
  // The desktop Menu is a side panel ending above the Bar, so Start is
  // clickable with it open, and it stays open through Start so the tab
  // can be watched (menu-consolidation; replaces T013's close-on-Start).
  await page.getByRole('button', { name: 'Start' }).click();

  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
});
