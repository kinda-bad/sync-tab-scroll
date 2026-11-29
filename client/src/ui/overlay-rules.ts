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
 * App.svelte opens it once per song while this holds, and never again
 * after the user dismisses it until they reopen it from the Bar, so no
 * modal permanently traps the user (a Bar control must stay reachable).
 */
export function songPartAutoOpens({ view, selectedSong, hasPart }: { view: ViewState; selectedSong: string | null; hasPart: boolean }): boolean {
  return view === 'lobby' && (!selectedSong || !hasPart);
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
