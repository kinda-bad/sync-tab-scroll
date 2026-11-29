import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { isRecordingCapable } from '@sync-tab-scroll/shared';
import { broadcastSessionState } from '../session/session-broadcast.js';
import type { HandlerContext } from '../context.js';
import { withHostSession } from './with-session.js';
import { runStopFlow } from '../session/playback-flow.js';
import type { SessionFields } from '../session/session-store.js';

export function handleSongSelect(ctx: HandlerContext, socket: WebSocket, message: Extract<ClientMessage, { type: 'song-select' }>): void {
  withHostSession(ctx, socket, 'Only the host can select a song', (session) => {
    const song = ctx.catalogStore.get().songs.find((s) => s.id === message.songId);
    if (!song) {
      ctx.connections.send(socket, { type: 'error', message: `Song ${message.songId} not found` });
      return;
    }

    // A song in a private catalogue the session hasn't unlocked isn't
    // selectable — a normal client never receives it in its filtered catalog
    // (visibleCatalog, infrastructure.md), so this can only come from a
    // stale/tampered client. Reject with the *same* error as an unknown id,
    // keeping "locked" indistinguishable from "nonexistent" (a tampered
    // client learns nothing about which private catalogues exist — same
    // no-information posture as the catalogue-unlock handler).
    const catalogue = ctx.catalogStore.get().catalogues.find((c) => c.id === song.catalogueId);
    if (catalogue && !catalogue.public && !session.unlockedCatalogueIds.includes(catalogue.id)) {
      ctx.connections.send(socket, { type: 'error', message: `Song ${message.songId} not found` });
      return;
    }

    // Re-selecting the song that's already selected is a no-op on parts/
    // readiness (ui.md) — e.g. re-clicking the same catalog entry shouldn't
    // wipe out everyone's part choice just because the host clicked again.
    if (session.selectedSong !== song.id) {
      const update: Partial<SessionFields> = { selectedSong: song.id, availableParts: song.parts };
      // A different song sets the audio source from the new song alone
      // (datamodel.md Session.playbackSource, default-to-recording-source): its
      // recording when it ships one, the synth otherwise. The previous song's
      // source, including a host's switch to synth, has no bearing on the new
      // song, and a song can't become non-recording-capable without a song
      // change. The host can still switch this song to synth afterward.
      update.playbackSource = isRecordingCapable(song) ? 'recording' : 'synth';
      // The early-stop point is a per-song setting (datamodel.md). The host's
      // "everyone follows my bars per row" is the host's own layout, not a
      // per-song pin, so it carries over (feedback-settings-playback-and-view-
      // tabs-5d21 F004).
      update.earlyStopTick = null;
      // The start marker is seeded from the new song's own defaultStartBar
      // (null when it has none). A same-song re-select skips this whole block,
      // so a marker the host cleared stays cleared (per-song-default-start-point).
      update.startMarkerBar = song.defaultStartBar ?? null;
      ctx.sessionStore.update(session.code, update);
      // A different song is a full stop, the same as the host's Stop: sent
      // mid-song (the host's Song & part control works during playback), it
      // would otherwise leave everyone in Playback with no part and nothing
      // to resume. 'stopped' sends every client back to the Lobby
      // (ws-client.ts). The client warns the host first (SongPartModal).
      // The start position resets too: a tick seeded or clicked on the old
      // song means nothing in the new one. The host's client seeks to the
      // new start marker, if any, from this 0.
      runStopFlow(ctx.sessionStore, session.code);
      // Selecting a genuinely different song resets every participant's
      // part/readiness — a part id/index from the old song's parts has no
      // guaranteed meaning against the new song's parts.
      ctx.sessionStore.updateParticipants(session.code, { selectedPart: null, readiness: 'no-part' });
    }

    broadcastSessionState(ctx, session);
  });
}
