import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import AppHarness from '../test-harness/AppHarness.svelte';
import { routeFixtures, session, setStore } from '../test-harness/app-fixtures';

/**
 * progress-strip-times-and-seek (brand.md Signature element): the top strip
 * is `--strip-height` tall, and everything that sits under it (the page's
 * content, the top lyrics ticker, the desktop Menu panel, the horizontal
 * view) starts at or below its bottom edge.
 */
test.beforeEach(async ({ page }) => {
  await routeFixtures(page);
  await page.setViewportSize({ width: 1280, height: 800 });
});

const stripBottom = (page: Page) => page.locator('.hazard-wrap').evaluate((el) => el.getBoundingClientRect().bottom);
const top = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => el.getBoundingClientRect().top);

async function loaded(page: Page) {
  await setStore(page, 'lobby', session('lobby'));
  await expect(page.getByRole('slider', { name: 'Song position' })).toBeVisible({ timeout: 20_000 });
}

test('the strip is --strip-height tall, and the content, the Menu panel and the top ticker sit under it', async ({ mount, page }) => {
  await page.evaluate(() => localStorage.setItem('sync-tab-scroll:lyrics-ticker-position', 'top'));
  await mount(AppHarness);
  await loaded(page);

  const { token, height } = await page.locator('.playback-strip').evaluate((el) => ({
    token: getComputedStyle(document.documentElement).getPropertyValue('--strip-height').trim(),
    height: el.getBoundingClientRect().height,
  }));
  expect(token).toBe('1.25rem');
  expect(height).toBe(20);

  const bottom = await stripBottom(page);
  const paddingTop = await page.locator('.app-content.with-bar').evaluate((el) => parseFloat(getComputedStyle(el).paddingTop));
  expect(paddingTop).toBeGreaterThanOrEqual(bottom);
  await page.waitForSelector('.lyrics-overlay.lyrics-overlay--top', { timeout: 20_000, state: 'attached' });
  expect(await top(page, '.lyrics-overlay.lyrics-overlay--top')).toBeGreaterThanOrEqual(bottom);

  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
  expect(await top(page, 'dialog.menu')).toBeGreaterThanOrEqual(bottom);
});

test('the horizontal view starts under the strip', async ({ mount, page }) => {
  await page.evaluate(() => localStorage.setItem('sync-tab-scroll:horizontal-view', 'on'));
  await mount(AppHarness);
  await loaded(page);
  await page.waitForSelector('.engine-containers.horizontal', { timeout: 20_000 });
  await page.locator('.engine-containers.horizontal').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(300);
  expect(await top(page, '.engine-containers.horizontal')).toBeGreaterThanOrEqual(await stripBottom(page));
});
