import type { AlphaTabApi } from '@coderline/alphatab';
import * as atLib from '@coderline/alphatab';
import type { CatalogSong, Session } from '@sync-tab-scroll/shared';
import { correctDrift, applyPlaybackSettings } from '../playback/playback-sync';
import { clientStore, type ClientState } from './store';
import type { WsClient } from './ws-client';
import { debounce } from '../debounce';
import { createDefaultStartSeeder, defaultStartTick } from '../playback/default-start';
import { PROGRAMMATIC_SEEK_TOLERANCE_TICKS } from '../playback/seek-tolerance';
import { barOfBeat } from '../playback/bar-tick';
import { cancelMeasurePick, measurePick, resolveMeasurePick } from '../playback/measure-pick';
import { hostTabSeeks } from '../playback/host-tab-seek';

/** What `bindSessionSync` returns: its disposer, and the host's seek entry point. */
export interface SessionSyncBinding {
  dispose: () => void;
  /**
   * Seeks as the host, the way a tab click does (progress-strip-times-and-seek,
   * ui.md Position strip and Arrow keys): moves the cursor now and broadcasts
   * one debounced `seek`, holding the tick while stopped until the echo. Does
   * nothing unless this client is host, the session isn't running, the
   * engine is ready and no pick from the tab is active. Returns whether it
   * seeked.
   */
  seekAsHost: (tick: number) => boolean;
}

/**
 * One start-marker seeder for the page, not per engine
 * (per-song-default-start-point): an engine rebuild for a part or audio-source
 * switch must not re-seek over a position the host already moved.
 */
const seedDefaultStart = createDefaultStartSeeder();

/**
 * Binds a live engine to the session (infrastructure.md Session & Real-Time
 * Sync), for the engine's whole lifetime whichever view is showing:
 *
 * - drift correction and the count-in setting, from every clientStore
 *   update (`correctDrift`, `applyPlaybackSettings`);
 * - host-only, paused-only click-to-seek (ui.md), and broadcasting the
 *   host's real clicks as seeks;
 * - the start marker's seek and Spotlight mode's follow;
 * - the song-end Stop, and the host's periodic tick report.
 *
 * Tracks the last tick it applied itself, so the seek listener can tell a
 * real user seek apart from correctDrift's own programmatic assignment.
 * Returns the disposer, which the engine runs on teardown: before it did,
 * every rebuild left the old binding reporting ticks and correcting a
 * destroyed api (constitution Principle X). Also returns `seekAsHost`, the
 * host's seek from the position strip and arrow keys.
 */
export function bindSessionSync(api: AlphaTabApi, wsClient: WsClient, song: CatalogSong): SessionSyncBinding {
  let disposed = false;
  let lastAppliedInteraction: boolean | undefined;
  let lastProgrammaticTick: number | null = null;
  let lastAppliedSpotlightTick: number | null = null;
  // The host's own click while stopped (per-song-default-start-point), held
  // as its local park target until the server echoes it back as
  // playbackState.tickPosition — otherwise correctDrift's stopped park would
  // snap the cursor back to the old position for the length of the debounced
  // seek's round trip. Cleared on the echo, or once the session leaves stopped.
  let heldClickTick: number | null = null;
  let latestSession: Session | null = null;
  let latestSelfId: string | null = null;
  // A pick from the tab is active (measure-pick.ts): a click picks a bar
  // instead of seeking.
  let picking = false;

  // Song end (user feedback 2026-11-27: playback doesn't loop). alphaTab
  // finishes and stops on its own, but the session is still 'running', so
  // correctDrift would call play() and start the song over. The host sends
  // the same Stop as the Stop button, and every participant holds still at
  // the end until the session leaves 'running'.
  let finishedWhileRunning = false;
  const onFinished = () => {
    if (latestSession?.playbackState.status !== 'running') return;
    finishedWhileRunning = true;
    if (latestSession.hostId === latestSelfId) wsClient.send({ type: 'playback-control', action: 'stop' });
  };

  const reconcile = (s: ClientState) => {
    latestSession = s.session;
    latestSelfId = s.selfParticipantId;
    if (!s.session) return;
    // A pick can start before the player is ready (the pick buttons enable
    // once the score loads), and alphaTab seeks on a click as soon as the
    // MIDI exists: the pick's click settings can't wait for readiness.
    if (picking && lastAppliedInteraction !== false) {
      api.settings.player.enableUserInteraction = false;
      api.updateSettings();
      lastAppliedInteraction = false;
    }
    if (!api.isReadyForPlayback) return;
    if (s.session.playbackState.status !== 'running') finishedWhileRunning = false;

    // alphaTab's native click-to-seek is already active by default
    // (settings.player.enableUserInteraction) — restrict it to the host,
    // and only while paused, rather than building custom seek UI
    // (constitution Principle V). Off for everyone during a pick from the
    // tab, so the picking click moves nobody (pick-measure-from-tab).
    const isHost = s.session.hostId === s.selfParticipantId;
    const canSeek = isHost && s.session.playbackState.status !== 'running' && !picking;
    if (canSeek !== lastAppliedInteraction) {
      api.settings.player.enableUserInteraction = canSeek;
      api.updateSettings();
      lastAppliedInteraction = canSeek;
    }

    // Key the backing-participant free-run off ENGINE TRUTH — the score the
    // live api actually holds (T013's recording path sets score.backingTrack)
    // — not session.playbackSource. This reflects what the engine IS, killing
    // the "a caller forgot the flag / session-vs-engine disagreement during
    // the rebuild window" class (the T019-surfaced wiring gap).
    const isBackingParticipant = api.score?.backingTrack != null;
    // projectionBpm intentionally left unwired: correctDrift reads it only
    // when isBackingParticipant is false AND the host source is a recording —
    // a mixed-source session the server rejects (session-wide source), so that
    // path is unreachable in production. Wiring a value only a dead path reads
    // would be dead weight (Principle II).
    // Spotlight-exempt (T002 finding, plan-f841-2026-07-24-bdce.md):
    // correctDrift's own stopped-state reset (playbackState.status ===
    // 'stopped' — the pre-playback Lobby state Spotlight mode targets) isn't
    // edge-triggered on the Stop transition; it re-checks on every single
    // subscribe callback while stopped. Left unguarded, it stomps the
    // Spotlight-follow assignment below back to 0 on the very next store
    // update after it's applied — confirmed via instrumented diagnostic
    // (applied tick, then immediately reset before ever being read back).
    // A *boolean* exemption, not an exact-tick one: alphaTab's tickPosition
    // setter doesn't round-trip exactly (the async worker settles a set of
    // 200 to 201, same non-exact-equality quantization
    // STOPPED_RESET_TOLERANCE_TICKS already exists for below) — an
    // exact-tick exempt comparison fails against that quantized readback and
    // still resets. Exempting on spotlightMode alone (whenever a tick is
    // actively held) lets a real Stop, unrelated to Spotlight, still reset
    // normally in every other case — including once spotlightMode or
    // lobbyCursorTick clears again.
    const spotlightHoldingTick = s.session.spotlightMode && s.session.lobbyCursorTick !== null;
    const serverState = s.session.playbackState;
    if (
      heldClickTick !== null &&
      (!isHost || serverState.status !== 'stopped' || Math.abs(serverState.tickPosition - heldClickTick) <= PROGRAMMATIC_SEEK_TOLERANCE_TICKS)
    ) {
      heldClickTick = null;
    }
    const parkState = heldClickTick !== null ? { ...serverState, tickPosition: heldClickTick } : serverState;
    if (!finishedWhileRunning) {
      correctDrift(api, parkState, {
        isHost,
        onApply: (tick) => {
          lastProgrammaticTick = tick;
        },
        isBackingParticipant,
        spotlightHoldingTick,
      });
    }
    applyPlaybackSettings(api, s.session);

    // Start marker (per-song-default-start-point, ui.md): the server holds
    // Session.startMarkerBar as a bar, and the host's client is the only one
    // that can map it to a tick (the server never parses the .gp), so it
    // moves playbackState.tickPosition there through the ordinary seek relay.
    // The broadcast echo then parks every client there (correctDrift's
    // stopped branch), and Start plays from it, in recording mode too: the
    // running branch assigns api.tickPosition and alphaTab maps it through
    // the sync points to the recording's time.
    if (s.session.selectedSong === song.id) {
      const markerBar = s.session.startMarkerBar ?? null;
      const seekTo = seedDefaultStart({
        status: s.session.playbackState.status,
        songId: song.id,
        markerBar,
        serverTick: s.session.playbackState.tickPosition,
        isHost,
        startTick: defaultStartTick(api.score, api.tickCache, markerBar ?? undefined),
      });
      if (seekTo !== null) wsClient.send({ type: 'playback-control', action: 'seek', tickPosition: seekTo });
    }

    // Spotlight mode (ui.md "lobby cursor"): force this participant's view
    // to follow the host's lobbyCursorTick only while the host-only toggle
    // is on. Guarded on the tick actually changing, not just re-applied
    // every store tick, and tracked via lastProgrammaticTick so the seek
    // listener below doesn't mistake this for a real user seek.
    if (s.session.spotlightMode && s.session.lobbyCursorTick !== null && s.session.lobbyCursorTick !== lastAppliedSpotlightTick) {
      lastAppliedSpotlightTick = s.session.lobbyCursorTick;
      api.tickPosition = s.session.lobbyCursorTick;
      lastProgrammaticTick = s.session.lobbyCursorTick;
    }
  };
  // Runs reconcile against the latest state. A park or play inside it can
  // fire a position event synchronously (backing-track mode does), which
  // asks for another pass: that pass runs once the current one returns,
  // never inside it, the way Svelte queues a store update made from a
  // subscriber.
  let latestState: ClientState | undefined;
  let reconciling = false;
  let again = false;
  const reconcileLatest = () => {
    if (!latestState) return;
    if (reconciling) {
      again = true;
      return;
    }
    reconciling = true;
    try {
      do {
        again = false;
        reconcile(latestState);
      } while (again && !disposed);
    } finally {
      reconciling = false;
    }
  };
  const unsubscribe = clientStore.subscribe((s) => {
    latestState = s;
    reconcileLatest();
  });
  // Also reconciled on every position event, not only on a store update:
  // alphaTab moves the cursor after a Stop's pause (a late position event),
  // and only the stopped park here puts it back on the session's tick.
  // This used to happen as a side effect of the engine writing the
  // playback progress into clientStore on every event; that store is now
  // separate (playback-position.ts), so the binding asks for it itself.
  // Registered ahead of the seek-broadcast listener, so a park this makes
  // is already recorded as programmatic when that listener sees its echo.
  const onPosition = reconcileLatest;

  // Broadcasts a host's seek to the rest of the session. Guarded against a
  // feedback loop: correctDrift's own `api.tickPosition = ...` assignment
  // above fires this same event with `isSeek: true` — ignore any seek that
  // matches the tick we just applied ourselves rather than one the host
  // actually clicked. Also guarded on `isReadyForPlayback`: alphaTab fires
  // its own internal `isSeek: true` position-reset while the sequencer is
  // still preparing MIDI (confirmed empirically — `currentTick` lands near
  // the start with `isReadyForPlayback` still false), well before the host
  // could have clicked anything; without this guard that spurious internal
  // event gets broadcast as a real seek. The actual network send is
  // debounced (plan-lobby-cursor-race-2026-07-04.md) so a rapid burst of
  // clicks collapses to one broadcast after the host stops clicking,
  // instead of every intermediate click force-resetting every other
  // participant's view — the guards above still run synchronously per raw
  // event (same-tick-sensitive against lastProgrammaticTick), only the send
  // itself is coalesced.
  const debouncedSendSeek = debounce((tickPosition: number) => {
    if (!disposed) wsClient.send({ type: 'playback-control', action: 'seek', tickPosition });
  }, 150);
  //
  // Only a seek that follows a real click on the tab is broadcast
  // (per-song-default-start-point): alphaTab's beatMouseDown fires on the
  // press, and click-to-seek assigns the tick on the release. Without this
  // gate, alphaTab's own late seek event after a Stop's pause() — landing on
  // some earlier position, not the park target — went out as a host seek,
  // moving the session's stopped position (and so where Start plays from,
  // and where the start marker's seek had just put everyone) to a stray tick.
  let clickSeekArmed = false;
  // Not during a pick: seek on click is off then, so no seek follows the
  // press, and a stale arm would let alphaTab's next late seek out. A press
  // while running arms it too (alphaTab reports the press whatever the seek
  // settings say) with no seek to follow; seekAsHost clears that.
  const onBeatMouseDown = () => {
    if (!picking) clickSeekArmed = true;
  };
  const onSeek = (e: atLib.synth.PositionChangedEventArgs) => {
    if (!e.isSeek) return;
    if (!api.isReadyForPlayback) return;
    // Within a few ticks, not exact: alphaTab's worker settles an assigned
    // tickPosition near, not on, the value (set 1920, reads back 1921), so
    // an exact match re-broadcast the host's own stopped-state park
    // (per-song-default-start-point) as a fresh seek. A real click lands on
    // a beat, never this close to the tick just applied.
    if (lastProgrammaticTick !== null && Math.abs(e.currentTick - lastProgrammaticTick) <= PROGRAMMATIC_SEEK_TOLERANCE_TICKS) return;
    if (!latestSession || latestSession.hostId !== latestSelfId) return;
    if (!clickSeekArmed) return;
    clickSeekArmed = false;
    // Ends a run of arrow presses (App.svelte), which can't tell this click from a late position report.
    hostTabSeeks.update((n) => n + 1);
    holdAndSend(e.currentTick);
  };

  // A host seek's hold and send, shared by tab clicks and seekAsHost: while
  // stopped the tick is held as the local park target until the echo.
  const holdAndSend = (tick: number) => {
    if (latestSession?.playbackState.status === 'stopped') heldClickTick = tick;
    debouncedSendSeek(tick);
  };

  // The position strip's and arrow keys' seek: no beatMouseDown precedes it,
  // so it holds and sends itself rather than going through onSeek, and
  // records the tick as programmatic so onSeek ignores its echo. It also
  // disarms the click gate, since a programmatic seek means no click's seek
  // is pending: only the latest tick is remembered as programmatic, so in a
  // quick run of these the late position event for an earlier target gets
  // past the echo guard, and an arm left by a press that seeked nothing
  // would send it as a tab click, moving the session back to that target.
  const seekAsHost = (tick: number): boolean => {
    if (disposed || !latestSession || latestSession.hostId !== latestSelfId) return false;
    if (latestSession.playbackState.status === 'running' || !api.isReadyForPlayback) return false;
    // During a pick from the tab nothing seeks (pick-measure-from-tab); the strip and arrows check too.
    if (picking) return false;
    clickSeekArmed = false;
    holdAndSend(tick);
    lastProgrammaticTick = tick;
    api.tickPosition = tick;
    return true;
  };

  // Host-only periodic tick-report (infrastructure.md Session & Real-Time
  // Sync): the server can't compute tickPosition itself (it never parses
  // the GP file), so the host's client periodically self-reports its own
  // real, continuously-advancing api.tickPosition while playback is
  // running. Checked fresh each tick against latestSession/latestSelfId
  // (set above, before the isReadyForPlayback gate) — deliberately NOT
  // folded into the clientStore.subscribe block above, since that block
  // early-returns whenever !api.isReadyForPlayback, which never becomes
  // true under browser automation (per playback-engine.ct.spec.ts's scope note);
  // gating the reporter on it too would make it untestable in CT for the
  // same reason. Also deliberately not gated on isReadyForPlayback for the
  // same reason — in real production the host has already passed the
  // readiness flow by the time status is 'running', so this is a
  // non-issue in practice.
  const tickReporter = setInterval(() => {
    if (!latestSession || latestSession.hostId !== latestSelfId) return;
    if (latestSession.playbackState.status !== 'running') return;
    wsClient.send({ type: 'playback-tick-report', tickPosition: api.tickPosition });
  }, 1000);

  // Pick from the tab (pick-measure-from-tab, ui.md): alphaTab reports the
  // released beat whatever the seek settings say, so the pick needs no
  // hit-testing of its own. A release off any beat (null) keeps waiting.
  const onBeatMouseUp = (beat: atLib.model.Beat | null) => {
    if (picking && beat) resolveMeasurePick(barOfBeat(beat));
  };
  // Re-applies the click settings above on every pick change.
  const unsubscribePick = measurePick.subscribe((pick) => {
    picking = pick !== null;
    reconcileLatest();
  });

  api.playerFinished.on(onFinished);
  api.beatMouseDown.on(onBeatMouseDown);
  api.beatMouseUp.on(onBeatMouseUp);
  api.playerPositionChanged.on(onPosition);
  api.playerPositionChanged.on(onSeek);

  const dispose = () => {
    disposed = true;
    unsubscribe();
    unsubscribePick();
    // A song, source or view change rebuilds the engine: a pick still
    // waiting for a click on this (now destroyed) tab ends here.
    cancelMeasurePick();
    clearInterval(tickReporter);
    api.playerFinished.off(onFinished);
    api.beatMouseDown.off(onBeatMouseDown);
    api.beatMouseUp.off(onBeatMouseUp);
    api.playerPositionChanged.off(onPosition);
    api.playerPositionChanged.off(onSeek);
  };
  return { dispose, seekAsHost };
}
