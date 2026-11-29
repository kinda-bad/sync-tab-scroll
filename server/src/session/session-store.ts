import type { Participant, PlaybackState, Session } from '@sync-tab-scroll/shared';

/** The `Session` fields `SessionStore.update` writes; the rest have their own mutators, and `code` never changes. */
export type SessionFields = Omit<Session, 'code' | 'participants' | 'playbackState' | 'unlockedCatalogueIds'>;
/** The `Participant` fields `SessionStore.updateParticipant` writes; `id` never changes. */
export type ParticipantFields = Omit<Participant, 'id'>;

const DEFAULT_HOST_REASSIGN_GRACE_MS = 120_000;
/** Default idle TTL for empty sessions: 12 hours (infrastructure.md session lifecycle; SESSION_EMPTY_TTL_MS). */
const DEFAULT_SESSION_EMPTY_TTL_MS = 43_200_000;

// Join codes are 4 characters drawn from this alphabet — uppercase A-Z minus
// the visually-ambiguous I/O, plus digits 2-9 minus the visually-ambiguous
// 0/1 (T006, infrastructure.md/ui.md join-code format). JOIN_CODE_PATTERN
// mirrors this alphabet+length exactly so both the server (session-join.ts)
// and the client (Landing.svelte) can validate a typed code's format before
// treating it as a real lookup attempt, case-insensitively (codes are
// generated uppercase-only, but entry/lookup is case-insensitive).
export const JOIN_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{4}$/i;

/** True when `code` matches the generated join-code format (T006) — 4 characters from JOIN_CODE_PATTERN's alphabet, case-insensitive. */
export function isValidJoinCodeFormat(code: string): boolean {
  return JOIN_CODE_PATTERN.test(code);
}

/**
 * The one session-code normalization (constitution I). Join codes are
 * generated uppercase-only (generateJoinCode), but the client's entry box
 * only visually uppercases input via CSS (text-transform), not the
 * underlying typed value, so a code can arrive in any case. Every
 * `SessionStore` method keys its maps through this, so any caller reaches
 * the same session state whatever case it holds the code in.
 */
function normalizeCode(code: string): string {
  return code.toUpperCase();
}

function generateJoinCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

/**
 * Sessions are server-memory-only: an idle-TTL timer (SESSION_EMPTY_TTL_MS,
 * default 12h) destroys empty sessions, and a server restart drops active
 * ones. No durable backing
 * store for session state (infrastructure.md Production Posture — a known
 * production characteristic, not a shortcut to silently fix later).
 *
 * It is also the one write path for session state (constitution I, F013):
 * handlers read a `Session` through `get()` but change it only through the
 * named mutators below (`update`, `updatePlayback`, the participant
 * mutators and the unlock mutators), never by assigning to it. Each mutator
 * looks the session up by code in any case and is a no-op once the session
 * is gone. They edit the stored object in place, so a `Session` a handler
 * already holds stays current.
 */
export class SessionStore {
  private sessions = new Map<string, Session>();
  private graceTimers = new Map<string, NodeJS.Timeout>();
  private hostReassignTimers = new Map<string, NodeJS.Timeout>();
  /**
   * The **key-entered** slice of each session's unlocks (datamodel.md
   * `unlockedCatalogueIds`): catalogues a host unlocked by typing the activation
   * key this session. It is a session fact — sticky, tied to no user — and
   * survives host change, unlike the membership-derived slice which is
   * re-derived on host change (§13 S4). Tracked here so `rederiveHost...` can
   * recompute `unlockedCatalogueIds = key-typed ∪ new-host-memberships`.
   */
  private keyUnlocked = new Map<string, Set<string>>();
  /**
   * At most one pending start negotiation per session (infrastructure.md
   * Start Negotiation): the connected, not-ready participant ids that were
   * counted and messaged when the host's start was held. In-memory like all
   * session state; replaced wholesale by a second host start, cleared on
   * resolve (host answer) or host disconnect.
   */
  private pendingStarts = new Map<string, string[]>();

  constructor(
    private hostReassignGraceMs: number = DEFAULT_HOST_REASSIGN_GRACE_MS,
    private sessionEmptyTtlMs: number = DEFAULT_SESSION_EMPTY_TTL_MS,
  ) {}

  create(hostId: string): Session {
    let code = generateJoinCode();
    while (this.sessions.has(code)) code = generateJoinCode();

    const session: Session = {
      code,
      selectedSong: null,
      availableParts: [],
      participants: [],
      hostId,
      playbackState: { status: 'stopped', tickPosition: 0, bpm: 120, serverTimestamp: Date.now() },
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
    this.sessions.set(code, session);
    this.keyUnlocked.set(code, new Set());
    return session;
  }

  /** Records that `catalogueId` was unlocked by a typed activation key this session (the sticky slice, §13 S4). */
  recordKeyUnlock(code: string, catalogueId: string): void {
    const key = normalizeCode(code);
    if (!this.keyUnlocked.has(key)) this.keyUnlocked.set(key, new Set());
    this.keyUnlocked.get(key)!.add(catalogueId);
  }

  /** The key-typed unlock slice for a session (survives host change). */
  keyUnlockedIds(code: string): string[] {
    return [...(this.keyUnlocked.get(normalizeCode(code)) ?? [])];
  }

  /** The session with this join code, in any case (normalizeCode). */
  get(code: string): Session | undefined {
    return this.sessions.get(normalizeCode(code));
  }

  all(): Session[] {
    return [...this.sessions.values()];
  }

  /** Merges `patch` into the session's top-level fields. */
  update(code: string, patch: Partial<SessionFields>): void {
    const session = this.get(code);
    if (session) Object.assign(session, patch);
  }

  /** Merges `patch` into the session's `playbackState`. */
  updatePlayback(code: string, patch: Partial<PlaybackState>): void {
    const session = this.get(code);
    if (session) Object.assign(session.playbackState, patch);
  }

  /** Appends a participant. */
  addParticipant(code: string, participant: Participant): void {
    this.get(code)?.participants.push(participant);
  }

  /** Merges `patch` into one participant; a no-op if no participant has that id. */
  updateParticipant(code: string, participantId: string, patch: Partial<ParticipantFields>): void {
    const participant = this.get(code)?.participants.find((p) => p.id === participantId);
    if (participant) Object.assign(participant, patch);
  }

  /** Merges `patch` into every participant. */
  updateParticipants(code: string, patch: Partial<ParticipantFields>): void {
    for (const participant of this.get(code)?.participants ?? []) Object.assign(participant, patch);
  }

  /** Removes a participant. */
  removeParticipant(code: string, participantId: string): void {
    const session = this.get(code);
    if (session) session.participants = session.participants.filter((p) => p.id !== participantId);
  }

  /**
   * Adds the ids not already in `unlockedCatalogueIds` and returns them.
   * `viaKey` marks a typed activation key, which also goes in the sticky
   * key-unlocked slice (§13 S4); a membership or dev unlock doesn't.
   */
  unlockCatalogues(code: string, catalogueIds: readonly string[], { viaKey }: { viaKey: boolean }): string[] {
    const session = this.get(code);
    if (!session) return [];
    const added: string[] = [];
    for (const id of catalogueIds) {
      if (session.unlockedCatalogueIds.includes(id)) continue;
      session.unlockedCatalogueIds.push(id);
      added.push(id);
    }
    if (viaKey) for (const id of catalogueIds) this.recordKeyUnlock(code, id);
    return added;
  }

  /** Replaces the unlocked set (the host-change re-derive, membership-unlock.ts). */
  setUnlockedCatalogues(code: string, catalogueIds: readonly string[]): void {
    const session = this.get(code);
    if (session) session.unlockedCatalogueIds = [...catalogueIds];
  }

  /** Records the pending start negotiation's counted participant ids (replaces any prior one). */
  setPendingStart(code: string, notReadyIds: string[]): void {
    this.pendingStarts.set(normalizeCode(code), notReadyIds);
  }

  /** The pending start negotiation's counted participant ids, if one is open. */
  getPendingStart(code: string): string[] | undefined {
    return this.pendingStarts.get(normalizeCode(code));
  }

  /** Clears the pending start negotiation (resolved or cancelled). */
  clearPendingStart(code: string): void {
    this.pendingStarts.delete(normalizeCode(code));
  }

  /** Cancels any pending grace-period destruction — a participant is present again. */
  markActive(rawCode: string): void {
    const code = normalizeCode(rawCode);
    const timer = this.graceTimers.get(code);
    if (timer) {
      clearTimeout(timer);
      this.graceTimers.delete(code);
    }
  }

  /** Starts the empty-session idle-TTL timer if the session has no connected participants. */
  markPossiblyEmpty(rawCode: string): void {
    const code = normalizeCode(rawCode);
    const session = this.sessions.get(code);
    if (!session) return;
    const hasConnected = session.participants.some((p) => p.connectionStatus === 'connected');
    if (hasConnected || this.graceTimers.has(code)) return;

    const timer = setTimeout(() => {
      this.sessions.delete(code);
      this.keyUnlocked.delete(code);
      this.pendingStarts.delete(code);
      this.graceTimers.delete(code);
    }, this.sessionEmptyTtlMs);
    this.graceTimers.set(code, timer);
  }

  /**
   * Starts the host-succession grace timer (infrastructure.md Host
   * Succession) — a no-op if one is already pending for this session, so
   * the host disconnecting twice in a row doesn't reset the clock.
   */
  scheduleHostReassignment(rawCode: string, onGraceExpired: () => void): void {
    const code = normalizeCode(rawCode);
    if (this.hostReassignTimers.has(code)) return;
    const timer = setTimeout(() => {
      this.hostReassignTimers.delete(code);
      onGraceExpired();
    }, this.hostReassignGraceMs);
    this.hostReassignTimers.set(code, timer);
  }

  /** Cancels a pending host-succession timer — the host reconnected within the grace period. */
  cancelHostReassignment(rawCode: string): void {
    const code = normalizeCode(rawCode);
    const timer = this.hostReassignTimers.get(code);
    if (timer) {
      clearTimeout(timer);
      this.hostReassignTimers.delete(code);
    }
  }
}
