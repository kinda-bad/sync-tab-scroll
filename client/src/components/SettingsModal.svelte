<script lang="ts">
  import Modal from './Modal.svelte';
  import Button from './Button.svelte';
  import PeopleTab from './settings/PeopleTab.svelte';
  import PlaybackTab from './settings/PlaybackTab.svelte';
  import ViewTab from './settings/ViewTab.svelte';
  import LyricsTab from './settings/LyricsTab.svelte';
  import AudioTab from './settings/AudioTab.svelte';

  export let open: boolean;
  export let onClose: (() => void) | undefined = undefined;

  // Five tabs by what the user is trying to do (ui.md Settings,
  // settings-menu-reorganization): People (who's here + host transfer),
  // Playback (where a run-through starts, stops and points), View (how the
  // tab looks), Lyrics (the in-tab lyrics ticker) and Audio (what you hear).
  // Who can change a control is shown on the control itself (a "Host"
  // badge), not by which tab it's in. This file is only the shell: each
  // tab's content is its own self-contained component under settings/.
  type SettingsTab = 'people' | 'playback' | 'view' | 'lyrics' | 'audio';
  const TABS: { id: SettingsTab; label: string }[] = [
    { id: 'people', label: 'People' },
    { id: 'playback', label: 'Playback' },
    { id: 'view', label: 'View' },
    { id: 'lyrics', label: 'Lyrics' },
    { id: 'audio', label: 'Audio' },
  ];
  let activeTab: SettingsTab = 'people';
</script>

<Modal {open} {onClose} title="Settings">
  <div class="tab-strip">
    {#each TABS as tab (tab.id)}
      <Button variant={activeTab === tab.id ? 'riot' : 'ghost'} label={tab.label} onclick={() => (activeTab = tab.id)} />
    {/each}
  </div>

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
</Modal>

<style>
  .tab-strip {
    display: flex;
    gap: var(--space-1);
    margin-bottom: var(--space-4);
  }

  /* Cells grow to fill the row, each sized from its own label (five
     labels don't fit in equal fifths at 360px, "Playback" being the
     longest), so the strip reads as one segmented control; the
     section-label type size keeps all five labels on one line down to
     360px-wide screens. Targets .btn-wrap (Button.svelte's outer span,
     the actual flex item since it wraps every .btn) for sizing, and the
     nested .btn for padding/font-size — .btn itself is a grandchild now,
     not a direct child of .tab-strip. */
  .tab-strip > :global(.btn-wrap) {
    flex: 1 1 auto;
    min-width: 0;
  }
  .tab-strip > :global(.btn-wrap) > :global(.btn) {
    width: 100%;
    min-width: 0;
    padding-inline: var(--space-1);
    font-size: 0.6875rem;
  }
</style>
