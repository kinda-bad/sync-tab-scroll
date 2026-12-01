import type { ViewState } from '../session/store';

/**
 * When App.svelte's overlays (the Song & part modal, the Menu) open or
 * close on their own, as plain rules (moved out of App.svelte, constitution
 * Principle III). App.svelte owns the open/closed state and applies them.
 */

/**
 * Song & part selection lives in a modal (ui.md Lobby View), auto-opened
 * whenever the song or this participant's part is missing — in the Lobby
 * only: once playback starts every participant necessarily has a part.
 * App.svelte opens it once per song while this holds; once the user
 * dismisses it, it stays closed until they reopen it from the Bar, so no
 * modal permanently traps the user (a Bar control must stay reachable).
 * A dismissal holds only for the song it was made on
 * (songPartDismissalScope below).
 */
export function songPartAutoOpens({ view, selectedSong, hasPart }: { view: ViewState; selectedSong: string | null; hasPart: boolean }): boolean {
  return view === 'lobby' && (!selectedSong || !hasPart);
}

/**
 * What a Song & part dismissal applies to: the current song in the current
 * session. When the host changes song (which clears everyone's part) or the
 * participant ends up in another session, the scope changes and the picker
 * may open by itself again. `null` with no session (Landing), where App.svelte
 * forgets the dismissal, so rejoining even the same code starts fresh.
 */
export function songPartDismissalScope({ sessionCode, selectedSong }: { sessionCode: string | null; selectedSong: string | null }): string | null {
  return sessionCode === null ? null : `${sessionCode}/${selectedSong ?? ''}`;
}

/**
 * Opening Song & part mid-song never stops or resets anything
 * (feedback-song-part-control-during-playb-dba8 F002), but a host opening it
 * while running pauses, so the band isn't racing on while they look;
 * closing doesn't resume. A non-host has no transport control.
 */
export function songPartOpenPauses({ isHost, view, running }: { isHost: boolean; view: ViewState; running: boolean }): boolean {
  return isHost && view === 'playback' && running;
}

/**
 * The Menu closes when Landing shows (it has no Bar, so no Menu, and
 * leaving without the Menu's own Leave session must not leave it set to
 * reopen on the next join), and when a start-negotiation modal needs the
 * screen (the phone Menu would cover it).
 */
export function menuMustClose({
  showBar,
  startConfirmationOpen,
  hostStartPendingOpen,
}: {
  showBar: boolean;
  startConfirmationOpen: boolean;
  hostStartPendingOpen: boolean;
}): boolean {
  return !showBar || startConfirmationOpen || hostStartPendingOpen;
}
