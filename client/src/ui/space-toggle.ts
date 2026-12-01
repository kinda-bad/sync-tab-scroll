import type { ViewState } from '../session/store';

/** What Space does: the Bar transport control it stands for, or nothing. */
export type SpaceAction = 'start' | 'pause' | 'resume' | null;

/**
 * Space is the host's transport key (ui.md Bar, owner request 2026-11-30):
 * in the Lobby it starts, as Start does (only once a song is selected, when
 * Start is enabled); in Playback it pauses or resumes. It stays out of the
 * way of typing (a text field, a select, an editable element) and of an open
 * dialog (a modal or the Menu, all native <dialog>s), and ignores a held
 * key's repeats and any modifier. A focused Bar button doesn't stop it:
 * after clicking, say, Song & part, Space still pauses instead of
 * activating that button again.
 */
export function spaceAction(
  event: Pick<KeyboardEvent, 'code' | 'key' | 'repeat' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'target'>,
  { isHost, view, running, songSelected, dialogOpen }: { isHost: boolean; view: ViewState; running: boolean; songSelected: boolean; dialogOpen: boolean },
): SpaceAction {
  if (event.code !== 'Space' && event.key !== ' ') return null;
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  if (!isHost || dialogOpen || isTextEntry(event.target)) return null;
  if (view === 'lobby') return songSelected ? 'start' : null;
  if (view === 'playback') return running ? 'pause' : 'resume';
  return null;
}

function isTextEntry(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    // Only inputs Space would type into or toggle; a button-like input acts like a button.
    return !['button', 'submit', 'reset', 'image'].includes(target.type);
  }
  return false;
}
