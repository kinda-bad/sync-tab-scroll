import { test, expect } from '@playwright/experimental-ct-svelte';
import ModalHarness from '../test-harness/ModalHarness.svelte';

// F005 (audit B5): the modal is a native <dialog>. Opening moves focus into
// it, Esc closes it from wherever focus is inside it, and closing hands
// focus back to whatever opened it. The page behind stays usable (ui.md:
// the Bar stays on top and usable while a modal is open).

test('opening moves focus into the dialog', async ({ mount, page }) => {
  const component = await mount(ModalHarness);
  await component.getByRole('button', { name: 'Open' }).click();
  const dialog = page.getByRole('dialog', { name: 'Test dialog' });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
});

test('Esc from inside the dialog closes it, and focus returns to the opener', async ({ mount, page }) => {
  const component = await mount(ModalHarness);
  const opener = component.getByRole('button', { name: 'Open' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Test dialog' });
  await dialog.getByRole('button', { name: 'Inside' }).focus();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(component.getByTestId('closes')).toHaveText('1');
  await expect(opener).toBeFocused();
});

test('the × button closes it and returns focus too', async ({ mount, page }) => {
  const component = await mount(ModalHarness);
  const opener = component.getByRole('button', { name: 'Open' });
  await opener.click();
  await page.getByRole('dialog', { name: 'Test dialog' }).getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('a click on the backdrop closes it; a click inside the panel does not', async ({ mount, page }) => {
  const component = await mount(ModalHarness);
  await component.getByRole('button', { name: 'Open' }).click();
  const dialog = page.getByRole('dialog', { name: 'Test dialog' });
  await dialog.getByText('Body').click();
  await expect(dialog).toBeVisible();
  await dialog.click({ position: { x: 5, y: 5 } });
  await expect(dialog).toHaveCount(0);
});

test('a non-dismissible dialog ignores Esc and the backdrop, and has no × button', async ({ mount, page }) => {
  await mount(ModalHarness, { props: { dismissible: false, initiallyOpen: true } });
  const dialog = page.getByRole('dialog', { name: 'Test dialog' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Close' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Inside' }).focus();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await dialog.click({ position: { x: 5, y: 5 } });
  await expect(dialog).toBeVisible();
});

test('the dialog is named by its visible title', async ({ mount, page }) => {
  const component = await mount(ModalHarness);
  await component.getByRole('button', { name: 'Open' }).click();
  const dialog = page.getByRole('dialog', { name: 'Test dialog' });
  await expect(dialog.getByRole('heading', { name: 'Test dialog' })).toBeVisible();
});

test('the page behind stays usable while it is open (not inert)', async ({ mount, page }) => {
  const component = await mount(ModalHarness);
  await component.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByRole('dialog', { name: 'Test dialog' })).toBeVisible();
  const outside = component.getByTestId('outside');
  expect(await outside.evaluate((el) => el.closest('[inert]') === null && !(el as HTMLElement).matches(':modal'))).toBe(true);
  await outside.focus();
  await expect(outside).toBeFocused();
});

test('it does not claim to be modal, since the page behind stays usable', async ({ mount, page }) => {
  // A non-modal dialog (`show()`) marked aria-modal="true" would tell
  // assistive tech to hide the Bar, which ui.md keeps usable while a modal
  // is open.
  const component = await mount(ModalHarness);
  await component.getByRole('button', { name: 'Open' }).click();
  await expect(page.locator('dialog.modal-backdrop')).not.toHaveAttribute('aria-modal', /.*/);
});
