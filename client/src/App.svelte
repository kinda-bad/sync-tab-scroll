<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { get } from 'svelte/store';
  import { clientStore } from './store';
  import { ensurePlaybackEngine, renderNowVisible, dropEngineIfSongChanged, beatWidgetState } from './playback-engine';
  import { visualMetronomeStore } from './metronome-preference';
  import { barsPerRowStore, effectiveBarsPerRow } from './bars-per-row-preference';
  import { horizontalViewStore, persistHorizontalView } from './horizontal-view-preference';
  import BeatWidget from './components/BeatWidget.svelte';
  import Landing from './views/Landing.svelte';
  import Playback from './views/Playback.svelte';
  import Toasts from './components/Toasts.svelte';
  import ConnectionBanner from './components/ConnectionBanner.svelte';
  import Bar from './components/Bar.svelte';
  import Button from './components/Button.svelte';
  import ReadinessBadge from './components/ReadinessBadge.svelte';
  import SongPartModal from './components/SongPartModal.svelte';
  import Menu, { MENU_ID } from './components/Menu.svelte';
  import StartNegotiationModals from './components/StartNegotiationModals.svelte';
  import AuthoringModal from './components/AuthoringModal.svelte';
  import { accountStore, authoringModalOpen, loadAccount } from './account';
  import { leaveSession } from './leave-session';
  import { setEngineEarlyStop, setEngineBarsPerRow } from './playback-engine';
  import { lobbyStatus, readyCount } from './lobby-status';
  import { createSessionToaster } from './session-toasts';
  import { toastStore } from './toast-store';
  import { barTickMap } from './bar-tick';
  // Bar control icons (tasks-bottom-bar-icons-47a6.md T002/T003,
  // feedback-bottom-bar-icons-3a15 F003-F006) — lucide-svelte, adopted per
  // Principle V rather than hand-rolled inline SVGs.
  // menu-consolidation: Settings, Help & About, the lyrics toggle and Leave
  // session moved off the Bar into the Menu (lucide `menu`).
  import MenuIcon from '@lucide/svelte/icons/menu';
  import Play from '@lucide/svelte/icons/play';
  import Pause from '@lucide/svelte/icons/pause';
  import Square from '@lucide/svelte/icons/square';
  import ListMusic from '@lucide/svelte/icons/list-music';
  import Clock from '@lucide/svelte/icons/clock';
  import Check from '@lucide/svelte/icons/check';

  let tabContainer: HTMLDivElement;
  let tabScrollEl: HTMLDivElement;
  let engineContainersEl: HTMLDivElement;
  let overlayContainer: HTMLDivElement;

  // Join-code click-to-copy (feedback-join-code-click-to-copy-4971 F001):
  // clicking the Bar identity area's join-code chip copies Session.code to
  // the clipboard and shows a transient inline "Copied!" confirmation.
  let joinCodeCopied = false;
  let joinCodeCopiedTimeout: ReturnType<typeof setTimeout> | undefined;
  async function copyJoinCode(code: string) {
    await navigator.clipboard.writeText(code);
    joinCodeCopied = true;
    clearTimeout(joinCodeCopiedTimeout);
    joinCodeCopiedTimeout = setTimeout(() => {
      joinCodeCopied = false;
    }, 1500);
  }
  let fullLyricsEl: HTMLDivElement;
  let previousHasPart = false;
  let songPartModalOpen = false;
  let songPartDismissed = false;
  let menuOpen = false;
  // Landing has no Bar, so no Menu. Leaving without the Menu's own Leave
  // session (removed by the host, a stale session) must not leave it set to
  // reopen on the next join.
  $: if (!showBar) menuOpen = false;

  // Toasts for other people's Lobby and shared-setting changes
  // (session-toasts.ts), fed from the store's session snapshots.
  onMount(() => {
    const toaster = createSessionToaster(toastStore.push);
    return clientStore.subscribe((s) => {
      toaster.update(s.session ?? undefined, { selfId: s.selfParticipantId, catalog: s.catalog, bars: get(barTickMap), view: s.view });
    });
  });

  $: session = $clientStore.session;
  $: participant = session?.participants.find((p) => p.id === $clientStore.selfParticipantId);
  $: isLyricsPart = participant?.selectedPart === 'lyrics';
  // Visible as soon as a part is picked, independent of view or playback
  // state (Lobby or Playback, running/paused/stopped) — not gated to the
  // Playback view the way it used to be.
  $: hasPart = participant?.selectedPart != null;

  // Song-switch stale-score guard (feedback F001): the instant the host's
  // selectedSong broadcast lands, an engine still holding a DIFFERENT song's
  // score is torn down — the server clears selectedPart on song change, so
  // the ensurePlaybackEngine block below wouldn't re-run (and apply its own
  // song-identity teardown) until this participant re-picks a part, leaving
  // a window where Start would play the old song's still-loaded score.
  $: if (session?.selectedSong) dropEngineIfSongChanged(session.selectedSong);

  // Bars per row (ui.md Settings › View, feedback-settings-playback-and-view-
  // tabs-5d21 F004): the host's own choice while everyone follows the host,
  // otherwise this participant's own. Baked in when the engine is built
  // (below) and applied live to an existing one whenever it changes.
  $: layoutBarsPerRow = effectiveBarsPerRow(session?.hostBarsPerRow ?? null, $barsPerRowStore);
  $: setEngineBarsPerRow(layoutBarsPerRow);

  // Fires the moment a participant's part is known (song selected +
  // selectedPart set) — in the Lobby, not on Playback mount — so
  // per-participant loading/readiness (ui.md) resolves before the host
  // starts playback, instead of only after.
  $: if (session && $clientStore.wsClient && hasPart && tabContainer) {
    const song = $clientStore.catalog.find((s) => s.id === session!.selectedSong);
    if (song) {
      const part = session!.availableParts.find((p) => p.trackIndex === participant!.selectedPart);
      const trackIndex = isLyricsPart ? (song.lyricsTrackIndex ?? 0) : (part?.trackIndex ?? 0);
      // The horizontal view (personal preference, feature horizontal-scroll-
      // view) ignores bars-per-row: a single line has no rows. Flipping it
      // rebuilds the engine in the other layout.
      ensurePlaybackEngine(
        { tabContainer, overlayContainer, fullLyricsEl, tabScrollEl },
        $clientStore.wsClient,
        song,
        trackIndex,
        isLyricsPart,
        session!.playbackSource,
        layoutBarsPerRow,
        $horizontalViewStore,
      );
    }
  }

  // alphaTab's first render (fired from its own scoreLoaded handler) skips
  // if the container is display:none at that instant. Now that visibility
  // tracks `hasPart` directly (set in the same tick as ensurePlaybackEngine
  // above), the container is normally already visible by the time the
  // async score fetch/parse finishes — but force one explicit re-render
  // right after the container first becomes visible as a safety net,
  // deferred past `tick()` + a animation frame so it can't race Svelte's
  // own DOM patch for the `visible` class the way the view-keyed version
  // of this fix once did.
  $: {
    if (hasPart && !previousHasPart) {
      tick().then(() => requestAnimationFrame(() => renderNowVisible()));
    }
    previousHasPart = hasPart;
  }

  // The horizontal view fills the viewport between the hazard strip and the
  // Bar; on Start it is brought fully into view (the Playback view's part
  // line sits above it), the vertical counterpart of the paged view's
  // cursor follow. Phones in portrait get a "rotate" prompt over it, plus a
  // best-effort orientation lock (most browsers allow it only in
  // fullscreen, so it usually rejects; the prompt is the real mechanism).
  $: horizontalActive = $horizontalViewStore && hasPart;
  $: if (horizontalActive && isRunning && engineContainersEl && !isLyricsPart) {
    tick().then(() => engineContainersEl.scrollIntoView({ block: 'start' }));
  }
  $: if (horizontalActive && $clientStore.view === 'playback') {
    const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    orientation?.lock?.('landscape').catch(() => {});
  }

  // The horizontal view draws the host's early-stop point in the sheet
  // itself (playback-engine.ts); the paged view keeps its scrim below.
  $: setEngineEarlyStop(session?.earlyStopTick ?? null);

  // The one persistent bar (brand.md) — shown in Lobby and Playback both,
  // never a separate top header + bottom transport split. Landing has no
  // bar (its own full-screen moment).
  $: showBar = $clientStore.view === 'lobby' || $clientStore.view === 'playback';
  $: catalogSong = $clientStore.catalog.find((s) => s.id === session?.selectedSong);
  $: isHost = session?.hostId === $clientStore.selfParticipantId;
  $: isRunning = session?.playbackState.status === 'running';
  // Connected participants only (lobby-status.ts readyCount, F004).
  $: ({ ready: readyNow, total: totalCount } = session ? readyCount(session) : { ready: 0, total: 0 });
  // Aggregate readiness in the Lobby; once actually playing the hazard
  // strip tracks real song position via clientStore.playbackProgress
  // (playback-engine.ts's playerPositionChanged subscription).
  $: barProgress = $clientStore.view === 'playback' ? $clientStore.playbackProgress : totalCount > 0 ? readyNow / totalCount : 0;

  // The Lobby's status line beside the join code (feedback-lobby-info-
  // placement-8e47 F002): replaces the old Lobby heading and hint, which a
  // top lyrics strip hid (F001). Lobby only; not a live region, since the
  // toasts already announce changes.
  $: statusLine = $clientStore.view === 'lobby' ? lobbyStatus(session, $clientStore.selfParticipantId) : null;

  // Song/part selection lives in a modal (ui.md Lobby View), not inline —
  // auto-opened ONCE whenever either is missing (pre-playback only; once
  // playback starts every participant necessarily already has a part). The
  // modal is always dismissible: a persistent Bar control (Sign out, Leave)
  // must stay reachable, so no modal may permanently trap the user. Once
  // dismissed it stays closed (even while still unset) until the user reopens
  // it via the "Song & part" nav control — tracked by `songPartDismissed`.
  // The auto-open guard is still one-directional (only forces `true`), gated
  // by the dismissed flag so a completed selection or a manual dismiss doesn't
  // get snapped back open.
  $: needsSongOrPart = $clientStore.view === 'lobby' && (!session?.selectedSong || !hasPart);
  // A primitive, so the block below reruns on a song change, not on every
  // session broadcast.
  $: selectedSongId = session?.selectedSong ?? null;
  $: if (needsSongOrPart && !songPartDismissed) {
    songPartModalOpen = true;
    // The phone Menu is a full page above every modal: get it out of the
    // way when the picker (re)appears, including when the host picks a song.
    void selectedSongId;
    menuOpen = false;
  }

  function toggleSongPartModal() {
    if (songPartModalOpen) {
      // Closing via the nav control behaves like a dismiss — stays closed.
      songPartDismissed = true;
      songPartModalOpen = false;
    } else {
      songPartModalOpen = true;
      menuOpen = false;
      // Mid-song (feedback feedback-song-part-control-during-playb-dba8
      // F002): opening never stops or resets anything. A host opening it
      // while running pauses, so the band isn't racing on while they look;
      // closing doesn't auto-resume (the host presses Resume). A non-host
      // has no transport control, so their session playback carries on.
      if (isHost && $clientStore.view === 'playback' && isRunning) {
        $clientStore.wsClient?.send({ type: 'playback-control', action: 'pause' });
      }
    }
  }

  function closeSongPartModal() {
    songPartDismissed = true;
    songPartModalOpen = false;
  }

  // Start negotiation (ui.md Explicit Readiness & Start Negotiation): the
  // host modal's live count — connected, non-host, not-`ready` participants,
  // recomputed from every session-state broadcast so it drops as members
  // ready up during the window. Mirrors the server's own count rule (host
  // exempt, connected only).
  $: notReadyCount = session ? session.participants.filter((p) => p.id !== session!.hostId && p.connectionStatus === 'connected' && p.readiness !== 'ready').length : 0;

  function answerStartConfirmation(proceed: boolean) {
    $clientStore.wsClient?.send({ type: 'start-confirmation-answer', proceed });
    clientStore.update((s) => ({ ...s, startConfirmationOpen: false }));
  }

  function imReady() {
    // An ordinary ready-set — the modal itself stays open until the host's
    // answer arrives as host-start-resolved (auto-dismiss in ws-client.ts).
    $clientStore.wsClient?.send({ type: 'ready-set', ready: true });
  }

  // The Bar's readiness indicator is the participant's own ready control
  // (explicit-participant-readiness, ui.md Explicit Readiness): while
  // `loaded` it confirms, while `ready` it un-readies (ready-set).
  function toggleReady() {
    $clientStore.wsClient?.send({ type: 'ready-set', ready: participant?.readiness !== 'ready' });
  }

  // A start-negotiation modal needs the screen: the phone Menu would cover it.
  $: if ($clientStore.startConfirmationOpen || $clientStore.hostStartPendingOpen) menuOpen = false;

  // The desktop Menu stays open through Start, so the tab can be watched
  // while settings are tuned; the phone Menu covers the Bar, so Start can't
  // be pressed with it open.
  function startPlayback() {
    songPartModalOpen = false;
    $clientStore.wsClient?.send({ type: 'playback-control', action: 'start' });
  }

  function togglePause() {
    $clientStore.wsClient?.send({ type: 'playback-control', action: isRunning ? 'pause' : 'resume' });
  }

  function stopPlayback() {
    // Reset so a stale value from a prior playback doesn't briefly show
    // before the first new playerPositionChanged event arrives on replay.
    clientStore.update((s) => ({ ...s, playbackProgress: 0 }));
    $clientStore.wsClient?.send({ type: 'playback-control', action: 'stop' });
  }
</script>

<div class="app-content" class:with-bar={showBar} class:collapsed={hasPart && isLyricsPart}>
  {#if $clientStore.view === 'landing'}
    <Landing />
  {:else if $clientStore.view === 'playback'}
    <Playback />
  {/if}
</div>

<div
  bind:this={engineContainersEl}
  class="engine-containers"
  class:visible={hasPart && !isLyricsPart}
  class:horizontal={$horizontalViewStore}
  class:lyrics-overlay-hidden={!$clientStore.lyricsOverlayVisible}
>
  <!-- First in flow: with the ticker at the top, lyrics-overlay.ts sizes
       this container to the strip so the tab starts beneath it (ui.md
       "Lyrics ticker position"). Empty-height otherwise. -->
  <div bind:this={overlayContainer} class="lyrics-overlay-container"></div>
  <!-- .tab-band/.tab-scroll are plain blocks in the paged view; in the
       horizontal view .tab-scroll is the element alphaTab scrolls the
       one-line staff inside (styles/horizontal-view.css). -->
  <div class="tab-band">
    <div bind:this={tabScrollEl} class="tab-scroll">
      <div bind:this={tabContainer} class="tab-container"></div>
    </div>
  </div>
  {#if $horizontalViewStore}
    <div class="hview-playhead" aria-hidden="true"></div>
  {/if}
  {#if !$horizontalViewStore && session?.earlyStopTick !== null && session?.earlyStopTick !== undefined}
    <!-- Host early-stop point (host-set-early-stop-point-for): a visual cue,
         for every participant, that an early-stop point IS set — the exact
         enforcement (auto-stop once tickPosition passes earlyStopTick) is
         server-side (playback-tick-report.ts) and fully correct regardless
         of this element.
         KNOWN LIMITATION: this scrim is a fixed bottom-third gradient, not
         positioned at the actual stop tick's row — alphaTab's tick→pixel
         mapping wasn't wired up for this pass (a real "de-emphasize past
         THIS bar" treatment needs that mapping). It currently under-dims
         an early stop point and over-dims a late one. Tracked as a
         follow-up (log via /ardd-feedback) rather than blocking this task
         — ui.md leaves the exact visual treatment to implementation-time
         judgment. -->
    <div class="early-stop-dimmed" aria-hidden="true"></div>
  {/if}
</div>
<div bind:this={fullLyricsEl} class="full-lyrics-view" class:visible={hasPart && isLyricsPart} class:horizontal={$horizontalViewStore && isLyricsPart}></div>
{#if horizontalActive && $clientStore.view === 'playback'}
  <!-- Shown only on a phone in portrait (styles/horizontal-view.css media
       query), and only in the Playback view, so the Lobby stays usable;
       covers the tab area, never the Bar. -->
  <div class="hview-rotate-prompt" role="status">
    <p>Turn your phone sideways for the horizontal view.</p>
    <Button variant="ghost" label="Use the paged view instead" onclick={() => persistHorizontalView(false)} />
  </div>
{/if}

{#if showBar && session}
  <Bar progress={barProgress}>
    {#snippet identity()}
      <button
        type="button"
        class="bar-artist bar-code bar-code-copy"
        aria-label="Copy join code {session.code}"
        title="Copy join code"
        onclick={() => copyJoinCode(session.code)}
      >
        <span class="bar-code-label">Join code:{' '}</span>{session.code}{#if joinCodeCopied}<span class="bar-code-copied">Copied!</span>{/if}
      </button>
      {#if statusLine}
        <span class="bar-status-line" title={statusLine}>{statusLine}</span>
      {/if}
      {#if catalogSong}
        <span class="bar-song">
          <strong class="bar-title glitch-text">{catalogSong.name}</strong>
          <span class="bar-artist"> — {catalogSong.artist}</span>
        </span>
      {/if}
    {/snippet}
    {#snippet controls()}
      <!-- Count-In & Metronome Beat Widget (ui.md): count-in mode is
           session-gated (countInEnabled, everyone), playback mode is
           personal (the visual metronome setting); renders nothing otherwise. -->
      <BeatWidget
        countInEnabled={session.countInEnabled}
        metronomeOn={$visualMetronomeStore}
        phase={$beatWidgetState.phase}
        beatInBar={$beatWidgetState.beatInBar}
        beatCount={$beatWidgetState.beatCount}
        barNumber={$beatWidgetState.barNumber}
        beatDurationMs={$beatWidgetState.beatDurationMs}
      />
      <!-- Present in Lobby and Playback alike (ui.md; feedback
           feedback-song-part-control-during-playb-dba8 F001). Only the
           auto-open (needsSongOrPart) is Lobby-only. -->
      <Button variant="ghost" label="Song & part" iconOnly icon={ListMusic} onclick={toggleSongPartModal} />
      <!-- Settings, Help, About, Show lyrics and Leave session
           (menu-consolidation, ui.md Menu). -->
      <Button variant="ghost" label="Menu" iconOnly icon={MenuIcon} expanded={menuOpen} controls={MENU_ID} onclick={() => (menuOpen = !menuOpen)} />
      {#if isHost}
        {#if $clientStore.view === 'lobby'}
          <Button variant="riot" label="Start" iconOnly icon={Play} disabled={!session.selectedSong} onclick={startPlayback} />
        {:else}
          <Button variant="ghost" label={isRunning ? 'Pause' : 'Resume'} iconOnly icon={isRunning ? Pause : Play} onclick={togglePause} />
          <Button variant="ghost" label="Stop" iconOnly icon={Square} onclick={stopPlayback} />
        {/if}
      {/if}
    {/snippet}
    {#snippet status()}
      {#if participant}
        <!-- The badge becomes the participant's own ready control once
             loaded (clock = confirm, check = un-ready); loading/no-part
             stay the non-interactive badge exactly as before. -->
        {#if participant.connectionStatus === 'connected' && participant.readiness === 'loaded'}
          <Button variant="ghost" label="I'm ready — click to confirm" iconOnly icon={Clock} onclick={toggleReady} />
        {:else if participant.connectionStatus === 'connected' && participant.readiness === 'ready'}
          <Button variant="ghost" label="Ready — click to un-ready" iconOnly icon={Check} onclick={toggleReady} />
        {:else}
          <ReadinessBadge readiness={participant.readiness} connected={participant.connectionStatus === 'connected'} />
        {/if}
      {/if}
    {/snippet}
  </Bar>
{/if}

<SongPartModal open={songPartModalOpen} dismissible={true} onClose={closeSongPartModal} />
<Menu open={menuOpen && showBar} onClose={() => (menuOpen = false)} onLeave={leaveSession} />
<!-- In-app authoring (T011-T018, ui.md In-App Authoring) — a single instance
     shared by both AccountMenu entry points (Landing and the Menu) via
     authoringModalOpen (Principle I). -->
<AuthoringModal
  open={$authoringModalOpen}
  onClose={() => authoringModalOpen.set(false)}
  ownedCatalogueIds={$accountStore.ownedCatalogueIds}
  onCatalogueCreated={() => void loadAccount()}
  songUploadEnabled={$accountStore.songUploadEnabled}
/>

<StartNegotiationModals
  hostModalOpen={$clientStore.startConfirmationOpen}
  participantModalOpen={$clientStore.hostStartPendingOpen}
  {notReadyCount}
  onAnswer={answerStartConfirmation}
  onImReady={imReady}
  onCloseHostModal={() => clientStore.update((s) => ({ ...s, startConfirmationOpen: false }))}
  onCloseParticipantModal={() => clientStore.update((s) => ({ ...s, hostStartPendingOpen: false }))}
/>

<Toasts />
<ConnectionBanner />

<style>
  /*
   * T005 (feedback F002): `.app-content` (Lobby/Playback) and
   * `.full-lyrics-view` used to be independent top-level siblings, each
   * capable of scrolling — two scrollbars, and stale Lobby/Playback
   * content sitting above the lyrics sheet, unable to scroll away, since
   * `.app-content` has no height/overflow constraint of its own and just
   * sits in normal document flow. Once a lyrics-part participant reaches
   * the Playback view, `.app-content` collapses out of the document flow
   * entirely — `.full-lyrics-view` becomes the one scrollable region.
   */
  .app-content.collapsed {
    display: none;
  }
  .app-content.with-bar {
    /* The hazard strip now pins to the very top of the viewport
       (Bar.svelte's .hazard-wrap) instead of sitting above the nav bar —
       clear it here so top content isn't hidden behind it. HazardBar
       itself renders at ~0.625rem tall (0.5rem height + 1px border each
       side); --space-6 gives a bit of breathing room beyond that. */
    padding-top: var(--space-6);
    /* Clears the persistent, bottom-pinned Bar's own height alone now —
       it no longer needs to also account for the hazard strip's height,
       since that moved out from above it to the top of the viewport. */
    padding-bottom: var(--bar-height-live, var(--bar-height));
  }

  /*
   * T004 (tasks-lyrics-only-view-fix-2-c7cf.md): .full-lyrics-view's
   * own display/.visible toggle used to be duplicated here, conflicting
   * with lyrics.css's `display: flex` rule for the same class (this
   * scoped rule always won on specificity, so lyrics.css's flex-based
   * centering never applied). Moved into lyrics.css alongside that
   * class's other styling — this file only owns .engine-containers now.
   */
  .engine-containers {
    display: none;
  }
  /* The horizontal view lays these out itself (styles/horizontal-view.css). */
  .engine-containers.visible:not(.horizontal) {
    display: block;
  }
  .engine-containers.visible:not(.horizontal) {
    /* Reserves scroll room so the tab's last rows can clear the fixed
       lyrics ticker strip (plan-lyrics-ticker-2026-07-03.md). The strip's
       real height varies with the font-size preference, so
       lyrics-overlay.ts (applyReserve) sets the exact reserve; the
       fallback covers the moment before it runs. */
    padding-bottom: var(--lyrics-strip-bottom-reserve, calc(var(--lyrics-strip-height) * 2));
  }
  /*
   * T004 (tasks-bottom-bar-icons-47a6.md, feedback F001): toggling the
   * overlay off used to leave this reserved padding-bottom applied even
   * though `lyrics-overlay.ts`'s setVisible() had already set the overlay
   * element itself to `display: none` — on `.tab-container`'s solid
   * canvas-bg, that leftover reserved region read as a persisting
   * background band. `clientStore.lyricsOverlayVisible` (mirrored from
   * playback-engine.ts's module-closure `showOverlay` state by
   * toggleOverlay()) now lets this collapse reactively instead.
   */
  .engine-containers.visible.lyrics-overlay-hidden {
    padding-bottom: 0;
  }
  .engine-containers {
    /* Positioning context for .lyrics-overlay-container, so the overlay
       renders on top of the tab notation instead of stacking below it
       in normal document flow. */
    position: relative;
  }
  .tab-container {
    background: var(--canvas-bg, #0a0a0a);
    min-height: 400px;
  }

  /* Host early-stop point (host-set-early-stop-point-for): a translucent
     scrim over the lower portion of the tab view, indicating content past
     the host-set stop tick is de-emphasized. Purely visual — the actual
     enforcement is server-side (playback-tick-report.ts). */
  .early-stop-dimmed {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 33%;
    pointer-events: none;
    background: linear-gradient(to bottom, transparent, var(--bg, #0a0a0a) 90%);
    opacity: 0.85;
  }

  .bar-title {
    font-family: var(--font-display);
    letter-spacing: 0.02em;
  }
  .bar-artist {
    color: var(--ink-dim);
    font-size: 0.8125rem;
  }
  /* Identity text truncates on one line each instead of wrapping mid-word
     and being clipped by .bar-identity's overflow:hidden on phone widths. */
  .bar-title,
  .bar-artist {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  /* The join code is the one identity element that must never truncate
     (ui.md: participants read it off this bar to invite others) — it's
     short and fixed-length; let the song title/artist give way instead. */
  .bar-code {
    flex-shrink: 0;
  }
  .bar-status-line,
  .bar-song {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .bar-status-line {
    flex: 0 1 auto;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--ink);
  }
  .bar-status-line::before {
    content: '· ';
    color: var(--ink-dim);
  }
  /* The song (title + artist) keeps a minimum width, so at phone widths it
     wraps under the join code and status instead of shrinking to nothing;
     .bar-identity wraps its items (Bar.svelte). */
  .bar-song {
    flex: 1 1 6rem;
  }
  @media (max-width: 639.98px) {
    /* The label stays in the accessible name ("Copy join code ABCD"). */
    .bar-code-label {
      display: none;
    }
  }
  .bar-code-copy {
    background: none;
    border: none;
    padding: 0;
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  .bar-code-copied {
    margin-left: 0.4em;
    color: var(--riot);
    font-weight: 600;
  }
</style>
