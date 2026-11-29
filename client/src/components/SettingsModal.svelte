<script lang="ts">
  import PeopleTab from './settings/PeopleTab.svelte';
  import PlaybackTab from './settings/PlaybackTab.svelte';
  import ViewTab from './settings/ViewTab.svelte';
  import LyricsTab from './settings/LyricsTab.svelte';
  import AudioTab from './settings/AudioTab.svelte';
  import type { SettingsSection } from '../ui/menu-sections';

  // Five sections by what the user is trying to do (ui.md Settings,
  // settings-menu-reorganization): People (who's here + host transfer),
  // Playback (where a run-through starts, stops and points), View (how the
  // tab looks), Lyrics (the in-tab lyrics ticker) and Audio (what you hear).
  // Who can change a control is shown on the control itself (a "Host"
  // badge), not by which section it's in. The Menu (Menu.svelte,
  // menu-consolidation) owns the navigation and chrome; this renders the
  // one section it asks for, and each section's content is its own
  // self-contained component under settings/.
  let { activeTab = 'people' }: { activeTab?: SettingsSection } = $props();
</script>

{#if activeTab === 'people'}
  <PeopleTab />
{:else if activeTab === 'playback'}
  <PlaybackTab />
{:else if activeTab === 'view'}
  <ViewTab />
{:else if activeTab === 'lyrics'}
  <LyricsTab />
{:else}
  <AudioTab />
{/if}
