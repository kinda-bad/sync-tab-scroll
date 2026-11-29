import { test, expect } from '@playwright/experimental-ct-svelte';
import * as at from '@coderline/alphatab';
import PlaybackEngineHarness from '../test-harness/PlaybackEngineHarness.svelte';

/**
 * A row's section label stays on screen when the page scrolls to the row
 * (feedback-prod-walkthrough-2026-11-28-4c03 F002). alphaTab's own vertical
 * handler scrolled to the top of the row's bars, below the section label
 * and bar number drawn above them, so on load bar 1's "Intro" sat cut off
 * at the top of the page, and each row's label scrolled out of sight as
 * the row arrived during playback. vertical-scroll-handler.ts scrolls to
 * the row's own top instead.
 */
const BAR = 3840;

// 40 bars, a section label every 8 bars, so a later row starts with one.
const SECTIONS_GP = (() => {
  const settings = new at.Settings();
  const importer = new at.importer.AlphaTexImporter();
  const bars = Array.from({ length: 40 }, (_, i) => `${i % 8 === 0 ? `\\section "Part${i / 8 + 1}" ` : ''}0.4.4 0.4.4 0.4.4 0.4.4`).join(' | ');
  importer.initFromString(`\\tempo 60\n.\n\\track "Guitar"\n\\ts 4 4 ${bars}`, settings);
  return Buffer.from(new at.exporter.Gp7Exporter().export(importer.readScore(), settings));
})();

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/sections.gp', (route) => route.fulfill({ body: SECTIONS_GP, contentType: 'application/octet-stream' }));
});

test('scrolling to a row keeps its section label on screen', async ({ mount, page }) => {
  await mount(PlaybackEngineHarness, {
    props: {
      gpFilePath: '/sections.gp',
      trackIndex: 0,
      songOverrides: { lyricsTrackIndex: null, lyricsLineIndex: null, lyricLineBreaks: null },
    },
  });
  await page.waitForFunction(
    () => (window as unknown as { __getApi: () => { isReadyForPlayback: boolean } | undefined }).__getApi()?.isReadyForPlayback === true,
    undefined,
    { timeout: 20_000 },
  );
  await page.waitForSelector('.at-surface svg', { timeout: 20_000 });

  for (const [barIndex, label] of [[16, 'Part3'], [24, 'Part4']] as const) {
    const labelTop = await page.evaluate(
      async ({ tick, label }) => {
        const api = (window as unknown as { __getApi: () => at.AlphaTabApi }).__getApi();
        api.settings.player.nativeBrowserSmoothScroll = false;
        api.settings.player.scrollSpeed = 0;
        api.tickPosition = tick;
        await new Promise((r) => setTimeout(r, 300));
        api.scrollToCursor();
        await new Promise((r) => setTimeout(r, 200));
        const text = [...document.querySelectorAll('.at-surface svg text')].find((t) => t.textContent?.trim() === label);
        return text ? text.getBoundingClientRect().top : null;
      },
      { tick: barIndex * BAR, label },
    );
    expect(labelTop, `${label} is drawn`).not.toBeNull();
    // On screen, and near the top: the row was scrolled to, not left alone.
    expect(labelTop!).toBeGreaterThanOrEqual(0);
    expect(labelTop!).toBeLessThan(200);
  }
});
