import { test, expect } from '@playwright/experimental-ct-svelte';
import * as at from '@coderline/alphatab';
import PlaybackEngineHarness from '../test-harness/PlaybackEngineHarness.svelte';

/**
 * Bars per row applies live (feedback-settings-playback-and-view-tabs-5d21
 * F004: "everyone's view follows the host's own Bars per row value (live,
 * while it's on)"): a change re-lays-out the already-loaded tab through
 * alphaTab's own settings + render (Principle V), no engine rebuild.
 */
const TWELVE_BAR_GP = (() => {
  const settings = new at.Settings();
  const importer = new at.importer.AlphaTexImporter();
  const bars = Array.from({ length: 12 }, () => '0.4.4 2.4.4 3.4.4 5.4.4').join(' | ');
  importer.initFromString(`\\tempo 120\n.\n\\track "Guitar"\n\\ts 4 4 ${bars}`, settings);
  return Buffer.from(new at.exporter.Gp7Exporter().export(importer.readScore(), settings));
})();

type Win = { __getApi: () => at.AlphaTabApi; __setBarsPerRow: (n: number | null) => void; __getEngineState: () => unknown };

test('changing bars per row re-lays-out the loaded tab without rebuilding the engine', async ({ mount, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route('**/twelve.gp', (route) => route.fulfill({ body: TWELVE_BAR_GP, contentType: 'application/octet-stream' }));
  await mount(PlaybackEngineHarness, { props: { gpFilePath: '/twelve.gp', trackIndex: 0, barsPerRow: 2 } });
  await page.waitForFunction(() => (window as unknown as Win).__getApi()?.isReadyForPlayback === true, undefined, { timeout: 20_000 });
  await page.waitForSelector('.at-surface svg', { timeout: 20_000 });

  const systems = () => page.evaluate(() => (window as unknown as Win).__getApi().boundsLookup?.staffSystems.length ?? 0);
  await expect.poll(systems).toBe(6);
  const engineBefore = await page.evaluate(() => {
    const w = window as unknown as Win & { __engineBefore?: unknown };
    w.__engineBefore = w.__getEngineState();
    return true;
  });
  expect(engineBefore).toBe(true);

  await page.evaluate(() => (window as unknown as Win).__setBarsPerRow(4));
  await expect.poll(systems).toBe(3);
  expect(await page.evaluate(() => (window as unknown as Win).__getApi().settings.display.barsPerRow)).toBe(4);

  // Auto is alphaTab's -1.
  await page.evaluate(() => (window as unknown as Win).__setBarsPerRow(null));
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__getApi().settings.display.barsPerRow)).toBe(-1);

  // Same engine throughout.
  expect(await page.evaluate(() => {
    const w = window as unknown as Win & { __engineBefore?: unknown };
    return w.__engineBefore === w.__getEngineState();
  })).toBe(true);
});
