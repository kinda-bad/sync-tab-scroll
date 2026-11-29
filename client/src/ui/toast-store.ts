import { writable } from 'svelte/store';

export interface Toast {
  id: number;
  message: string;
  /** Toasts sharing a key replace each other instead of stacking (session-toasts.ts). */
  key?: string;
}

export interface ToastOptions {
  key?: string;
  durationMs?: number;
}

const DEFAULT_DURATION_MS = 5000;

let nextId = 0;

function createToastStore() {
  const { subscribe, update } = writable<Toast[]>([]);
  const timers = new Map<number, ReturnType<typeof setTimeout>>();

  function push(message: string, options: ToastOptions = {}): void {
    const { key, durationMs = DEFAULT_DURATION_MS } = options;
    let id = nextId++;
    update((toasts) => {
      const existing = key === undefined ? undefined : toasts.find((t) => t.key === key);
      if (existing) {
        // Same slot, new text: the list doesn't jump, and a screen reader
        // hears the new message once.
        id = existing.id;
        clearTimeout(timers.get(id));
        return toasts.map((t) => (t.id === id ? { id, message, key } : t));
      }
      return [...toasts, { id, message, key }];
    });
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        update((toasts) => toasts.filter((t) => t.id !== id));
      }, durationMs),
    );
  }

  return { subscribe, push };
}

/** Errors (join-by-code failure, part-not-found, not-host attempts) are surfaced as toasts, not blocking modals (ui.md States); so are other people's Lobby and shared-setting changes (session-toasts.ts). */
export const toastStore = createToastStore();
