import { test, expect } from '@playwright/experimental-ct-svelte';
import ThemeHarness from '../test-harness/ThemeHarness.svelte';

type ThemeApi = {
  applyTheme: (t: string) => void;
  startDocumentTheme: () => () => void;
  themePreference: { set: (t: string) => void };
};

test('applyTheme sets document.documentElement.dataset.theme', async ({ mount, page }) => {
  await mount(ThemeHarness);

  await page.evaluate(() => {
    (window as unknown as { __theme: ThemeApi }).__theme.applyTheme('light');
  });

  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  expect(theme).toBe('light');
});

test('the document follows the stored theme, then every change to it', async ({ mount, page }) => {
  await page.evaluate(() => localStorage.setItem('sync-tab-scroll:theme', 'cyberpunk-dark'));
  await mount(ThemeHarness);

  const seen = await page.evaluate(() => {
    const { startDocumentTheme, themePreference } = (window as unknown as { __theme: ThemeApi }).__theme;
    const stop = startDocumentTheme();
    const first = document.documentElement.dataset.theme;
    themePreference.set('mono-light');
    const second = document.documentElement.dataset.theme;
    stop();
    return { first, second, stored: localStorage.getItem('sync-tab-scroll:theme') };
  });

  expect(seen).toEqual({ first: 'cyberpunk-dark', second: 'mono-light', stored: 'mono-light' });
});
