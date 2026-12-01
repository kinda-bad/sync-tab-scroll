<script lang="ts">
  import { onMount } from 'svelte';
  import { get } from 'svelte/store';
  import { clientStore, isHost, isRunning, selectedSong, selfParticipant } from './session/store';
  import { playbackPosition } from './playback/playback-position';
  import { beatWidgetState } from './playback/beat-widget-driver';
  import { horizontalView, lyricsVisible, soundMuted, visualMetronome } from './preferences/preferences';
  import { bindPlaybackEngine } from './playback/engine-binding';
  import BeatWidget from './components/BeatWidget.svelte';
  import Landing from './views/Landing.svelte';
  import Playback from './views/Playback.svelte';
  import Toasts from './components/Toasts.svelte';
  import ConnectionBanner from './components/ConnectionBanner.svelte';
  import MeasurePickBanner from './components/MeasurePickBanner.svelte';
  import { measurePick } from './playback/measure-pick';
  import { hostTabSeeks } from './playback/host-tab-seek';
  import Bar from './components/Bar.svelte';
  import PlaybackStrip from './components/PlaybackStrip.svelte';
  import { seekAsHost } from './playback/playback-engine';
  import Button from './components/Button.svelte';
  import JoinCodeChip from './components/JoinCodeChip.svelte';
  import ReadinessBadge from './components/ReadinessBadge.svelte';
  import SongPartModal from './components/SongPartModal.svelte';
  import Menu, { MENU_ID } from './components/Menu.svelte';
  import StartNegotiationModals from './components/StartNegotiationModals.svelte';
  import AuthoringModal from './components/AuthoringModal.svelte';
  import { accountStore, authoringModalOpen, loadAccount } from './account/account';
  import { leaveSession } from './session/leave-session';
  import {
    answerStartConfirmation,
    dismissHostStartPending,
    dismissStartConfirmation,
    pausePlayback,
    resumePlayback,
    sendReady,
    startPlayback,
    stopPlayback,
  } from './session/session-actions';
  import { menuMustClose, songPartAutoOpens, songPartDismissalScope, songPartOpenPauses } from './ui/overlay-rules';
  import { spaceAction } from './ui/space-toggle';
  import { arrowChainFor, arrowSeekAction, arrowStepOrigin, type ArrowChain } from './ui/arrow-seek';
  import { arrowSeekTarget } from './playback/arrow-seek-target';
  import { lobbyStatus, readyCount } from './session/lobby-status';
  import { createSessionToaster } from './session/session-toasts';
  import { toastStore } from './ui/toast-store';
  import { barTickMap } from './playback/bar-tick';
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
  import Volume2 from '@lucide/svelte/icons/volume-2';
  import VolumeOff from '@lucide/svelte/icons/volume-off';

  // The composition root (constitution Principle III): this file places the
  // views, the Bar and the overlays and owns which overlay is open. The
  // engine follows the session through engine-binding.ts, the sends live in
  // session-actions.ts and the overlays' own open/close rules in
  // overlay-rules.ts.

  let tabContainer: HTMLDivElement;
  let tabScrollEl: HTMLDivElement;
  // $state: the pick banner reads it once bound (MeasurePickBanner's tab area).
  let engineContainersEl = $state<HTMLDivElement>() as HTMLDivElement;
  let overlayContainer: HTMLDivElement;
  let fullLyricsEl: HTMLDivElement;

  onMount(() => bindPlaybackEngine({ tabContainer, overlayContainer, fullLyricsEl, tabScrollEl, engineContainersEl }));

  // Toasts for other people's Lobby and shared-setting changes
  // (session-toasts.ts), fed from the store's session snapshots.
  onMount(() => {
    const toaster = createSessionToaster(toastStore.push);
    return clientStore.subscribe((s) => {
      toaster.update(s.session ?? undefined, { selfId: s.selfParticipantId, catalog: s.catalog, bars: get(barTickMap), view: s.view });
    });
  });

  const session = $derived($clientStore.session);
  const view = $derived($clientStore.view);
  const participant = $derived($selfParticipant);
  const isLyricsPart = $derived(participant?.selectedPart === 'lyrics');
  // Visible as soon as a part is picked, independent of view or playback
  // state (Lobby or Playback, running/paused/stopped) — not gated to the
  // Playback view the way it used to be.
  const hasPart = $derived(participant?.selectedPart != null);
  const horizontalActive = $derived($horizontalView && hasPart);

  // The one persistent bar (brand.md) — shown in Lobby and Playback both,
  // never a separate top header + bottom transport split. Landing has no
  // bar (its own full-screen moment).
  const showBar = $derived(view === 'lobby' || view === 'playback');
  // Connected participants only (lobby-status.ts readyCount, F004).
  const readiness = $derived(session ? readyCount(session) : { ready: 0, total: 0 });
  // The top strip (ui.md Position strip): song position, in the Lobby and
  // Playback alike, once this device has loaded a song (its bar map has a
  // clock); aggregate readiness before that.
  const stripMap = $derived($barTickMap?.clock ? $barTickMap : null);
  const readinessFill = $derived(readiness.total > 0 ? readiness.ready / readiness.total : 0);

  // The Lobby's status line beside the join code (feedback-lobby-info-
  // placement-8e47 F002): replaces the old Lobby heading and hint, which a
  // top lyrics strip hid (F001). Lobby only; not a live region, since the
  // toasts already announce changes.
  const statusLine = $derived(view === 'lobby' ? lobbyStatus(session, $clientStore.selfParticipantId) : null);

  // Start negotiation (ui.md Explicit Readiness & Start Negotiation): the
  // host modal's live count — connected, non-host, not-`ready` participants,
  // recomputed from every session-state broadcast so it drops as members
  // ready up during the window. Mirrors the server's own count rule (host
  // exempt, connected only).
  const notReadyCount = $derived(
    session ? session.participants.filter((p) => p.id !== session.hostId && p.connectionStatus === 'connected' && p.readiness !== 'ready').length : 0,
  );

  let songPartModalOpen = $state(false);
  let menuOpen = $state(false);

  // A primitive, so the auto-open below reruns on a song change, not on
  // every session broadcast.
  const selectedSongId = $derived(session?.selectedSong ?? null);
  // Once dismissed, Song & part stays closed (even while still unset) until
  // it is reopened from the Bar, but only for the song in the session it was
  // dismissed on (overlay-rules.ts songPartDismissalScope): a host song
  // change, or a later session, lets it open by itself again.
  const songPartScope = $derived(songPartDismissalScope({ sessionCode: session?.code ?? null, selectedSong: selectedSongId }));
  let songPartDismissedIn = $state<string | null>(null);
  const songPartDismissed = $derived(songPartScope !== null && songPartDismissedIn === songPartScope);
  // Leave and Removed reset to Landing without remounting App: forget the
  // dismissal, so rejoining even the same session starts fresh.
  $effect(() => {
    if (songPartScope === null) songPartDismissedIn = null;
  });
  const needsSongOrPart = $derived(songPartAutoOpens({ view, selectedSong: selectedSongId, hasPart }));
  $effect(() => {
    void selectedSongId;
    if (needsSongOrPart && !songPartDismissed) {
      songPartModalOpen = true;
      // The phone Menu is a full page above every modal: get it out of the
      // way when the picker (re)appears, including when the host picks a song.
      menuOpen = false;
    }
  });

  $effect(() => {
    if (menuMustClose({ showBar, startConfirmationOpen: $clientStore.startConfirmationOpen, hostStartPendingOpen: $clientStore.hostStartPendingOpen })) {
      menuOpen = false;
    }
  });

  function toggleSongPartModal() {
    if (songPartModalOpen) {
      // Closing via the nav control behaves like a dismiss — stays closed.
      closeSongPartModal();
      return;
    }
    songPartModalOpen = true;
    menuOpen = false;
    if (songPartOpenPauses({ isHost: $isHost, view, running: $isRunning })) pausePlayback();
  }

  function closeSongPartModal() {
    songPartDismissedIn = songPartScope;
    songPartModalOpen = false;
  }

  // The desktop Menu stays open through Start, so the tab can be watched
  // while settings are tuned; the phone Menu covers the Bar, so Start can't
  // be pressed with it open. Start closes Song & part if it's open.
  function start() {
    songPartModalOpen = false;
    startPlayback();
  }

  // The Bar's readiness indicator is the participant's own ready control
  // (explicit-participant-readiness, ui.md Explicit Readiness): while
  // `loaded` it confirms, while `ready` it un-readies (ready-set).
  function toggleReady() {
    sendReady(participant?.readiness !== 'ready');
  }

  // Space starts, pauses and resumes (ui/space-toggle.ts has the rules). Its default
  // is cancelled on both keydown and keyup: a focused button activates on
  // keyup, and the page would otherwise scroll.
  let spaceHandled = false;
  function onWindowKeydown(event: KeyboardEvent) {
    if (arrowSeek(event)) return;
    const action = spaceAction(event, {
      isHost: $isHost,
      view,
      running: $isRunning,
      songSelected: !!session?.selectedSong,
      // A pick from the tab counts as a dialog: the Menu is open beneath
      // it, only hidden (pick-measure-from-tab).
      dialogOpen: document.querySelector('dialog[open]') !== null || $measurePick !== null,
    });
    if (!action) return;
    event.preventDefault();
    spaceHandled = true;
    if (action === 'start') start();
    else if (action === 'pause') pausePlayback();
    else resumePlayback();
  }
  // The arrow keys step by bar for the host while paused or stopped
  // (ui/arrow-seek.ts has the rules, playback/arrow-seek-target.ts the
  // targets). A held key repeats: each step starts from the target the last
  // one set while the position store still shows the chain's start or an
  // earlier target (arrowStepOrigin), and seekAsHost's debounce sends one
  // seek when the key is let go. A seek from the strip or by a click on the
  // tab ends the chain, and so does a change of playback status (Start, Pause, Stop, song end), song,
  // bar map, start marker or Spotlight lobby cursor: each can put the cursor
  // back where the chain began or on a bar it passed through.
  let arrowChain: ArrowChain | null = null;
  const playbackStatus = $derived(session?.playbackState.status ?? null);
  const startMarkerBar = $derived(session?.startMarkerBar ?? null);
  const lobbyCursorTick = $derived(session?.lobbyCursorTick ?? null);
  $effect(() => {
    void playbackStatus;
    void selectedSongId;
    void stripMap;
    void startMarkerBar;
    void lobbyCursorTick;
    void $hostTabSeeks;
    arrowChain = null;
  });
  function seekFromStrip(tick: number) {
    arrowChain = null;
    seekAsHost(tick);
  }
  function arrowSeek(event: KeyboardEvent): boolean {
    const action = arrowSeekAction(event, {
      isHost: $isHost,
      running: $isRunning,
      hasMap: stripMap !== null,
      modalOpen: document.querySelector('dialog.modal-backdrop[open]') !== null,
      phoneMenuOpen: document.querySelector('dialog.menu[open][aria-modal="true"]') !== null,
      picking: $measurePick !== null,
    });
    if (!action || !stripMap || !session) return false;
    event.preventDefault();
    const position = $playbackPosition;
    const chain = arrowChainFor(arrowChain, position);
    arrowChain = chain;
    const from = arrowStepOrigin(chain, position);
    const target = arrowSeekTarget(stripMap, from, {
      ...action,
      startMarkerBar: session.startMarkerBar ?? null,
      earlyStopTick: session.earlyStopTick ?? null,
    });
    if (target === null) return true;
    // Only a press that moved the cursor extends the chain: before the
    // player is ready seekAsHost does nothing.
    if (seekAsHost(target)) chain.targets.push(target);
    return true;
  }

  function onWindowKeyup(event: KeyboardEvent) {
    if (!spaceHandled || (event.code !== 'Space' && event.key !== ' ')) return;
    event.preventDefault();
    spaceHandled = false;
  }
</script>

<svelte:window onkeydown={onWindowKeydown} onkeyup={onWindowKeyup} />

<div class="app-content" class:with-bar={showBar} class:collapsed={hasPart && isLyricsPart}>
  {#if view === 'landing'}
    <Landing />
  {:else if view === 'playback'}
    <Playback />
  {/if}
</div>

<div
  bind:this={engineContainersEl}
  class="engine-containers"
  class:visible={hasPart && !isLyricsPart}
  class:horizontal={$horizontalView}
  class:lyrics-overlay-hidden={!$lyricsVisible}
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
  {#if $horizontalView}
    <div class="hview-playhead" aria-hidden="true"></div>
  {/if}
  {#if !$horizontalView && session?.earlyStopTick !== null && session?.earlyStopTick !== undefined}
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
<div bind:this={fullLyricsEl} class="full-lyrics-view" class:visible={hasPart && isLyricsPart} class:horizontal={$horizontalView && isLyricsPart}></div>
{#if horizontalActive && view === 'playback'}
  <!-- Shown only on a phone in portrait (styles/horizontal-view.css media
       query), and only in the Playback view, so the Lobby stays usable;
       covers the tab area, never the Bar. -->
  <div class="hview-rotate-prompt" role="status">
    <p>Turn your phone sideways for the horizontal view.</p>
    <Button variant="ghost" label="Use the paged view instead" onclick={() => horizontalView.set(false)} />
  </div>
{/if}

<!-- The position strip (ui.md Position strip), passed to the Bar only once a song is loaded. -->
{#snippet positionStrip()}
  {#if stripMap && session}
    <PlaybackStrip
      map={stripMap}
      tick={$playbackPosition}
      seekable={$isHost}
      running={$isRunning}
      startMarkerBar={session.startMarkerBar ?? null}
      earlyStopTick={session.earlyStopTick ?? null}
      onSeek={seekFromStrip}
    />
  {/if}
{/snippet}

{#if showBar && session}
  <Bar progress={readinessFill} strip={stripMap ? positionStrip : undefined}>
    {#snippet identity()}
      <JoinCodeChip code={session.code} />
      {#if statusLine}
        <span class="bar-status-line" title={statusLine}>{statusLine}</span>
      {/if}
      {#if $selectedSong}
        <span class="bar-song">
          <strong class="bar-title glitch-text">{$selectedSong.name}</strong>
          <span class="bar-artist"> — {$selectedSong.artist}</span>
        </span>
      {/if}
    {/snippet}
    {#snippet controls()}
      <!-- Count-In & Metronome Beat Widget (ui.md): count-in mode is
           session-gated (countInEnabled, everyone), playback mode is
           personal (the visual metronome setting); renders nothing otherwise. -->
      <BeatWidget
        countInEnabled={session.countInEnabled}
        metronomeOn={$visualMetronome}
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
      <!-- Mute sound (ui.md Bar, user 2026-11-30): anyone, this device only;
           silences the recording, synth and metronome. Same icon and riot
           "on" look as a part's mute (TrackRow). -->
      <Button
        variant={$soundMuted ? 'riot' : 'ghost'}
        label={$soundMuted ? 'Unmute sound' : 'Mute sound'}
        iconOnly
        icon={$soundMuted ? VolumeOff : Volume2}
        onclick={() => soundMuted.update((m) => !m)}
      />
      {#if $isHost}
        {#if view === 'lobby'}
          <Button variant="riot" label="Start" iconOnly icon={Play} disabled={!session.selectedSong} onclick={start} />
        {:else}
          <Button variant="ghost" label={$isRunning ? 'Pause' : 'Resume'} iconOnly icon={$isRunning ? Pause : Play} onclick={$isRunning ? pausePlayback : resumePlayback} />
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
  recordingUploadEnabled={$accountStore.recordingUploadEnabled}
/>

<StartNegotiationModals
  hostModalOpen={$clientStore.startConfirmationOpen}
  participantModalOpen={$clientStore.hostStartPendingOpen}
  {notReadyCount}
  onAnswer={answerStartConfirmation}
  onImReady={() => sendReady(true)}
  onCloseHostModal={dismissStartConfirmation}
  onCloseParticipantModal={dismissHostStartPending}
/>

<MeasurePickBanner tabArea={engineContainersEl} />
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
    /* The top strip (Bar.svelte's .hazard-wrap, --strip-height tall) is
       pinned to the very top of the viewport: clear it here, with a little
       breathing room, so top content isn't hidden behind it. */
    padding-top: calc(var(--strip-height) + var(--space-1));
    /* Clears the persistent, bottom-pinned Bar's own height alone: the
       top strip is at the top of the viewport, not above the Bar. */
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
   * though the overlay element itself was already `display: none` — on
   * `.tab-container`'s solid canvas-bg, that leftover reserved region read
   * as a persisting background band. The Show lyrics preference
   * (preferences.ts `lyricsVisible`), which the overlay follows too, now
   * lets this collapse reactively instead.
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
    background: var(--canvas-bg);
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
    background: linear-gradient(to bottom, transparent, var(--bg) 90%);
    opacity: 0.85;
  }

  .bar-title {
    font-family: var(--font-display);
    letter-spacing: 0.02em;
  }
  .bar-artist {
    color: var(--ink-dim);
    font-size: var(--text-md);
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
    font-size: var(--text-sm);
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
</style>
