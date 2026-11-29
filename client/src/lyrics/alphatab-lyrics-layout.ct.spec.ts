import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import TabRendererHarness from '../test-harness/TabRendererHarness.svelte';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// A syllable on every eighth note, plus a second lyric line from
// bar 3 (scripts/generate-dense-lyrics-fixture.mjs).
const GP_PATH = path.resolve(__dirname, '../../test-fixtures/dense-lyrics.gp');
const gpBuffer = fs.readFileSync(GP_PATH);

test.beforeEach(async ({ page }) => {
  await page.route('**/fixture.gp', (route) => route.fulfill({ body: gpBuffer, contentType: 'application/octet-stream' }));
});

type Box = { text: string; left: number; right: number; top: number; bottom: number };

/**
 * The screen boxes of alphaTab's own lyric text, found by the CSS font
 * string alphaTab writes on each lyric `<text>` (its EffectLyrics font at the
 * current scale).
 */
async function lyricBoxes(page: Page): Promise<{ font: string; boxes: Box[] }> {
  return page.evaluate(() => {
    const api = (window as unknown as {
      __api: { settings: { display: { scale: number; resources: { elementFonts: Map<number, { toCssString(scale: number): string }> } } } };
    }).__api;
    // 24 === NotationElement.EffectLyrics
    const font = api.settings.display.resources.elementFonts.get(24)!.toCssString(api.settings.display.scale);
    const boxes = [...document.querySelectorAll('svg text')]
      .filter((t) => (t.getAttribute('style') ?? '').includes(font))
      .map((t) => {
        const r = t.getBoundingClientRect();
        return { text: t.textContent ?? '', left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      });
    return { font, boxes };
  });
}

/** Pairs whose boxes overlap by more than 1 px both ways (glyphs that merely touch don't count). */
function overlappingPairs(boxes: Box[]): string[] {
  const hits: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (x > 1 && y > 1) hits.push(`"${a.text}" × "${b.text}" (${x.toFixed(1)}×${y.toFixed(1)} px)`);
    }
  }
  return hits;
}

/**
 * phone-playback-layout-fixes item 3: alphaTab's own lyrics row drew
 * neighboring syllables on top of each other. Every syllable (32 on line 1,
 * 16 on line 2) must render with no two lyric boxes intersecting, both in
 * one row and between the two stacked lines.
 */
for (const width of [390, 1280]) {
  test(`alphaTab's lyric syllables don't overlap at ${width} px`, async ({ mount, page }) => {
    await page.setViewportSize({ width, height: 844 });
    const component = await mount(TabRendererHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
    await expect(component.locator('svg').first()).toBeVisible({ timeout: 20_000 });

    await expect.poll(async () => (await lyricBoxes(page)).boxes.length, { timeout: 20_000 }).toBe(48);
    const { boxes } = await lyricBoxes(page);
    expect(overlappingPairs(boxes)).toEqual([]);
  });
}

test('at phone width the lyrics keep their unzoomed size while the tab is zoomed', async ({ mount, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const component = await mount(TabRendererHarness, { props: { gpFilePath: '/fixture.gp', trackIndex: 0 } });
  await expect(component.locator('svg').first()).toBeVisible({ timeout: 20_000 });

  const { font } = await lyricBoxes(page);
  const px = Number(/([\d.]+)px/.exec(font)![1]);
  // alphaTab's default lyric font is 12 px at scale 1; the phone zoom (1.3)
  // must not enlarge it.
  expect(px).toBeCloseTo(12, 1);
});
