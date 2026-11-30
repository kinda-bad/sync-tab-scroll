import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { captureInviteFromUrl, pendingInvite, redeemPendingInvite } from './invite.js';
import { toastStore } from '../ui/toast-store.js';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
    clear: () => data.clear(),
    key: () => null,
    get length() {
      return data.size;
    },
  };
}
const KEY = 'sync-tab-scroll:pending-invite';

describe('invite links', () => {
  let storage: Storage;
  beforeEach(() => {
    storage = memoryStorage();
    pendingInvite.set(null);
  });

  it('takes ?invite= off the address and remembers it', () => {
    const replaceState = vi.fn();
    captureInviteFromUrl({ href: 'https://sts.example.com/?invite=abc.def&x=1#h' } as Location, { state: null, replaceState } as unknown as History, storage);
    expect(storage.getItem(KEY)).toBe('abc.def');
    expect(get(pendingInvite)).toBe('abc.def');
    expect(replaceState).toHaveBeenCalledWith(null, '', '/?x=1#h');
  });

  it('picks up an invite remembered before a sign-in round trip', () => {
    storage.setItem(KEY, 'kept');
    const replaceState = vi.fn();
    captureInviteFromUrl({ href: 'https://sts.example.com/' } as Location, { state: null, replaceState } as unknown as History, storage);
    expect(get(pendingInvite)).toBe('kept');
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('redeems it once signed in, says what was unlocked, and forgets it', async () => {
    storage.setItem(KEY, 'tok');
    const push = vi.spyOn(toastStore, 'push');
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, catalogues: [{ id: 'a', name: 'Kinda Bad I' }, { id: 'b', name: 'Kinda Bad II' }] }), { status: 200 }),
    );
    await redeemPendingInvite(fetchFn as unknown as typeof fetch, storage);
    expect(fetchFn).toHaveBeenCalledWith('/invites/redeem', expect.objectContaining({ method: 'POST', body: JSON.stringify({ token: 'tok' }) }));
    expect(push).toHaveBeenCalledWith('Invite accepted: Kinda Bad I and Kinda Bad II are unlocked for you.', { durationMs: 8000 });
    expect(storage.getItem(KEY)).toBeNull();
    push.mockRestore();
  });

  it('keeps it while signed out (401) or offline', async () => {
    storage.setItem(KEY, 'tok');
    await redeemPendingInvite((async () => new Response('{}', { status: 401 })) as unknown as typeof fetch, storage);
    expect(storage.getItem(KEY)).toBe('tok');
    await redeemPendingInvite((async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch, storage);
    expect(storage.getItem(KEY)).toBe('tok');
  });

  it('drops an expired invite and says so', async () => {
    storage.setItem(KEY, 'tok');
    const push = vi.spyOn(toastStore, 'push');
    await redeemPendingInvite((async () => new Response(JSON.stringify({ error: 'invite link has expired' }), { status: 400 })) as unknown as typeof fetch, storage);
    expect(storage.getItem(KEY)).toBeNull();
    expect(push).toHaveBeenCalledWith('That invite link has expired. Ask for a new one.', { durationMs: 8000 });
    push.mockRestore();
  });
});
