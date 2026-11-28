import { test, expect, devices } from '@playwright/test';
import {
  createSessionAsHost,
  expectNoHorizontalOverflow,
  readStoredSession,
  sendAsParticipant,
} from './helpers';

/**
 * Phone-width layout invariant (plan-worktree-ui-improvements T001): no
 * view or open modal may require horizontal scrolling on a phone.
 *
 * Mobile emulation (not just a narrow desktop viewport) is required:
 * desktop Chromium ignores <meta name="viewport"> entirely, so a plain
 * 390×844 desktop window would never exercise the meta tag T002 adds —
 * `devices['iPhone 13']` sets isMobile, which is what makes the meta tag
 * (and its absence) observable. Chromium still runs these tests; the
 * device descriptor only supplies context options.
 */
test.use({
  ...devices['iPhone 13'],
  // iPhone 13's descriptor prefers WebKit; this project runs Chromium.
  defaultBrowserType: 'chromium',
});

test('landing chooser and create form fit a phone screen', async ({ page }) => {
  await page.goto('http://localhost:6001/');
  await expect(page.getByRole('button', { name: 'Create a session' })).toBeVisible();
  await expectNoHorizontalOverflow(page, 'landing chooser');

  await page.getByRole('button', { name: 'Create a session' }).click();
  await expect(page.getByPlaceholder('Musician')).toBeVisible();
  await expectNoHorizontalOverflow(page, 'landing create form');
});

test('lobby with song/part modal, then settings modal, fits a phone screen', async ({ page }) => {
  await createSessionAsHost(page, 'Host');

  // The song/part modal auto-opens (forced open) until song + part are set.
  await expect(page.getByRole('button', { name: 'Select' }).first()).toBeVisible();
  await expectNoHorizontalOverflow(page, 'lobby with song/part modal open');

  await page.getByRole('listitem').filter({ hasText: 'Synthetic Test Song' }).getByRole('button', { name: 'Select' }).click(); // pick the song
  await page.getByRole('button', { name: 'Select' }).first().click(); // pick the (only) instrument part — auto-closes the modal
  await expect(page.getByRole('dialog', { name: 'Song & part' })).not.toBeVisible();
  await expectNoHorizontalOverflow(page, 'lobby, no modal');

  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
  await expectNoHorizontalOverflow(page, 'lobby with the Menu open');
  await page.getByRole('button', { name: 'People', exact: true }).click();
  await expectNoHorizontalOverflow(page, 'lobby with the Menu on People');
});

test('narrow (360px): lobby, member settings modal, error toast fit', async ({ page, browser }) => {
  await createSessionAsHost(page, 'Host');
  await page.getByRole('listitem').filter({ hasText: 'Synthetic Test Song' }).getByRole('button', { name: 'Select' }).click(); // pick the song
  await page.getByRole('button', { name: 'Select' }).first().click(); // pick the (only) instrument part — auto-closes the modal
  await expect(page.getByRole('dialog', { name: 'Song & part' })).not.toBeVisible();
  const code = (await page.getByRole('button', { name: /Copy join code/ }).getAttribute('aria-label'))?.match(/[A-Z2-9]{4}$/)?.[0];
  if (!code) throw new Error('no join code visible');

  // A member on a narrower (360px) phone: the participants list now has two
  // rows, and the member's own row carries the longest control in the app
  // ("Request to become host").
  const context = await browser.newContext({
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
  });
  const member = await context.newPage();
  await member.goto('http://localhost:6001/');
  await member.getByRole('button', { name: 'Join a session' }).click();
  await member.getByPlaceholder('Musician').fill('Member with a long name');
  await member.getByLabel('Session code').fill(code);
  await member.getByRole('button', { name: 'Join' }).click();

  // Song/part modal (part picker) is forced open for the member.
  await expect(member.getByRole('button', { name: 'Select' }).first()).toBeVisible();
  await expectNoHorizontalOverflow(member, '360px member: song/part modal');
  await member.getByRole('button', { name: 'Select' }).first().click(); // pick a part — auto-closes the modal
  await expect(member.getByRole('dialog', { name: 'Song & part' })).not.toBeVisible();
  await expectNoHorizontalOverflow(member, '360px member: lobby');

  await member.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(member.getByRole('dialog', { name: 'Menu' })).toBeVisible();
  await member.getByRole('button', { name: 'People', exact: true }).click();
  await expectNoHorizontalOverflow(member, '360px member: Menu, People (participant rows)');
  await context.close();

  // Error toast at narrow width: a failed join surfaces a toast.
  const toastCtx = await browser.newContext({
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
  });
  const toastPage = await toastCtx.newPage();
  await toastPage.goto('http://localhost:6001/');
  await toastPage.getByRole('button', { name: 'Join a session' }).click();
  await toastPage.getByPlaceholder('Musician').fill('Nobody');
  await toastPage.getByLabel('Session code').fill('XXXX');
  await toastPage.getByRole('button', { name: 'Join' }).click();
  await expect(toastPage.locator('.toast').first()).toBeVisible({ timeout: 5_000 });
  await expectNoHorizontalOverflow(toastPage, '360px: error toast');
  await toastCtx.close();
});

test('playback view fits a phone screen', async ({ page }) => {
  await createSessionAsHost(page, 'Host');
  // The one fixture song whose lyrics live in the GP file: the in-tab lyrics
  // ticker toggled below is disabled for a song without a lyrics track.
  await page.getByRole('listitem').filter({ hasText: 'Lyrics In Tab Song' }).getByRole('button', { name: 'Select' }).click(); // pick the song
  await page.getByRole('button', { name: 'Select' }).first().click(); // pick the (only) instrument part — auto-closes the modal
  await expect(page.getByRole('dialog', { name: 'Song & part' })).not.toBeVisible();

  const session = await readStoredSession(page);
  await sendAsParticipant(session, { type: 'readiness-update', readiness: 'ready' });

  await expect(page.getByRole('button', { name: 'Start' })).toBeEnabled({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.locator('svg').first()).toBeVisible({ timeout: 15_000 });

  // The in-tab lyrics ticker strip is on by default and must also fit (it
  // clips/scrolls its own content programmatically — overflow:hidden — but
  // the strip itself must not widen the page).
  await expect(page.locator('.engine-containers')).not.toHaveClass(/lyrics-overlay-hidden/);
  await expect(page.locator('.lyrics-overlay-container')).toContainText('one');
  await expectNoHorizontalOverflow(page, 'playback view with lyrics ticker');

  // Turning the ticker off (Menu › Lyrics) collapses its strip; the tab
  // alone must fit too.
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'Lyrics', exact: true }).click();
  await page.getByRole('button', { name: 'Lyrics: On' }).click();
  await page.getByRole('button', { name: 'Close menu' }).click();
  await expect(page.locator('.engine-containers')).toHaveClass(/lyrics-overlay-hidden/);
  await expectNoHorizontalOverflow(page, 'playback view without lyrics ticker');
});

test('full-lyrics view (lyrics part) fits a phone screen', async ({ page }) => {
  await createSessionAsHost(page, 'Host');
  await page.getByRole('listitem').filter({ hasText: 'Synthetic Test Song' }).getByRole('button', { name: 'Select' }).click(); // pick the song
  await page.getByRole('button', { name: 'Select' }).last().click(); // Lyrics is the last part row — auto-closes the modal
  await expect(page.getByRole('dialog', { name: 'Song & part' })).not.toBeVisible();

  const session = await readStoredSession(page);
  await sendAsParticipant(session, { type: 'readiness-update', readiness: 'ready' });

  await expect(page.getByRole('button', { name: 'Start' })).toBeEnabled({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Start' }).click();
  await page.waitForTimeout(1000); // full-lyrics view renders no svg; give it a beat
  // Scoped to the tab canvas specifically, not the whole page — the bar's
  // icon-only controls render as inline <svg> too (tasks-bottom-bar-icons-
  // 47a6.md), so a page-wide `svg` count is no longer 0 even here.
  await expect(page.locator('.tab-container svg')).toHaveCount(0);

  await expectNoHorizontalOverflow(page, 'full-lyrics view');
});
