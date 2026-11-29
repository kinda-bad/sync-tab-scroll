import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import * as at from '@coderline/alphatab';
import PlaybackEngineHarness from '../test-harness/PlaybackEngineHarness.svelte';

/**
 * Lyrics on the playback timeline (plan-lyrics-timing-repeats-2026-11-27-4c1e):
 * the in-tab ticker after a repeat sign, and an lrclib `.lrc`'s recording
 * times converted to tab time, both through the real ensurePlaybackEngine
 * wiring. The scores are built from AlphaTex and exported to GP7 here, so
 * the fixture's repeats/tempo are readable in the test itself.
 */

const BAR = 3840; // one 4/4 bar in MIDI ticks

function gp7FromTex(tex: string): Buffer {
  const settings = new at.Settings();
  const importer = new at.importer.AlphaTexImporter();
  importer.initFromString(tex, settings);
  return Buffer.from(new at.exporter.Gp7Exporter().export(importer.readScore(), settings));
}

// Bars: 1 | :2 3:| x2 | 4 → played 1 2 3 2 3 4. Two half-note syllables per bar.
const REPEAT_GP = gp7FromTex(
  `\\tempo 120\n.\n\\track "Voice"\n\\lyrics "one two three four five six seven eight"\n` +
    `\\ts 4 4 0.4.2 0.4.2 | \\ro 1.4.2 1.4.2 | \\rc 2 2.4.2 2.4.2 | 3.4.2 3.4.2`,
);

// Four plain 4/4 bars at 120bpm: 2000ms of tab time per bar.
const FOUR_BAR_GP = gp7FromTex(`\\tempo 120\n.\n\\track "Voice"\n\\ts 4 4 0.4.1 | 0.4.1 | 0.4.1 | 0.4.1`);

// lrclib-style: studio-recording times. The recording starts 1s in and plays
// bars 1–2 at half speed, so recording 5000ms is tab 2000ms, 9000ms is 4000ms.
const LRCLIB_LRC = `[00:01.00]First line\n[00:05.00]Second line\n[00:09.00]Third line\n`;
const LRCLIB_SYNC_POINTS = [
  { barIndex: 0, barOccurence: 0, barPosition: 0, millisecondOffset: 1000 },
  { barIndex: 2, barOccurence: 0, barPosition: 0, millisecondOffset: 9000 },
];

test.beforeEach(async ({ page }) => {
  await page.route('**/repeat.gp', (route) => route.fulfill({ body: REPEAT_GP, contentType: 'application/octet-stream' }));
  await page.route('**/four-bar.gp', (route) => route.fulfill({ body: FOUR_BAR_GP, contentType: 'application/octet-stream' }));
  await page.route('**/lrclib.lrc', (route) => route.fulfill({ body: LRCLIB_LRC, contentType: 'text/plain' }));
});

function trigger(page: Page, position: { currentTick?: number; currentTime?: number }) {
  return page.evaluate(({ currentTick = 0, currentTime = 0 }) => {
    const api = (window as unknown as { __getApi: () => { playerPositionChanged: { trigger: (e: unknown) => void } } }).__getApi();
    api.playerPositionChanged.trigger({ currentTime, endTime: 100_000, currentTick, endTick: 0, isSeek: false, originalTempo: 120, modifiedTempo: 120 });
  }, position);
}

async function waitForReady(page: Page) {
  await page.waitForFunction(
    () => (window as unknown as { __getApi: () => { isReadyForPlayback: boolean } | undefined }).__getApi()?.isReadyForPlayback === true,
    undefined,
    { timeout: 20_000 },
  );
}

const PASS_SONG = {
  lyricLineBreaks: [8],
  lyricsRawLine: 'one two three four five six seven eight',
  lyricsPassLines: [{ line: 1, rawLine: 'nine ten', startBar: 1, lineBreaks: [2] }],
};

// Both ticker styles that read the playback order: Smooth (the default,
// the horizontal view's band in the strip) and the step-by-step strip.
const MODES = [
  { scroll: 'glide', item: '.lyrics-overlay .hview-lyrics-item', marker: '.hview-lyrics-marker .lyrics-measure-marker-number', gap: '' },
  { scroll: 'constant', item: '.lyrics-track .lyric-syllable', marker: '.lyrics-track .lyrics-measure-marker-number', gap: ' ' },
] as const;

for (const mode of MODES) {
  test(`ticker (${mode.scroll}) shows a repeated bar's syllables again on the second pass, and later bars on time`, async ({ mount, page }) => {
    await page.evaluate((scroll) => localStorage.setItem('sync-tab-scroll:lyrics-ticker-scroll', scroll), mode.scroll);
    await mount(PlaybackEngineHarness, {
      props: { gpFilePath: '/repeat.gp', trackIndex: 0, songOverrides: { lyricLineBreaks: [8] } },
    });
    await page.waitForSelector('.lyrics-overlay', { timeout: 20_000 });
    const highlighted = page.locator(`${mode.item}.at-highlight`);

    // First pass of bar 2.
    await trigger(page, { currentTick: BAR + 100 });
    await expect(highlighted).toHaveText(`three${mode.gap}`);

    // Playback tick 3 bars in is bar 2 again (second pass), not bar 4.
    await trigger(page, { currentTick: 3 * BAR + 100 });
    await expect(highlighted).toHaveText(`three${mode.gap}`);
    await trigger(page, { currentTick: 4 * BAR + 1920 + 100 });
    await expect(highlighted).toHaveText(`six${mode.gap}`);

    // Bar 4 is played at tick 5 * BAR (its written start is 3 * BAR).
    await trigger(page, { currentTick: 5 * BAR + 100 });
    await expect(highlighted).toHaveText(`seven${mode.gap}`);
  });

  test(`measure markers (${mode.scroll}) follow the playback order (bar numbers repeat on the second pass), with the old single toggle's "on" showing them`, async ({ mount, page }) => {
    await page.evaluate((scroll) => {
      localStorage.setItem('sync-tab-scroll:lyrics-measure-markers', 'on');
      localStorage.setItem('sync-tab-scroll:lyrics-ticker-scroll', scroll);
    }, mode.scroll);
    await mount(PlaybackEngineHarness, {
      props: { gpFilePath: '/repeat.gp', trackIndex: 0, songOverrides: { lyricLineBreaks: [8] } },
    });
    await page.waitForSelector('.lyrics-overlay', { timeout: 20_000 });
    await expect(page.locator(mode.marker)).toHaveText(['1', '2', '3', '2', '3', '4']);
  });

  // feedback-settings-playback-and-view-tabs-5d21 F005: the bar line and
  // the bar number are separate settings, in both ticker styles.
  for (const parts of [
    { barLine: true, barNumber: false },
    { barLine: false, barNumber: true },
  ]) {
    test(`measure markers (${mode.scroll}): bar line ${parts.barLine ? 'on' : 'off'}, bar number ${parts.barNumber ? 'on' : 'off'}`, async ({ mount, page }) => {
      await page.evaluate(
        ({ scroll, barLine, barNumber }) => {
          localStorage.setItem('sync-tab-scroll:lyrics-measure-bar-line', barLine ? 'on' : 'off');
          localStorage.setItem('sync-tab-scroll:lyrics-measure-bar-number', barNumber ? 'on' : 'off');
          localStorage.setItem('sync-tab-scroll:lyrics-ticker-scroll', scroll);
        },
        { scroll: mode.scroll, ...parts },
      );
      await mount(PlaybackEngineHarness, {
        props: { gpFilePath: '/repeat.gp', trackIndex: 0, songOverrides: { lyricLineBreaks: [8] } },
      });
      await page.waitForSelector('.lyrics-overlay', { timeout: 20_000 });
      const shown = await page.locator(mode.marker).evaluateAll((els) =>
        els.map((number) => {
          const marker = number.parentElement!;
          const line = marker.querySelector('.lyrics-measure-marker-line');
          // The ticker draws the line as its own child; the band's marker
          // element is itself the line (its background).
          const lineShown = line
            ? getComputedStyle(line).display !== 'none'
            : getComputedStyle(marker).backgroundColor !== 'rgba(0, 0, 0, 0)';
          return {
            marker: getComputedStyle(marker).display !== 'none',
            line: lineShown,
            number: getComputedStyle(number).display !== 'none',
          };
        }),
      );
      expect(shown).toHaveLength(6);
      for (const s of shown) expect(s).toEqual({ marker: true, line: parts.barLine, number: parts.barNumber });
    });
  }

  // User feedback 2026-11-28: bar numbers sat on top of the words. They now
  // ride smaller, in their own rail above the words.
  test(`measure markers (${mode.scroll}): bar numbers are smaller than the words and sit above them`, async ({ mount, page }) => {
    await page.evaluate((scroll) => {
      localStorage.setItem('sync-tab-scroll:lyrics-measure-bar-line', 'on');
      localStorage.setItem('sync-tab-scroll:lyrics-measure-bar-number', 'on');
      localStorage.setItem('sync-tab-scroll:lyrics-ticker-scroll', scroll);
    }, mode.scroll);
    await mount(PlaybackEngineHarness, {
      props: { gpFilePath: '/repeat.gp', trackIndex: 0, songOverrides: { lyricLineBreaks: [8] } },
    });
    await page.waitForSelector('.lyrics-overlay', { timeout: 20_000 });
    await trigger(page, { currentTick: BAR + 100 });
    await page.waitForTimeout(300);
    const layout = await page.evaluate(
      ({ item, marker }) => {
        const box = (el: Element) => el.getBoundingClientRect();
        const words = Array.from(document.querySelectorAll(item)).filter((el) => box(el).width > 0);
        const numbers = Array.from(document.querySelectorAll(marker)).filter((el) => box(el).width > 0);
        const strip = box(document.querySelector('.lyrics-overlay')!);
        return {
          wordsTop: Math.min(...words.map((w) => box(w).top)),
          numbersBottom: Math.max(...numbers.map((n) => box(n).bottom)),
          numbersTop: Math.min(...numbers.map((n) => box(n).top)),
          stripTop: strip.top,
          wordSize: parseFloat(getComputedStyle(words[0]).fontSize),
          numberSize: parseFloat(getComputedStyle(numbers[0]).fontSize),
          count: numbers.length,
        };
      },
      { item: mode.item, marker: mode.marker },
    );
    expect(layout.count).toBeGreaterThan(0);
    expect(layout.numberSize).toBeLessThan(layout.wordSize * 0.7);
    expect(layout.numbersBottom).toBeLessThanOrEqual(layout.wordsTop + 1);
    expect(layout.numbersTop).toBeGreaterThanOrEqual(layout.stripTop);
  });

  // feature per-pass-lyrics: GP lyric line 2 (index 1), starting at bar 2
  // (0-based 1), is sung on the repeat's second pass of bar 2; bar 3 has no
  // line-2 syllable, so its second pass keeps the song line's.
  test(`ticker (${mode.scroll}) shows lyric line 2's syllables on a repeated bar's second pass`, async ({ mount, page }) => {
    await page.evaluate((scroll) => localStorage.setItem('sync-tab-scroll:lyrics-ticker-scroll', scroll), mode.scroll);
    await mount(PlaybackEngineHarness, { props: { gpFilePath: '/repeat.gp', trackIndex: 0, songOverrides: PASS_SONG } });
    await page.waitForSelector('.lyrics-overlay', { timeout: 20_000 });
    const highlighted = page.locator(`${mode.item}.at-highlight`);

    await trigger(page, { currentTick: BAR + 100 }); // bar 2, first pass: the song line
    await expect(highlighted).toHaveText(`three${mode.gap}`);
    await trigger(page, { currentTick: 3 * BAR + 100 }); // bar 2, second pass: line 2
    await expect(highlighted).toHaveText(`nine${mode.gap}`);
    await trigger(page, { currentTick: 3 * BAR + 1920 + 100 });
    await expect(highlighted).toHaveText(`ten${mode.gap}`);
    await trigger(page, { currentTick: 4 * BAR + 100 }); // bar 3, second pass: no line-2 syllable there
    await expect(highlighted).toHaveText(`five${mode.gap}`);
  });
}

test("horizontal view's lyrics band shows lyric line 2 on the second pass", async ({ mount, page }) => {
  await mount(PlaybackEngineHarness, { props: { gpFilePath: '/repeat.gp', trackIndex: 0, horizontal: true, songOverrides: PASS_SONG } });
  await expect(page.locator('.hview-lyrics-item')).toHaveText(
    ['one', 'two', 'three', 'four', 'five', 'six', 'nine', 'ten', 'five', 'six', 'seven', 'eight'].map((t) => new RegExp(`^\\s*${t}\\s*$`)),
    { timeout: 20_000 },
  );
});

test("lyric sheet converts an lrclib .lrc's recording times to tab time through the song's sync points", async ({ mount, page }) => {
  await mount(PlaybackEngineHarness, {
    props: {
      gpFilePath: '/four-bar.gp',
      trackIndex: 0,
      isLyricsPart: true,
      lyricsLrc: '/lrclib.lrc',
      songOverrides: { lyricsTrackIndex: null, lyricsLineIndex: null, lyricLineBreaks: null, syncPoints: LRCLIB_SYNC_POINTS },
    },
  });
  await waitForReady(page);
  await expect(page.locator('.lyric-line')).toHaveCount(3);
  const active = page.locator('.lyric-line.active');

  // Tab 2500ms: recording ~6000ms, so "Second line" (recording 5000ms), not
  // still "First line" as a raw comparison against 5000ms would give.
  await trigger(page, { currentTime: 2500 });
  await expect(active).toHaveText('Second line');

  // Tab 4500ms is past "Third line" (recording 9000ms = tab 4000ms).
  await trigger(page, { currentTime: 4500 });
  await expect(active).toHaveText('Third line');
});

test('lyric sheet keeps lrclib times as they are when the song has no sync points', async ({ mount, page }) => {
  await mount(PlaybackEngineHarness, {
    props: {
      gpFilePath: '/four-bar.gp',
      trackIndex: 0,
      isLyricsPart: true,
      lyricsLrc: '/lrclib.lrc',
      songOverrides: { lyricsTrackIndex: null, lyricsLineIndex: null, lyricLineBreaks: null, syncPoints: null },
    },
  });
  await waitForReady(page);
  await expect(page.locator('.lyric-line')).toHaveCount(3);
  await trigger(page, { currentTime: 4500 });
  await expect(page.locator('.lyric-line.active')).toHaveText('First line');
});

test("lyric sheet shows a tab-sourced line's raw GP text without + holds or syllable hyphens", async ({ mount, page }) => {
  await page.route('**/raw-line.lrc', (route) =>
    route.fulfill({ body: `[00:00.00]But I'm a + creep, I'm a + weir-do + +\n[00:02.00]\n`, contentType: 'text/plain' }),
  );
  await mount(PlaybackEngineHarness, {
    props: {
      gpFilePath: '/four-bar.gp',
      trackIndex: 0,
      isLyricsPart: true,
      lyricsLrc: '/raw-line.lrc',
      songOverrides: { lyricsRawLine: "But I'm a + creep, I'm a + weir-do + +\nWhat the hell am I do-ing here?" },
    },
  });
  await expect(page.locator('.lyric-line')).toHaveText(["But I'm a creep, I'm a weirdo"]);
});
