import { test, expect } from '@playwright/experimental-ct-svelte';
import type { Page } from '@playwright/test';
import type { Session } from '@sync-tab-scroll/shared';
import AppHarness from '../test-harness/AppHarness.svelte';
import { participant, routeFixtures, session, setSession, setStore } from '../test-harness/app-fixtures';

// menu-consolidation (user, 2026-11-28): toasts when the Lobby status or a
// shared setting changes, in addition to the Bar's status line. Never for
// your own change; bursts coalesce; same-kind toasts replace each other.

test.beforeEach(async ({ page }) => {
  await routeFixtures(page);
});

const toasts = (page: Page) => page.getByRole('status').filter({ has: page.locator('.toast') }).locator('.toast');

function threeOf(over: Partial<Session> = {}): Session {
  return session('lobby', {
    participants: [
      participant('p1', { displayName: 'Alice', role: 'host', readiness: 'ready' }),
      participant('bob'),
      participant('carol'),
      participant('dave'),
    ],
    ...over,
  });
}

function ready(s: Session, ids: string[]): Session {
  return { ...s, participants: s.participants.map((p) => (ids.includes(p.id) ? { ...p, readiness: 'ready' as const } : p)) };
}

test('the toast region is a polite live region', async ({ mount, page }) => {
  await mount(AppHarness);
  await expect(page.locator('.toasts')).toHaveAttribute('aria-live', 'polite');
});

test("another participant's ready shows a toast", async ({ mount, page }) => {
  await mount(AppHarness);
  const s = threeOf();
  await setStore(page, 'lobby', s, 'carol');
  await setSession(page, ready(s, ['bob']));
  await expect(toasts(page)).toHaveText(['Bob is ready']);
});

test('your own ready shows no toast', async ({ mount, page }) => {
  await mount(AppHarness);
  const s = threeOf();
  await setStore(page, 'lobby', s, 'carol');
  await setSession(page, ready(s, ['carol']));
  await page.waitForTimeout(300);
  await expect(toasts(page)).toHaveCount(0);
});

test('a burst of readies coalesces into one count toast', async ({ mount, page }) => {
  await mount(AppHarness);
  const s = threeOf();
  await setStore(page, 'lobby', s, 'carol');
  await setSession(page, ready(s, ['bob']));
  await setSession(page, ready(s, ['bob', 'dave']));
  await expect(toasts(page)).toHaveText(['3 of 4 ready']);
});

test('a host shared-setting change toasts non-hosts, not the host', async ({ mount, page }) => {
  await mount(AppHarness);
  const s = session('lobby');
  await setStore(page, 'lobby', s, 'bob');
  await setSession(page, { ...s, countInEnabled: true });
  await expect(toasts(page)).toHaveText(['Host turned the count-in on']);
});

test('the host sees no toast for their own shared-setting change', async ({ mount, page }) => {
  await mount(AppHarness);
  const s = session('lobby');
  await setStore(page, 'lobby', s, 'p1');
  await setSession(page, { ...s, countInEnabled: true, startMarkerBar: 3 });
  await page.waitForTimeout(300);
  await expect(toasts(page)).toHaveCount(0);
});

test('a toast stays visible beside the open desktop Menu', async ({ mount, page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await mount(AppHarness);
  const s = session('lobby');
  await setStore(page, 'lobby', s, 'bob');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await setSession(page, { ...s, startMarkerBar: 3 });
  const toast = toasts(page).first();
  await expect(toast).toHaveText('Host set the start marker to bar 3');
  const onTop = await toast.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && el.contains(hit);
  });
  expect(onTop).toBe(true);
});
