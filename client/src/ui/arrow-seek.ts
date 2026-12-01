import { ownsKey } from './owns-key';

/** What an arrow press asks the strip to do (ui.md Host controls, Arrow keys). */
export interface ArrowSeekAction {
  direction: 'left' | 'right';
  /** Shift: ignore the markers. */
  wholeSong: boolean;
}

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
