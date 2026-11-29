<script lang="ts">
  // Personal, this-device-only (ui.md Settings View tab, feature
  // horizontal-scroll-view). One self-contained row so the View tab only
  // has to place it; it sits inside the tab's .settings-panel, which styles
  // the label, row and hint (settings/settings-panel.css). Flipping it
  // rebuilds this participant's engine in the other layout (the engine
  // binding reacts to the horizontalView preference).
  import SettingSection from './settings/SettingSection.svelte';
  import ToggleButton from './settings/ToggleButton.svelte';
  import { horizontalView } from '../preferences/preferences';
</script>

<SettingSection label="Horizontal view">
  <div class="control-row">
    <ToggleButton label="Horizontal view" on={$horizontalView} onclick={() => horizontalView.update((on) => !on)} />
  </div>
  <p class="hint">One long line of tab scrolling past a fixed playhead, with the lyrics above it. Only your view changes.</p>
</SettingSection>
