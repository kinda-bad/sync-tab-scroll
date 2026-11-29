<script lang="ts">
  import { selectedSong, selfParticipant } from '../session/store';
  import SettingSection from './settings/SettingSection.svelte';
  import ToggleButton from './settings/ToggleButton.svelte';
  import { lyricsTickerAvailability } from '../lyrics/lyrics-availability';
  import { lyricsVisible } from '../preferences/preferences';

  // Show lyrics (Settings › Lyrics, menu-consolidation; rendered first in
  // settings/LyricsTab.svelte): was the Bar's
  // lyrics toggle. Personal, this device only, like the rest of the
  // section. Disabled, never absent, when this part has no in-tab ticker,
  // with the reason as the hint below it (was the toggle's name/title).
  // The ticker and the horizontal band follow the preference themselves.

  const availability = $derived(lyricsTickerAvailability($selfParticipant?.selectedPart, $selectedSong));

  function toggle() {
    lyricsVisible.update((visible) => !visible);
  }
</script>

<SettingSection label="Show lyrics" />
<div class="control-row">
  <!-- Unavailable reads Off, whatever the saved preference: nothing shows
       (feedback-prod-walkthrough-2026-11-28-4c03 F006). The preference is
       kept for parts and songs that do have in-tab lyrics. -->
  <ToggleButton label="Lyrics" on={$lyricsVisible && availability.available} disabled={!availability.available} onclick={toggle} />
</div>
<p class="hint">{availability.reason ?? 'Shows the lyrics ticker over your tab. Only your screen changes.'}</p>

<style>
  /* Sits inside LyricsTab's .settings-panel, which styles the label, row
     and hint (settings/settings-panel.css). */
  .hint {
    margin-bottom: var(--space-4);
  }
</style>
