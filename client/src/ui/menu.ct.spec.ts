import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import AppHarness from '../test-harness/AppHarness.svelte';
import { routeFixtures, session, setStore, song } from '../test-harness/app-fixtures';

// menu-consolidation: one Menu button in the Bar holds Settings, Help,
// About and Leave session. Desktop: a side panel with a section sidebar,
// leaving the tab and the Bar's transport visible. Phone: a full page with
// a list of sections; a section opens as its own page with a back arrow.
// The system back gesture walks back through it (browser history).

const DESKTOP = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };

test.beforeEach(async ({ page }) => {
  await routeFixtures(page);
});

const menuButton = (page: Page) => page.getByRole('button', { name: 'Menu', exact: true });
const menu = (page: Page) => page.getByRole('dialog', { name: 'Menu' });
const sections = (page: Page) => menu(page).getByRole('navigation', { name: 'Menu sections' });

async function openLobby(page: Page, mount: (c: typeof AppHarness) => Promise<unknown>, size = DESKTOP) {
  await page.setViewportSize(size);
  await mount(AppHarness);
  await setStore(page, 'lobby', session('lobby'));
}

test.describe('desktop side panel', () => {
  test('opens beside the tab, People first, without covering the Bar transport', async ({ mount, page }) => {
    await openLobby(page, mount);
    await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'false');
    await menuButton(page).click();

    await expect(menu(page)).toBeVisible();
    await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'true');
    // Non-modal: the tab and Bar stay usable beside it.
    await expect(menu(page)).not.toHaveAttribute('aria-modal', 'true');
    await expect(sections(page).getByRole('button', { name: 'People' })).toHaveAttribute('aria-current', 'page');
    await expect(menu(page).getByRole('heading', { name: 'People' })).toBeVisible();

    // Leaves most of the screen to the tab.
    const box = (await menu(page).boundingBox())!;
    expect(box.width).toBeLessThan(DESKTOP.width * 0.6);
    expect(box.x + box.width).toBeCloseTo(DESKTOP.width, 0);

    // The Bar's Start is on top at its own center, not under the panel.
    const start = page.getByRole('button', { name: 'Start' });
    const onTop = await start.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && el.contains(hit);
    });
    expect(onTop).toBe(true);
  });

  test('is a native <dialog>, open non-modally (F041)', async ({ mount, page }) => {
    await openLobby(page, mount);
    await menuButton(page).click();
    const native = await menu(page).evaluate((el) => ({ tag: el.tagName, open: (el as HTMLDialogElement).open, modal: el.matches(':modal') }));
    expect(native).toEqual({ tag: 'DIALOG', open: true, modal: false });
  });

  test('switches section from the sidebar, marking the current one', async ({ mount, page }) => {
    await openLobby(page, mount);
    await menuButton(page).click();
    await sections(page).getByRole('button', { name: 'Lyrics' }).click();

    await expect(sections(page).getByRole('button', { name: 'Lyrics' })).toHaveAttribute('aria-current', 'page');
    await expect(sections(page).getByRole('button', { name: 'People' })).not.toHaveAttribute('aria-current', 'page');
    await expect(menu(page).getByRole('heading', { name: 'Lyrics' })).toBeVisible();
    await expect(menu(page).getByRole('group', { name: 'Lyrics ticker font size' })).toBeVisible();
  });

  test('Help and About are sections too', async ({ mount, page }) => {
    await openLobby(page, mount);
    await menuButton(page).click();
    await sections(page).getByRole('button', { name: 'About' }).click();
    await expect(menu(page).getByRole('link', { name: 'Source on GitHub' })).toBeVisible();
    await sections(page).getByRole('button', { name: 'Help' }).click();
    await expect(menu(page).getByText(/pick a song and your part/i)).toBeVisible();
  });

  test('Esc closes it and focus returns to the Menu button', async ({ mount, page }) => {
    await openLobby(page, mount);
    await menuButton(page).click();
    await sections(page).getByRole('button', { name: 'View' }).click();
    await page.keyboard.press('Escape');

    await expect(menu(page)).toHaveCount(0);
    await expect(menuButton(page)).toBeFocused();
  });

  test('the close button closes it, and the Menu button toggles it', async ({ mount, page }) => {
    await openLobby(page, mount);
    await menuButton(page).click();
    await menu(page).getByRole('button', { name: 'Close menu' }).click();
    await expect(menu(page)).toHaveCount(0);
    await expect(menuButton(page)).toBeFocused();

    await menuButton(page).click();
    await expect(menu(page)).toBeVisible();
    await menuButton(page).click();
    await expect(menu(page)).toHaveCount(0);
  });

  test('back closes the panel; switching sidebar sections adds no history', async ({ mount, page }) => {
    // (Chromium caps history.length at 50, so count by going back instead.)
    await openLobby(page, mount);
    await menuButton(page).click();
    await sections(page).getByRole('button', { name: 'Audio' }).click();
    await sections(page).getByRole('button', { name: 'View' }).click();

    await page.goBack();
    await expect(menu(page)).toHaveCount(0);
  });

  test('closing in the app unwinds its history entry, so back does nothing odd', async ({ mount, page }) => {
    await openLobby(page, mount);
    await menuButton(page).click();
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (history.state as { stsMenu?: unknown } | null)?.stsMenu ?? null)).toBeNull();
  });

  test('stays open when the host starts playback, so the tab can be watched', async ({ mount, page }) => {
    await openLobby(page, mount);
    await menuButton(page).click();
    await page.getByRole('button', { name: 'Start' }).click();
    await expect(menu(page)).toBeVisible();
  });

  test('opening Song & part closes it', async ({ mount, page }) => {
    await openLobby(page, mount);
    await menuButton(page).click();
    await page.getByRole('button', { name: 'Song & part' }).click();
    await expect(menu(page)).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Song & part' })).toBeVisible();
  });
});

test.describe('phone full page', () => {
  // F041 (feedback-code-audit-2026-11-28-0502): the phone page is a native
  // <dialog>, like Modal.svelte, shown with show() rather than showModal()
  // (showModal's top layer would cover the body-portaled Tooltip).
  test('is a native <dialog>, open non-modally; Esc from inside a section closes it, unwinds history and refocuses the Menu button', async ({ mount, page }) => {
    await openLobby(page, mount, PHONE);
    await menuButton(page).click();

    const native = await menu(page).evaluate((el) => ({ tag: el.tagName, open: (el as HTMLDialogElement).open, modal: el.matches(':modal') }));
    expect(native).toEqual({ tag: 'DIALOG', open: true, modal: false });
    // ui.md Menu: the phone page still says it's modal and traps focus.
    await expect(menu(page)).toHaveAttribute('aria-modal', 'true');

    await sections(page).getByRole('button', { name: 'Playback' }).click();
    const heading = menu(page).getByRole('heading', { name: 'Playback' });
    await expect(heading).toBeFocused();
    await heading.press('Escape');

    await expect(menu(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (history.state as { stsMenu?: unknown } | null)?.stsMenu ?? null)).toBeNull();
    await expect(menuButton(page)).toBeFocused();
  });

  test('opens as a list of sections covering the whole screen, Bar included', async ({ mount, page }) => {
    await openLobby(page, mount, PHONE);
    await menuButton(page).click();

    await expect(menu(page)).toHaveAttribute('aria-modal', 'true');
    const names = await sections(page).getByRole('button').allTextContents();
    expect(names.map((n) => n.trim())).toEqual(['People', 'Playback', 'View', 'Lyrics', 'Audio', 'Help', 'About']);
    // A list only: no section content yet.
    await expect(menu(page).getByRole('heading', { name: 'People' })).toHaveCount(0);

    const box = (await menu(page).boundingBox())!;
    expect(box).toMatchObject({ x: 0, y: 0, width: PHONE.width, height: PHONE.height });
    // Above the Bar.
    const coversBar = await page.evaluate(() => {
      const bar = document.querySelector('.bar-wrap')!.getBoundingClientRect();
      const hit = document.elementFromPoint(bar.left + bar.width / 2, bar.top + bar.height / 2);
      return !!hit?.closest('#app-menu');
    });
    expect(coversBar).toBe(true);
  });

  test('a section opens as its own page with a back arrow; focus follows', async ({ mount, page }) => {
    await openLobby(page, mount, PHONE);
    await menuButton(page).click();
    await sections(page).getByRole('button', { name: 'View' }).click();

    const heading = menu(page).getByRole('heading', { name: 'View' });
    await expect(heading).toBeFocused();
    await expect(sections(page)).toHaveCount(0);
    await expect(menu(page).getByRole('combobox', { name: 'Theme' })).toBeVisible();

    await menu(page).getByRole('button', { name: 'Back to menu' }).click();
    await expect(sections(page)).toBeVisible();
    await expect(sections(page).getByRole('button', { name: 'View' })).toBeFocused();
  });

  test('the system back gesture goes from a section to the list, then closes', async ({ mount, page }) => {
    await openLobby(page, mount, PHONE);
    await menuButton(page).click();
    await sections(page).getByRole('button', { name: 'Audio' }).click();
    await expect(menu(page).getByRole('heading', { name: 'Audio' })).toBeVisible();

    await page.goBack();
    await expect(sections(page)).toBeVisible();
    await expect(menu(page).getByRole('heading', { name: 'Audio' })).toHaveCount(0);

    await page.goBack();
    await expect(menu(page)).toHaveCount(0);
    await expect(menuButton(page)).toBeFocused();
  });

  test('closing from inside a section unwinds both history entries', async ({ mount, page }) => {
    await openLobby(page, mount, PHONE);
    await menuButton(page).click();
    await sections(page).getByRole('button', { name: 'Lyrics' }).click();
    await menu(page).getByRole('button', { name: 'Close menu' }).click();
    await expect(menu(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (history.state as { stsMenu?: unknown } | null)?.stsMenu ?? null)).toBeNull();
    // A fresh open is one entry again: a single back closes it.
    await menuButton(page).click();
    await expect(sections(page)).toBeVisible();
    await page.goBack();
    await expect(menu(page)).toHaveCount(0);
  });

  test('traps focus inside the page', async ({ mount, page }) => {
    await openLobby(page, mount, PHONE);
    await menuButton(page).click();
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('#app-menu'))).toBe(true);
    }
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('#app-menu'))).toBe(true);
    }
  });

  test('Esc closes it from a section', async ({ mount, page }) => {
    await openLobby(page, mount, PHONE);
    await menuButton(page).click();
    await sections(page).getByRole('button', { name: 'People' }).click();
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await expect(menuButton(page)).toBeFocused();
  });
});

test('leaving the session any other way closes the Menu for good', async ({ mount, page }) => {
  await openLobby(page, mount);
  await menuButton(page).click();
  await expect(menu(page)).toBeVisible();
  // Removed by the host, or a stale session: straight to Landing.
  await page.evaluate(() =>
    (window as unknown as { __clientStore: { update: (fn: (s: object) => object) => void } }).__clientStore.update((s) => ({ ...s, view: 'landing', session: null })),
  );
  await expect(menu(page)).toHaveCount(0);
  await setStore(page, 'lobby', session('lobby'));
  await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(menu(page)).toHaveCount(0);
});

test('the Song & part picker auto-opening closes the Menu', async ({ mount, page }) => {
  await page.setViewportSize(PHONE);
  await mount(AppHarness);
  const s = session('lobby', { selectedSong: null });
  await setStore(page, 'lobby', s, 'bob');
  await expect(page.getByRole('dialog', { name: 'Song & part' })).toBeVisible();
  // The Bar stays usable above the picker; the phone Menu covers it.
  await menuButton(page).click();
  await expect(menu(page)).toBeVisible();
  // The host picks a song: Bob now needs a part, and the picker must show.
  await setStore(page, 'lobby', { ...s, selectedSong: 'creep', participants: s.participants.map((p) => ({ ...p, selectedPart: null, readiness: 'no-part' as const })) }, 'bob');
  await expect(menu(page)).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Song & part' })).toBeVisible();
});

test.describe('Leave session', () => {
  for (const size of [DESKTOP, PHONE]) {
    test(`lives in the Menu, not the Bar (${size.width}px)`, async ({ mount, page }) => {
      await openLobby(page, mount, size);
      await expect(page.locator('.bar-wrap').getByRole('button', { name: 'Leave session' })).toHaveCount(0);

      await menuButton(page).click();
      await menu(page).getByRole('button', { name: 'Leave session' }).click();

      const view = await page.evaluate(() => {
        let v = '';
        (window as unknown as { __clientStore: { subscribe: (fn: (s: { view: string }) => void) => () => void } }).__clientStore.subscribe((s) => (v = s.view))();
        return v;
      });
      expect(view).toBe('landing');
      await expect(menu(page)).toHaveCount(0);
    });
  }
});

test.describe('Settings › Lyrics: Show lyrics', () => {
  async function openLyrics(page: Page) {
    await menuButton(page).click();
    await sections(page).getByRole('button', { name: 'Lyrics' }).click();
  }

  test('the Bar has no lyrics toggle any more', async ({ mount, page }) => {
    await openLobby(page, mount);
    await expect(page.getByRole('button', { name: /Toggle lyrics/ })).toHaveCount(0);
  });

  test('turning it off hides the ticker and its reserved space, and is remembered', async ({ mount, page }) => {
    await page.setViewportSize(DESKTOP);
    await mount(AppHarness);
    await setStore(page, 'playback', session('playback'));
    await page.waitForSelector('.lyrics-overlay');

    await openLyrics(page);
    const toggle = menu(page).getByRole('button', { name: 'Lyrics: On' });
    await expect(toggle).toBeEnabled();
    await toggle.click();

    await expect(menu(page).getByRole('button', { name: 'Lyrics: Off' })).toBeVisible();
    await expect(page.locator('.lyrics-overlay')).toBeHidden();
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('.engine-containers')!).paddingBottom)).toBe('0px');
    expect(await page.evaluate(() => localStorage.getItem('sync-tab-scroll:lyrics-visible'))).toBe('off');
  });

  test('a stored Off is applied when the tab loads', async ({ mount, page }) => {
    await page.setViewportSize(DESKTOP);
    // Stored by an earlier visit, before the app reads its preferences.
    await page.evaluate(() => localStorage.setItem('sync-tab-scroll:lyrics-visible', 'off'));
    await mount(AppHarness);
    await setStore(page, 'playback', session('playback'));
    await page.waitForSelector('.lyrics-overlay', { state: 'attached' });
    await page.waitForTimeout(300);
    await expect(page.locator('.lyrics-overlay')).toBeHidden();
    await openLyrics(page);
    await expect(menu(page).getByRole('button', { name: 'Lyrics: Off' })).toBeVisible();
  });

  test('disabled on the Lyrics part, with the reason as a hint', async ({ mount, page }) => {
    await openLobby(page, mount);
    await setStore(page, 'lobby', session('lobby', { participants: [{ ...session('lobby').participants[0], selectedPart: 'lyrics' }] }));
    await openLyrics(page);
    await expect(menu(page).getByRole('button', { name: /^Lyrics: / })).toBeDisabled();
    await expect(menu(page).getByText('The Lyrics part shows the full lyric sheet instead.')).toBeVisible();
  });

  test('disabled for a song without a lyrics track, saying why', async ({ mount, page }) => {
    await page.setViewportSize(DESKTOP);
    await mount(AppHarness);
    await setStore(page, 'lobby', session('lobby'), 'p1', [{ ...song, lyricsTrackIndex: null }]);
    await openLyrics(page);
    await expect(menu(page).getByRole('button', { name: /^Lyrics: / })).toBeDisabled();
    await expect(menu(page).getByText('This song has no in-tab lyrics. Pick the Lyrics part to read them.')).toBeVisible();
  });

  test('reads Off and disables the ticker settings when there is no ticker (F006)', async ({ mount, page }) => {
    await page.setViewportSize(DESKTOP);
    await mount(AppHarness);
    await setStore(page, 'lobby', session('lobby'), 'p1', [{ ...song, lyricsTrackIndex: null }]);
    await openLyrics(page);
    // The stored preference is On (the default), but nothing would show.
    await expect(menu(page).getByRole('button', { name: 'Lyrics: Off' })).toBeDisabled();
    await expect(menu(page).getByRole('button', { name: 'Large' })).toBeDisabled();
    await expect(menu(page).getByRole('button', { name: /^Bar numbers: / })).toBeDisabled();
  });

  test('keeps the ticker settings usable when there is a ticker', async ({ mount, page }) => {
    await openLobby(page, mount);
    await openLyrics(page);
    await expect(menu(page).getByRole('button', { name: 'Lyrics: On' })).toBeEnabled();
    await expect(menu(page).getByRole('button', { name: 'Large' })).toBeEnabled();
  });
});
