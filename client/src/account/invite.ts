import { writable } from 'svelte/store';
import { toastStore } from '../ui/toast-store';

/**
 * Invite links (owner request 2026-11-30): the server's member invite
 * (server/src/member-invite.ts) arrives as `/?invite=<token>`. The token is
 * kept in localStorage across the OAuth round trip (sign-in leaves the page),
 * then redeemed once the person is signed in, unlocking the private
 * catalogues it names for good.
 */
const STORAGE_KEY = 'sync-tab-scroll:pending-invite';

function read(storage: Storage): string | null {
  try {
    return storage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function write(storage: Storage, token: string | null): void {
  try {
    if (token) storage.setItem(STORAGE_KEY, token);
    else storage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable: the invite just isn't remembered */
  }
  pendingInvite.set(token);
}

/** The invite waiting for sign-in, if any (Landing shows a sign-in prompt for it). */
export const pendingInvite = writable<string | null>(null);

/** Takes `?invite=` off the address (so a reload or a shared screenshot doesn't carry it) and remembers it. */
export function captureInviteFromUrl(loc: Location = window.location, history: History = window.history, storage: Storage = localStorage): void {
  const url = new URL(loc.href);
  const token = url.searchParams.get('invite');
  if (token) {
    url.searchParams.delete('invite');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    write(storage, token);
  } else {
    pendingInvite.set(read(storage));
  }
}

interface RedeemResponse {
  catalogues?: { id: string; name: string }[];
  error?: string;
}

/** "A", "A and B", "A, B and C". */
function listNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Redeems the remembered invite for the signed-in person and says what it
 * unlocked. A refused invite (expired, tampered) is dropped with a toast that
 * says why; a network failure keeps it for the next load.
 */
export async function redeemPendingInvite(fetchFn: typeof fetch = fetch, storage: Storage = localStorage): Promise<void> {
  const token = read(storage);
  if (!token) return;
  let res: Response;
  try {
    res = await fetchFn('/invites/redeem', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });
  } catch {
    return;
  }
  if (res.status === 401) return;
  const body = (await res.json().catch(() => ({}))) as RedeemResponse;
  write(storage, null);
  if (res.ok) {
    const names = (body.catalogues ?? []).map((c) => c.name);
    toastStore.push(names.length ? `Invite accepted: ${listNames(names)} ${names.length === 1 ? 'is' : 'are'} unlocked for you.` : 'Invite accepted.', {
      durationMs: 8000,
    });
  } else if (body.error === 'invite link has expired') {
    toastStore.push('That invite link has expired. Ask for a new one.', { durationMs: 8000 });
  } else {
    toastStore.push("That invite link didn't work. Ask for a new one.", { durationMs: 8000 });
  }
}
