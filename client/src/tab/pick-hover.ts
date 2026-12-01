import type { AlphaTabApi } from '@coderline/alphatab';
import { barOfBeat } from '../playback/bar-tick';
import { measurePick } from '../playback/measure-pick';

/**
 * The hover highlight of a pick from the tab (pick-measure-from-tab, ui.md
 * "Pick from the tab"): while a pick is active, the bar a click would pick
 * is outlined under a mouse or pen. alphaTab reports beats under the
 * pointer only while a button is held (`beatMouseMove`), and its own
 * selection highlight belongs to playback-range selection, so this is a
 * small overlay of our own placed from alphaTab's bounds lookup
 * (constitution Principle V). It sits inside the tab container, so it
 * scrolls with the sheet in both views.
 *
 * The pointer listeners exist only while a pick is active; the returned
 * disposer removes them, the highlight and the store subscription
 * (Principle X).
 */
export function installPickHover(api: AlphaTabApi, container: HTMLElement): () => void {
  let highlight: HTMLElement | null = null;
  let listening = false;

  const hide = () => {
    highlight?.remove();
    highlight = null;
  };

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return hide();
    const surface = container.querySelector<HTMLElement>('.at-surface');
    const lookup = api.boundsLookup;
    if (!surface || !lookup) return hide();
    const s = surface.getBoundingClientRect();
    const beat = lookup.getBeatAtPos(event.clientX - s.left, event.clientY - s.top);
    const bounds = beat ? lookup.findMasterBarByIndex(barOfBeat(beat) - 1)?.visualBounds : null;
    if (!bounds) return hide();
    if (!highlight) {
      highlight = document.createElement('div');
      highlight.className = 'pick-hover';
      highlight.setAttribute('aria-hidden', 'true');
      container.appendChild(highlight);
    }
    // Relative to the container (alphaTab makes it the positioning context),
    // wherever the surface sits inside it.
    const c = container.getBoundingClientRect();
    highlight.style.left = `${s.left - c.left - container.clientLeft + bounds.x}px`;
    highlight.style.top = `${s.top - c.top - container.clientTop + bounds.y}px`;
    highlight.style.width = `${bounds.w}px`;
    highlight.style.height = `${bounds.h}px`;
  };

  const listen = (on: boolean) => {
    if (on === listening) return;
    listening = on;
    if (on) {
      container.addEventListener('pointermove', onPointerMove);
      container.addEventListener('pointerleave', hide);
    } else {
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerleave', hide);
      hide();
    }
  };

  const unsubscribe = measurePick.subscribe((pick) => listen(pick !== null));
  return () => {
    unsubscribe();
    listen(false);
  };
}
