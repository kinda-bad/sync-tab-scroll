import type { AlphaTabApi } from '@coderline/alphatab';
import * as atLib from '@coderline/alphatab';
import { debounce } from '../debounce';

/** Scale bounds of the fit, relative to the scale the engine was built with. */
const MIN_SCALE_FACTOR = 0.6;
const MAX_SCALE_FACTOR = 3;
/** A scale change smaller than this is ignored, so a fit can't loop. */
const MIN_SCALE_CHANGE = 0.02;

/**
 * Keeps the horizontal view's one-line staff (feature horizontal-scroll-
 * view, ui.md) fitted to its band and its parked cursor on the playhead.
 * Returns the disposer, which the engine runs on teardown (constitution
 * Principle X).
 *
 * - **Cursor on the playhead while stopped.** After each render, and after
 *   every seek that isn't playback's own (the start marker's park,
 *   Spotlight, the host's click-to-seek), the sheet scrolls so the parked
 *   beat sits under the playhead. alphaTab itself only scrolls while
 *   playing. Two frames later, so alphaTab has moved its cursor to the new
 *   beat first (it does so on its own frame).
 * - **Staff fitted to the band, both ways.** On a phone in landscape the
 *   band is short, and a staff taller than it would need scrolling up and
 *   down; on a larger screen the staff grows to use the band instead of
 *   sitting small in the middle of it. Between 60% and 300% of the starting
 *   scale, re-fitted after each render and whenever the band resizes (a
 *   phone turned from portrait, where the engine is often built under the
 *   rotate prompt; alphaTab's horizontal layout doesn't re-render on a
 *   resize).
 */
export function fitHorizontalView(api: AlphaTabApi, tabScrollEl: HTMLElement): () => void {
  let disposed = false;

  const scrollToCursorSoon = () =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!disposed) api.scrollToCursor();
      }),
    );

  const baseScale = api.settings.display.scale;
  const minScale = baseScale * MIN_SCALE_FACTOR;
  const maxScale = baseScale * MAX_SCALE_FACTOR;
  const fitStaffToBand = () => {
    if (disposed) return;
    const staffHeight = api.canvasElement.height;
    const room = tabScrollEl.clientHeight;
    if (staffHeight <= 0 || room <= 0) return;
    const current = api.settings.display.scale;
    const scale = Math.min(maxScale, Math.max(minScale, current * (room / staffHeight) * 0.98));
    if (Math.abs(scale - current) < MIN_SCALE_CHANGE) return;
    api.settings.display.scale = scale;
    api.updateSettings();
    api.render();
  };

  const onSeek = (e: atLib.synth.PositionChangedEventArgs) => {
    if (e.isSeek && api.playerState !== atLib.synth.PlayerState.Playing) scrollToCursorSoon();
  };

  api.postRenderFinished.on(scrollToCursorSoon);
  api.postRenderFinished.on(fitStaffToBand);
  api.playerPositionChanged.on(onSeek);
  const refitOnResize = debounce(fitStaffToBand, 150);
  const bandObserver = new ResizeObserver(() => refitOnResize());
  bandObserver.observe(tabScrollEl);

  return () => {
    disposed = true;
    bandObserver.disconnect();
    api.postRenderFinished.off(scrollToCursorSoon);
    api.postRenderFinished.off(fitStaffToBand);
    api.playerPositionChanged.off(onSeek);
  };
}
