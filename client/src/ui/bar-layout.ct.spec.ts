import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import AppHarness from '../test-harness/AppHarness.svelte';
import { participant, routeFixtures, session, setStore } from '../test-harness/app-fixtures';

// phone-playback-layout-fixes items 1 and 2, via menu-consolidation: the Bar
// (Song & part · Menu · Mute sound · transport · Ready) fits one row at 360 and 390 px
// without clipping, and an icon's tooltip never covers the song title.
// The Lobby's status line sits beside the join code (feedback-lobby-info-
// placement-8e47 F001/F002).

test.beforeEach(async ({ page }) => {
  await routeFixtures(page);
});

/** Every Bar control's box, plus the Bar's and the identity texts'. */
async function barGeometry(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector('.bar')!;
    const barBox = bar.getBoundingClientRect();
    const controls = [...bar.querySelectorAll('button')].map((b) => {
      const r = b.getBoundingClientRect();
      return { name: b.getAttribute('aria-label') ?? b.textContent?.trim(), top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    });
    const code = document.querySelector('.bar-code')!;
    return {
      barBox: { left: barBox.left, right: barBox.right, top: barBox.top, bottom: barBox.bottom },
      viewport: window.innerWidth,
      barOverflows: bar.scrollWidth > bar.clientWidth,
      controls,
      codeClipped: code.scrollWidth > code.clientWidth,
    };
  });
}

function expectOneRow(g: Awaited<ReturnType<typeof barGeometry>>) {
  expect(g.barOverflows).toBe(false);
  expect(g.codeClipped).toBe(false);
  const icons = g.controls.filter((c) => c.name !== undefined && !/join code/i.test(c.name ?? ''));
  expect(icons.length).toBeGreaterThan(0);
  const centers = icons.map((c) => (c.top + c.bottom) / 2);
  // One row: every control shares a vertical center (within a few px).
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(4);
  for (const c of icons) {
    expect(c.left, `${c.name} starts on screen`).toBeGreaterThanOrEqual(0);
    expect(c.right, `${c.name} ends on screen`).toBeLessThanOrEqual(g.viewport);
    expect(c.right, `${c.name} inside the Bar`).toBeLessThanOrEqual(g.barBox.right);
  }
}

for (const width of [360, 390]) {
  test.describe(`${width}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
    });

    test('host in Playback with the beat widget showing: one row, nothing clipped', async ({ mount, page }) => {
      await mount(AppHarness);
      await page.evaluate(() => localStorage.setItem('sync-tab-scroll:metronome-visual', 'on'));
      await setStore(page, 'playback', session('playback'));
      // Force the beat widget's playback mode on, as the engine would mid-song.
      await page.evaluate(() =>
        (window as unknown as { __beatWidgetState: { set: (v: unknown) => void } }).__beatWidgetState.set({
          phase: 'playing',
          beatInBar: 1,
          beatCount: 4,
          barNumber: 12,
          beatDurationMs: 500,
        }),
      );
      // The visual metronome store was read at module load; flip it as Settings would.
      await page.evaluate(() => (window as unknown as { __metronomeStore: { set: (v: boolean) => void } }).__metronomeStore.set(true));
      await expect(page.locator('.bar .beat-widget')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
      expectOneRow(await barGeometry(page));
    });

    test('host in the Lobby with the status line: one row, nothing clipped', async ({ mount, page }) => {
      await mount(AppHarness);
      await setStore(page, 'lobby', session('lobby'));
      await expect(page.locator('.bar-status-line')).toHaveText('1/2 ready');
      await expect(page.getByRole('button', { name: 'Start' })).toBeVisible();
      expectOneRow(await barGeometry(page));
    });

    test("the Pause tooltip doesn't cover the song title", async ({ mount, page }) => {
      await mount(AppHarness);
      await setStore(page, 'playback', session('playback'));
      await page.getByRole('button', { name: 'Pause' }).hover();
      const tooltip = page.locator('body > [role="tooltip"]');
      await expect(tooltip).toBeVisible();

      const { tip, title, barTop } = await page.evaluate(() => {
        const r = (el: Element) => {
          const b = el.getBoundingClientRect();
          return { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
        };
        return {
          tip: r(document.querySelector('body > [role="tooltip"]')!),
          title: r(document.querySelector('.bar-title')!),
          barTop: document.querySelector('.bar-wrap')!.getBoundingClientRect().top,
        };
      });
      const overlaps = tip.left < title.right && tip.right > title.left && tip.top < title.bottom && tip.bottom > title.top;
      expect(overlaps).toBe(false);
      // Sits above the Bar, on screen.
      expect(tip.bottom).toBeLessThanOrEqual(barTop);
      expect(tip.left).toBeGreaterThanOrEqual(0);
      expect(tip.right).toBeLessThanOrEqual(width);
    });
  });
}

test.describe('Lobby status line', () => {
  test('replaces the Lobby heading, beside the join code', async ({ mount, page }) => {
    await mount(AppHarness);
    await setStore(page, 'lobby', session('lobby'));
    await expect(page.getByRole('heading', { name: 'Lobby' })).toHaveCount(0);
    const line = page.locator('.bar-identity .bar-status-line');
    await expect(line).toHaveText('1/2 ready');
    await expect(line).toBeVisible();
  });

  test('follows the session: song, part, readiness', async ({ mount, page }) => {
    await mount(AppHarness);
    await setStore(page, 'lobby', session('lobby', { selectedSong: null }));
    await expect(page.locator('.bar-status-line')).toHaveText('Pick a song');

    await setStore(page, 'lobby', session('lobby', { selectedSong: null }), 'bob');
    await expect(page.locator('.bar-status-line')).toHaveText('Waiting for a song');

    await setStore(page, 'lobby', session('lobby', { participants: [participant('p1', { role: 'host', readiness: 'ready' }), participant('bob', { selectedPart: null, readiness: 'no-part' })] }), 'bob');
    await expect(page.locator('.bar-status-line')).toHaveText('Pick your part');

    await setStore(page, 'lobby', session('lobby', { participants: [participant('p1', { role: 'host', readiness: 'ready' }), participant('bob', { readiness: 'ready' })] }));
    await expect(page.locator('.bar-status-line')).toHaveText('All ready');
  });

  test('is not shown in Playback', async ({ mount, page }) => {
    await mount(AppHarness);
    await setStore(page, 'playback', session('playback'));
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect(page.locator('.bar-status-line')).toHaveCount(0);
  });

  test('stays visible with the lyrics strip at the top', async ({ mount, page }) => {
    await mount(AppHarness);
    await page.evaluate(() => localStorage.setItem('sync-tab-scroll:lyrics-ticker-position', 'top'));
    await setStore(page, 'lobby', session('lobby'));
    await page.waitForSelector('.lyrics-overlay');
    await page.waitForTimeout(300);

    const line = page.locator('.bar-status-line');
    await expect(line).toHaveText('1/2 ready');
    const onTop = await line.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + Math.min(10, r.width / 2), r.top + r.height / 2);
      return !!hit && (el === hit || el.contains(hit));
    });
    expect(onTop).toBe(true);
  });
});
