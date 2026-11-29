<script lang="ts">
  // Settings › Lyrics (ui.md Settings): how the in-tab lyrics ticker looks
  // and moves. Every control is a personal, this-device-only preference
  // (preferences.ts): setting it persists it, and the ticker and the
  // horizontal band follow it themselves. Never a WS send.
  import './settings-panel.css';
  import Button from '../Button.svelte';
  import LyricsVisibilitySetting from '../LyricsVisibilitySetting.svelte';
  import {
    LYRICS_TICKER_FONT_SIZES,
    LYRICS_TICKER_POSITIONS,
    lyricsTickerAnchor,
    lyricsTickerFontSize,
    lyricsTickerPosition,
    lyricsTickerScroll,
    measureBarLine,
    measureBarNumber,
    type LyricsTickerAnchor,
    type LyricsTickerScroll,
  } from '../../preferences';
  import { clientStore } from '../../store';

  // The ticker's own settings are disabled, under the Off toggle and its
  // reason, when this song or part can't show a ticker: the Lyrics part, or
  // a song with no in-tab lyrics (feedback-prod-walkthrough-2026-11-28-4c03
  // F006). Before a song or part is picked they stay usable, so they can
  // be set ahead of time.
  const session = $derived($clientStore.session);
  const self = $derived(session?.participants.find((p) => p.id === $clientStore.selfParticipantId));
  const song = $derived($clientStore.catalog.find((s) => s.id === session?.selectedSong));
  const tickerAvailable = $derived(self?.selectedPart !== 'lyrics' && (song === undefined || song.lyricsTrackIndex != null));

  // How the ticker moves (lyrics-ticker-scroll-modes).
  const LYRICS_TICKER_ANCHORS: { value: LyricsTickerAnchor; label: string }[] = [
    { value: 'center', label: 'Center' },
    { value: 'left', label: 'Left' },
  ];
  const LYRICS_TICKER_SCROLLS: { value: LyricsTickerScroll; label: string }[] = [
    { value: 'glide', label: 'Smooth' },
    { value: 'constant', label: 'Every syllable' },
    { value: 'edge', label: 'At the edges' },
    { value: 'line', label: 'One line at a time' },
  ];

  // Measure markers are two settings (feedback-settings-playback-and-view-
  // tabs-5d21 F005): the bar line and the bar number, each on or off.
</script>

<div class="settings-panel">
  <!-- Show lyrics on/off (menu-consolidation): was the Bar's lyrics toggle. -->
  <LyricsVisibilitySetting />

  <fieldset class="ticker-settings" disabled={!tickerAvailable}>
  <p class="hint">How the lyrics ticker over your tab looks and moves. Only your screen changes; the Lyrics part's full lyric sheet keeps its own layout.</p>

  <span class="section-label">Font size</span>
  <div class="control-row" role="group" aria-label="Lyrics ticker font size">
    {#each LYRICS_TICKER_FONT_SIZES as size (size)}
      <Button
        variant={$lyricsTickerFontSize === size ? 'riot' : 'ghost'}
        label={size[0].toUpperCase() + size.slice(1)}
        onclick={() => lyricsTickerFontSize.set(size)}
      />
    {/each}
  </div>

  <span class="section-label">Position</span>
  <div class="control-row" role="group" aria-label="Lyrics ticker position">
    {#each LYRICS_TICKER_POSITIONS as position (position)}
      <Button
        variant={$lyricsTickerPosition === position ? 'riot' : 'ghost'}
        label={position[0].toUpperCase() + position.slice(1)}
        onclick={() => lyricsTickerPosition.set(position)}
      />
    {/each}
  </div>

  <span class="section-label">Scrolling</span>
  <div class="control-row" role="group" aria-label="Lyrics ticker scrolling">
    {#each LYRICS_TICKER_SCROLLS as option (option.value)}
      <Button variant={$lyricsTickerScroll === option.value ? 'riot' : 'ghost'} label={option.label} onclick={() => lyricsTickerScroll.set(option.value)} />
    {/each}
  </div>
  <p class="hint">
    {#if $lyricsTickerScroll === 'glide'}
      The words glide past a fixed line, each reaching it as it's sung, as in the horizontal view.
    {:else if $lyricsTickerScroll === 'constant'}
      The strip moves with every syllable.
    {:else if $lyricsTickerScroll === 'edge'}
      The strip holds still and turns a page when the words reach its edge.
    {:else}
      Shows one lyric line at a time, and switches when the next line starts.
    {/if}
  </p>

  {#if $lyricsTickerScroll !== 'glide'}
    <span class="section-label">Anchor</span>
    <div class="control-row" role="group" aria-label="Lyrics ticker anchor">
      {#each LYRICS_TICKER_ANCHORS as option (option.value)}
        <Button variant={$lyricsTickerAnchor === option.value ? 'riot' : 'ghost'} label={option.label} onclick={() => lyricsTickerAnchor.set(option.value)} />
      {/each}
    </div>
    <p class="hint">Where the current word sits. Left shows more of what's coming.</p>
  {/if}

  <span class="section-label">Measure markers</span>
  <div class="control-row" role="group" aria-label="Measure markers">
    <Button
      variant={$measureBarLine ? 'riot' : 'ghost'}
      label={$measureBarLine ? 'Bar lines: On' : 'Bar lines: Off'}
      onclick={() => measureBarLine.update((on) => !on)}
    />
    <Button
      variant={$measureBarNumber ? 'riot' : 'ghost'}
      label={$measureBarNumber ? 'Bar numbers: On' : 'Bar numbers: Off'}
      onclick={() => measureBarNumber.update((on) => !on)}
    />
  </div>
  <p class="hint">Marks where each bar starts in the lyrics: a line, the bar's number, or both.</p>
  </fieldset>
</div>

<style>
  .ticker-settings {
    border: 0;
    margin: 0;
    padding: 0;
    min-width: 0;
  }
  .ticker-settings:disabled {
    opacity: 0.5;
  }
</style>
