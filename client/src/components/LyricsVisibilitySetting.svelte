<script lang="ts">
  import { clientStore } from '../store';
  import Button from './Button.svelte';
  import { lyricsTickerAvailability } from '../lyrics-availability';
  import { loadStoredLyricsVisible, persistLyricsVisible } from '../lyrics-visible-preference';
  import { setEngineLyricsVisible } from '../playback-engine';

  // Show lyrics (Settings › Lyrics, menu-consolidation): was the Bar's
  // lyrics toggle. Personal, this device only, like the rest of the
  // section. Disabled, never absent, when this part has no in-tab ticker,
  // with the reason as the hint below it (was the toggle's name/title).
  let visible = loadStoredLyricsVisible();

  $: session = $clientStore.session;
  $: self = session?.participants.find((p) => p.id === $clientStore.selfParticipantId);
  $: song = $clientStore.catalog.find((s) => s.id === session?.selectedSong);
  $: availability = lyricsTickerAvailability(self?.selectedPart, song);

  function toggle() {
    visible = !visible;
    persistLyricsVisible(visible);
    setEngineLyricsVisible(visible);
  }
</script>

<span class="section-label">Show lyrics</span>
<div class="control-row">
  <Button variant={visible ? 'riot' : 'ghost'} label={visible ? 'Lyrics: On' : 'Lyrics: Off'} disabled={!availability.available} onclick={toggle} />
</div>
<p class="hint">{availability.reason ?? 'Shows the lyrics ticker over your tab. Only your screen changes.'}</p>

<style>
  /* Same look as SettingsModal's section labels and hints. */
  .section-label {
    display: block;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-dim);
    margin: 0 0 var(--space-2);
  }
  .control-row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
  }
  .hint {
    color: var(--ink-dim);
    font-size: 0.875rem;
    margin-bottom: var(--space-4);
  }
</style>
