import { test, expect } from '@playwright/experimental-ct-svelte';
import PlaybackStripHarness from '../test-harness/PlaybackStripHarness.svelte';

/**
 * progress-strip-times-and-seek (ui.md Position strip). The harness builds
 * eight 4/4 bars at 120 bpm: 2 s a bar, 16 s in all, so tick 3840 is 0:02.
 */
const BAR = 3840;
const seeks = (page: import('@playwright/test').Page) => page.evaluate(() => (window as unknown as { __stripSeeks: number[] }).__stripSeeks);

test('shows the current time at the fill and the song length at the right', async ({ mount }) => {
  const c = await mount(PlaybackStripHarness, { props: { tick: 2 * BAR } });
  await expect(c.getByTestId('strip-current')).toHaveText('0:04');
  await expect(c.getByTestId('strip-length')).toHaveText('0:16');
  const fill = await c.locator('.strip-track').evaluate((el) => getComputedStyle(el).getPropertyValue('--hazard-fill'));
  expect(Number(fill)).toBeCloseTo(0.25, 3);
});

test('shows the markers with their times only when set', async ({ mount }) => {
  const none = await mount(PlaybackStripHarness, { props: { tick: 0 } });
  await expect(none.getByTestId('strip-marker-start')).toHaveCount(0);
  await expect(none.getByTestId('strip-marker-stop')).toHaveCount(0);
  await none.unmount();

  const c = await mount(PlaybackStripHarness, { props: { tick: 0, startMarkerBar: 3, earlyStopTick: 6 * BAR + 1920 } });
  await expect(c.getByTestId('strip-marker-start')).toBeVisible();
  await expect(c.getByTestId('strip-chip-start')).toHaveText('0:04');
  await expect(c.getByTestId('strip-chip-stop')).toHaveText('0:13');
});

test('a host hover previews the time, bar and beat of the nearest beat', async ({ mount, page }) => {
  const c = await mount(PlaybackStripHarness, { props: { seekable: true } });
  const box = (await c.getByRole('slider', { name: 'Song position' }).boundingBox())!;
  // 5.1 s of 16 s: the nearest beat is 5.0 s, bar 3 beat 3.
  await page.mouse.move(box.x + box.width * (5.1 / 16), box.y + box.height / 2);
  await expect(c.getByTestId('strip-preview')).toHaveText('0:05 · bar 3 beat 3');
});

test('a host click while paused seeks to the snapped beat', async ({ mount, page }) => {
  const c = await mount(PlaybackStripHarness, { props: { seekable: true } });
  const box = (await c.getByRole('slider', { name: 'Song position' }).boundingBox())!;
  await page.mouse.click(box.x + box.width * (5.1 / 16), box.y + box.height / 2);
  expect(await seeks(page)).toEqual([2 * BAR + 2 * 960]);
});

test('a non-host click, or a host click while running, does nothing', async ({ mount, page }) => {
  const member = await mount(PlaybackStripHarness, { props: { seekable: false } });
  let box = (await member.getByRole('progressbar', { name: 'Song position' }).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(member.getByTestId('strip-preview')).toHaveCount(0);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  // Checked before the unmount: each mount starts a new list of seeks.
  expect(await seeks(page)).toEqual([]);
  await member.unmount();

  const running = await mount(PlaybackStripHarness, { props: { seekable: true, running: true } });
  box = (await running.getByRole('slider', { name: 'Song position' }).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect(await seeks(page)).toEqual([]);
});

test('a drag previews and seeks once, on release', async ({ mount, page }) => {
  const c = await mount(PlaybackStripHarness, { props: { seekable: true } });
  const box = (await c.getByRole('slider', { name: 'Song position' }).boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.1, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, y, { steps: 5 });
  await page.mouse.move(box.x + box.width * (12.05 / 16), y, { steps: 5 });
  await expect(c.getByTestId('strip-preview')).toHaveText('0:12 · bar 7 beat 1');
  expect(await seeks(page)).toEqual([]);
  await page.mouse.up();
  expect(await seeks(page)).toEqual([6 * BAR]);
});

test('roles and spoken values: a slider for the host, disabled while running; a progressbar for everyone else', async ({ mount }) => {
  const host = await mount(PlaybackStripHarness, { props: { seekable: true, tick: BAR + 10 } });
  const slider = host.getByRole('slider', { name: 'Song position' });
  await expect(slider).toHaveAttribute('aria-valuetext', '0:02 of 0:16, bar 2 beat 1');
  await expect(slider).toHaveAttribute('aria-valuemin', '0');
  await expect(slider).toHaveAttribute('aria-valuemax', '16');
  await expect(slider).toHaveAttribute('aria-valuenow', '2');
  await expect(slider).toHaveAttribute('tabindex', '0');
  await expect(slider).not.toHaveAttribute('aria-disabled', 'true');
  await host.update({ props: { running: true } });
  await expect(slider).toHaveAttribute('aria-disabled', 'true');
  await host.unmount();

  const member = await mount(PlaybackStripHarness, { props: { tick: 3 * BAR } });
  await expect(member.getByRole('progressbar', { name: 'Song position' })).toHaveAttribute('aria-valuetext', '0:06 of 0:16, bar 4 beat 1');
  await expect(member.getByRole('slider')).toHaveCount(0);
});

test('a repeated bar’s preview names its pass', async ({ mount, page }) => {
  const c = await mount(PlaybackStripHarness, { props: { seekable: true, order: [1, 2, 1, 2] } });
  const box = (await c.getByRole('slider', { name: 'Song position' }).boundingBox())!;
  await page.mouse.move(box.x + box.width * (4.05 / 8), box.y + box.height / 2);
  await expect(c.getByTestId('strip-preview')).toHaveText('0:04 · bar 1 beat 1 (pass 2)');
});

test('a preview is dropped when playback starts', async ({ mount, page }) => {
  const c = await mount(PlaybackStripHarness, { props: { seekable: true } });
  const box = (await c.getByRole('slider', { name: 'Song position' }).boundingBox())!;
  await page.mouse.move(box.x + box.width * (5.1 / 16), box.y + box.height / 2);
  await expect(c.getByTestId('strip-preview')).toBeVisible();
  await c.update({ props: { running: true } });
  await expect(c.getByTestId('strip-preview')).toHaveCount(0);
  await expect(c.locator('.strip-ghost')).toHaveCount(0);
});

/**
 * Touch (ui.md Position strip): a tap seeks; the preview shows only while a
 * finger is down, since touch has no hover. Driven with real touch input
 * (CDP `Input.dispatchTouchEvent`), so the strip gets the browser's own
 * `pointerType: 'touch'` events, pointer capture and `pointercancel`.
 */
test.describe('touch', () => {
  test.use({ hasTouch: true });

  async function touch(page: import('@playwright/test').Page) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', point?: { x: number; y: number }) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ x: Math.round(point.x), y: Math.round(point.y) }] : [] });
    return { down: (x: number, y: number) => send('touchStart', { x, y }), move: (x: number, y: number) => send('touchMove', { x, y }), up: () => send('touchEnd'), cancel: () => send('touchCancel') };
  }

  test('a tap seeks to the snapped beat and leaves no preview', async ({ mount, page }) => {
    const c = await mount(PlaybackStripHarness, { props: { seekable: true } });
    const box = (await c.getByRole('slider', { name: 'Song position' }).boundingBox())!;
    await page.touchscreen.tap(box.x + box.width * (5.1 / 16), box.y + box.height / 2);
    await expect.poll(() => seeks(page)).toEqual([2 * BAR + 2 * 960]);
    await expect(c.getByTestId('strip-preview')).toHaveCount(0);
  });

  test('a touch previews only while pressed, follows a drag, and seeks once on release', async ({ mount, page }) => {
    const c = await mount(PlaybackStripHarness, { props: { seekable: true } });
    const box = (await c.getByRole('slider', { name: 'Song position' }).boundingBox())!;
    const y = box.y + box.height / 2;
    const finger = await touch(page);
    await finger.down(box.x + box.width * (5.1 / 16), y);
    await expect(c.getByTestId('strip-preview')).toHaveText('0:05 · bar 3 beat 3');
    await finger.move(box.x + box.width * (12.05 / 16), y);
    await expect(c.getByTestId('strip-preview')).toHaveText('0:12 · bar 7 beat 1');
    expect(await seeks(page)).toEqual([]);
    await finger.up();
    await expect(c.getByTestId('strip-preview')).toHaveCount(0);
    expect(await seeks(page)).toEqual([6 * BAR]);
  });

  test('a canceled touch clears the preview without seeking', async ({ mount, page }) => {
    const c = await mount(PlaybackStripHarness, { props: { seekable: true } });
    const box = (await c.getByRole('slider', { name: 'Song position' }).boundingBox())!;
    const finger = await touch(page);
    await finger.down(box.x + box.width * (5.1 / 16), box.y + box.height / 2);
    await expect(c.getByTestId('strip-preview')).toBeVisible();
    await finger.cancel();
    await expect(c.getByTestId('strip-preview')).toHaveCount(0);
    expect(await seeks(page)).toEqual([]);
  });
});
