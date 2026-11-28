<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import HazardBar from './HazardBar.svelte';

  // The one persistent bar (brand.md) — bottom-pinned, present in Lobby and
  // Playback both, never a separate top header + bottom transport split.
  // `progress` drives the hazard strip above the torn edge: aggregate
  // readiness in the Lobby, playback position in Playback.
  export let progress: number = 0; // 0–1
  export let identity: Snippet;
  export let controls: Snippet;
  export let status: Snippet;

  // The bar's real height, as `--bar-height-live` on the root. `--bar-height`
  // is only its min-height: padding and wrapping make the bar taller (about
  // 68px against 56px). Layouts that must end exactly at the bar's top (the
  // horizontal view) read the live value.
  let barWrap: HTMLDivElement;
  onMount(() => {
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty('--bar-height-live', `${Math.ceil(barWrap.getBoundingClientRect().height)}px`));
    observer.observe(barWrap);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--bar-height-live');
    };
  });
</script>

<div class="hazard-wrap">
  <HazardBar fill={progress} />
</div>
<!-- data-tooltip-boundary: icon tooltips open above the whole Bar, never
     over its own identity text (Tooltip.svelte). -->
<div class="bar-wrap" bind:this={barWrap} data-tooltip-boundary>
  <div class="bar torn-edge signature-glitch signature-tape glitch-cut-edge rule-edge">
    <div class="bar-section bar-identity">
      {@render identity()}
    </div>
    <div class="bar-section bar-controls">
      {@render controls()}
    </div>
    <div class="bar-section bar-status">
      {@render status()}
    </div>
  </div>
</div>

<style>
  /* z-index 1100 (was 100), feedback F005 / tasks-icons-a11y-ticker-a10d
     T001: alphaTab injects `.at-cursors` with an inline z-index: 1000 and
     the lyrics ticker sits at 1001 (motifs.css) — both painted over the
     bar's children, including Button.svelte's tooltips, which are trapped
     in this fixed element's stacking context and can't out-stack it from
     inside. Required order: tab cursors (1000) < ticker (1001) < bar/
     tooltip (1100). The ticker never overlaps the bar itself (it's
     anchored above --bar-height), so raising the bar over it is safe. */
  .hazard-wrap {
    position: fixed;
    left: 0;
    right: 0;
    top: 0;
    z-index: 1100;
  }

  .bar-wrap {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 1100;
  }

  .bar {
    display: flex;
    /* One row at every width down to 360px (menu-consolidation,
       phone-playback-layout-fixes item 1): the Bar holds only Song & part,
       Menu, the host's transport and Ready, and the identity text gives
       way (truncates, or wraps inside itself) instead of the controls
       wrapping or being clipped. */
    flex-wrap: nowrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
    min-height: var(--bar-height);
    padding: var(--space-2) var(--space-4) var(--space-3);
    background: var(--bar-surface);
    /* torn-edge's (riot) and glitch-cut-edge's (cyberpunk) clip-paths both
       eat into the top ~12–24% depending on theme — extra top padding
       keeps content clear of whichever jagged silhouette is active (mono's
       straight rule-edge doesn't need it, but one padding keeps the bar
       the same height in every theme). */
    padding-top: calc(var(--space-3) + 0.5rem);
  }

  .bar-section {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }

  .bar-identity {
    /* Takes what the controls leave. Its own items wrap: the song title
       drops under the join code and Lobby status rather than squeezing
       them (App.svelte's identity snippet). */
    flex: 1 1 0;
    flex-wrap: wrap;
    row-gap: 0;
    overflow: hidden;
  }

  .bar-controls,
  .bar-status {
    flex-shrink: 0;
  }

  .bar-status {
    justify-content: flex-end;
  }

  /* Phone widths: tighter padding and gaps, and icon buttons trimmed to
     their icon plus a small pad, so a host's five controls and the beat
     widget fit beside the join code at 360px. */
  @media (max-width: 639.98px) {
    .bar {
      gap: var(--space-2);
      padding-inline: var(--space-3);
    }
    .bar-controls,
    .bar-status {
      gap: var(--space-1);
    }
    .bar-controls :global(.btn),
    .bar-status :global(.btn) {
      padding: 0.4375rem;
    }
  }
</style>
