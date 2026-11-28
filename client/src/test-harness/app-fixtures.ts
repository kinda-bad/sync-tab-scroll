import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import type { CatalogSong, Participant, Session } from '@sync-tab-scroll/shared';

// Shared fixtures for CT specs that mount AppHarness and drive the store
// directly (menu.ct.spec.ts, bar-layout.ct.spec.ts, session-toasts.ct.spec.ts).

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const gpBuffer = fs.readFileSync(path.resolve(__dirname, '../../test-fixtures/synthetic-song.gp'));
const LRC_CONTENT = `[00:00.00]Hello there\n[00:02.00]General Kenobi`;

export async function routeFixtures(page: Page): Promise<void> {
  await page.route('**/fixture.gp', (route) => route.fulfill({ body: gpBuffer, contentType: 'application/octet-stream' }));
  await page.route('**/fixture-lyrics.lrc', (route) => route.fulfill({ body: LRC_CONTENT, contentType: 'text/plain' }));
}

export const song: CatalogSong = {
  id: 'creep',
  catalogueId: 'default',
  name: 'Creep',
  artist: 'Radiohead',
  gpFilePath: '/fixture.gp',
  parts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
  lyricsLrc: '/fixture-lyrics.lrc',
  lyricsTrackIndex: 0,
  lyricsLineIndex: 0,
  lyricLineBreaks: [2],
  recordingPath: null,
  syncPoints: null,
};

export function participant(id: string, over: Partial<Participant> = {}): Participant {
  return {
    id,
    displayName: id[0].toUpperCase() + id.slice(1),
    role: 'member',
    connectionStatus: 'connected',
    selectedPart: 0,
    readiness: 'loaded',
    joinedAt: 0,
    userId: null,
    ...over,
  };
}

/** Alice (p1) hosts; Bob is a member. */
export function session(view: 'lobby' | 'playback', over: Partial<Session> = {}): Session {
  return {
    code: 'ABCD',
    selectedSong: 'creep',
    availableParts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
    participants: [participant('p1', { displayName: 'Alice', role: 'host', readiness: 'ready' }), participant('bob')],
    hostId: 'p1',
    playbackState: { status: view === 'playback' ? 'running' : 'stopped', tickPosition: 0, bpm: 120, serverTimestamp: 0 },
    countInEnabled: false,
    playbackSource: 'synth',
    lobbyCursorTick: null,
    spotlightMode: false,
    pendingHostRequest: null,
    unlockedCatalogueIds: [],
    hostBarsPerRow: null,
    earlyStopTick: null,
    startMarkerBar: null,
    ...over,
  };
}

export async function setStore(page: Page, view: 'lobby' | 'playback', s: Session, selfParticipantId = 'p1', catalog: CatalogSong[] = [song]): Promise<void> {
  await page.evaluate(
    ({ s, catalog, view, selfParticipantId }) => {
      const store = (window as unknown as { __clientStore: { update: (fn: (st: unknown) => unknown) => void } }).__clientStore;
      const wsClient = (window as unknown as { __wsClient: unknown }).__wsClient;
      store.update((st) => ({ ...(st as object), view, session: s, selfParticipantId, catalog, wsClient }));
    },
    { s, catalog, view, selfParticipantId },
  );
}

/** Replaces only the session, as a server session-state broadcast would. */
export async function setSession(page: Page, s: Session): Promise<void> {
  await page.evaluate((s) => {
    const store = (window as unknown as { __clientStore: { update: (fn: (st: unknown) => unknown) => void } }).__clientStore;
    store.update((st) => ({ ...(st as object), session: s }));
  }, s);
}
