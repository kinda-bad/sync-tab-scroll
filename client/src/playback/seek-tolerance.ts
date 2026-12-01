/**
 * How far a tick may sit from one this client just assigned and still count
 * as that tick: alphaTab's worker settles an assigned `tickPosition` near,
 * not on, the value (set 1920, reads back 1921). Used to recognize a seek's
 * own echo (session-sync-binding.ts) and to tell "at a bar's start" from
 * "mid-bar" for the arrow keys (arrow-seek-target.ts).
 */
export const PROGRAMMATIC_SEEK_TOLERANCE_TICKS = 10;
