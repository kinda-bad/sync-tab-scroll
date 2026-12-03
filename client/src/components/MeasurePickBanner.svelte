<script lang="ts">
  // The pick banner (pick-measure-from-tab, ui.md "Pick from the tab"):
  // while a pick is active the Menu is hidden, and this says what to click
  // and offers Cancel. It owns the pick's cancel listeners, added only
  // while it shows and removed when it hides (constitution Principle X).
  import { cancelMeasurePick, measurePick, type MeasurePickTarget } from '../playback/measure-pick';
  import Button from './Button.svelte';

  // The tab's area: a press inside it is the pick's own click.
  let { tabArea }: { tabArea?: HTMLElement } = $props();

  const FIELD: Record<MeasurePickTarget, string> = {
    'start-marker': 'Start marker',
    'early-stop': 'Early stop point',
    'lobby-cursor': 'Lobby cursor',
  };

  let bannerEl = $state<HTMLElement | undefined>();
  const active = $derived($measurePick !== null);

  $effect(() => {
    if (!active) return;
    // Capture phase, so Escape is handled (and stopped) before the Menu's
    // own Escape-to-close sees it.
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cancelMeasurePick();
    };
    const onPointerdown = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (target && (bannerEl?.contains(target) || tabArea?.contains(target))) return;
      cancelMeasurePick();
    };
    window.addEventListener('keydown', onKeydown, true);
    window.addEventListener('pointerdown', onPointerdown, true);
    return () => {
      window.removeEventListener('keydown', onKeydown, true);
      window.removeEventListener('pointerdown', onPointerdown, true);
    };
  });
</script>

{#if $measurePick}
  <div class="pick-banner" role="status" bind:this={bannerEl}>
    <p class="pick-text">Click a bar in the tab for the {FIELD[$measurePick.target]}.</p>
    <Button variant="ghost" label="Cancel" onclick={cancelMeasurePick} />
  </div>
{/if}

<style>
  /* Pinned at the top of the tab area, under the top strip; above the
     horizontal view's "Turn your phone sideways" prompt, so Cancel stays
     reachable there (tokens.css stacking order). */
  .pick-banner {
    position: fixed;
    top: calc(var(--strip-height) + var(--space-1));
    left: 50%;
    transform: translateX(-50%);
    width: max-content;
    max-width: calc(100vw - 2 * var(--space-4));
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--space-2) var(--space-3);
    padding: var(--space-2) var(--space-3) var(--space-2) var(--space-4);
    background: var(--surface);
    color: var(--ink);
    border: 1px solid var(--border);
    border-left: 3px solid var(--riot);
    box-shadow: 0 0.5rem 1.5rem rgba(0, 0, 0, 0.35);
    z-index: var(--z-overlay);
  }

  .pick-text {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--text-md);
  }
</style>
