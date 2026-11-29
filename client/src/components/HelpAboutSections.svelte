<script lang="ts">
  import { buildInfo } from '../ui/build-info';

  // The Menu's Help and About sections (help-info-about-panel-in-nav-b,
  // menu-consolidation): static content, no server round-trip. The old
  // modal's Info tab is folded into About, since the Menu lists only Help
  // and About.
  import type { HelpAboutSection } from '../ui/menu-sections';

  let { section }: { section: HelpAboutSection } = $props();
</script>

{#if section === 'about'}
  <div class="help-about-panel">
    <p>
      sync-tab-scroll is a live session viewer: a host picks a song and everyone in the session sees the tab scroll in sync as it plays.
    </p>
    <p>
      It renders and scrolls tablature in real time using
      <a href="https://www.alphatab.net/" target="_blank" rel="noopener noreferrer">alphaTab</a>,
      and takes inspiration from
      <a href="https://www.songsterr.com/" target="_blank" rel="noopener noreferrer">Songsterr</a>'s
      synchronized playback experience.
    </p>
    <p>
      <a href="https://github.com/kinda-bad/sync-tab-scroll" target="_blank" rel="noopener noreferrer">Source on GitHub</a>
    </p>
    <p>
      <a href="https://github.com/sponsors/moui72" target="_blank" rel="noopener noreferrer">Sponsor this project</a>
    </p>
    <p class="version-mark" data-testid="version-mark">
      Version
      {#if buildInfo.url}
        <a href={buildInfo.url} target="_blank" rel="noopener noreferrer">{buildInfo.label}</a>
      {:else}
        {buildInfo.label}
      {/if}
    </p>
  </div>
{:else}
  <div class="help-about-panel">
    <p>Create or join a session from the landing screen, pick a song and your part, and hit Start once everyone's ready.</p>
    <p>
      Use the "Song & part" button in the bar to change your song or part, and the Menu for everything else: People, Playback, View, Lyrics and
      Audio settings, this help, and Leave session. Controls only the host can change are marked "Host".
    </p>
  </div>
{/if}

<style>
  .help-about-panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .help-about-panel p {
    margin: 0;
  }
  .version-mark {
    color: var(--ink-dim);
    font-size: 0.85em;
  }
</style>
