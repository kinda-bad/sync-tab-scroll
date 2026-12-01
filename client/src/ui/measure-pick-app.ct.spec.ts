import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import AppHarness from '../test-harness/AppHarness.svelte';
import { routeFixtures, session, setStore } from '../test-harness/app-fixtures';

/**
 * Picking a measure from the tab, end to end in the real App
 * (pick-measure-from-tab, ui.md "Pick from the tab"): the Menu hides, a
 * banner names the field and offers Cancel, a click on a bar fills the
 * input and brings the Menu back on the same section.
 */
const DESKTOP = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };

test.beforeEach(async ({ page }) => {
  await routeFixtures(page);
});

const menuButton = (page: Page) => page.getByRole('button', { name: 'Menu', exact: true });
const menu = (page: Page) => page.getByRole('dialog', { name: 'Menu' });
const sections = (page: Page) => menu(page).getByRole('navigation', { name: 'Menu sections' });
const banner = (page: Page) => page.getByRole('status').filter({ hasText: 'Click a bar in the tab' });
const pickEarlyStop = (page: Page) => menu(page).getByRole('button', { name: 'Pick early stop measure from the tab' });

type ApiWin = {
  __getApi: () => {
    isReadyForPlayback: boolean;
    score: { tracks: { staves: { bars: { voices: { beats: unknown[] }[] }[] }[] }[] };
    boundsLookup: { findBeat: (beat: unknown) => { visualBounds: { x: number; y: number; w: number; h: number } } | null } | null;
  } | undefined;
  __sentMessages: { type: string; action?: string }[];
};

async function openPlayback(page: Page, mount: (c: typeof AppHarness) => Promise<unknown>, size = DESKTOP, view: 'lobby' | 'playback' = 'lobby') {
  await page.setViewportSize(size);
  await mount(AppHarness);
  await setStore(page, view, session(view));
  await expect.poll(() => page.evaluate(() => (window as unknown as ApiWin).__getApi()?.isReadyForPlayback ?? false), { timeout: 20_000 }).toBe(true);
  await menuButton(page).click();
  await sections(page).getByRole('button', { name: 'Playback' }).click();
  await expect(pickEarlyStop(page)).toBeEnabled();
}

/** Page coordinates of the middle of a bar's first beat (1-based bar). */
function beatPoint(page: Page, bar: number) {
  return page.evaluate((index) => {
    const api = (window as unknown as ApiWin).__getApi()!;
    const beat = api.score.tracks[0].staves[0].bars[index].voices[0].beats[0];
    const b = api.boundsLookup!.findBeat(beat)!.visualBounds;
    const r = document.querySelector('.at-surface')!.getBoundingClientRect();
    return { x: r.left + b.x + b.w / 2, y: r.top + b.y + b.h / 2 };
  }, bar - 1);
}

test.describe('desktop', () => {
  test('starting a pick hides the Menu and shows the banner; a click on a bar fills the input and brings the Menu back', async ({ mount, page }) => {
    await openPlayback(page, mount);
    await pickEarlyStop(page).click();

    await expect(menu(page)).toBeHidden();
    await expect(banner(page)).toHaveText(/Click a bar in the tab for the Early stop point\./);
    await expect(banner(page).getByRole('button', { name: 'Cancel' })).toBeVisible();

    const p = await beatPoint(page, 2);
    await page.mouse.click(p.x, p.y);

    await expect(banner(page)).toHaveCount(0);
    await expect(menu(page)).toBeVisible();
    await expect(menu(page).getByRole('heading', { name: 'Playback' })).toBeVisible();
    const input = menu(page).getByRole('spinbutton', { name: 'Early stop measure' });
    await expect(input).toHaveValue('2');
    await expect(input).toBeFocused();
    expect((await page.evaluate(() => (window as unknown as ApiWin).__sentMessages)).filter((m) => m.type === 'early-stop-set')).toEqual([]);
  });

  test('Escape cancels the pick and does not also close the Menu', async ({ mount, page }) => {
    await openPlayback(page, mount);
    await pickEarlyStop(page).click();
    await expect(banner(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(banner(page)).toHaveCount(0);
    await expect(menu(page)).toBeVisible();
    await expect(menu(page).getByRole('spinbutton', { name: 'Early stop measure' })).toHaveValue('1');
    // The pick button gets focus back.
    await expect(pickEarlyStop(page)).toBeFocused();

    // Once the pick is over, Escape closes the Menu as before: the
    // banner's key listener is gone.
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
  });

  test('the banner’s Cancel cancels the pick', async ({ mount, page }) => {
    await openPlayback(page, mount);
    await pickEarlyStop(page).click();
    await banner(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(banner(page)).toHaveCount(0);
    await expect(menu(page)).toBeVisible();
  });

  test('a press outside the tab (on the Bar) cancels the pick; once over, a press there does nothing more', async ({ mount, page }) => {
    await openPlayback(page, mount);
    await pickEarlyStop(page).click();
    await expect(banner(page)).toBeVisible();
    const status = page.locator('.bar-status-line');
    await status.click();
    await expect(banner(page)).toHaveCount(0);
    await expect(menu(page)).toBeVisible();
    await status.click();
    await expect(menu(page)).toBeVisible();
  });

  test('closing the Menu cancels a pick', async ({ mount, page }) => {
    await openPlayback(page, mount);
    await pickEarlyStop(page).click();
    await expect(banner(page)).toBeVisible();
    // A start-negotiation modal closes the Menu (overlay-rules.ts
    // `menuMustClose`). Opened through the store, so no pointer press or
    // key is involved: only the Menu's own close can end the pick here.
    await page.evaluate(() => {
      (window as unknown as { __clientStore: { update: (fn: (st: unknown) => unknown) => void } }).__clientStore.update((st) => ({ ...(st as object), hostStartPendingOpen: true }));
    });
    await expect(banner(page)).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __measurePick: () => unknown }).__measurePick())).toBeNull();
    await expect(menu(page)).toHaveCount(0);
  });

  test('Space during a pick neither starts nor pauses playback', async ({ mount, page }) => {
    await openPlayback(page, mount);
    await pickEarlyStop(page).click();
    await expect(banner(page)).toBeVisible();
    await page.keyboard.press('Space');
    await page.waitForTimeout(200);
    const controls = (await page.evaluate(() => (window as unknown as ApiWin).__sentMessages)).filter((m) => m.type === 'playback-control' || m.type === 'start-request');
    expect(controls).toEqual([]);
    await expect(banner(page)).toBeVisible();
  });

  test('a pick works during playback', async ({ mount, page }) => {
    await openPlayback(page, mount, DESKTOP, 'playback');
    await pickEarlyStop(page).click();
    const p = await beatPoint(page, 2);
    await page.mouse.click(p.x, p.y);
    await expect(menu(page).getByRole('spinbutton', { name: 'Early stop measure' })).toHaveValue('2');
  });
});

test.describe('phone', () => {
  test('the Menu comes back on the Playback page with the value filled, and back still walks back as before', async ({ mount, page }) => {
    await openPlayback(page, mount, PHONE);
    await pickEarlyStop(page).click();
    await expect(menu(page)).toBeHidden();
    await expect(banner(page)).toBeVisible();

    const p = await beatPoint(page, 2);
    await page.mouse.click(p.x, p.y);

    await expect(menu(page).getByRole('heading', { name: 'Playback' })).toBeVisible();
    await expect(menu(page).getByRole('spinbutton', { name: 'Early stop measure' })).toHaveValue('2');

    await page.goBack();
    await expect(sections(page)).toBeVisible();
    await page.goBack();
    await expect(menu(page)).toHaveCount(0);
  });

  test('the back gesture during a pick cancels it and returns to the Menu’s section list', async ({ mount, page }) => {
    await openPlayback(page, mount, PHONE);
    await pickEarlyStop(page).click();
    await expect(menu(page)).toBeHidden();
    await expect(banner(page)).toBeVisible();

    await page.goBack();

    await expect(banner(page)).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __measurePick: () => unknown }).__measurePick())).toBeNull();
    // Still open, one step back: the list, not the Playback page.
    await expect(menu(page)).toBeVisible();
    await expect(sections(page)).toBeVisible();
    await expect(menu(page).getByRole('heading', { name: 'Playback' })).toHaveCount(0);
    // Focus lands on the section's button in the list (the pick button is gone with its page).
    await expect(menu(page).getByRole('button', { name: 'Playback' })).toBeFocused();
  });
});

test('horizontal view, phone portrait: the banner’s Cancel sits above the "Turn your phone sideways" prompt', async ({ mount, page }) => {
  await page.setViewportSize(PHONE);
  await mount(AppHarness);
  await setStore(page, 'playback', session('playback'));
  await expect.poll(() => page.evaluate(() => (window as unknown as ApiWin).__getApi()?.isReadyForPlayback ?? false), { timeout: 20_000 }).toBe(true);
  await menuButton(page).click();
  await sections(page).getByRole('button', { name: 'View' }).click();
  await menu(page).getByRole('button', { name: 'Horizontal view: Off' }).click();
  await menu(page).getByRole('button', { name: 'Back to menu' }).click();
  await sections(page).getByRole('button', { name: 'Playback' }).click();
  await expect(pickEarlyStop(page)).toBeEnabled({ timeout: 20_000 });
  await pickEarlyStop(page).click();
  await expect(page.locator('.hview-rotate-prompt')).toBeVisible();

  const cancel = banner(page).getByRole('button', { name: 'Cancel' });
  const box = (await cancel.boundingBox())!;
  const topmost = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.textContent?.trim(), {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
  });
  expect(topmost).toBe('Cancel');
  await cancel.click();
  await expect(banner(page)).toHaveCount(0);
  await expect(menu(page)).toBeVisible();
});
