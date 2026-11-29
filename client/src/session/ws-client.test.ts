import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@sync-tab-scroll/shared';
import { get } from 'svelte/store';
import { clientStore, initialClientState } from './store';
import { STORAGE_KEY } from './session-persistence';
import { toastStore } from '../ui/toast-store';
import { createWsClient, buildWsUrl } from './ws-client';

function fakeLocalStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

/**
 * Minimal WebSocket double — only the surface ws-client.ts actually uses
 * (addEventListener/close/readyState). `close()` fires its 'close'
 * listeners synchronously (unlike a real socket, which is asynchronous)
 * specifically so this test can assert, right after calling `close()`,
 * whether a reconnect got scheduled — that ordering is exactly what the
 * `suppressReconnect` flag under test controls.
 */
class FakeWebSocket {
  static OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readyState = FakeWebSocket.OPEN;
  closeCalls = 0;
  private listeners: Record<string, ((event?: unknown) => void)[]> = {};

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type: string, cb: (event?: unknown) => void) {
    (this.listeners[type] ??= []).push(cb);
  }

  removeEventListener() {}

  send() {}

  close() {
    this.closeCalls++;
    this.listeners['close']?.forEach((cb) => cb());
  }

  dispatch(type: string, event?: unknown) {
    this.listeners[type]?.forEach((cb) => cb(event));
  }
}

function baseSession(participants: Session['participants']): Session {
  return {
    code: 'ABCD',
    selectedSong: null,
    availableParts: [],
    participants,
    hostId: 'host-1',
    playbackState: { status: 'stopped', tickPosition: 0, bpm: 120, serverTimestamp: 0 },
    countInEnabled: false,
    playbackSource: 'synth',
    lobbyCursorTick: null,
    spotlightMode: false,
    pendingHostRequest: null,
    unlockedCatalogueIds: [],
    hostBarsPerRow: null,
    earlyStopTick: null,
    startMarkerBar: null,
  };
}

const hostParticipant = { id: 'host-1', displayName: 'Host', role: 'host' as const, connectionStatus: 'connected' as const, selectedPart: null, readiness: 'no-part' as const, joinedAt: 0 , userId: null};
const selfParticipant = { id: 'p1', displayName: 'Member', role: 'member' as const, connectionStatus: 'connected' as const, selectedPart: null, readiness: 'no-part' as const, joinedAt: 1 , userId: null};

beforeEach(() => {
  (globalThis as unknown as { localStorage: ReturnType<typeof fakeLocalStorage> }).localStorage = fakeLocalStorage();
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeWebSocket;
  FakeWebSocket.instances = [];
});

afterEach(() => {
  // Prevent any accidental setTimeout(attachSocket, ...) scheduled by a
  // buggy implementation from firing into a later test.
  FakeWebSocket.instances = [];
});

describe('buildWsUrl', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('connects to the explicit backend port when VITE_BACKEND_PORT is set (dev/e2e)', () => {
    vi.stubEnv('VITE_BACKEND_PORT', '6081');
    (globalThis as unknown as { location: Partial<Location> }).location = {
      hostname: 'localhost',
      host: 'localhost:6000',
      protocol: 'http:',
    };
    expect(buildWsUrl()).toBe('ws://localhost:6081');
  });

  it('connects same-origin over ws:// when VITE_BACKEND_PORT is unset and the page is http:', () => {
    vi.stubEnv('VITE_BACKEND_PORT', '');
    (globalThis as unknown as { location: Partial<Location> }).location = {
      hostname: 'example.com',
      host: 'example.com',
      protocol: 'http:',
    };
    expect(buildWsUrl()).toBe('ws://example.com');
  });

  it('connects same-origin over wss:// when VITE_BACKEND_PORT is unset and the page is https: (Railway)', () => {
    vi.stubEnv('VITE_BACKEND_PORT', '');
    (globalThis as unknown as { location: Partial<Location> }).location = {
      hostname: 'sync-tab-scroll.up.railway.app',
      host: 'sync-tab-scroll.up.railway.app',
      protocol: 'https:',
    };
    expect(buildWsUrl()).toBe('wss://sync-tab-scroll.up.railway.app');
  });
});

describe('ws-client self-removal detection', () => {
  it('toasts, clears stored session, resets clientStore, and closes without scheduling a reconnect when a session-state broadcast no longer contains this participant', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ code: 'ABCD', displayName: 'Member', participantId: 'p1' }));
    clientStore.set({
      view: 'lobby',
      session: baseSession([hostParticipant, selfParticipant]),
      selfParticipantId: 'p1',
      catalog: [], catalogues: [],
      wsClient: null,
      engineReady: false,
    startConfirmationOpen: false,
    hostStartPendingOpen: false,
      connectionStatus: 'connected',
    });

    createWsClient('ws://test');
    const socket = FakeWebSocket.instances[0];
    expect(socket).toBeDefined();

    socket.dispatch('message', {
      data: JSON.stringify({
        type: 'session-state',
        session: baseSession([hostParticipant]),
        selfParticipantId: 'p1',
      }),
    });

    let toasts: { message: string }[] = [];
    toastStore.subscribe((t) => (toasts = t))();
    expect(toasts.some((t) => t.message === 'You were removed from the session by the host')).toBe(true);

    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();

    let state: unknown;
    clientStore.subscribe((s) => (state = s))();
    expect(state).toEqual(initialClientState());

    expect(socket.closeCalls).toBe(1);
    // No reconnect scheduled: closing this fake synchronously invoked the
    // 'close' listener above, which would otherwise have created a second
    // FakeWebSocket instance via setTimeout(attachSocket, ...).
    expect(FakeWebSocket.instances.length).toBe(1);
  });

  it('does not treat an ordinary session-state update (self still present) as a removal', () => {
    clientStore.set({
      view: 'lobby',
      session: baseSession([hostParticipant, selfParticipant]),
      selfParticipantId: 'p1',
      catalog: [], catalogues: [],
      wsClient: null,
      engineReady: false,
    startConfirmationOpen: false,
    hostStartPendingOpen: false,
      connectionStatus: 'connected',
    });

    createWsClient('ws://test');
    const socket = FakeWebSocket.instances[0];

    socket.dispatch('message', {
      data: JSON.stringify({
        type: 'session-state',
        session: baseSession([hostParticipant, selfParticipant]),
        selfParticipantId: 'p1',
      }),
    });

    let state: { view: string; selfParticipantId: string | null } | undefined;
    clientStore.subscribe((s) => (state = s))();
    expect(state?.view).toBe('lobby');
    expect(state?.selfParticipantId).toBe('p1');
    expect(socket.closeCalls).toBe(0);
  });
});

// T005 (explicit-participant-readiness): the start-negotiation server
// messages (infrastructure.md Start Negotiation) map onto the two modal
// flags — `start-confirmation-needed` opens the host modal,
// `host-start-pending` opens the participant modal, `host-start-resolved`
// auto-dismisses the participant modal whether or not the start proceeded.
describe('ws-client start negotiation messages', () => {
  function currentState(): Record<string, unknown> {
    let state: Record<string, unknown> = {};
    clientStore.subscribe((s) => (state = s as unknown as Record<string, unknown>))();
    return state;
  }

  it('start-confirmation-needed opens the host confirmation modal flag', () => {
    createWsClient('ws://test');
    const socket = FakeWebSocket.instances[0];

    socket.dispatch('message', { data: JSON.stringify({ type: 'start-confirmation-needed', notReadyCount: 2 }) });

    expect(currentState().startConfirmationOpen).toBe(true);
  });

  it('host-start-pending opens the participant modal flag', () => {
    createWsClient('ws://test');
    const socket = FakeWebSocket.instances[0];

    socket.dispatch('message', { data: JSON.stringify({ type: 'host-start-pending' }) });

    expect(currentState().hostStartPendingOpen).toBe(true);
  });

  it.each([true, false])('host-start-resolved (started: %s) auto-dismisses both modal flags', (started) => {
    createWsClient('ws://test');
    const socket = FakeWebSocket.instances[0];
    socket.dispatch('message', { data: JSON.stringify({ type: 'host-start-pending' }) });
    socket.dispatch('message', { data: JSON.stringify({ type: 'start-confirmation-needed', notReadyCount: 1 }) });

    socket.dispatch('message', { data: JSON.stringify({ type: 'host-start-resolved', started }) });

    expect(currentState().hostStartPendingOpen).toBe(false);
    expect(currentState().startConfirmationOpen).toBe(false);
  });
});

describe('ws-client dispatch', () => {
  it('ignores a message type it does not know (a newer server), leaving the store as it was', () => {
    clientStore.set(initialClientState());
    createWsClient('ws://test');
    const socket = FakeWebSocket.instances[0];
    const before = get(clientStore);
    expect(() => socket.dispatch('message', { data: JSON.stringify({ type: 'from-the-future', x: 1 }) })).not.toThrow();
    expect(get(clientStore)).toBe(before);
  });

  it('a catalog message replaces the songs and catalogues', () => {
    clientStore.set(initialClientState());
    createWsClient('ws://test');
    const socket = FakeWebSocket.instances[0];
    socket.dispatch('message', { data: JSON.stringify({ type: 'catalog', songs: [], catalogues: [{ id: 'default', name: 'Default', public: true }] }) });
    expect(get(clientStore).catalogues).toEqual([{ id: 'default', name: 'Default', public: true }]);
  });
});
