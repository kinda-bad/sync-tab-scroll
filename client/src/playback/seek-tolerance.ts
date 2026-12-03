/**
 * How far a tick may sit from one this client just assigned and still count
 * as that tick: alphaTab's worker settles an assigned `tickPosition` near,
 * not on, the value (set 1920, reads back 1921). Four users:
 * - session-sync-binding.ts: a seek event this close to the tick the client
 *   just assigned is that assignment's echo, not a host click (and a server
 *   tick this close to a held click is its echo).
 * - arrow-seek-target.ts: a cursor this close to a bar's start is "at the
 *   bar's start", not mid-bar.
 * - ui/arrow-seek.ts: a position report this close to an earlier target of a
 *   run of arrow presses is that target's late report, not a new position.
 * - beat-clock.ts `countInAt`: a start this close after a beat counts as on
 *   the beat.
 */
export const PROGRAMMATIC_SEEK_TOLERANCE_TICKS = 10;
