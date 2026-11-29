import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { isRecordingCapable } from '@sync-tab-scroll/shared';
import type { HandlerContext } from '../context.js';

export function handleSongSelect(ctx: HandlerContext, socket: WebSocket, message: Extract<ClientMessage, { type: 'song-select' }>): void {
  const conn = ctx.connections.get(socket);
  if (!conn) return;
  const session = ctx.sessionStore.get(conn.sessionCode);
  if (!session) return;

  if (session.hostId !== conn.participantId) {
    ctx.connections.send(socket, { type: 'error', message: 'Only the host can select a song' });
    return;
  }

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
    session.selectedSong = song.id;
    session.availableParts = song.parts;
    // A different song sets the audio source from the new song alone
    // (datamodel.md Session.playbackSource, default-to-recording-source): its
    // recording when it ships one, the synth otherwise. The previous song's
    // source, including a host's switch to synth, has no bearing on the new
    // song, and a song can't become non-recording-capable without a song
    // change. The host can still switch this song to synth afterward.
    session.playbackSource = isRecordingCapable(song) ? 'recording' : 'synth';
    // The early-stop point is a per-song setting (datamodel.md). The host's
    // "everyone follows my bars per row" is the host's own layout, not a
    // per-song pin, so it carries over (feedback-settings-playback-and-view-
    // tabs-5d21 F004).
    session.earlyStopTick = null;
    // The start marker is seeded from the new song's own defaultStartBar
    // (null when it has none). A same-song re-select skips this whole block,
    // so a marker the host cleared stays cleared (per-song-default-start-point).
    session.startMarkerBar = song.defaultStartBar ?? null;
    // The start position is per-song too: a tick seeded or clicked on the old
    // song means nothing in the new one. The host's client seeks to the new
    // start marker, if any, from this 0.
    session.playbackState.tickPosition = 0;
    // A different song is a full stop, the same as the host's Stop: sent
    // mid-song (the host's Song & part control works during playback), it
    // would otherwise leave everyone in Playback with no part and nothing
    // to resume. 'stopped' sends every client back to the Lobby
    // (ws-client.ts). The client warns the host first (SongPartModal).
    session.playbackState.status = 'stopped';
    session.playbackState.serverTimestamp = Date.now();
    // Selecting a genuinely different song resets every participant's
    // part/readiness — a part id/index from the old song's parts has no
    // guaranteed meaning against the new song's parts.
    for (const participant of session.participants) {
      participant.selectedPart = null;
      participant.readiness = 'no-part';
    }
  }

  ctx.connections.broadcast(session.code, (selfParticipantId) => ({ type: 'session-state', session, selfParticipantId }));
}
