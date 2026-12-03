import { writable } from 'svelte/store';

/**
 * Counts the host's own seeks by a click on the tab. The value means
 * nothing; a change tells App.svelte that the cursor was moved by hand, so
 * a run of arrow presses ends there (ui.md Arrow keys). A narrow store of
 * its own (constitution Principle I). Its one writer is
 * session-sync-binding.ts.
 */
export const hostTabSeeks = writable(0);
