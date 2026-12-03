---
name: infrastructure
status: stable
last_updated: 2026-12-02
diagram_type: graph TD
render_section: Infrastructure
diagram_status: stale
---

# Infrastructure

## Overview

Real-time client-server sync over WebSocket: a session host controls
playback (start/pause/resume/seek), and the server is the authoritative
clock, broadcasting position updates to all participants in a session. Tabs
are rendered live, client-side, by `@coderline/alphatab` from the published
`.gp` source file — not pre-rendered offline. The offline pipeline
(pipeline.md) is scoped to lyrics extraction only; it does not produce or
serve any rendering output.

Stack: pnpm workspace monorepo (`client`/`server`/`packages/shared`), Node
+ `ws` for the WebSocket server, **Svelte + Vite** for client
reactivity/templating (plain Svelte, not SvelteKit — the app is one page
with view-state switching between landing/lobby/playback handled by the
client store, not separate routes, so SvelteKit's routing/SSR machinery
isn't needed). `@coderline/alphatab` is a client runtime dependency (not
just a pipeline-time tool) — it both renders the tab and plays audio,
requiring a SoundFont asset (multi-MB) that the client loads for playback.
This is a real load-state concern, not just a stack bullet: an instrument
part's "loading" state (ui.md) spans both the `.gp` file parse/render and
the SoundFont load, whichever finishes last. alphaTab is also a pipeline
dependency (pipeline.md) — it's usable in Node, not just the browser, and
the lyrics-extraction pipeline reuses the same package server-side for
per-beat lyric/tick data, rather than adding a second GP-parsing library.

## Session & Real-Time Sync

The server owns session state (participants, selected song/part, playback
clock) but is **not** the source of truth for "what tick position are we
on right now" — it structurally can't be, since it never parses the
published `.gp` file (no tempo/PPQ knowledge) and so has no way to compute
tick position from elapsed wall-clock time itself. Instead, the host's
client is the functional authority: while playback is `'running'`, the
host's own alphaTab instance already tracks an accurate,
continuously-advancing `api.tickPosition`, and periodically self-reports
it to the server via a `playback-tick-report` message (roughly every
second). The server just stores whatever the host last reported
(`Session.playbackState.tickPosition`) and refreshes
`serverTimestamp = Date.now()` alongside it — it doesn't recompute or
extrapolate the value on its own.

Playback start is synchronized across participants when the host
starts/resumes/seeks; from that point, each participant's own alphaTab
instance drives its local clock and cursor independently, rather than the
server continuously pushing position and the client snapping to it. The
server still broadcasts `PlaybackState` periodically (`tickPosition` +
`serverTimestamp`, once a second for each running session; `startPlaybackTickLoop`
in `server/src/playback-tick-loop.ts`, disposed when the server closes) —
unchanged, existing mechanism — and each client uses
that broadcast to correct its alphaTab instance's `tickPosition`/
`timePosition` if it has drifted against the host's last-reported value —
a periodic correction, not a continuous drive. This applies uniformly to
every participant, including the host itself (whose own client both
reports and receives-and-corrects-against the same value): an
instrument-part participant's visible alphaTab renderer and a lyrics-part
participant's headless alphaTab instance (ui.md) both consume
`PlaybackState` the same way and both expose the same `tickPosition`/
`timePosition` properties to correct against.

**Latency-compensated extrapolation.** Before the drift comparison above,
a receiving (non-host) client projects `playbackState.tickPosition`
forward by the elapsed wall-clock time since it was authoritative
(`Date.now() - playbackState.serverTimestamp`), compensating for
host→server→client propagation latency rather than comparing against the
raw last-reported value as-is. The elapsed ms is converted to ticks using
the **local tempo at that tick position**, derived from the participant's
own already-loaded score — the same tempo-lookup technique
`lyrics-gap-timing.ts` already uses (walking `score.masterBars`'
`tempoAutomations` from the nearest preceding bar), deliberately not
`PlaybackState.bpm`, which stays display-only and isn't used for
tick-to-time math (datamodel.md). The host is unaffected — it never
drift-corrects against `playbackState` at all (the existing `isHost`
guard above). This replaces the raw-value comparison as a refinement of
the same periodic-correction mechanism, not a new one: the "correct only
if drift exceeds a threshold" behavior is unchanged, just measured
against a latency-compensated projection instead of the stale broadcast
value directly.

**The drift threshold is an absolute real duration — 35ms — not a tick
count.** A MIDI tick is a fixed fraction of a beat, so a fixed tick
threshold means a different real tolerance at every tempo (the former
50-tick value worked out to `3125 / bpm` ms) and grows *stricter* as
tempo rises, which is backwards. Sync tolerance is perceptual, so it is
expressed in perceptual units and is tempo-stable. The comparison
converts the tick-space drift to milliseconds at the local tempo
(`ticksToMs`, the same `localTempoAtTick` value the extrapolation above
already computes) before testing it. 35ms is derived: every catalogue
song sits between 93 and 130bpm with no mid-song tempo changes, so the
old effective tolerance spanned 33.6ms (93bpm) to 24.0ms (130bpm) — 35ms
sits just above the strictest of those, so no song receives *more*
corrections than before, while leaving 15ms of headroom under the 50ms
perceptual bar from `research-recording-mode-drift-2026-07-19-b7c2.md`
(T004b). Only the units of the comparison changed; the correction
mechanism itself is untouched.

**The extrapolation rate is keyed off the *host's* audio source, not the
participant's own** (`sync-tabs-to-real-audio`;
`research-recording-mode-drift-2026-07-19-b7c2.md`). What is being
projected forward is where *the host* is now, so the correct rate is the
rate the host's clock advances at: a synth-source host advances at the
score's notated tempo (the `tempoAutomations` walk above), while a
recording-source host advances at the sync-point-derived tempo. These are
different collections in alphaTab's model — `MasterBar.syncPoints` is
separate from `MasterBar.tempoAutomations` — so a tempo-automation walk
**never** sees the recording's effective rate. Confirmed empirically:
drift accumulates at exactly `elapsed_s × Δbpm × 16` ticks. In practice
the audio source is session-wide (`Session.playbackSource`), so a
recording-source host's participants are all on the recording too, and a
backing-track participant free-runs its own audio instead of projecting
(`correctDrift`'s `isBackingParticipant`). The client therefore only ever
projects at the notated tempo; the sync-point-rate projection that served
the mixed pairing was removed as unreachable (code audit 2026-11-28 F018).

**Two further findings from the Phase 1 diagnosis materially constrain
this section, and are open work rather than settled design:**

1. **`correctDrift`'s arithmetic is exact and must not be adjusted.**
   Instrumented, the host's deviation from its own projection is 0 ticks,
   flat across the broadcast window. Any compensation term added there
   would corrupt a correct function.
2. **A backing-track client carries a per-`play()` start skew of ~275ms**
   against a synth host's reported position — invariant under buffer
   size, stable within a playback, and **re-rolled on every start**
   (275ms → 342ms across a seek), because `HTMLAudioElement.play()`
   completes asynchronously after decode/buffer. **No compensation
   constant can exist.** The skew alone exceeds the drift threshold
   permanently.

The root cause is that `PlaybackState.tickPosition` does not mean the
same thing for every host: a synth host reports *scheduled* position
(ahead of audible output by an amount alphaTab 1.8.3 does not expose),
while a backing-track host's reported position tracks its own
`HTMLAudioElement.currentTime` to ±5ms. **Compensation therefore belongs
at the host's reporting boundary** — broadcast emitted position, not
scheduled — which is one change in one place and would benefit the
synth-only path too.

**Decided: an instrumented `AudioContext` anchor**, not an external
loopback capture. alphaTab drives synth playback through a Web Audio
`AudioContext` it already owns; the fix instruments that context directly
— comparing `AudioContext.currentTime` against the tick position alphaTab
schedules a note-on for — rather than requiring a physical loopback/mic
capture step per device. This keeps calibration in-process and automatic
(no manual per-device calibration step, no external hardware), at the
cost of only covering scheduling-to-audio-graph latency and not latency
introduced downstream of the `AudioContext` (e.g. OS/driver buffering) —
accepted, since that residual is expected to be small and stable relative
to the ~50ms acceptance bar. This is follow-on implementation work against
the host-reporting-boundary fix above, not yet built.

**Acceptance criterion.** Participant separation is measured against a
**~50ms** bar, with **end-state separation as the gate — never corrective
seek count**, which is trivially minimised by ceasing to correct (a
rejected calibration scored 2 seeks while leaving participants ~900ms
apart).

Realtime session state is server-memory-only: an idle-TTL timer destroys
empty sessions, and a server restart drops active ones. `SessionStore`
(`server/src/session/session-store.ts`) is its one write path (constitution
I, F013): handlers read a `Session` through `get()` and change it only
through the store's named mutators (`update`, `updatePlayback`, the
participant mutators, `unlockCatalogues`/`setUnlockedCatalogues`), which
normalize the join code the same way `get()` does.
`session-write-path.test.ts` fails on a direct field write outside the
store. The empty-session
TTL is configurable (`ServerConfig.sessionEmptyTtlMs`, env
`SESSION_EMPTY_TTL_MS`; injected into `SessionStore`), **default 12 hours**
(feedback F001, `research-session-expiration-2026-07-19-9b87.md`): the
timer arms when the last connected participant disconnects and cancels on
any (re)join, so time-since-empty is what distinguishes a resumable
session (band on a break, rejoin within the window with the same code and
full state) from an abandoned one. It deliberately does not go indefinite —
never-expiring sessions slowly pollute the 4-character join-code space
until typos become join-a-stranger's-session leaks. When a disconnect
leaves the session empty while playback is `'running'`, the server flips
`playbackState.status` to `'paused'` (with a fresh `serverTimestamp`)
before arming the timer, so an hours-later rejoin resumes a cleanly paused
session instead of drift-correcting against a long-stale running clock. **No durable backing
store for *session state*** — this remains true after the accounts addition
(constitution v1.5.0). The durable Postgres store introduced for user accounts
holds only identity / catalogue-membership / auth-session records (User
Accounts, below; datamodel.md's Account Layer); live `Session`, `Participant`,
and `PlaybackState` are never persisted, and the server runs unchanged with no
database configured.

A closed socket triggers an immediate `session-state` broadcast to the
rest of the session (`server/src/ws-gateway.ts`'s `close` handler, right
after marking the participant `disconnected`) — remaining participants
see connectivity changes right away rather than waiting for the next
periodic `PlaybackState` broadcast to happen to carry the updated
participant list along with it.

A genuine `song-select` (a different song from the one selected) is a full
stop as well as a reset: besides clearing every participant's part and
readiness and the per-song settings, it sets `playbackState.status` to
`'stopped'` with `tickPosition` 0, exactly as a host `playback-control
stop` does, so every client returns to the Lobby. The host can send it
mid-song (the "Song & part" control stays usable during playback, ui.md),
and nothing of the old song's position carries over. A re-select of the
current song stays a no-op and leaves playback alone. `part-select` has
no playback guard: a participant may change their own part mid-song.

## Reconnect By Identity

A client persists `{code, displayName, participantId}` (e.g. to
localStorage) once a session exists, and passes `participantId` back on
`session-join`. If it matches an existing participant in that session,
the server reclaims that participant (updates `displayName`/
`connectionStatus`, resets `readiness` since the reconnecting client's
renderer/headless instance is gone after a fresh page load) instead of
minting a new one — `id`, `role`, and `joinedAt` are preserved. Without
this, a refreshing host would lose host control permanently: `Session.
hostId` would keep pointing at an old participant id no socket can ever
reclaim.

## Connection Loss & Retry

`client/src/session/ws-client.ts` tracks real WS connection state via
`ConnectionStatus` (`'connecting' | 'connected' | 'disconnected'`,
constitution Principle VI — one named type, not re-typed at each call
site), stored on `ClientState.connectionStatus`. Previously the client
registered only `open`/`message` listeners; a server-down-at-load or a
mid-session drop went completely silent — `send()` already queued
outbound messages while `readyState !== OPEN`, but nothing ever retried
opening a new socket, and nothing told the user why the app appeared
stuck. `ui.md`'s persistent connection-lost banner is driven directly by
this field.

On `error`/`close`, the client sets `connectionStatus: 'disconnected'`
and starts a fixed-interval retry (2s, no exponential backoff/jitter —
this project's self-hosted/small-group scale doesn't warrant it, same
reasoning as elsewhere in this doc) that keeps attempting a fresh
`new WebSocket(url)` until one opens. On success, `connectionStatus`
flips back to `'connected'`. This reuses the same reconnect-by-identity
mechanism above rather than adding a second one: if a session was
already established before the drop (`ClientState.session`/
`selfParticipantId` already set — distinguishing this from the very
first connection, where the original `session-join`/`session-create`
message is still sitting unsent in `pending` and flushes automatically
once the socket opens), the client explicitly re-sends `session-join`
with the persisted `code`/`participantId` on the new socket, hitting the
same server-side reclaim-by-id branch a page refresh already uses. The
retry never gives up — no "couldn't reconnect, give up" dead-end state;
the user can always reload manually.

## Host Succession

If the participant holding `Session.hostId` disconnects, a grace-period
timer (2 minutes) starts. If they reconnect within it (Reconnect By
Identity, above, matching on `Session.hostId`), the timer is cancelled
and nothing changes. If the timer expires with no reconnect, the
longest-tenured currently-connected participant (by `Participant.
joinedAt`, excluding the outgoing host) is promoted: `Session.hostId`
moves to them, their `role` becomes `'host'`, and the outgoing host's
`role` becomes `'member'` (they keep their seat and can still rejoin
later, just without host privileges). If no other participant is
connected when the timer fires, nothing is promoted — an empty-of-
connections session is already covered by the empty-session idle TTL
above.

The disconnect-time timer alone doesn't cover a rejoin into a long-empty
session (the empty-session TTL is hours): everyone leaves, the host's
reassignment timer fires with nobody to promote, and a member rejoining
later would otherwise find `Session.hostId` pointing at a disconnected
participant forever. So `session-join` also checks: if the joined
session's `hostId` belongs to a `disconnected` participant, host
reassignment is (re)scheduled — a no-op if a timer is already pending,
and a host reclaiming their own seat still cancels any pending timer as
before.

This grace period is configurable (`ServerConfig.hostReassignGraceMs`,
env `HOST_REASSIGN_GRACE_MS`) — mainly so it can be shortened for tests;
production default is 2 minutes.

**Catalogue unlock re-derives on host change.** Whenever `Session.hostId`
changes — succession here, or an explicit Host Transfer (below) — the
membership-derived slice of `Session.unlockedCatalogueIds` (datamodel.md) is
recomputed from the *new* host's durable `CatalogueMembership` set, not left
intact. A private catalogue unlocked *only* because the departed host was a
member re-locks if the new host isn't a member (and no one typed its key this
session); a catalogue unlocked by a key typed this session stays unlocked
(that's a session fact, tied to no user). This keeps host-only auto-unlock
coherent — private content never outlives the authenticated host that granted
it, closing the leak an all-anonymous post-succession session would otherwise
carry (accounts design §13 S4). With accounts disabled (no DB), there is no
membership-derived slice and this recomputation is a no-op.

## Start Negotiation (Explicit Readiness)

`explicit-participant-readiness`: readiness has a human-confirmation
stage on top of asset loading (datamodel.md's `ReadinessStatus`). A
participant flips `loaded → ready` (or back) with a `ready-set` client
message, handled like `readiness-update` and broadcast in
`session-state`.

When the host sends `playback-control start` and **every connected
participant is `ready`**, playback starts exactly as today — no new
round-trips on the happy path. Otherwise the server **holds the start**
and runs a confirmation exchange:

- `start-confirmation-needed { notReadyCount }` → the host (opens the
  "N participants are not yet ready, start anyway?" modal).
- `host-start-pending` → each not-ready connected participant (opens
  their "Host wants to start, are you ready?" modal). A participant
  answering "I'm ready" during the window is an ordinary `ready-set`;
  the updated count reaches the host via the normal `session-state`
  broadcast.
- The host answers with a start-anyway confirm (proceeds with the normal
  start flow) or a cancel (nothing starts). Either way the server sends
  `host-start-resolved { started }` to the pending participants, which
  auto-dismisses their modal.
- **Auto-resolve on zero (feedback-host-start-modal-stale-count-bc66 F001)**:
  if a `ready-set` brings the pending negotiation's not-ready count to `0`
  before the host answers, the server auto-resolves the negotiation as a
  start-anyway confirm — proceeding with the normal start flow immediately,
  the same as an explicit host confirm — rather than leaving the host's
  modal open showing a stale "0 participants are not yet ready" prompt.
  `host-start-resolved { started: true }` still goes to the (now-empty) set
  of pending participants for symmetry with the explicit-confirm path.

Only one negotiation is pending per session at a time; a second host
`start` while one is pending replaces it (recount, re-broadcast).
Disconnection of the host while pending cancels the negotiation
(resolved `started: false`). All state is in-memory session state like
everything else here — no persistence.

## Host Transfer

Besides Host Succession's disconnect-triggered fallback (above), a
currently-connected host can also move `Session.hostId` deliberately,
through two entry points that share one underlying mechanism rather than
each reimplementing it:

- **Direct delegation** — the host picks a specific connected participant
  and hands off immediately, no consent step. Message: `host-delegate
  { targetParticipantId }`, host-only (same authorization pattern as
  `playback-control`/`song-select`: host id checked against the
  connection's participant id). Rejected if the target isn't an existing,
  currently-connected participant, or is the sender themselves (a no-op,
  rejected rather than silently ignored so the UI can surface it as an
  error).
- **Participant-initiated request** — a non-host participant asks first,
  and the host explicitly grants or declines. Message: `request-host` (no
  payload beyond connection identity) sets `Session.pendingHostRequest`
  (datamodel.md) to the requester's `Participant.id`, rejected if the
  sender is already host or a different request is already pending — one
  outstanding request at a time, first-come-first-served. The host
  declines with `host-request-decline` (host-only, rejected if nothing is
  pending), which just clears `pendingHostRequest` with no transfer.
  Granting a pending request is **not** a separate accept message — the
  host grants it by sending `host-delegate` targeting the requester, the
  same message Direct Delegation uses. This is deliberate, not an
  oversight: once a request is pending, "delegate to that participant" and
  "accept their request" are the same action with the same effect, so
  giving them separate messages would mean two code paths producing an
  identical `hostId`/`role` outcome — exactly the duplication constitution
  Principle II exists to prevent. `host-delegate`'s handler clears
  `pendingHostRequest` to null as part of its transfer whenever the target
  it just promoted matches the pending requester (a no-op if there was no
  pending request, or if the host delegated to someone other than the
  requester — in which case the original request is simply left pending,
  still awaiting an explicit grant or decline).
- **Shared transfer mechanics**: both entry points, and Host Succession's
  own disconnect-triggered promotion, perform the identical field swap
  (`Session.hostId` moves to the new host, their `role` becomes `'host'`,
  the outgoing host's `role` becomes `'member'`, seat/`joinedAt` otherwise
  unchanged) through one function (`transferHost(session, toParticipantId)`
  in `server/src/session/host-succession.ts`, exported and reused by
  `host-delegate`'s and Host Succession's own promotion handler alike) —
  not three independently hand-written copies of the same swap.
  `host-request-decline` never calls it, since declining performs no
  transfer.

If the requesting participant disconnects while their request is still
pending, the server clears `Session.pendingHostRequest` as part of the
same disconnect handling that marks them `disconnected` — an unreachable
participant shouldn't remain as a live pending request the host could
still act on. If the *host* disconnects while a request is pending,
`pendingHostRequest` is left as-is and Host Succession's own promotion
logic proceeds independently on its own schedule, regardless of
`pendingHostRequest`'s value — the newly-promoted (or reconnected
original) host can still grant or decline the same pending request
afterward. No timeout auto-clears an unanswered request; this app's
small-group trust model doesn't call for one, and an ignored requester
isn't blocked from anything except submitting a second request while the
first is still pending.

Every mutation above (`host-delegate`, `request-host`,
`host-request-decline`) broadcasts the updated `session-state` the normal
way — no separate result message or side-channel notification, consistent
with Principle I: every participant, not just the host, sees who's
requesting and who currently holds host privileges from the same shared
state.

## Host Remove Participant

Separate from Host Transfer (above) — removing a participant, not
transferring host privileges. Message: `host-remove-participant
{ participantId }`, host-only (same authorization pattern as
`host-delegate`/`playback-control`: host id checked against the
connection's participant id; a non-host sender gets an `error` message,
`server/src/handlers/host-remove-participant.ts`). The handler filters the
target out of `Session.participants` and broadcasts the updated
`session-state` the normal way — no separate result message, same as
every other mutation in this section.

The removed participant's own socket is not closed server-side and
receives that same `session-state` broadcast like every other connection
(`ConnectionRegistry.broadcast` builds each recipient's copy from that
recipient's own still-attached `conn.participantId`) — it just no longer
finds an entry for itself in `Session.participants`. The client, not the
server, detects this: `ws-client.ts`'s `session-state` handler checks
whether the broadcast's `selfParticipantId` matches the store's current
`selfParticipantId` (an idempotency guard, so this only fires once) and is
now absent from `session.participants`. On a match, it pushes a toast,
clears the persisted session identity (`clearStoredSession()`), resets
the client with store.ts's `resetToLanding()` (the same reset
`leaveSession()` uses), and closes its own socket — while also setting a `suppressReconnect` flag so the socket's
`'close'` listener does not schedule its usual reconnect-and-rejoin
attempt (which would otherwise just rejoin the session this participant
was just removed from). See ui.md's Participants tab and "Removed from
session" state.

## Host Layout & Early Stop Controls

Two host-only session settings, each following the same message/broadcast
shape as `lobbyCursorTick`/`spotlightMode` (Session & Real-Time Sync,
above) — a host-authorization-checked message sets the field, the normal
`session-state` broadcast carries it to everyone, no dedicated result
message:

- **"Everyone follows me" bars per row** (feedback-settings-playback-and-
  view-tabs-5d21 F004, replacing `host-mandated-bars-per-row-layout`'s pin):
  `bars-per-row-set { hostBarsPerRow: HostBarsPerRow | null }` sets
  `Session.hostBarsPerRow` (datamodel.md), host-only (same authorization
  check as `playback-control`). `{ barsPerRow }` turns it on with the host's
  own choice (`null` = Auto; otherwise a whole number of 1 or more, else an
  `error`); the host's client sends it again on every change to that choice
  while it's on. `null` turns it off. `transferHost` turns it off too, and a
  song change leaves it alone. Every participant's client applies the
  effective value (the host's while on, its own otherwise) to the live tab
  through alphaTab's `settings.display.barsPerRow` + `updateSettings()` +
  `render()` (Tab Rendering, below; `setEngineBarsPerRow`), with no
  renderer rebuild.
- **`host-set-early-stop-point-for`**: `early-stop-set { tickPosition:
  number | null }` sets `Session.earlyStopTick` (datamodel.md), host-only. The
  server enforces the stop the same way it already enforces a host Stop —
  once the host-reported `tickPosition` (Session & Real-Time Sync, above)
  reaches or passes `earlyStopTick` while `playbackState.status ===
  'running'`, the server transitions `playbackState.status` to `'stopped'`
  and broadcasts it, same as a manual `playback-control stop`. Resets to
  `null` on song change, same lifecycle as `lobbyCursorTick`.
- **`per-song-default-start-point`**: `start-marker-set { bar: number |
  null }` sets `Session.startMarkerBar` (datamodel.md), host-only. A bar must
  be a whole number, 1 or more, or the server answers with an `error` and
  changes nothing; `null` clears it, and clearing while stopped also resets
  `playbackState.tickPosition` to 0. A genuine `song-select` sets it from the
  new song's `CatalogSong.defaultStartBar`. The server holds only the bar: the
  host's client maps it to a tick and sends a `playback-control seek` after
  song select, after every Stop, and when the marker changes while stopped.
  A seek event from the tab is broadcast only when it follows a real click
  on the tab (alphaTab's `beatMouseDown`) made while seek on click is on, so
  alphaTab's own late seek event after a Stop's `pause()` can't move the
  session's stopped position. The position strip's and arrow keys' seeks go
  out without a click, through `seekAsHost`, which also clears a pending
  click.

## Input Validation (feedback-input-sanitization-hardening-7a9a)

`displayName` (`session-create`/`session-join`, `server/src/handlers/
session-create.ts`/`session-join.ts`) and the activation-key input
(`catalogue-unlock`, `server/src/handlers/catalogue-unlock.ts`) are
validated server-side by one shared function before being accepted, rather
than trusting client input or relying only on Svelte's default
interpolation escaping on render: control characters and HTML/script-like
content are rejected or stripped, Unicode/emoji pass through unchanged
(a real display-name use case), and a fixed max length is enforced (both
values are currently unbounded). A value that fails validation is
rejected as an `error` message (ui.md States), the same pattern other
rejected inputs already use here — not silently truncated/mutated
server-side without telling the client what was sent back.

**Every WS message is shape-checked once, in `dispatch`** (constitution IX;
feedback-code-audit-2026-11-28-0502 F006). The parsed frame reaches
`dispatch` as `unknown`, and `parseClientMessage` checks it against its
named `ClientMessage` type (datamodel.md Normalization Rules). A frame that
isn't valid JSON, has an unknown `type`, or has a missing or wrong-typed
field gets `{ type: 'error', message: 'Malformed message' }` and reaches no
handler, so no setter can store or broadcast a raw value. Domain rules stay
in the handlers that own them: the display-name and activation-key checks
above, the join-code format, and the start marker and bars per row being
whole numbers of at least 1.

Display names are the one exception to the HTML-character rule
(feedback-prod-walkthrough-2026-11-28-4c03 F001): an apostrophe and an
ampersand are allowed ("O'Brien", "Tom & Jerry"), because names are only
ever rendered as text, never as markup (no `{@html}` or `innerHTML` takes
one). `<`, `>` and `"` stay refused. The Landing view's inline message says
which rule a name breaks (too long, or a refused character) rather than
just "invalid".

**Path-forming input uses an allow-list** (constitution IX;
feedback-code-audit-2026-11-28-0502 F001). `validateField` is a reject-list,
which is fine for display text but not for anything that becomes a path. A
catalogue slug (`POST /catalogues`) passes `validateSlug`, which wraps the
shared `isValidCatalogueSlug` (`^[a-z0-9-]+$`, at most 64 characters,
`default` reserved). The pipeline's `createCatalogue` applies the same rule.
An upload's artist and title stay display text (any script and case, so
"Sigur Rós" survives into `meta.json`), but `validateSongTextField` holds
them to letters, marks, digits, spaces and punctuation with no `/` or `\`,
so they can't leave the one path segment `buildStagedFilename` puts them
in. Every path built from these values also goes through the pipeline's
`resolveUnder`, which throws unless the result lands strictly under its
root.

## Song Catalog Delivery

The catalog (`CatalogSong[]` grouped by `Catalogue`, scanned by
`catalog-loader.ts`'s `loadCatalog` and held by the server's one
`CatalogStore`, datamodel.md) is server-global — it isn't part of any one
`Session` and isn't re-scanned per request; only an authoring write
(In-App Authoring, "Mutation model") or a catalog sync (Catalog Sync,
below) re-scans it. A client
receives the catalog once, right after its `session-create`/`session-join`
succeeds, as its own message distinct from `session-state` (which only
ever carries one session's state, not the server-wide catalog). A **public** `Catalogue`'s metadata (`id`, `name`, `public`) and its
`CatalogSong[]` are always included. A **private, not-yet-unlocked**
catalogue is withheld **entirely** — not just its songs but its metadata
(`id`, `name`) too — so the client never learns a locked catalogue exists,
its id, or its name (`visibleCatalog` in `song-catalog/visible-catalog.ts` omits it from the
emitted `catalogues`). Only once `Session.unlockedCatalogueIds` contains that
catalogue for this session does it appear — metadata and songs together — in
the delivered catalog. See Catalogue Activation Key Unlock, below, for the one
case that re-sends this message mid-session.

Catalog file assets (`CatalogSong.gpFilePath`, `CatalogSong.lyricsLrc`,
and — for a recording-capable song — `CatalogSong.recordingPath`)
live on the server's disk under `catalog/<song-slug>/`, or
`catalog/<catalogue-slug>/<song-slug>/` for a song belonging to a
non-default catalogue (pipeline.md), but `CatalogSong` as published to a
client carries a client-fetchable URL, not that disk path — the server
exposes the catalog root as static HTTP content (e.g.
`/catalog/<catalogue-slug>/<song-slug>/<file>`), and `catalog-loader.ts`
rewrites each on-disk path to its corresponding URL before the loaded
`CatalogSong[]` is ever handed to a socket. When resolving a song's `.gp`,
the loader selects the first *non-hidden* `*.gp` in the song directory:
dotfile / macOS AppleDouble sidecars (a `._<name>` companion that encodes a
file's extended attributes — e.g. left behind when the catalog is moved to
the deployment volume with a `tar` that preserves xattrs) are ignored, never
picked as the tab source, since a `._Foo.gp` both ends in `.gp` and sorts
ahead of the real `Foo.gp`. This is the same skip-not-fatal posture the
loader already applies to a malformed song or catalogue entry — an
unrecognized `.`-prefixed file is noise, not a song asset.

**What `/catalog/` serves (2026-11-30).** Only `.gp`, `.lrc` and `.mp3`
files, the only kinds the client fetches, and never a path with a `.`
segment; anything else is 404. So `catalogue.json` (a private catalogue's
key record), `meta.json`, `consent.json` and backups are never public.

**Private catalogue files need a signed link (2026-11-30,
`private-catalogue-file-access`).** A private catalogue's tab, lyrics and
recording are served only with `?exp=…&sig=…`, an HMAC-SHA256 over the
file's path relative to the catalog root, the catalogue's key epoch and the
expiry (`song-catalog/file-links.ts`). `visibleCatalog` adds it to
`gpFilePath`, `lyricsLrc` and `recordingPath` of every private song it
sends, so a link exists only for a session that can see the catalogue
(unlocked, a member's, or owned). A link expires 24 hours after the end of
the hour it was made in (24 to 25 hours, stable within the hour); every
`catalog` message, including the one each join and automatic rejoin gets,
carries fresh links. The secret is 32 random bytes made at boot and kept in
memory (`CatalogStore.fileLinks`): a restart, or rotating the catalogue's
key, ends every link. `catalog-static.ts` finds the catalogue from the path
(a top-level song folder is `default`, otherwise the first segment) and
answers 404, the same as a missing file, for a private file without a valid
link, a link for another file, and a folder the catalog doesn't know.
Public catalogues and `default` stay unsigned. A signed link is a plain URL,
so the client's `fetch` calls carry it unchanged, and anonymous participants
need no cookie.

`catalog-static.ts`'s existing
handler needs no change for the nested layout — it already serves
whatever's under `CATALOG_ROOT` by relative path, catalogue subdirectory
or not. It does, however, need two changes for recordings: an
`audio/mpeg` entry in its content-type map (everything unrecognized
currently falls back to `application/octet-stream`), and **HTTP Range
request support** — it presently pipes a plain `200` with no range
handling, which an `HTMLAudioElement` requires in order to seek. Seeking
is not optional here: drift correction and every host seek land on the
audio element as a range request. This is the first HTTP surface this server exposes — until now it
was WebSocket-only (`ws`) with no static-file serving at all; the
WebSocket upgrade and the static catalog route share the same underlying
`http.Server` instance rather than running as two separate listeners on
two ports.

Song selection is host-only, following the same authorization check as
`playback-control` (host id vs. the connection's participant id): the
host picks a `CatalogSong.id`, which sets `Session.selectedSong` and
`Session.availableParts` and is broadcast to all participants via the
normal `session-state` broadcast — no separate message type is needed for
the result, only for the host's selection action. Selecting a song from a
catalogue the session hasn't unlocked is rejected as an error (mirroring
an invalid `CatalogSong.id`) — this can only happen from a stale/tampered
client, since an unlocked-catalogue's songs are the only ones a normal
client ever has to pick from.

## Catalog Sync (from GitHub)

Feature `catalog-sync-from-github` (built 2026-11-30). The deployed catalog
root (`CATALOG_ROOT`, the Railway volume) follows the private catalog
repo's branch without a restart, so live sessions survive a catalog
change. Off unless `CATALOG_SYNC_REPO`, `CATALOG_SYNC_GITHUB_TOKEN` and
`CATALOG_SYNC_WEBHOOK_SECRET` are all set (`config.ts` `catalogSync`;
`CATALOG_SYNC_BRANCH` defaults to `main`).

- **Trigger.** `POST /webhooks/catalog` (`routes/catalog-webhook-route.ts`)
  checks GitHub's `X-Hub-Signature-256` over the raw body (constant-time,
  1 MiB cap) before parsing anything: bad or missing signature 401, body
  too large 413, `ping` and other events 204, a push to another branch or
  repo 204, an accepted push 202 with a sync queued. The server also syncs
  once at startup, after `listen`, in the background.
- **What a sync does** (`song-catalog/catalog-sync.ts`). It reads the
  branch head at the time it runs (never the commit named in a webhook, so
  late deliveries can't roll back), lists the commit's regular files
  through GitHub's git data API (`github-catalog-source.ts`; a truncated
  tree fails the sync), and downloads only files whose git blob hash
  differs from what's on disk. Paths with a `.` segment, and files at the
  repo's top level (its own docs, some private, which `/catalog/` would
  otherwise serve), are skipped; any
  absolute, `..`, empty-segment or backslash path refuses the whole sync.
  Downloads are hash-checked and staged in `.catalog-sync-staging/` inside
  the catalog root (same filesystem, so they rename into place); a failed
  download changes nothing. Then: backups, renames, deletions, manifest,
  and, if anything changed, `rescanAndBroadcastCatalog` (as after an
  upload).
- **Manifest and deletions.** `.catalog-sync.json` records the commit and
  each synced path's blob hash. A file is deleted only if the previous
  sync wrote it and the new commit lacks it, so files git doesn't track
  (recordings, songs uploaded in the app, `.bak` backups) are never
  touched and the first sync deletes nothing. Git wins where both write
  the same path: an uploaded song at a tracked path reverts at the next
  sync, after being backed up.
- **Backups.** Before overwriting or deleting a file that isn't exactly
  what the previous sync wrote, the sync copies it to
  `.catalog-sync-backups/<time>-<commit>/<path>`; the newest 20 such
  directories are kept.
- **Guards.** A catalog root containing `.git` (a local checkout) is never
  synced. Syncs never overlap; requests during a sync queue at most one
  more. `/catalog/` serves no path with a `.` segment, so the manifest,
  staging and backups are never public (`catalog-static.ts`), and the
  loader never treats a dot directory as a catalogue or song
  (`catalog-loader.ts`).
- **Live sessions** keep the song as loaded: `availableParts` is set when
  the host picks a song and clients have already loaded its `.gp`, so a
  change to a selected song shows once the host switches to another song
  and back (re-picking the same song is a no-op), or in a new session.
- **Not synced:** `recording.mp3` files, which git doesn't track; a catalogue owner
  uploads one in the app (Recording upload, In-App Authoring). Copying it
  to the volume over `railway ssh` is the operator's fallback.

## Catalogue Activation Key Unlock

Host-only, same authorization pattern as song selection above. Message:
`catalogue-unlock { key }` — **no `catalogueId`**. Because a locked
catalogue's metadata is never sent to the client (Song Catalog Delivery,
above), the host has nothing to name; they type a key only, and the server
resolves *which* catalogue it unlocks. The server iterates every **locked,
not-yet-unlocked** catalogue (`!public && salt && hash && id ∉
Session.unlockedCatalogueIds`), computes `crypto.scrypt(key,
storedSalt, storedHash.length)` (the stored hash is 64 bytes; the async
form, all candidates in parallel, so the hash never blocks the event loop,
F013) for each, and compares it to that catalogue's stored hash with
`crypto.timingSafeEqual` — not a plain `===`, to avoid a timing side-channel
on the hash comparison itself. A stored hash that decodes to no bytes (not
hex) never matches, since an empty scrypt output would compare equal to it.
The session is re-read once the hashes finish, and only ids not already
unlocked are added and broadcast, so two overlapping unlocks with the same
key add it once. **Every** catalogue whose hash matches is
unlocked, so one key can open several catalogues that share it (e.g. a
series split into "Kinda Bad I" and "Kinda Bad II", whose records carry
the same salt and hash). The comparison runs against every locked catalogue rather than
early-returning on a public/already-unlocked one, so neither timing nor
behavior leaks which ids exist. A non-host request is rejected before any key
comparison. A key matching no locked catalogue is just an `error` message
(ui.md States), not a distinct response shape — the client can't tell "wrong
key" from "no such catalogue" or "server declined for another reason",
consistent with this app's terse error-toast pattern elsewhere and the
constitution's no-rate-limiting Production Posture (nothing here needs to
distinguish failure reasons to a potential brute-forcer).

On a correct key: each matched catalogue's id is appended to
`Session.unlockedCatalogueIds`, and the server broadcasts **two**
messages to every connected participant in the session, not one — the
normal `session-state` broadcast (so every participant's UI reflects the
newly-unlocked catalogue immediately) and a fresh `catalog` message
carrying that catalogue's now-visible `CatalogSong[]` entries.
Two messages because they're genuinely different payloads for different
audiences by today's existing message shapes (`session-state` is
per-session state, `catalog` is server-global song data) — introducing a
combined message type only for this one case would duplicate what
`session-state`/`catalog` already carry, not simplify anything.

**Persisting the unlock (logged-in host only).** When the unlocking host is a
logged-in `User` (their connection carries a valid `AuthSession` — User
Accounts, below), a successful key unlock *also* writes a durable
`CatalogueMembership` (`grantedVia:'key'`, `keyEpoch` = the catalogue's current
Activation-Key `epoch`, datamodel.md). On that user's next session the
catalogue auto-unlocks from the membership with no re-typing — the whole point
of the accounts feature. An anonymous host's unlock stays per-session as today,
persisting nothing. Rotating a leaked key bumps the catalogue's `epoch`,
stranding memberships redeemed under an older epoch (§13 S5). Writing the
membership is **best-effort**: if the durable store is unavailable the unlock
still succeeds for the current session (graceful degradation, User Accounts
below) — it just isn't remembered next time.

## Tab Rendering

Tabs are rendered live, client-side, from the published `.gp` file
(`CatalogSong.gpFilePath` — one multi-track file per song, loaded once and
shared across parts via `CatalogPart.trackIndex`, datamodel.md) using
`@coderline/alphatab`. There is no offline render stage or per-density
asset — bars-per-row density is a live alphaTab display setting, not a
stored variant (datamodel.md Normalization Rules). Default render
settings, carried forward from the prior pipeline's proven configuration
and now applied at client render/init time instead of offline:

```js
// isPercussion is read directly from the parsed track's own data
// (track.isPercussion, client/src/tab/tab-renderer.ts), not stored in
// the datamodel — alphaTab already exposes this natively (constitution
// Principle V).
const settings = new at.Settings();
settings.core.engine = 'svg';
settings.core.fontDirectory = '/font/'; // Bravura assets served as a static client asset — see Font & Worker Setup below
// Verified during implementation: alphaTab's web-worker auto-detection
// silently fails under Vite's ESM dev/build output (render() was a no-op
// with workers enabled); main-thread rendering works immediately.
settings.core.useWorkers = false;
settings.display.layoutMode = at.LayoutMode.Page;
// Phone screens get a larger render scale so notation is legible without
// pinch-zoom (client/src/tab/tab-scale.ts's tabScaleForViewportWidth) — Page
// layout re-wraps bars to the container, so this can't introduce
// horizontal overflow.
settings.display.scale = tabScaleForViewportWidth(window.innerWidth);
// settings.display.barsPerRow: the host's own value while "Everyone
// follows me" is on (Session.hostBarsPerRow, datamodel.md), otherwise the
// participant's own preferences.ts barsPerRow value (client-local,
// default Auto) — -1 (auto-wrap) for Auto. Applied live on change
// (setEngineBarsPerRow: updateSettings() + render(), no rebuild).
settings.display.staveProfile = isPercussion ? at.StaveProfile.Score : at.StaveProfile.TabMixed;
// TabRhythmMode.Automatic silently falls through to Hidden for TabMixed — must be explicit.
if (!isPercussion) settings.notation.rhythmMode = at.TabRhythmMode.ShowWithBars;

// Colors: brand.md's token values (Tab Notation & Playback Cursor),
// applied by client/src/tab/tab-renderer.ts's applyThemeColors() — not CSS
// variables (alphaTab's RenderingResources fields are typed as Color
// objects, not strings). applyThemeColors() assigns at.model.Color
// instances (RGBA) from client/src/tab/brand-colors.ts's darkTabColors/
// lightTabColors, selected by the theme parameter passed into
// createTabRenderer/setTheme — no sentinel-then-CSS-fill-match
// indirection needed, unlike the old static-SVG pipeline.

// Hide score header fields — the app renders title/artist/part in HTML.
// Keep EffectMarker (section labels); suppress free text annotations and
// EffectTempo (tempo is shown in the app's own transport UI, not inline
// in the score — the old pipeline's code suppressed EffectTempo despite a
// comment claiming it was kept; suppressing it is the resolved, intended
// behavior).
const NE = at.NotationElement;
[
    NE.ScoreTitle, NE.ScoreSubTitle, NE.ScoreArtist, NE.ScoreAlbum,
    NE.ScoreWords, NE.ScoreMusic, NE.ScoreWordsAndMusic, NE.ScoreCopyright,
    NE.GuitarTuning, NE.TrackNames, NE.EffectText, NE.EffectLetRing, NE.EffectTempo, NE.EffectPalmMute,
].forEach(el => settings.notation.elements.set(el, false));
```

**Revised during implementation**: `mainGlyphColor` is a flat value, not a
base color with CSS overrides layered on top as originally planned.
Verified empirically (live-rendered SVG DOM inspected in a real browser):
alphaTab's SVG output carries no per-glyph-type class — every glyph
(fret numbers, stems, beams, bend/slur geometry) is a `<text>` element
distinguishable only by its resource-assigned `fill`, so there is no CSS
selector that can split `mainGlyphColor` into sub-roles. brand.md has the
full color reasoning and values, and documents a feature request filed
with alphaTab requesting finer-grained resource colors or semantic
classes, which would let this be revisited if it lands upstream.

### Horizontal view (2026-11-27)

The page (vertical) layout keeps alphaTab's `ScrollMode.Continuous`
behavior, each new row scrolled to the top of the page, through its own
`customScrollHandler` (`client/src/tab/vertical-scroll-handler.ts`,
feedback-prod-walkthrough-2026-11-28-4c03 F002). alphaTab 1.9.0's handler
scrolls exactly to the row's bounds, but a row's section label is drawn
a few pixels above them, so on load bar 1's label sat cut off at the top
with the cursor parked on it, and each row's label was clipped as it
arrived. The custom handler aims at the row's top (`staffSystemBounds`)
and stops `ROW_HEADROOM_PX` (24) short of it; `player.scrollOffsetY` (the
top lyrics strip) still applies on top.

The personal horizontal view (ui.md Playback View, `horizontal-scroll-view`)
is alphaTab's own horizontal layout and scroll mode, not a custom renderer
(Principle V):

- `display.layoutMode = LayoutMode.Horizontal` (one staff system for the
  whole song; `display.barsPerRow` is not applied), `player.scrollMode =
  ScrollMode.Smooth` (alphaTab keeps the on-time position at
  `scrollOffsetX` and scrolls the sheet past it beat to beat with its own
  rAF animation), and `player.scrollElement` = the view's tab band
  (`.tab-scroll`, `overflow-x: hidden`), so only that band scrolls, never
  the document. alphaTab caches the scroll element on first use and fixes
  the layout's scroll handler, so turning the view on or off rebuilds the
  engine (the same teardown as a source switch).
- `scrollOffsetX` stays 0. The band pads its left edge by the playhead's
  offset (`--hview-playhead`, 25%), so even the first beat can sit under
  the playhead; a negative offset would clamp at `scrollLeft` 0. The
  default Smooth handler still pads the sheet's right end (canvas
  `padding-right`), so the last beat reaches the playhead too.
- **Upstream bug worked around**: in 1.9.0,
  `HorizontalSmoothScrollHandler.forceScrollTo` scrolls the *vertical*
  axis to the beat's x (`scrollToY(onNotesX + scrollOffsetY)`).
  `api.scrollToCursor()` lands there, and both the engine (every Start,
  the cursor-follow fix) and alphaTab (every pause) call it. The engine
  installs `api.customScrollHandler` (`horizontal-scroll-handler.ts`):
  alphaTab's `onBeatCursorUpdating` unchanged, `forceScrollTo` scrolling
  horizontally. Worth reporting upstream.
- alphaTab only scrolls while playing, so the engine also calls
  `scrollToCursor()` after each render and after every seek while not
  playing (start-marker park, Spotlight, the host's click-to-seek), two
  frames later so alphaTab has moved its cursor first.
- The beat cursor is hidden (the app's playhead line stands in for it;
  alphaTab notes that its cursor and scroll animations drift slightly);
  the bar highlight stays.
- The render scale fits the staff to the tab band's height, between 60%
  of the start scale and the start scale, re-fitted after each render and
  whenever the band resizes (a phone turned from portrait; the horizontal
  layout doesn't re-render on a resize by itself). Changes under 0.02 are
  ignored, so a fit can't loop.
- The early-stop dim is placed after each render and once the MIDI (tick
  cache) exists.
- The lyrics band (`horizontal-lyrics-band.ts`) reuses the ticker's
  placed syllable stream on the playback timeline. Items sit at
  `position × scale` (about four characters per quarter note), pushed
  right just enough not to overlap, and the band moves along a
  piecewise-linear map through every item's anchor, extrapolated per
  frame from alphaTab's position reports at their measured rate, so it
  glides and each syllable reaches the playhead on its own tick. Repeats
  read forward in the band, while the tab, which lays each written bar
  out once, jumps back at a repeat sign (alphaTab has no unrolled-repeat
  layout).

### Recording Playback Mode

`sync-tabs-to-real-audio`. When the host switches the session to the **recording**
audio source for a recording-capable song (ui.md — a host-controlled
session setting), every participant's alphaTab
instance is built with `settings.player.playerMode =
PlayerMode.EnabledBackingTrack` instead of the default synthesizer mode,
with the song's `recording.mp3` supplied as the score's backing track and
its `syncPoints` applied at `scoreLoaded` via
`Score.applyFlatSyncPoints()` (datamodel.md `FlatSyncPoint`). alphaTab
then drives an `HTMLAudioElement` itself and keeps `api.tickPosition` and
every position event working exactly as before — which is why the tick
consumers (cursor, lyrics ticker, lyrics sheet, beat widget, the host's
tick report) don't change: they are clock-source agnostic. The position
strip is the exception, on purpose: its fill and times are in the
recording's time, so `song-clock-binding.ts` publishes the bar map with
`recordingClock` (`song-clock.ts`) in place of the synth's clock in
recording mode (ui.md Position strip).

Player mode is fixed at construction, so **switching source tears down
and rebuilds the engine**, the same trigger shape as a song change —
not a live mutation on the running instance.

Two existing mechanisms need mode branches:

- **Readiness** currently gates on `scoreLoaded && soundFontLoaded`. A
  backing-track instance loads no sound font and may never fire
  `soundFontLoaded` at all, so in recording mode readiness is
  `scoreLoaded` + backing-track load, for every participant in a
  recording-mode session.
- **Count-in** scheduling and the count-in cursor guard both key off
  synth count-in volume and must be bypassed in recording mode — see
  ui.md for the user-visible stance (the recording's own intro is the
  count-in).

alphaTab cannot mix synthesized audio with a backing track (upstream
#1961), which is what forces the mode-scoped carve-out of per-part
mute/solo and the metronome documented in ui.md — this is a library
constraint, not a design choice.

**Session-scoped, not per-participant.** `Session.playbackSource`
(datamodel.md) applies to every participant at once. A per-participant
design was measured and rejected: mixed synth/recording sessions cannot
be held in audible sync while the synth path's output latency remains
unmeasurable (ui.md records the user-facing consequence). Since alphaTab
fixes `playerMode` at construction, a host's source change tears down and
rebuilds every participant's engine — the same trigger shape as a song
change.

A `playback-source-set` message carries the host's toggle, following the
same host-authorization check as `playback-control`, and is rejected
while playback is `running`. The default comes from the song
(`default-to-recording-source`): a genuine `song-select` sets
`playbackSource` to `'recording'` when the new song is recording-capable
and `'synth'` otherwise, so every participant's first engine for that song
is built in the right `playerMode` with no synth-then-rebuild step.

### Audio Engine Warm-Up

`client/src/playback/readiness.ts#warmUpAudioOutput(api)` pre-warms the Web Audio
`AudioContext` alphaTab's player owns as soon as `api.player` exists
(`client/src/playback/playback-engine.ts`, right after the api is created at
part-selection time, and again on `api.playerReady` since `api.player`
isn't guaranteed to exist synchronously right after construction) —
well before the "Start" button's own `play()` call would otherwise
trigger the first context creation/resume. It calls alphaTab's public,
documented `ISynthOutput.activate()` (reachable via the equally public
`AlphaTabApi.player.output`) — idempotent, safe to call more than once,
and unlike F001/T014's investigation into output-latency compensation
(which found no stable public route to the underlying `AudioContext`),
this one is a fully supported part of alphaTab's public API surface, not
an internal cast.

This targets a classic Web Audio first-buffer glitch as the working
hypothesis for the reported playback-start stutter: an `AudioContext`
created/resumed for the first time exactly when playback is expected to
start can glitch on its first few callbacks while the graph spins up.
**Caveat**: this pass could not empirically confirm the pre-warm
eliminates the reported stutter — that requires live audio A/B testing
(warm vs. cold start) this environment can't perform (no interactive
browser with real audio output). The mechanism itself is clean, safe, and
already verified not to regress existing playback behavior (client's
unit and CT playback suites, including tests exercising real synthesized
playback, all pass with it in place) — but its actual effect on the
reported stutter should be confirmed live in a future pass.

### Font & Worker Setup

Three more implementation-verified deviations from what the render-settings
block above might suggest at a glance:

- alphaTab's Vite plugin is used for workers only, not for assets. It
  was broken in the 1.8.x releases (`@coderline/alphatab/vite` referenced
  a build file missing from the published package) and has been its own
  package, `@coderline/alphatab-vite`, since 1.9.0. Both Vite configs
  (`client/vite.config.ts` and `playwright.config.ts`'s `ctViteConfig`)
  apply it with `assetOutputDir: false`: font assets (Bravura,
  OFL-licensed) and the SoundFont stay committed in the client's static
  assets and are served from `/font/` and `/soundfont/`, with
  `core.fontDirectory` pointed at that path. Both are unmodified copies of
  alphaTab 1.9.0's `dist/font/` and `dist/soundfont/`; `client/public/README.md`
  records their provenance and how to re-check them on an alphaTab upgrade.
- `core.useWorkers` must be `false` (see code block above) — alphaTab's
  web-worker script auto-detection assumes a single bundled script file,
  which doesn't hold under Vite's ESM module output. Main-thread
  rendering works without issue at the scale this app needs.
- No `settings.core.scriptFile` is set, and no worker script is vendored.
  alphaTab's ESM build *always* starts its audio player worker with
  `new Worker(new URL('./alphaTab.worker.mjs', import.meta.url), {type:
  'module'})` under any Vite/Webpack-bundled environment detection.
  `core.scriptFile` is only a fallback reached inside a `catch` for a
  *synchronous* Worker-construction error, which a Worker pointed at a
  hanging or 404ing URL never produces (`new Worker()` doesn't throw on
  404), so it never rescued anything. The app used to set it to a vendored,
  unpatched 1.8.3 `client/public/alphaTab.worker.js`; both were removed
  (feedback-code-audit-2026-11-28-0502 F029). An earlier version of this
  section claimed that setting kept the worker alive; a real-browser
  investigation of feedback-lyrics-only-view-d7d8 (2026-07-04) traced the
  actual cause. The ESM-URL Worker attempt is made in *both* of this app's
  environments — it is never skipped — but resolves through two different,
  unrelated mechanisms, verified via a real-browser network trace of each:
  - **Dev server** (`vite`): the request (`new URL('./alphaTab.worker.mjs',
    import.meta.url)`, resolved against alphaTab's own package location)
    goes out and is served by Vite's `/@fs/` raw-filesystem passthrough,
    straight out of `node_modules/@coderline/alphatab/dist/` — no
    building/rewriting involved. This only resolves because alphaTab is
    excluded from Vite's dev-time dependency pre-bundling, which would
    otherwise move the main module away from the worker files its relative
    URLs point to. The alphaTab Vite plugin applies that exclusion itself.
  - **Production build** (`vite build`): there is no `node_modules`/`/@fs/`
    passthrough in a built app, so the worker and the audio worklet must
    exist as real files next to the built chunk. The alphaTab Vite plugin
    emits both as chunks (`dist/assets/alphaTab.worker-*.js`,
    `alphaTab.worklet-*.js`) that share the page's alphaTab core chunk.
    Two silent failure modes exist without it, and both stop playback for
    every participant with no visible error:
    - Up to alphaTab 1.8.x the URLs were hidden from Vite inside alphaTab's
      own `Environment` class, so the files were never emitted and the
      worker request hung forever, blocking `soundFontLoaded`/playback
      readiness. This was the root cause of feedback-lyrics-only-view-d7d8
      (the lyrics-only view has no fallback content at all, unlike an
      instrument participant who at least sees a static, if unsynced,
      rendered tab). A hand-written `alphaTabWorkerAssets()` plugin copied
      the three files until the move to 1.9.0.
    - From 1.9.0 the URLs are plain `new URL(..., import.meta.url)` calls
      that Vite does see. Vite then inlines the 1.5 kB worklet entry as a
      `data:` URL, whose relative `import './alphaTab.core.mjs'` cannot
      resolve: readiness succeeds, `play()` returns true, and the position
      never advances (console: "Audio Worklet operation failed").
    `client/scripts/check-worker-assets.mjs` runs after every client build
    and fails it when either chunk is missing.
- A single copy of `@coderline/alphatab` must be installed across the
  workspace. From 1.9.0 it declares its bundler plugins as optional peers,
  which makes pnpm install one copy per distinct Vite peer set (client and
  pipeline differ); TypeScript then rejects passing one copy's `Score` to
  code typed against the other. `.pnpmfile.cjs` strips those peers, and the
  `Dockerfile` copies that file before `pnpm install --frozen-lockfile`.

The audio side of tab rendering also deviates from a bare visual-only
setup: `settings.player.enablePlayer = true` and `settings.player.soundFont
= '/soundfont/sonivox.sf2'` (`client/src/tab/tab-renderer.ts`, `createTabRenderer`) wire up
alphaTab's audio engine (ui.md), using the Apache-2.0-licensed Sonivox
soundfont alphaTab ships rather than sourcing or licensing a separate
SoundFont asset.

Cursor and highlight overlays (`.at-cursor-bar`, `.at-cursor-beat`,
`.at-highlight`) remain genuinely CSS-class-driven, styled by brand.md —
unlike the notation glyphs above, which alphaTab only exposes through the
`display.resources` API, not CSS. `NE.ScoreWords` above suppresses
alphaTab's own native lyric-text rendering deliberately — the in-tab
lyrics overlay is custom client logic (below), not alphaTab's built-in
lyrics display. Pipeline stages, source format, on-disk layout, and
lyric-extraction dependency handling remain owned by `pipeline.md`, not
this artifact — this section only covers what happens to the published
`.gp` file once the client has it.

### In-Tab Lyrics Overlay

The overlay (ui.md) is derived live from the same parsed `.gp` file, not
from a pipeline-published tick map (constitution Principle V; datamodel.md
Normalization Rules). **Since feedback F001
(`feedback-lyrics-dispatch-root-cause-f0f6.md`), the syllable stream's
primary source is the shared GP-semantics dispatcher** fed by the
pipeline-published raw track-level lyric line: when
`CatalogSong.lyricsRawLine` is present, the client chunks it with
alphaTab's own chunker (`at.model.Lyrics` — `text` + `finish(false)`,
never reimplemented), projects the lyrics track's beats to `{
tickPosition, isRest, isTieDestination }`, and places the chunks with
`packages/shared/src/lyrics-dispatch.ts#dispatchLyrics`
(`packages/shared/src/lyrics-raw-line.ts#walkSyllablesFromRawLine`, called by
the client's `walkLyricBeatsFromRawLine` and by the pipeline's
`extractSyllablesFromRawLine` for `.lrc`, so both run the same code). The
reason is an alphaTab divergence from Guitar Pro's own dispatch — and
for GP7/8 files with per-beat `<Lyrics>` XML, alphaTab's `applyLyrics`
never runs at all (the importer shows the file's hand-placed, possibly
stale per-beat lyrics verbatim). The complete dispatch rule set
(tasks-creep-dispatch-3477): non-empty chunks skip rests, tie
destinations, grace beats, and shift-slide-out beats; whitespace-only
`+` hold chunks consume one singable beat emitting nothing; empty
chunks consume the very next beat of any kind. Trusting `beat.lyrics`
placed syllables measurably wrong (TIRO ground truths: "be" at bar 14
beat 1, "this?" at bar 69 beat 1, bar 102 beat 1 holding "ground" from
bar 101; Creep ground truths: "You" active exactly from tick 59040,
lyrics reaching the true final vocal note at bar 89 — with the
accepted bars-60–62 one-bar-early residual recorded as a source-tab
transcription defect). When `lyricsRawLine` is absent (legacy/personal
catalog songs), the client falls back to the legacy per-beat walk over
`beat.lyrics`: it reads `CatalogSong.lyricsTrackIndex` to
find the track whose beats carry lyrics and walks that track's beats in
order (`walkSyllables`, below). Either way the flat syllable stream is
regrouped into lines using
`CatalogSong.lyricLineBreaks` (syllable-count-per-line) so line boundaries
match `.lrc`. Because tick position is score-global, not per-track, this
works regardless of which instrument track the viewing participant
actually has rendered — the lyrics-bearing track need not be the one
on screen, or even a selectable `CatalogPart` at all.

**Playback timeline, not notation (2026-11-27,
plan-lyrics-timing-repeats-2026-11-27-4c1e).** Both syllable sources yield
*written* (notation) ticks, but `playerPositionChanged`'s `currentTick` is
the *playback* tick, which keeps counting through repeats. The flat
syllable stream is therefore moved onto the playback timeline before the
overlay sees it: `packages/shared/src/lyrics-unroll.ts#unrollSyllables`
re-emits each syllable once per play of its bar, at that pass's start
tick plus the syllable's offset in the bar. The play order is alphaTab's
own (`playbackOrderOf` over `MidiTickLookup.masterBars` — one entry per
played bar, repeats, alternate endings and directions already expanded),
read from `api.tickCache`; the overlay is built on `api.midiLoad`, since
the tick cache only exists once the MIDI is generated. GP dispatches one
syllable set per written bar, so a repeated bar shows the same syllables
on every pass unless the song has a per-pass lyric line for it
(`CatalogSong.lyricsPassLines`, feature per-pass-lyrics, 2026-11-28: on
pass k of a bar where GP lyric line k has syllables, those are shown
instead; each pass line is dispatched from its own start bar with the
same `walkLyricBeatsFromRawLine`), and a first-ending bar is skipped on the pass that takes
the second ending. The measure markers come from the same play order
(`playbackMeasureBoundaries`), so a repeated measure's marker shows again
with its notated number. The pipeline's `.lrc` uses the same function
(pipeline.md Repeats).

### Lyrics time base

The lyric sheet (ui.md "Lyrics part selected") compares `.lrc` line times
with `playerPositionChanged`'s `currentTime`. That is alphaTab's own synth
(tab) timeline in **both** playback modes: in backing-track mode alphaTab
converts the audio position through the sync points
(`MidiFileSequencer.mainTimePositionFromBackingTrack`) before reporting
it. A `.lrc` generated from the tab (`CatalogSong.lyricsTrackIndex` set)
is already tab time. An lrclib `.lrc` (`lyricsTrackIndex: null`) is
studio-recording time, so `client/src/lyrics/lrc-time-base.ts#lrcToTabTime`
converts each line through the song's `syncPoints`: the anchors are
alphaTab's own (`MidiFileGenerator.generateSyncPoints`, the list the
backing-track player is fed; the flat points are applied to the score for
that one call and the score's previous points restored), and
`recordingMsToTabMs` mirrors `mainTimePositionFromBackingTrack` —
linear within a segment, the first segment extrapolated before the first
anchor, held at the song end after the last. The converted list feeds both
the active-line match and the gap indicators. The conversion applies in
synth mode too, because the tab timeline is the same in both modes. A song
with neither a lyric track nor `syncPoints` (Cracker – Low) has nothing to
anchor its lrclib times to the tab; they are used as they are and may run
ahead of or behind the tab.

The legacy fallback walk itself lives in exactly one place, `packages/shared/src/
lyrics-walk.ts#walkSyllables(score, source)`, used identically by the
client (`client/src/lyrics/lyrics-beat-walk.ts`, live overlay) and the pipeline
(`packages/pipeline/src/gp-parser.ts#extractSyllables`, offline `.lrc`
generation) — the two previously drifted into independent
reimplementations (constitution Principle II), which is what this section
now documents corrected. Tick source is `beat.absolutePlaybackStart`
(alphaTab's playback-timeline tick, correctly accounting for grace-note
timing shifts — not a `bar.masterBar.start + beat.playbackStart`
display-timeline reconstruction). Dedup is **tie-aware**: a beat collapses
into the previous syllable only when its lyric text matches the previous
syllable's text **and** at least one of its notes is a tie continuation
(`beat.notes.some(n => n.isTieDestination)`) — never on text match alone.

`Beat.lyrics` is **not** a flat per-beat syllable array — it's indexed by
lyric line/channel number (GP allows multiple simultaneous lyric channels,
e.g. main vocal vs. a harmony line spanning the whole song), so a beat's
array typically looks like `['word', '', '', '', '']` with the real
syllable at index 0 and the rest empty. The walk reads
`CatalogSong.lyricsLineIndex` to know which channel index to use (almost
always `0`, unless a song has multiple non-empty channels — a rare case
the pipeline detects and chooses from explicitly, datamodel.md, rather
than the client guessing), filtering to beats where that index is a
non-empty string — the default is `null`, and rests never get populated.
**Empirically validated** against 5 real `.gp` files (1202 lyric-bearing
beats across 4 songs): index 0 held in 100% of cases, exactly one
lyrics-bearing track per song, rest beats always null — no multi-channel
lyrics encountered in practice, though the field-level handling stays in
case one exists.

Known upstream caveat (alphaTab GitHub issue #2727, open as of v1.8.1):
tied/continuation beats aren't skipped consistently by alphaTab's own
lyric renderer on some inputs, which could shift a syllable one position
off. Validation against the 5 real files found this **not reachable** for
modern GP7/8 exports specifically: those files carry pre-dispatched
per-beat lyrics in their XML, which sets alphaTab's internal
`_skipApplyLyrics` flag and bypasses the vulnerable code path entirely.
The bug is only live for legacy binary GP3-5 files or synthetic inputs —
worth a defensive note in the walk's implementation, not a primary design
concern.

A **separate, now-fixed** caveat found during the shared-module
consolidation (2026-07-17): the client's original walk deduped
consecutive same-text beats on text match alone, with no tie check. That
wrongly collapsed genuinely-repeated distinct syllables (e.g. "yeah,
yeah, yeah" sung as three separate notes on a modern GP7/8 file) down to
one. The tie-aware dedup above is the fix — same-text-alone is no longer
sufficient to collapse a beat.

## Continuous Integration

A GitHub Actions workflow (`.github/workflows/ci.yml`) runs on every push
and pull request to `main` — fulfilling the CI half of constitution
Principle VIII, deferred until now for lack of a git remote/provider. It
runs:

1. **Typecheck** — `pnpm check` (root script, fans out to every
   workspace package's own `check` script: `packages/shared`, `server`,
   `packages/pipeline`, `client`).
2. **Test suite** — server vitest, client vitest, client CT (Playwright
   component tests), and `packages/pipeline`'s vitest, each in its own
   job/step. Client CT and e2e require Playwright's browser binaries
   (`pnpm exec playwright install --with-deps chromium` — only Chromium,
   the only browser this project's `playwright.config.ts` configures
   projects for).

The test infrastructure was already CI-aware before this workflow existed
— `playwright.config.ts`'s `webServer` entries key `reuseExistingServer`
off `!process.env.CI` (the standard env var GitHub Actions and most CI
providers set automatically), and e2e/CT tests already run against the
committed synthetic fixture catalog
(`client/test-fixtures/fixture-catalog`), not the real gitignored
`catalog/` directory — so a fresh CI checkout needs no local-only content
to run the full suite.

**Deliberately not run in CI**: `pnpm check:env` (the `.env`/
`.env.example` key-parity lint, Principle VIII's other half). `.env` is
git-ignored, and `scripts/check-env-parity.mjs` explicitly passes
trivially when `.env` doesn't exist (its own docstring: "a fresh
clone/CI genuinely has no `.env`... so there's nothing to drift
against") — so running it in CI would always pass regardless of what was
actually committed, providing no real protection. Only the pre-commit
hook, which sees a real local `.env`, does meaningful work for this
specific check; CI running the same script would be theater, not defense
in depth.

## User Accounts (Optional — OAuth + Postgres)

Optional identity layer (constitution v1.5.0). **Strictly additive**: with no
database configured the server runs exactly as before — no accounts, every
participant anonymous, per-session activation-key unlock the only access path.
When configured, accounts add persisted catalogue unlock (and, later, in-app
authoring/ownership). datamodel.md's Account Layer defines the durable
entities; this section owns the mechanics. Design of record:
`.project/design-user-accounts-2026-07-12.reviewed.md`.

**Identity provider: hand-rolled Google/GitHub OAuth**, not a managed auth
service. The server must bind a WebSocket connection to a user via an
HTTP-only cookie; a client-driven managed provider (e.g. Supabase) keeps its
token in JS-readable storage and would need a hand-rolled cookie-relay anyway,
so a minimal server-side OAuth flow on the existing `http.Server` is the
smaller-surface, safer fit (spike:
`.project/spike-datastore-secrets-2026-07-12.md`).

**OAuth flow.** New HTTP routes on the *same* `http.createServer` instance that
already serves the catalog and the WS upgrade (`server/src/server.ts`):
`/auth/<provider>/login` (redirect to the provider consent screen),
`/auth/<provider>/callback` (exchange code → profile),
`/auth/logout`, and `/me` (current user, or anonymous). The Authorization-Code
flow MUST carry a `state` parameter, PKCE, and a nonce, all validated on
callback (§13 S1) — without them the callback is login-CSRF-forgeable. On
success the server upserts a `User` by `(oauthProvider, oauthSubject)` and
creates an `AuthSession`.

**Session identity (cookie).** The browser holds an **HTTP-only, `Secure`,
`SameSite`** cookie carrying only the opaque `AuthSession.id` — never user data
or a signed claim. `Secure` follows the public base URL: set whenever it is
https, which production always is, and off for plain-http local dev. Both auth
cookies take their attributes from `authCookieOptions` (`server/src/auth/cookies.ts`),
so the session and OAuth transaction cookies always agree. Every authenticated HTTP request and the WebSocket upgrade
resolve the cookie → `AuthSession`, rejecting it if expired or `revokedAt` is
set. Server-side revocation is exactly why sessions are a durable table rather
than a stateless long-lived cookie (§13 S2); logout / logout-everywhere set
`revokedAt`.

**WebSocket upgrade hardening.** The WS upgrade MUST validate the request
`Origin` against an allowlist (§13 S3) — cookies ride the WS handshake
cross-site, so `SameSite` is not the sole CSRF defense. Only after the Origin
check does the upgrade read the cookie to attach a `userId` to the connection.

**Interaction with Reconnect By Identity.** Participant reclaim stays keyed on
`participantId` exactly as today (Reconnect By Identity, above); the account
`userId` is layered on top, not a replacement. A valid auth cookie *by itself*
never reclaims a participant or a host seat — reclaim still requires the
matching `participantId` — so an auth session cannot be used to seize host
control. `userId` only seeds host-only catalogue auto-unlock (Host Succession's
re-derive, above).

**DB-optional boot and mid-run degradation.** The server reads `DATABASE_URL`
at startup; **absent, the whole account layer self-disables** — auth routes
return unavailable, `/me` is always anonymous, and per-session key unlock is
the only path. A hard `DATABASE_URL`-at-boot dependency (crashing without one)
is a **defect**: local dev, CI, tests, and self-hosted mode must run with no
DB. If the DB is reachable at boot but **fails mid-run**, auth-dependent
operations **fail soft** (treated as logged-out / no persisted membership;
unlock still works for the live session, the best-effort membership write is
skipped) — the anonymous path and every live session stay fully functional and
the server never crashes on a DB error (§13 S7).

## In-App Authoring (Phase 2 — Optional, Owner-Only)

Builds on User Accounts (above): a signed-in `User` who owns a catalogue
(`CatalogueOwnership`, datamodel.md) can create/edit catalogues and add
songs from the web UI. Design of record:
`.project/design-user-accounts-2026-07-12.reviewed.md` §7/§8/§9/§12,
narrowed by owner decisions in
`.project/plans/research-phase-2-in-app-authoring-scoping-2026-07-14-6879.md`
(2026-07-14). **Additive to the existing CLI, not a replacement**: the
operator-run `create-catalogue`/pipeline-extraction/`record-consent`
flow (pipeline.md) remains how a fresh or self-hosted deployment seeds
its initial catalog; this section is a second entry point for an
already-running server's authenticated owners.

**Storage: Railway volume, same on-disk format the pipeline already
writes** (owner decision) — an authoring write lands in the same
`catalog/<catalogue-slug>/<song-slug>/` layout `pipeline.md`'s Inputs &
Outputs On Disk already documents, so `catalog-static.ts` (which already
serves that volume) needs no change. There is exactly one on-disk format
for song content, whether it arrived via CLI or web upload.

**Mutation model.** The in-memory catalog is a store, not a build-once
snapshot: `HandlerContext.catalogStore`, a `CatalogStore`
(`server/src/song-catalog/catalog-store.ts`) owned alongside `SessionStore`
(constitution Principle I, feedback-code-audit-2026-11-28-0502 F007). It
scans once at `createServer()` and is the catalog's only writer. An
authoring write calls `rescanAndBroadcastCatalog`, which runs
`catalogStore.rescan()` (a fresh `loadCatalog()` of the same root with the
same consent setting) and re-broadcasts `catalog` to every session whose
visible set changed, reusing the same broadcast shape `catalogue-unlock`
already uses when a session's unlocked set grows. Readers call
`catalogStore.get()` when they need the catalog instead of holding a copy,
and `LoadedCatalog` is read-only, so nothing edits it in place.
`loadCatalog` stays a pure scan, and `visibleCatalog`
(`server/src/song-catalog/visible-catalog.ts`) a pure filter. The scan, the
upload's Consent Record write (`recordConsent`) and the rescan are async
(F013), since they run in the upload request path and sync fs there would
stall every other client. Rescans are queued and run one at a time, so a
slow earlier scan never lands after a later one; a failed scan leaves the
previous catalog in place.

**Per-user visibility.** An owner must see their own not-yet-published
catalogue when *they* join a session, even before anyone unlocks it —
the first time `visibleCatalog()`'s output differs by *recipient*, not
just by session. `visibleCatalog(catalog, session, userId)` gains a third
parameter: in addition to the existing `unlockedCatalogueIds` check, a
catalogue is also visible to a session if the joining/requesting
participant's `userId` has a `CatalogueOwnership` row for it — checked via
the index on `CatalogueOwnership.ownerId` (datamodel.md).

**Shared route plumbing.** The authoring, upload and auth routes share one
`server/src/routes/http-util.ts` (feedback-code-audit-2026-11-28-0502 F009): `json`
for replies, `fail` for the 500 fallback, `requireOwner` for the owner gate
(401 for anonymous, 403 for a non-owner, any request body drained), and
`readJsonBody`, which caps a JSON body at `DEFAULT_MAX_JSON_BODY_BYTES`
(64 KiB) while it streams and answers 413 past it, or 400 for malformed JSON.

**Upload trust surface.** The server now parses attacker-supplied content
at request time — a `.gp` file is a zip container carrying XML the
pipeline reads raw (`score.gpif`), and pipeline extraction also makes
network calls to `lrclib.net` (pipeline.md), which as of this feature can
be triggered by an untrusted upload rather than only an operator's own
CLI invocation. Required, not optional, before this ships to the public
deployment: a request body size limit, a parse timeout (the pipeline's
extraction stage must not be allowed to hang the request indefinitely),
and staging — a rejected/malformed upload never reaches the live catalog
directory or triggers a `catalog` re-broadcast. Owner-authentication (the
`CatalogueOwnership` check above) is the first gate; these are the
second, defending against a legitimate owner's account being used to
submit a malformed or oversized file, deliberately or not.

**Uploads land in the catalogue the URL names** (constitution IX;
feedback-code-audit-2026-11-28-0502 F002). After the owner gate,
`POST /catalogues/:catalogueId/songs` checks that `:catalogueId` is a valid
catalogue slug naming an existing directory under the catalog root, on disk
rather than in the `CatalogStore` (the loader skips an empty public
catalogue). Otherwise it answers 404 before staging anything; the reserved
`default` catalogue has no directory, so uploads to it get 404 too. The
validated song directory then moves to `<catalogRoot>/<catalogueId>/<song-slug>/`,
and its Consent Record is written there. A re-upload replaces only that
catalogue's copy, never a same-slug song elsewhere. Song ids are global
(datamodel.md `CatalogSong.id`), so a slug that a song (a directory with a
`meta.json`) in the `default` catalogue or any other catalogue already uses
is refused with 409 before anything moves (F036). The check and the move
aren't atomic, so two simultaneous uploads of the same new slug to two
catalogues could both pass it. The 409 does tell an owner that some song
has that slug, possibly in a locked catalogue they can't see, unlike the
locked-looks-nonexistent posture of `catalogue-unlock` and `song-select`;
that is the cost of global ids (catalogue-scoped ids would avoid it). If the pipeline's
slugified `artist-title` isn't a valid slug (e.g. a title with no ASCII
letters or digits), the upload is refused with 400.

**Upload staging stays on the catalog volume** (2026-11-30). Both upload
routes stage inside the catalog root, in dot directories (`.song-uploads/`,
`.recording-uploads/`) that the loader, `/catalog/` and the catalog sync all
skip. The final step is a `rename` into the catalogue, and on Railway the
catalog is its own volume: a rename from `os.tmpdir()` would fail with
EXDEV. The song upload's staged `.gp` is only read, so it stays in
`os.tmpdir()`. Staging is removed on every path.

**Recording upload** (plan-recording-uploads, 2026-11-30). A catalogue
owner adds or replaces a song's `recording.mp3` in the app, instead of the
operator copying it over `railway ssh`. Two owner-only routes, both off
when `RECORDING_UPLOAD_ENABLED=false` (`ServerConfig.recordingUploadEnabled`,
default on, reported on `/me` as `recordingUploadEnabled`). It is separate
from `SONG_UPLOAD_ENABLED`: a recording is added to a song that already
passed the consent gate.

- `GET /catalogues/:catalogueId/recordings` lists the catalogue's song
  folders, read from disk rather than the `CatalogStore` (which treats a
  recording without `syncPoints` as no recording):
  `{ songs: [{ id, name, artist, hasRecording, hasSyncPoints }] }`.
- `PUT /catalogues/:catalogueId/songs/:songId/recording` takes the raw MP3
  as the body. In order: the switch (503), the owner gate (401/403), both
  ids valid slugs naming a song folder (a `meta.json`) under the catalog
  root (404, after the owner gate so a non-owner can't probe), then the body
  streams to staging with a 40 MiB cap (413). The staged file must be an
  MPEG audio stream after any ID3v2 tag (400 "not an MP3 file") and constant
  bitrate: no `Xing` or `VBRI` tag in the first frame (`Info` is fine) and
  the first 50 frames share one bitrate (400, with the `ffmpeg` command that
  re-encodes it; `song-catalog/mp3-check.ts`). It is then renamed over
  `recording.mp3` (a replaced recording is not kept), the catalog is
  rescanned, and the reply says whether the song has `syncPoints`.
  `recording.mp3` isn't in git, so the catalog sync never touches it, and
  the upload and the `syncPoints` push can happen in either order.

**Consent gating (build vs. ship).** The authoring mechanism itself is not
gated on real consent/ToS text existing (owner decision) — self-hosted/
local deployments can use it immediately. The **public Railway
deployment** must not accept uploads until real text replaces the
`dev-placeholder` `tosVersion` (datamodel.md's Production Annotations) —
enforced as a runtime feature flag (`ServerConfig.songUploadEnabled`,
env `SONG_UPLOAD_ENABLED`, gating the upload route's availability —
mirroring `REQUIRE_SONG_CONSENT`'s existing
self-hosted-vs-public-deployment pattern in Song Consent Gate, below),
not a code-absence. In-app consent capture (ui.md) writes the same
Consent Record shape (datamodel.md) the CLI's `record-consent` writes
today — one record format, two entry points, same as catalog storage
above.

**Server-side pipeline execution.** Running the extraction pipeline
server-side (rather than only as an operator's local CLI invocation) was
already validated as feasible during the original design spike —
`@coderline/alphatab` already runs in Node (this is how the pipeline's
existing CLI extraction works today; nothing new needed there). What's
new is running it inside an HTTP request handler, subject to the timeout/
staging requirements above rather than a CLI's unlimited runtime.

## Production Posture

Originally a self-hosted / small-group tool with no auth and no rate limiting.
**Optional OAuth user accounts are now part of this build** (User Accounts,
above; constitution v1.5.0), added additively so the anonymous path is
unchanged and the server still runs with no auth configured. **Rate limiting
remains out of scope** — including on wrong activation-key and failed-login
attempts, a separate still-open hardening concern the OAuth callback + Postgres
raise the stakes of but do not resolve here. The long-standing intent that
auth-adjacent code resolve "who is this participant" in one place rather than
scattering that assumption across handlers still holds, now realized by the
single cookie → `AuthSession` → `userId` resolution seam.

## Song Consent Gate (Public Deployment Only)

Off by default (`ServerConfig.requireSongConsent`, env
`REQUIRE_SONG_CONSENT`, default `false`), mirroring the existing
`hostReassignGraceMs`/`HOST_REASSIGN_GRACE_MS` config pattern
(`server/src/config.ts`). This distinguishes the two deployment modes the
`consented-song-submission` feature is scoped around: a personal/local
deployment (default — every song directory under `catalog/` loads exactly
as it does today, no consent concept in play at all) versus an operator's
public-facing deployment (`REQUIRE_SONG_CONSENT=true`), where
`catalog-loader.ts` additionally requires a valid consent record
(datamodel.md's Consent Record) to be present in a song's directory before
including it in the published `CatalogSong[]` — a song directory lacking
one is skipped entirely at load time (logged once at startup, not silently
dropped) rather than partially served. This is a load-time filter, not a
per-request or per-client check: there is no mechanism to identify "the
submitter's own connecting client" distinct from anyone else's (the
optional user-accounts layer authenticates app *users*, not song
*submitters* — there is no authenticated submitter identity; User Accounts
above), so a song without
recorded consent is excluded from the catalog for every client uniformly,
including its own submitter, rather than selectively visible to them —
see datamodel.md's Consent Record section for why this is the resolved
reading of the feature's "not served to clients other than its own
submitter" framing, not a narrower literal implementation of it. A
submitter previews their own not-yet-consented song by running the app
against their own local/personal deployment (the already-fully-supported,
gate-off case) before deciding to submit it for public distribution — not
by connecting to the public deployment itself.

## Deployment (Railway + Terraform)

Gives the Production Posture/Song Consent Gate sections above an actual
deployment target: a public instance on [Railway](https://railway.app/),
provisioned via Terraform rather than click-ops through Railway's
dashboard. This section owns *how the system runs once deployed*;
Production Posture and Song Consent Gate above still own the posture
decisions (optional OAuth accounts, `REQUIRE_SONG_CONSENT`) this deployment
target turns on.

**Single Railway service, one process.** The server already serves the
catalog directory statically over the same `http.Server` instance as the
WebSocket upgrade (Song Catalog Delivery, above) — a single Dockerfile
builds the whole pnpm workspace (client + server + `packages/shared`) and
the server additionally serves the built client SPA (`client/dist`) as a
static fallback route (any request not matched by `/catalog/...` or the
WS upgrade). One Railway service, one process, one Railway-assigned port
— deliberately not a two-service split (separate static hosting +
separate API service): that would require the client and server to know
each other's URLs at build time, reintroducing exactly the kind of
environment-specific config drift Principle VIII's `.env` convention
exists to prevent, for no benefit at this app's scale.

**Client WS connection gains a same-origin production mode.**
`client/src/session/ws-client.ts`'s `connect()` currently always builds
`ws://${location.hostname}:${backendPort}`, defaulting `backendPort` to
`'6080'` when `VITE_BACKEND_PORT` is unset — a shape that only makes
sense for dev/e2e, where the client and backend run as separate
processes on separate ports. It breaks under Railway's HTTPS-only,
single-assigned-port model: there is no separate backend port to point
at, and `ws://` (not `wss://`) would be a mixed-content failure under
HTTPS. Production build: when `VITE_BACKEND_PORT` is unset, connect to
`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`
instead — same-origin, no explicit port, protocol matching the page's
own. Dev and e2e are unaffected: `playwright.config.ts`'s `webServer`
entries and `client/.env`/`client/.env.example` continue setting
`VITE_BACKEND_PORT` explicitly (`6080`/`6081`), taking the existing
explicit-port branch.

**Catalog content via a Railway volume.** `catalog/` is gitignored (real
commercial `.gp` files never belong in the repo, per the existing
local-deployment model) and Terraform has no legally-clear content to
seed — a Railway volume is provisioned and mounted at whatever path
`CATALOG_ROOT` points to on the deployed service, but populating it stays
the operator's job, out-of-band, the same operator-driven model
`pipeline.md` already documents for local catalogs (Terraform provisions
the empty volume; it does not run the pipeline or upload songs).

**`REQUIRE_SONG_CONSENT=true` by default on the deployed environment.**
Unlike local/personal deployments (default `false`, Song Consent Gate
above), the Railway service is a public deployment by definition —
Terraform sets `REQUIRE_SONG_CONSENT=true` as a service environment
variable for it, distinct from (and not overriding) the `false` default
`server/.env.example` documents for local dev.

**Terraform provider**: the community-maintained
[`terraform-community-providers/railway`](https://registry.terraform.io/providers/terraform-community-providers/railway)
provider — Railway has no first-party official Terraform provider as of
this writing. Documented here as an accepted, flagged dependency risk
(third-party-maintained, not Railway-official), not a silent assumption;
revisit if Railway ships an official provider or this one goes
unmaintained.

**Terraform state**: a local `infra/terraform.tfstate` file, gitignored
— no remote state backend (e.g. Terraform Cloud) is introduced. Matches
this project's existing single-operator/self-hosted reasoning elsewhere
in this doc (single-operator infra, no rate limiting, fixed-interval reconnect
over exponential backoff): one operator, one deployment, nothing to
coordinate across. Revisit only if multiple operators ever need to
collaborate on the same infrastructure.

**Config split.** Constitution Principle VIII's `.env`/`.env.example`
convention governs local dev and CI config only — it has no bearing on
the deployed Railway service's environment variables, which are
Terraform-managed (`infra/`'s `.tf` files and variables) instead. These
are two different mechanisms for two different environments, not one
convention extended to cover both; a value like `REQUIRE_SONG_CONSENT`
can therefore legitimately differ between `server/.env.example`'s
documented local default and the value Terraform sets on the deployed
service, per the point directly above.

**User-accounts datastore & secrets (out-of-band, not Terraform-managed).**
The optional Postgres store (User Accounts, above) is **not** provisioned by
Terraform — the community Railway provider has no database/plugin resource
(spike: `.project/spike-datastore-secrets-2026-07-12.md`), and a DIY
`postgres`-image service would force `POSTGRES_PASSWORD` into plaintext
`terraform.tfstate`. Instead the operator creates the Postgres service **once,
by hand in the Railway dashboard**; the app service receives `DATABASE_URL` as
a Railway **reference variable** (`${{Postgres.DATABASE_URL}}`) resolved at
deploy time, so only that non-secret reference string ever lives in state.
**Secrets never enter tfstate** — Terraform's `sensitive = true` does *not*
keep values out of state, so the separation is structural, not a flag: the
OAuth client secrets and the `AuthSession`-signing/id secret live canonically
in 1Password and are pushed to Railway as **sealed** service variables via the
CLI (`railway variables --set "…=$(op read …)"`), out of band from Terraform,
which manages only topology and non-secret variables. No Supabase (spike). Two
operational caveats, tracked under Production Annotations: the hand-created
Postgres service is invisible to Terraform (a project-level `terraform destroy`
won't remove it and could orphan it), and sealed variables are not copied into
a duplicated Railway environment.

**The signing secret is required at boot when accounts are on** (constitution
IX; feedback-code-audit-2026-11-28-0502 F003). `SESSION_COOKIE_SECRET` signs
the `sts_auth_tx` OAuth transaction cookie and the ownership-granting invite
tokens, so `loadConfig` throws when `DATABASE_URL` is set and the secret is
missing, shorter than `SESSION_COOKIE_SECRET_MIN_LENGTH` (32 characters), or
the `.env.example` placeholder. The error names the variable and the rule,
never the value. With `DATABASE_URL` unset the secret is unused and may stay
empty, so local dev and the test tiers boot without one. The operator CLI
`set-catalogue-owner` only opens the account store and never signs a
cookie, so it reads `DATABASE_URL` through `loadCliDatabaseUrl` (still in
the config module) and needs no secret (F042).

**Member invites (2026-11-30)**: `create-member-invite <catalogue-id>...
[--days N]` (server package; run on the deployed service over `railway ssh`,
as `node dist/create-member-invite.js`) prints an access-only invite link,
`${PUBLIC_BASE_URL}/?invite=<token>`. The token is signed like the owner
invite (`SESSION_COOKIE_SECRET`) and carries `{ access: 'member',
catalogueIds, exp }` (30 days by default). It refuses an id that isn't a
private catalogue on disk. `POST /invites/redeem` (signed in) recognizes it
and upserts `CatalogueMembership(grantedVia:'invite', keyEpoch: null)` for
each named private catalogue still on the server, never `CatalogueOwnership`,
and never over an existing `'owner'` grant. It answers with the catalogues
it unlocked (`{ ok, access: 'member', catalogues: [{ id, name }] }`). Anyone
holding the link can redeem it until it expires, so it is shared like the
activation key itself.

**New repo layout**: a top-level `Dockerfile` (builds the pnpm workspace,
runs the server) and an `infra/` directory (Terraform config: Railway
project, service, volume, and environment variables — **not** the Postgres
database or any secret, which are provisioned out-of-band per the point
above).

**Custom domain — deliberately deferred.** The Railway-assigned
`*.up.railway.app` domain is sufficient for this deployment, so no custom
domain is provisioned; this is a resolved deferral, not an undecided
design question. Revisit only if a public-facing branded URL becomes a
real requirement — at which point it's a Terraform addition
(`railway_custom_domain` plus DNS), not a rework of anything here.

## Production Annotations

- **User-accounts datastore and secrets are provisioned out-of-band, not in
  IaC.** The Postgres service (created by hand in the Railway dashboard) and
  every secret (OAuth client secrets + the `AuthSession` signing/id secret,
  held in 1Password and pushed as Railway sealed variables) sit outside
  Terraform (Deployment section). Consequences to hold: the deployment is *not*
  fully reproducible from `infra/` alone (a runbook step recreates the DB and
  sets the sealed vars); the hand-created Postgres service is invisible to
  Terraform, so a project-level `terraform destroy` won't remove it and could
  orphan it; and sealed variables don't propagate to a duplicated Railway
  environment. This is a deliberate trade to keep secrets out of plaintext
  `tfstate` without encrypting state (constitution v1.5.0 owner decision), not
  an oversight — revisit if a first-party Railway Terraform Postgres resource
  or a fully-IaC secret path becomes available.
- **OAuth is hand-rolled, not a managed auth service.** The Google/GitHub
  Authorization-Code flow (`state`/PKCE/nonce), the `AuthSession` table, and
  cookie verification are implemented in-app rather than delegated to a managed
  provider (User Accounts section; the spike rejected Supabase for the
  cookie-on-WS requirement). This is a security-sensitive surface — the
  `state`/PKCE/nonce validation, the `Origin` allowlist on the WS upgrade, and
  session revocation are load-bearing and must be verified against current
  OAuth/session best practice, not assumed correct.
