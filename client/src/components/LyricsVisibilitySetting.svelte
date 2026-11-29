<script lang="ts">
  import { clientStore } from '../store';
  import Button from './Button.svelte';
  import { lyricsTickerAvailability } from '../lyrics-availability';
  import { loadStoredLyricsVisible, persistLyricsVisible } from '../lyrics-visible-preference';
  import { setEngineLyricsVisible } from '../playback-engine';

  // Show lyrics (Settings › Lyrics, menu-consolidation; rendered first in
  // settings/LyricsTab.svelte): was the Bar's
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
  <!-- Unavailable reads Off, whatever the saved preference: nothing shows
       (feedback-prod-walkthrough-2026-11-28-4c03 F006). The preference is
       kept for parts and songs that do have in-tab lyrics. -->
  <Button
    variant={visible && availability.available ? 'riot' : 'ghost'}
    label={visible && availability.available ? 'Lyrics: On' : 'Lyrics: Off'}
    disabled={!availability.available}
    onclick={toggle}
  />
</div>
<p class="hint">{availability.reason ?? 'Shows the lyrics ticker over your tab. Only your screen changes.'}</p>

<style>
  /* Sits inside LyricsTab's .settings-panel, which styles the label, row
     and hint (settings/settings-panel.css). */
  .hint {
    margin-bottom: var(--space-4);
  }
</style>
