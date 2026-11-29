import type * as at from '@coderline/alphatab';

/**
 * The page (vertical) layout's scroll handler (feedback-prod-walkthrough-
 * 2026-11-28-4c03 F002). alphaTab 1.9.0's default `ScrollMode.Continuous`
 * handler scrolls each new row exactly to the top of its bounds, but a
 * row's section label ("Intro", "Refrain") is drawn a few pixels above
 * those bounds, and at desktop scale the bar number sits right at the edge.
 * On load that left bar 1's label cut off at the top of the page with the
 * cursor parked on it, and during playback each row's label was clipped as
 * the row arrived.
 *
 * This is alphaTab's handler (`VerticalContinuousScrollHandler` on its
 * `BasicScrollHandler`) with two changes: it aims at the row's own top
 * (`staffSystemBounds`, which equals the bar's top in a one-track layout
 * but is the safer reference), and it stops ROW_HEADROOM_PX short of it so
 * the label and bar number stay on screen. The once-per-row memo,
 * `forceScrollTo` and `player.scrollOffsetY` (the top lyrics strip's
 * offset) behave as before. Installed through alphaTab's public
 * `customScrollHandler` extension point (Principle V), as the horizontal
 * view's handler is.
 */
export const ROW_HEADROOM_PX = 24;

export function createVerticalScrollHandler(api: at.AlphaTabApi): at.IScrollHandler {
  let lastScroll = -1;

  function rowTop(beat: at.rendering.BeatBounds): number {
    const bar = beat.barBounds.masterBarBounds;
    return (bar.staffSystemBounds ?? bar).realBounds.y;
  }

  function scrollToBeat(beat: at.rendering.BeatBounds, force: boolean): void {
    const top = rowTop(beat);
    if (top === lastScroll && !force) return;
    lastScroll = top;
    const ui = api.uiFacade;
    const scroll = ui.getScrollContainer();
    const elementOffset = ui.getOffset(scroll, api.container);
    ui.scrollToY(scroll, Math.max(0, elementOffset.y + top + api.settings.player.scrollOffsetY - ROW_HEADROOM_PX), api.settings.player.scrollSpeed);
  }

  return {
    [Symbol.dispose]() {},
    forceScrollTo(beat: at.rendering.BeatBounds) {
      scrollToBeat(beat, true);
      lastScroll = -1;
    },
    onBeatCursorUpdating(startBeat) {
      scrollToBeat(startBeat, false);
    },
  };
}
