import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import LyricsOverlayHarness from '../test-harness/LyricsOverlayHarness.svelte';

/**
 * Lyrics ticker scroll modes (ui.md Settings › Lyrics, feature
 * lyrics-ticker-scroll-modes): an anchor (center, the default, or left) and
 * a scroll style (constant, the default; edge, which pages only near an
 * edge; or line, one lyric line at a time). The transform transition is
 * switched off so geometry can be read the moment a tick is driven.
 */

function drive(page: Page, tick: number) {
  return page.evaluate((t) => (window as unknown as { __drive: (tick: number) => void }).__drive(t), tick);
}

async function noTransitions(page: Page) {
  await page.addStyleTag({ content: '.lyrics-track { transition: none !important; }' });
}

/** Horizontal offset of an element's left edge or center from a fraction of the strip's width. */
function offsetFrom(page: Page, selector: string, edge: 'left' | 'center', fraction: number) {
  return page.evaluate(
    ({ selector, edge, fraction }) => {
      const el = document.querySelector(selector)!.getBoundingClientRect();
      const overlay = document.querySelector('.lyrics-overlay')!.getBoundingClientRect();
      const x = edge === 'left' ? el.left : el.left + el.width / 2;
      return x - (overlay.left + overlay.width * fraction);
    },
    { selector, edge, fraction },
  );
}

function trackShift(page: Page) {
  return page.locator('.lyrics-track').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
}

/** The displayed syllables matching `selector`, as text. */
function visibleWords(page: Page, selector = '.lyric-syllable:not(.lyrics-placeholder)') {
  return page
    .locator(selector)
    .evaluateAll((els) => els.filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.textContent!.trim()));
}

/** How many rows the displayed syllables take up (their distinct tops). */
function visibleRows(page: Page) {
  return page
    .locator('.lyric-syllable:not(.lyrics-placeholder)')
    .evaluateAll((els) => new Set(els.filter((e) => getComputedStyle(e).display !== 'none').map((e) => Math.round(e.getBoundingClientRect().top))).size);
}

function setScroll(page: Page, scroll: string) {
  return page.evaluate((value) => (window as unknown as { __setScroll: (s: string) => void }).__setScroll(value), scroll);
}

// Forty short words, one every 100 ticks, in four ten-word lines: far wider
// than the strip, so edge mode has to page.
const LONG = Array.from({ length: 4 }, (_, line) =>
  Array.from({ length: 10 }, (_, i) => ({ text: `w${line * 10 + i}`, tickPosition: (line * 10 + i) * 100 })),
);
const LONG_MEASURES = Array.from({ length: 10 }, (_, i) => ({ tick: i * 400, number: i + 1 }));

test('left anchor: the highlighted syllable starts near the strip\'s left edge', async ({ mount, page }) => {
  await mount(LyricsOverlayHarness, { props: { anchor: 'left' } });
  await noTransitions(page);
  await drive(page, 150);
  expect(Math.abs(await offsetFrom(page, '.lyric-syllable.at-highlight', 'left', 0.15))).toBeLessThanOrEqual(2);
});

test('left anchor: the pre-singing placeholder sits at the anchor too', async ({ mount, page }) => {
  await mount(LyricsOverlayHarness, { props: { anchor: 'left' } });
  await noTransitions(page);
  await page.evaluate(() => (window as unknown as { __setAnchor: (a: string) => void }).__setAnchor('left'));
  expect(Math.abs(await offsetFrom(page, '.lyrics-placeholder', 'left', 0.15))).toBeLessThanOrEqual(2);
});

test('switching the anchor live re-anchors the current syllable', async ({ mount, page }) => {
  await mount(LyricsOverlayHarness);
  await noTransitions(page);
  await drive(page, 150);
  expect(Math.abs(await offsetFrom(page, '.lyric-syllable.at-highlight', 'center', 0.5))).toBeLessThanOrEqual(2);
  await page.evaluate(() => (window as unknown as { __setAnchor: (a: string) => void }).__setAnchor('left'));
  expect(Math.abs(await offsetFrom(page, '.lyric-syllable.at-highlight', 'left', 0.15))).toBeLessThanOrEqual(2);
});

test('edge scrolling holds the strip still until the highlight nears the right edge, then pages it to the anchor', async ({ mount, page }) => {
  await mount(LyricsOverlayHarness, { props: { lines: LONG, measures: [], anchor: 'left', scroll: 'edge' } });
  await noTransitions(page);
  await drive(page, 0);
  const start = await trackShift(page);

  let paged = -1;
  for (let i = 1; i < 40; i++) {
    await drive(page, i * 100);
    if ((await trackShift(page)) !== start) {
      paged = i;
      break;
    }
  }
  // It held still for several words, then paged…
  expect(paged).toBeGreaterThan(3);
  // …so the word that triggered it now sits at the left anchor.
  expect(Math.abs(await offsetFrom(page, '.lyric-syllable.at-highlight', 'left', 0.15))).toBeLessThanOrEqual(2);
  // And the word that paged it had been near the right edge, not mid-strip.
  const shift = start - (await trackShift(page));
  const overlayWidth = await page.locator('.lyrics-overlay').evaluate((el) => el.getBoundingClientRect().width);
  expect(shift).toBeGreaterThan(overlayWidth * 0.5);
});

test('edge scrolling still moves to an empty bar on entry, so the next words show', async ({ mount, page }) => {
  // Measure 2 (ticks 300-600) holds no syllable start.
  const lines = [
    [
      { text: 'a', tickPosition: 0 },
      { text: 'b', tickPosition: 100 },
    ],
    [{ text: 'c', tickPosition: 700 }],
  ];
  const measures = [
    { tick: 0, number: 1 },
    { tick: 300, number: 2 },
    { tick: 600, number: 3 },
  ];
  await page.evaluate(() => {
    localStorage.setItem('sync-tab-scroll:lyrics-measure-bar-line', 'off');
    localStorage.setItem('sync-tab-scroll:lyrics-measure-bar-number', 'off');
  });
  await mount(LyricsOverlayHarness, { props: { lines, measures, anchor: 'left', scroll: 'edge' } });
  await noTransitions(page);
  await drive(page, 100);
  await drive(page, 350);
  // The boundary before the next word ("c") sits at the anchor.
  const offset = await page.evaluate(() => {
    const spans = [...document.querySelectorAll('.lyric-syllable:not(.lyrics-placeholder)')];
    const next = spans.find((s) => s.textContent === 'c ')!.getBoundingClientRect();
    const overlay = document.querySelector('.lyrics-overlay')!.getBoundingClientRect();
    return next.left - (overlay.left + overlay.width * 0.15);
  });
  expect(Math.abs(offset)).toBeLessThanOrEqual(2);
});

test('line mode shows the current lyric line with the next one below it, switching when the next line starts', async ({ mount, page }) => {
  await mount(LyricsOverlayHarness, { props: { scroll: 'line' } });

  // Before singing: the placeholder, then the first line, with the second below.
  await expect(page.locator('.lyrics-placeholder')).toBeVisible();
  expect(await visibleWords(page)).toEqual(['When', 'you', 'were', 'here', 'before']);

  await drive(page, 150);
  expect(await visibleWords(page)).toEqual(['When', 'you', 'were', 'here', 'before']);
  await expect(page.locator('.lyric-syllable.at-highlight')).toHaveText('you ');
  // The next line is dimmed and starts on its own row, below the current one.
  expect(await visibleWords(page, '.lyric-syllable--next')).toEqual(['here', 'before']);
  const [currentTop, nextTop] = await page.evaluate(() => {
    const top = (text: string) =>
      [...document.querySelectorAll('.lyric-syllable')].find((e) => e.textContent === text)!.getBoundingClientRect().top;
    return [top('were '), top('here ')];
  });
  expect(nextTop).toBeGreaterThan(currentTop);

  // The last line has no next line.
  await drive(page, 400);
  expect(await visibleWords(page)).toEqual(['here', 'before']);
  expect(await visibleWords(page, '.lyric-syllable--next')).toEqual([]);
  await expect(page.locator('.lyric-syllable.at-highlight')).toHaveText('here ');
});

test('line mode shows the next line on entering an empty bar', async ({ mount, page }) => {
  const lines = [
    [
      { text: 'a', tickPosition: 0 },
      { text: 'b', tickPosition: 100 },
    ],
    [{ text: 'c', tickPosition: 700 }],
  ];
  const measures = [
    { tick: 0, number: 1 },
    { tick: 300, number: 2 },
    { tick: 600, number: 3 },
  ];
  await mount(LyricsOverlayHarness, { props: { lines, measures, scroll: 'line' } });
  await drive(page, 100);
  expect(await visibleWords(page)).toEqual(['a', 'b', 'c']);
  await drive(page, 350);
  expect(await visibleWords(page)).toEqual(['c']);
  // Nothing is highlighted until "c" starts (bar-line clearing).
  await expect(page.locator('.lyric-syllable.at-highlight')).toHaveCount(0);
  await drive(page, 700);
  await expect(page.locator('.lyric-syllable.at-highlight')).toHaveText('c ');
});

test('line mode: measure markers show only with their own line or the next', async ({ mount, page }) => {
  await mount(LyricsOverlayHarness, { props: { scroll: 'line' } });
  await page.evaluate(() => (window as unknown as { __setMeasureMarkersVisible: (v: boolean) => void }).__setMeasureMarkersVisible(true));
  const shownMarkers = () =>
    page.locator('.lyrics-measure-marker').evaluateAll((els) => els.filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.textContent));
  // Marker 1 sits before "When" (line 1); marker 2 before "here" (line 2).
  expect(await shownMarkers()).toEqual(['1', '2']);
  await drive(page, 400);
  expect(await shownMarkers()).toEqual(['2']);
});

test('line mode: a long line wraps inside the strip instead of running off it', async ({ mount, page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const wide = LONG.map((line) => line.map((s) => ({ ...s, text: `${s.text}-syllable` })));
  await mount(LyricsOverlayHarness, { props: { lines: wide, measures: LONG_MEASURES, scroll: 'line' } });
  await drive(page, 0);
  // Long enough that one row couldn't hold it.
  const rows = await visibleRows(page);
  expect(rows).toBeGreaterThan(1);
  const overflow = await page.evaluate(() => {
    const overlay = document.querySelector('.lyrics-overlay')!.getBoundingClientRect();
    return [...document.querySelectorAll('.lyric-syllable:not(.lyrics-placeholder)')]
      .filter((e) => getComputedStyle(e).display !== 'none')
      .some((e) => {
        const r = e.getBoundingClientRect();
        return r.left < overlay.left || r.right > overlay.right;
      });
  });
  expect(overflow).toBe(false);
});

test('switching scroll style live: line mode back to constant shows every word again, centered', async ({ mount, page }) => {
  await mount(LyricsOverlayHarness, { props: { scroll: 'line' } });
  await noTransitions(page);
  await drive(page, 150);
  await page.evaluate(() => (window as unknown as { __setScroll: (s: string) => void }).__setScroll('constant'));
  expect(await visibleWords(page)).toEqual(['When', 'you', 'were', 'here', 'before']);
  expect(Math.abs(await offsetFrom(page, '.lyric-syllable.at-highlight', 'center', 0.5))).toBeLessThanOrEqual(2);
});

test('line mode with the left anchor left-aligns the line', async ({ mount, page }) => {
  await mount(LyricsOverlayHarness, { props: { scroll: 'line', anchor: 'left' } });
  await drive(page, 0);
  const gap = await page.evaluate(() => {
    const first = [...document.querySelectorAll('.lyric-syllable')].find((e) => getComputedStyle(e).display !== 'none')!.getBoundingClientRect();
    const overlay = document.querySelector('.lyrics-overlay')!.getBoundingClientRect();
    return first.left - overlay.left;
  });
  // Just the strip's own padding.
  expect(gap).toBeLessThan(40);
});

test('the placeholder stays hidden after a seek back to before the first word, even across a mode change', async ({ mount, page }) => {
  await mount(LyricsOverlayHarness);
  await drive(page, 150);
  await drive(page, -50);
  await page.evaluate(() => (window as unknown as { __setScroll: (s: string) => void }).__setScroll('line'));
  await page.evaluate(() => (window as unknown as { __setMeasureMarkersVisible: (v: boolean) => void }).__setMeasureMarkersVisible(true));
  await expect(page.locator('.lyrics-placeholder')).toBeHidden();
});

test('line mode: a wrapping line breaks between words, never inside one', async ({ mount, page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  // Every word is two syllables; the line is far wider than one row.
  const lines = [
    Array.from({ length: 12 }, (_, i) => [
      { text: `sy${i}-`, tickPosition: i * 200 },
      { text: `lab${i}`, tickPosition: i * 200 + 100 },
    ]).flat(),
  ];
  await mount(LyricsOverlayHarness, { props: { lines, measures: [], scroll: 'line' } });
  await drive(page, 0);
  const split = await page.evaluate(() =>
    [...document.querySelectorAll('.lyrics-word')].filter((w) => {
      const tops = [...w.querySelectorAll('.lyric-syllable')].map((s) => Math.round(s.getBoundingClientRect().top));
      return new Set(tops).size > 1;
    }).length,
  );
  const rows = await visibleRows(page);
  expect(rows).toBeGreaterThan(1);
  expect(await page.locator('.lyrics-word').count()).toBe(12);
  expect(split).toBe(0);
});

test('line mode: the strip keeps one height through the song, however many rows each line needs', async ({ mount, page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  // A one-word line, a long line, then one-word lines again.
  const lines = [
    [{ text: 'short', tickPosition: 0 }],
    Array.from({ length: 10 }, (_, i) => ({ text: `long${i}`, tickPosition: 100 + i * 10 })),
    [{ text: 'tiny', tickPosition: 300 }],
    [{ text: 'end', tickPosition: 400 }],
  ];
  await mount(LyricsOverlayHarness, { props: { lines, measures: [], scroll: 'line' } });
  const height = () => page.locator('.lyrics-overlay').evaluate((el) => el.getBoundingClientRect().height);
  // Before singing too: the placeholder shows ahead of the first line.
  const heights: number[] = [await height()];
  for (const tick of [0, 100, 300, 400]) {
    await drive(page, tick);
    heights.push(await height());
  }
  expect(new Set(heights).size).toBe(1);
});

test('line mode: the sung syllable\'s bold doesn\'t add a row to a line that only just fits', async ({ mount, page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  // The second line is the one that only just fits (the first shares the
  // strip with the placeholder before singing, which sets a taller height).
  const lines = [
    [{ text: 'hi', tickPosition: 0 }],
    ['mmmmmm', 'wwwwww', 'mmmmmm', 'wwwwww'].map((text, i) => ({ text, tickPosition: 100 + i * 100 })),
    [{ text: 'end', tickPosition: 2000 }],
  ];
  // The app's lyrics font is monospace, where bold is no wider; a
  // proportional one, where it is, stands in for a future font change.
  await page.addStyleTag({ content: '.lyrics-overlay { font-family: Arial, sans-serif !important; }' });
  await mount(LyricsOverlayHarness, { props: { lines, measures: [], scroll: 'line' } });
  await drive(page, 100);
  // Narrow the strip until the second line, in normal weight, only just fits
  // on one row. The strip re-sizes on the width change, with nothing
  // highlighted, as when a song is loaded.
  await page.evaluate(async () => {
    const overlay = document.querySelector('.lyrics-overlay') as HTMLElement;
    const track = document.querySelector('.lyrics-track') as HTMLElement;
    const shown = [...document.querySelectorAll('.lyric-syllable:not(.lyric-syllable--next)')].filter((e) => getComputedStyle(e).display !== 'none');
    document.querySelector('.lyric-syllable.at-highlight')!.classList.remove('at-highlight');
    const row = shown.at(-1)!.getBoundingClientRect().right - shown[0].getBoundingClientRect().left;
    let width = overlay.getBoundingClientRect().width;
    for (let i = 0; i < 3; i++) {
      width += row + 1 - track.getBoundingClientRect().width;
      overlay.style.width = `${width}px`;
      overlay.style.maxWidth = 'none';
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  const height = () => page.locator('.lyrics-track').evaluate((el) => el.getBoundingClientRect().height);
  const sized = await page.locator('.lyrics-track').evaluate((el) => parseFloat(el.style.minHeight));
  // Each word in turn is sung, and bold.
  for (let tick = 200; tick <= 400; tick += 100) {
    await drive(page, tick);
    expect(await height()).toBeLessThanOrEqual(sized);
  }
});

test('line mode: the steady height is recomputed on a font-size change and cleared on leaving line mode', async ({ mount, page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const lines = [
    Array.from({ length: 10 }, (_, i) => ({ text: `long${i}`, tickPosition: i * 100 })),
    [{ text: 'end', tickPosition: 2000 }],
  ];
  await mount(LyricsOverlayHarness, { props: { lines, measures: [], scroll: 'line' } });
  await drive(page, 0);
  const height = () => page.locator('.lyrics-track').evaluate((el) => el.getBoundingClientRect().height);
  const minHeight = () => page.locator('.lyrics-track').evaluate((el) => el.style.minHeight);
  const atDefault = await height();
  await page.evaluate(() => (window as unknown as { __setFontSize: (s: string) => void }).__setFontSize('small'));
  const atSmall = await height();
  expect(atSmall).toBeLessThan(atDefault);
  expect(parseFloat(await minHeight())).toBeCloseTo(atSmall, 0);
  await setScroll(page, 'constant');
  expect(await minHeight()).toBe('');
  expect(await height()).toBeLessThan(atSmall);
});

test('line mode: a line too long for a third of the screen is shown smaller instead of growing the strip past it', async ({ mount, page }) => {
  await page.setViewportSize({ width: 360, height: 600 });
  const lines = [
    [{ text: 'short', tickPosition: 0 }],
    Array.from({ length: 12 }, (_, i) => ({ text: `word${i}`, tickPosition: 100 + i * 10 })),
    [{ text: 'end', tickPosition: 600 }],
  ];
  await page.evaluate(() => localStorage.setItem('sync-tab-scroll:lyrics-ticker-font-size', 'large'));
  await mount(LyricsOverlayHarness, { props: { lines, measures: [], scroll: 'line' } });
  await drive(page, 100);
  const stripHeight = await page.locator('.lyrics-overlay').evaluate((el) => el.getBoundingClientRect().height);
  expect(stripHeight).toBeLessThanOrEqual(600 / 3 + 1);
  // Only the long line shrank.
  const scales = await page.evaluate(() =>
    ['short ', 'word0 ', 'end '].map((t) => {
      const s = [...document.querySelectorAll('.lyric-syllable')].find((e) => e.textContent === t) as HTMLElement;
      return s.style.getPropertyValue('--line-scale');
    }),
  );
  expect(Number(scales[0])).toBe(1);
  expect(Number(scales[1])).toBeLessThan(1);
  expect(Number(scales[2])).toBe(1);
});

for (const scroll of ['constant', 'edge', 'line'] as const) {
  test(`${scroll} mode: a split word shows whole, its syllables flush and without the hyphen`, async ({ mount, page }) => {
    const lines = [[
      { text: 'dir-', tickPosition: 0 },
      { text: 'ty', tickPosition: 100 },
      { text: 'se-', tickPosition: 200 },
      { text: 'cret', tickPosition: 300 },
    ]];
    await mount(LyricsOverlayHarness, { props: { lines, measures: [], scroll } });
    await noTransitions(page);
    await drive(page, 0);
    expect(await visibleWords(page)).toEqual(['dir', 'ty', 'se', 'cret']);
    const gaps = await page.evaluate(() =>
      [...document.querySelectorAll('.lyrics-word')].map((w) => {
        const [a, b] = [...w.querySelectorAll('.lyric-syllable')].map((s) => s.getBoundingClientRect());
        return b.left - a.right;
      }),
    );
    // Flush within a word: no gap and no visible space between syllables.
    for (const gap of gaps) expect(Math.abs(gap)).toBeLessThanOrEqual(0.5);
    const words = await page.locator('.lyrics-word').evaluateAll((els) => els.map((e) => e.textContent!.trim()));
    expect(words).toEqual(['dirty', 'secret']);
  });
}

test('glide mode: the band shows a split word\'s syllables without the hyphen', async ({ mount, page }) => {
  const lines = [[
    { text: 'dir-', tickPosition: 0 },
    { text: 'ty', tickPosition: 100 },
    { text: 'se-', tickPosition: 200 },
    { text: 'cret', tickPosition: 300 },
  ]];
  await mount(LyricsOverlayHarness, { props: { lines, measures: [], scroll: 'glide' } });
  const items = await page.locator('.hview-lyrics-item').evaluateAll((els) => els.map((e) => e.textContent));
  expect(items).toEqual(['dir', 'ty', 'se', 'cret']);
});

for (const scroll of ['constant', 'edge', 'line'] as const) {
  test(`${scroll} mode: a syllable ending in a hyphen at the end of its line, or of the song, still ends its word`, async ({ mount, page }) => {
    // "oh-" ends the first line and "la-" ends the song: neither has a
    // next syllable on its own line to continue into.
    const lines = [
      [
        { text: 'se-', tickPosition: 0 },
        { text: 'cret', tickPosition: 100 },
        { text: 'oh-', tickPosition: 200 },
      ],
      [
        { text: 'la', tickPosition: 300 },
        { text: 'la-', tickPosition: 400 },
      ],
    ];
    await mount(LyricsOverlayHarness, { props: { lines, measures: [], scroll } });
    const words = await page
      .locator('.lyrics-word')
      .evaluateAll((els) => els.map((w) => [...w.querySelectorAll('.lyric-syllable')].map((s) => s.textContent)));
    // The hyphen is left off, the trailing space kept, and the next line's
    // first syllable starts a word of its own.
    expect(words).toEqual([['se', 'cret '], ['oh '], ['la '], ['la ']]);
  });
}

test('line mode: a word wider than a whole row breaks between its syllables instead of being clipped', async ({ mount, page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  // One word of twelve syllables, far wider than the strip at the Huge size.
  const lines = [
    Array.from({ length: 12 }, (_, i) => ({ text: i < 11 ? `syl${i}-` : `end${i}`, tickPosition: i * 100 })),
    [{ text: 'next', tickPosition: 2000 }],
  ];
  await page.evaluate(() => localStorage.setItem('sync-tab-scroll:lyrics-ticker-font-size', 'huge'));
  await mount(LyricsOverlayHarness, { props: { lines, measures: [], scroll: 'line' } });
  await drive(page, 0);
  const outside = await page.evaluate(() => {
    const strip = document.querySelector('.lyrics-overlay')!.getBoundingClientRect();
    return [...document.querySelectorAll('.lyric-syllable:not(.lyrics-placeholder)')]
      .filter((e) => getComputedStyle(e).display !== 'none')
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.left < strip.left - 0.5 || r.right > strip.right + 0.5;
      }).length;
  });
  expect(await page.locator('.lyrics-word').count()).toBe(2);
  expect(outside).toBe(0);
  expect(await visibleRows(page)).toBeGreaterThan(2);
});

test('line mode: a bar line on a word\'s second syllable sits inside the word, and each wrapped row has its own bar-number rail', async ({ mount, page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  // Two-syllable words; every bar starts on a word's second syllable.
  const lines = [
    Array.from({ length: 8 }, (_, i) => [
      { text: `sy${i}-`, tickPosition: i * 200 },
      { text: `lab${i}`, tickPosition: i * 200 + 100 },
    ]).flat(),
    [{ text: 'end', tickPosition: 4000 }],
  ];
  const measures = Array.from({ length: 8 }, (_, i) => ({ tick: i * 200 + 100, number: i + 1 }));
  await mount(LyricsOverlayHarness, { props: { lines, measures, scroll: 'line' } });
  await page.evaluate(() => (window as unknown as { __setMeasureMarkersVisible: (v: boolean) => void }).__setMeasureMarkersVisible(true));
  await drive(page, 0);
  // The first bar's marker is inside "sy0lab0", between its syllables.
  const placement = await page.evaluate(() => {
    const marker = document.querySelector('.lyrics-measure-marker')!;
    return {
      inWord: marker.parentElement!.classList.contains('lyrics-word'),
      before: marker.previousElementSibling?.textContent?.trim(),
      after: marker.nextElementSibling?.textContent?.trim(),
    };
  });
  expect(placement).toEqual({ inWord: true, before: 'sy0', after: 'lab0' });
  // The bar line keeps clear of the letters on both sides.
  const clearance = await page.evaluate(() => {
    const marker = document.querySelector('.lyrics-word > .lyrics-measure-marker')!;
    const line = marker.querySelector('.lyrics-measure-marker-line')!.getBoundingClientRect();
    const fontPx = parseFloat(getComputedStyle(marker).fontSize);
    return {
      before: (line.left - marker.previousElementSibling!.getBoundingClientRect().right) / fontPx,
      after: (marker.nextElementSibling!.getBoundingClientRect().left - line.right) / fontPx,
    };
  });
  expect(clearance.before).toBeGreaterThanOrEqual(0.2);
  expect(clearance.after).toBeGreaterThanOrEqual(0.2);
  expect(await visibleRows(page)).toBeGreaterThan(1);
  // No bar number overlaps a syllable, on any row.
  const overlaps = await page.evaluate(() => {
    const shown = (sel: string) =>
      [...document.querySelectorAll(sel)].filter((e) => getComputedStyle(e).display !== 'none' && (e as HTMLElement).offsetParent !== null);
    const numbers = shown('.lyrics-measure-marker-number').map((e) => e.getBoundingClientRect());
    const syllables = shown('.lyric-syllable:not(.lyrics-placeholder)').map((e) => e.getBoundingClientRect());
    return numbers.filter((n) => syllables.some((s) => n.left < s.right && n.right > s.left && n.top < s.bottom - 0.5 && n.bottom > s.top + 0.5)).length;
  });
  expect(overlaps).toBe(0);
});

test('a destroyed overlay stops writing to the page', async ({ mount, page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const lines = [
    Array.from({ length: 10 }, (_, i) => ({ text: `long${i}`, tickPosition: i * 100 })),
    [{ text: 'end', tickPosition: 2000 }],
  ];
  // The web font is still loading when the overlay is destroyed, so its
  // load callback runs after.
  await page.evaluate(() => {
    const ready = new Promise<FontFaceSet>((resolve) => {
      (window as unknown as { __fontsLoaded: () => void }).__fontsLoaded = () => resolve(document.fonts);
    });
    Object.defineProperty(document.fonts, 'ready', { value: ready, configurable: true });
  });
  await mount(LyricsOverlayHarness, { props: { lines, measures: [], scroll: 'line' } });
  await drive(page, 0);
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__track = document.querySelector('.lyrics-track');
    (w.__destroy as () => void)();
    (w.__track as HTMLElement).style.minHeight = '1234px';
  });
  await expect(page.locator('.lyrics-overlay')).toHaveCount(0);
  // Everything that used to re-size or re-reserve: preferences, a resize,
  // a tick, the web font.
  await page.evaluate(async () => {
    const w = window as unknown as Record<string, (v: unknown) => void>;
    w.__setFontSize('small');
    w.__setPosition('top');
    w.__setMeasureMarkersVisible(true);
    w.__setScroll('constant');
    w.__drive(500);
    window.dispatchEvent(new Event('resize'));
    (w.__fontsLoaded as () => void)();
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  const after = await page.evaluate(() => ({
    minHeight: ((window as unknown as { __track: HTMLElement }).__track).style.minHeight,
    containerHeight: (document.querySelector('[data-testid="overlay-container"]') as HTMLElement).style.height,
    reserve: (document.querySelector('[data-testid="engine-containers-stub"]') as HTMLElement).style.getPropertyValue('--lyrics-strip-bottom-reserve'),
  }));
  expect(after).toEqual({ minHeight: '1234px', containerHeight: '', reserve: '' });
});

test('a standalone hyphen syllable is its own word, not joined to the next one', async ({ mount, page }) => {
  const lines = [[
    { text: 'oh', tickPosition: 0 },
    { text: '-', tickPosition: 100 },
    { text: 'love', tickPosition: 200 },
  ]];
  await mount(LyricsOverlayHarness, { props: { lines, measures: [], scroll: 'constant' } });
  const words = await page
    .locator('.lyrics-word')
    .evaluateAll((els) => els.map((w) => [...w.querySelectorAll('.lyric-syllable')].map((s) => s.textContent)));
  expect(words).toEqual([['oh '], ['- '], ['love ']]);
});
