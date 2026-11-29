// Realtime session types (datamodel.md Session, Participant, PlaybackState):
// in-memory server state broadcast in `session-state`.
import type { CatalogPart } from './catalog.js';

/** Which audio every participant plays: the alphaTab synth or the selected song's recording (`Session.playbackSource`, the `playback-source-set` message). */
export type PlaybackSource = 'synth' | 'recording';

/** What the host asks the playback transport to do (the `playback-control` message). */
export type PlaybackAction = 'start' | 'pause' | 'resume' | 'stop' | 'seek';

/** The playback transport's state (`PlaybackState.status`). */
export type PlaybackStatus = 'stopped' | 'running' | 'paused';

/**
 * Participant readiness (`explicit-participant-readiness`, datamodel.md):
 * `loaded` = this participant's assets (score render/SoundFont) finished
 * loading — the state formerly called "ready"; `ready` = the participant
 * additionally confirmed they're ready via the `ready-set` message. Any
 * transition back into `no-part`/`loading` (part/song change, reconnect)
 * clears the human confirmation along with the technical state.
 */
export type ReadinessStatus = 'no-part' | 'loading' | 'loaded' | 'ready';

/**
 * A participant's chosen part, single source of truth for both
 * `Participant.selectedPart` and the `part-select` wire message (they must
 * stay identical, so this is the one place that declares the shape —
 * constitution Principle VI). Explicit semantics per branch:
 * - `number` — a `CatalogPart.trackIndex`: following that instrument track.
 * - `'lyrics'` — the tab-less lyrics part (a special case, not a
 *   `CatalogPart` at all — see `CatalogSong.lyricsLrc`).
 * - `null` — no part chosen yet.
 */
export type SelectedPart = number | 'lyrics' | null;

export interface Participant {
  id: string;
  displayName: string;
  role: 'host' | 'member';
  connectionStatus: 'connected' | 'disconnected';
  selectedPart: SelectedPart;
  readiness: ReadinessStatus;
  /** Wall-clock time this participant first joined — determines tenure for host succession (the longest-tenured connected participant is promoted if the host stays disconnected past the grace period). Preserved across a reconnect, not reset. */
  joinedAt: number;
  /**
   * The authenticated account `userId`, or `null` for an anonymous participant
   * (datamodel.md Participant). As of Phase 2 (in-app authoring) this is
   * broadcast to peers in `session-state` — peer-visible identity is what makes
   * an ownership/invite UI meaningful; Phase 1 kept it connection-registry-only
   * since nothing needed it broadcast yet.
   */
  userId: string | null;
}

export interface PlaybackState {
  status: PlaybackStatus;
  /** MIDI tick position — alphaTab's native score-position unit. */
  tickPosition: number;
  /** Informational — current tempo for display. Not used for tick-to-time math. */
  bpm: number;
  /** Wall-clock time this tickPosition was authoritative. */
  serverTimestamp: number;
}

/**
 * The host's own bars-per-row choice, shared with everyone while the host's
 * "Everyone follows my bars per row" toggle is on (`Session.hostBarsPerRow`,
 * the `bars-per-row-set` message). `barsPerRow: null` is Auto (alphaTab's own
 * wrapping), the same meaning as the personal preference's null.
 */
export interface HostBarsPerRow {
  barsPerRow: number | null;
}

export interface Session {
  /** Short join code, shown to participants. */
  code: string;
  selectedSong: string | null;
  availableParts: CatalogPart[];
  participants: Participant[];
  /** Participant id with host privileges. */
  hostId: string;
  playbackState: PlaybackState;
  countInEnabled: boolean;
  /**
   * Which audio every participant plays: the alphaTab synth or the selected
   * song's operator-supplied recording. Host-only toggle, same pattern as
   * `countInEnabled`/`spotlightMode`. Session-scoped, deliberately not
   * per-participant (datamodel.md). `'synth'` until a song is picked; a genuine
   * song change sets it to `'recording'` when the new song is
   * recording-capable, else `'synth'` (default-to-recording-source).
   */
  playbackSource: PlaybackSource;
  /** MIDI tick position the host is pointing at pre-playback; null once playback starts. Only force-follows participants' views while spotlightMode is true. */
  lobbyCursorTick: number | null;
  /** Host-only toggle; while true, lobbyCursorTick force-follows every participant's view. Resets to false when playback starts. */
  spotlightMode: boolean;
  /** Participant.id of a non-host asking to become host; null when no request is outstanding. See infrastructure.md Host Transfer. */
  pendingHostRequest: string | null;
  /** `Catalogue.id` values this session's host has successfully unlocked (`catalogue-unlock`, infrastructure.md). Only ever private catalogue ids; public catalogues need no entry. Starts empty; per-session, never persisted. */
  unlockedCatalogueIds: string[];
  /**
   * The host's "Everyone follows my bars per row" toggle
   * (feedback-settings-playback-and-view-tabs-5d21 F004): while on, the host's
   * own bars-per-row choice, which every participant's layout follows live;
   * `null` while off (each participant's own personal preference applies).
   * Host-only, same pattern as `countInEnabled`/`spotlightMode`. Kept across a
   * song change (it's the host's layout, not a per-song pin); turned off when
   * host privileges move to someone else.
   */
  hostBarsPerRow: HostBarsPerRow | null;
  /** Host-set tick position past which playback auto-stops for everyone; `null` means no early-stop point is set. Host-only, same pattern as `countInEnabled`/`spotlightMode`. Resets to `null` when the selected song changes. */
  earlyStopTick: number | null;
  /**
   * The session's start marker (per-song-default-start-point): the 1-based bar
   * every Stop returns to while it's set, and where the Lobby parks before the
   * first Start. Seeded from the selected song's `CatalogSong.defaultStartBar`
   * on a genuine song change (null when the song has none); host-only set/clear
   * (`start-marker-set`), same pattern as `earlyStopTick`. Null means Stop
   * returns to bar 1. The server holds the bar, not a tick — it never parses the
   * `.gp` — so the host's client maps it to a tick and seeks there (ui.md).
   */
  startMarkerBar: number | null;
}
