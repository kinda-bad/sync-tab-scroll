import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import AppHarness from './test-harness/AppHarness.svelte';
import { routeFixtures, session, setStore } from './test-harness/app-fixtures';

// UX items from a walk-through of the deployed app
// (feedback-prod-walkthrough-2026-11-28-4c03 F005, F007, F008).

const DESKTOP = { width: 1280, height: 720 };

test.beforeEach(async ({ page }) => {
  await routeFixtures(page);
});

async function openLobby(page: Page, mount: (c: typeof AppHarness) => Promise<unknown>) {
  await page.setViewportSize(DESKTOP);
  await mount(AppHarness);
  await setStore(page, 'lobby', session('lobby'));
}

test('the Bar puts a space between "Join code:" and the code (F008)', async ({ mount, page }) => {
  await openLobby(page, mount);
  await expect(page.locator('.bar-code')).toHaveText(/^Join code: ABCD/);
});

test('Remove asks for confirmation, and Cancel backs out (F005)', async ({ mount, page }) => {
  await openLobby(page, mount);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const menu = page.getByRole('dialog', { name: 'Menu' });

  await menu.getByRole('button', { name: 'Remove' }).click();
  await expect(menu.getByRole('button', { name: 'Confirm remove' })).toBeVisible();
  // Make host is out of reach of a mis-tap while the question is up.
  await expect(menu.getByRole('button', { name: 'Make host' })).toHaveCount(0);
  await expect(menu.getByText('Bob', { exact: true })).toBeVisible();

  await menu.getByRole('button', { name: 'Cancel' }).click();
  await expect(menu.getByRole('button', { name: 'Confirm remove' })).toHaveCount(0);
  await expect(menu.getByRole('button', { name: 'Remove' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Make host' })).toBeVisible();
});

test('the song search is focused and the dialog stays put while typing (F007)', async ({ mount, page }) => {
  await openLobby(page, mount);
  await page.getByRole('button', { name: 'Song & part' }).click();
  const dialog = page.getByRole('dialog', { name: 'Song & part' });
  await dialog.getByRole('button', { name: 'Change song' }).click();

  const search = dialog.getByLabel('Search songs');
  await expect(search).toBeFocused();

  // The <dialog> is the full-screen backdrop (Modal.svelte); the panel is what moves.
  const panel = dialog.locator('.modal-panel');
  const before = (await panel.boundingBox())!;
  await page.keyboard.type('zzqx');
  await expect(dialog.getByText('No songs match')).toBeVisible();
  const after = (await panel.boundingBox())!;
  // The list shrank, but the panel's top edge didn't move.
  expect(after.height).toBeLessThan(before.height);
  expect(after.y).toBeCloseTo(before.y, 0);
});
