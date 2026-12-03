import type { ArrowSeekRequest } from '../playback/arrow-seek-target';
import { PROGRAMMATIC_SEEK_TOLERANCE_TICKS } from '../playback/seek-tolerance';
import { ownsKey } from './owns-key';

/** What an arrow press asks for (ui.md Host controls, Arrow keys): the key's half of an `ArrowSeekRequest`. */
export type ArrowSeekAction = Pick<ArrowSeekRequest, 'direction' | 'wholeSong'>;

/** When the arrows may seek: the host, not running, a loaded song, and nothing modal over the page. */
export interface ArrowSeekContext {
  isHost: boolean;
  running: boolean;
  /** This device has the song's bar map. */
  hasMap: boolean;
  /** A modal (Modal.svelte's `dialog.modal-backdrop`) is open. */
  modalOpen: boolean;
  /** The phone Menu page (the Menu `dialog` with `aria-modal`) is open; the desktop panel doesn't count. */
  phoneMenuOpen: boolean;
  /** A pick from the tab is active (pick-measure-from-tab): the arrows don't seek. */
  picking: boolean;
}

/**
 * The arrow keys seek by bar for the host while paused or stopped
 * (progress-strip-times-and-seek, ui.md Arrow keys), anywhere on the page:
 * Left/Right, with Shift for the whole song. Alt, Ctrl and Meta are left to
 * the browser (Alt+Left is Back, Cmd+Left is line start). A held key's
 * repeats step on, unlike Space. Nothing happens where the focused element
 * uses the arrows itself (`ownsKey`), or under a modal or the phone Menu
 * page, or during a pick from the tab; the desktop Menu panel is not modal,
 * so it doesn't block them.
 */
export function arrowSeekAction(
  event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey' | 'target'>,
  { isHost, running, hasMap, modalOpen, phoneMenuOpen, picking }: ArrowSeekContext,
): ArrowSeekAction | null {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return null;
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  if (!isHost || running || !hasMap || modalOpen || phoneMenuOpen || picking) return null;
  if (ownsKey(event.target, event.key)) return null;
  return { direction: event.key === 'ArrowLeft' ? 'left' : 'right', wholeSong: event.shiftKey };
}

/** The arrow presses in a row: where the position was before the first, and each press's target, oldest first. */
export interface ArrowChain {
  startedAt: number;
  targets: number[];
}

/**
 * The chain the next arrow step belongs to (ui.md Arrow keys: a held key walks bar
 * by bar). alphaTab reports an assigned position late, so during quick
 * presses the position can still read where the chain started, or any
 * earlier target in it; then the step continues the chain from its last
 * target. Any other position starts a new chain there.
 * The position alone can't tell a late report from a cursor that was put
 * back where the chain began, so the owner (App.svelte) also drops the chain
 * on a strip seek, on a host click on the tab and on a change of playback status, song, bar map, start
 * marker or Spotlight lobby cursor.
 */
export function arrowChainFor(chain: ArrowChain | null, position: number): ArrowChain {
  const stale =
    chain !== null &&
    chain.targets.length > 0 &&
    (position === chain.startedAt || chain.targets.some((t) => Math.abs(position - t) <= PROGRAMMATIC_SEEK_TOLERANCE_TICKS));
  return stale && chain ? chain : { startedAt: position, targets: [] };
}

/** The tick the next step starts from, given the chain `arrowChainFor` returns. */
export function arrowStepOrigin(chain: ArrowChain | null, position: number): number {
  const c = arrowChainFor(chain, position);
  return c.targets.length > 0 ? c.targets[c.targets.length - 1] : c.startedAt;
}
